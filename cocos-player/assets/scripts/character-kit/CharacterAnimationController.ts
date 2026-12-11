/**
 * CharacterAnimationController.ts
 * ------------------------------------------------------------
 * 动画播放 + 剪辑登记表。
 *
 * 为什么剪辑查找放在这里：
 * 它天然属于“动画”这件事——Character 预制体上只有一个 Animation 组件，
 * 剪辑名解析、从列表里找、找不到再去 resources 兜底，都围着这个组件转。
 * 放在控制器里会让控制器多背一份无关的职责（v2 初版就是 634 行的来源之一）。
 *
 * 另外这里用 EventTarget 广播 FINISHED，而不是单槽回调，
 * 状态、音效、调试面板可以同时监听，不会互相覆盖。
 */

import {
    _decorator,
    Animation,
    AnimationClip,
    AnimationState,
    Component,
    EventTarget,
    resources,
} from 'cc';
import type { CharacterAnimationFinishedPayload } from './CharacterTypes';
import { CharacterAnimationEvent } from './CharacterTypes';
import type { CharacterStateId } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('CharacterAnimationController')
export class CharacterAnimationController extends Component {
    /** 角色 Animation 组件；未手动指定时自动从当前节点获取。 */
    @property({
        type: Animation,
        tooltip: '角色 Animation 组件；未指定时自动从当前节点获取',
    })
    public animation: Animation | null = null;

    /** 动画事件通道；状态类用它等非循环动画结束。 */
    public readonly events = new EventTarget();

    /** 当前正在播放的逻辑状态，用于去重。 */
    private currentState: CharacterStateId | null = null;

    /** 当前动画剪辑名称，用于判断 FINISHED 事件是否来自目标剪辑。 */
    private currentClipName = '';

    /**
     * 已经提醒过“缺剪辑”的状态。
     *
     * 静态共享：占位单位一多（3v3 就是 6 个实例），每个实例各提醒一次会刷屏，
     * 而“某个状态没有剪辑”是全局一致的资源问题，提醒一次就够。
     */
    private static readonly missingWarned = new Set<CharacterStateId>();

    protected onLoad(): void {
        if (!this.animation) {
            this.animation = this.getComponent(Animation);
        }

        // 监听动画结束事件。攻击剪辑应设置为 Once。
        this.animation?.on(
            Animation.EventType.FINISHED,
            this.handleAnimationFinished,
            this,
        );
    }

    protected onDestroy(): void {
        // 组件销毁时移除监听，防止回调访问已销毁对象。
        this.animation?.off(
            Animation.EventType.FINISHED,
            this.handleAnimationFinished,
            this,
        );
    }

    /**
     * 播放某个逻辑状态对应的动画。
     * @param state 逻辑状态名称。
     * @param clip 动画剪辑资源。
     * @param playbackSpeed 播放速度倍率，1 为原速；用于攻击攻速调节。
     */
    public play(
        state: CharacterStateId,
        clip: AnimationClip | null,
        playbackSpeed = 1,
    ): void {
        if (!this.animation || !clip) {
            // 没有剪辑不算错误：程序化生成的占位单位、还没做美术的敌人都不配动画。
            // 仍然记录状态，保证去重和逻辑推进正常；每个状态全场只提醒一次。
            this.currentState = state;
            this.currentClipName = clip ? clip.name : '';

            if (!CharacterAnimationController.missingWarned.has(state)) {
                CharacterAnimationController.missingWarned.add(state);
                console.log(
                    `[CharacterAnimationController] 状态 ${state} 没有动画剪辑，只跑逻辑不跑表现（占位单位属正常，全场仅提示一次）。`,
                );
            }

            return;
        }

        // 同一状态 + 同一剪辑不重复 play，否则动画会每次从头开始。
        if (this.currentState === state && this.currentClipName === clip.name) {
            return;
        }

        this.ensureClipRegistered(clip);

        this.currentState = state;
        this.currentClipName = clip.name;
        this.animation.play(clip.name);
        this.applyPlaybackSpeed(clip.name, playbackSpeed);
    }

    /**
     * 重置播放状态。
     *
     * 换角色时必须调用：内部用 currentState 去重，
     * 不清空的话换完人再请求同一个 Idle 会被判定为“已经在播”而跳过，
     * 画面上就会继续显示上一个角色。
     */
    public reset(): void {
        this.animation?.stop();
        this.currentState = null;
        this.currentClipName = '';
    }

    /**
     * 从配置值里同步取一个剪辑，只查「剪辑列表」。
     *
     * onLoad 是同步的，没法等资源加载，所以启动角色走这条路。
     * @param path 剪辑名或路径；空值返回 null。
     */
    public findClipByPath(path: string | null): AnimationClip | null {
        if (!path) {
            return null;
        }

        return this.findClip(CharacterAnimationController.clipNameOf(path));
    }

    /**
     * 取一个剪辑（异步，允许从 resources 兜底）。
     *
     * 查找顺序：
     * 1. 先在 Animation 组件「剪辑列表」里按名字找——剪辑放在 assets/animations
     *    这类非 resources 目录时必须走这条路，因为 resources 包只含 assets/resources；
     * 2. 再退回按路径从 resources 加载，兼容「剪辑放在 resources 里」的布局。
     * @param path 剪辑的配置值，形如 player1_attack 或 player/player1/player1_attack。
     */
    public loadClip(path: string | null): Promise<AnimationClip | null> {
        if (!path) {
            return Promise.resolve(null);
        }

        const clipName = CharacterAnimationController.clipNameOf(path);
        const pooled = this.findClip(clipName);

        if (pooled) {
            return Promise.resolve(pooled);
        }

        return new Promise((resolve) => {
            resources.load(path, AnimationClip, (error, clip) => {
                if (error) {
                    console.warn(
                        `[CharacterAnimationController] 找不到动画剪辑：${clipName}。` +
                            `请把该剪辑加进 Visual 节点 Animation 组件的「剪辑列表」。` +
                            `当前列表里已有：[${this.clipNames.join(', ')}]`,
                        error,
                    );
                    resolve(null);
                    return;
                }

                resolve(clip);
            });
        });
    }

    /** 剪辑列表里现有的剪辑名，排查资源问题时可对照。 */
    public get clipNames(): string[] {
        const names: string[] = [];
        const clips = this.animation?.clips;

        if (!clips) {
            return names;
        }

        for (const clip of clips) {
            if (clip) {
                names.push(clip.name);
            }
        }

        return names;
    }

    /**
     * 从配置值里取出剪辑名：只保留最后一段。
     * @param path 形如 player/player1/player1_attack。
     */
    private static clipNameOf(path: string): string {
        return path.slice(path.lastIndexOf('/') + 1);
    }

    /**
     * 在 Animation 组件的剪辑列表里按名字找剪辑。
     * @param clipName 剪辑资源名，例如 player1_attack。
     */
    private findClip(clipName: string): AnimationClip | null {
        const clips = this.animation?.clips;

        if (!clips) {
            return null;
        }

        for (const clip of clips) {
            if (clip && clip.name === clipName) {
                return clip;
            }
        }

        return null;
    }

    /**
     * 设置某个剪辑的播放速度。
     *
     * 必须在 play 之后调用：Animation 是播放时才创建 AnimationState 的，
     * 提前 getState 会拿到 null。
     * @param clipName 剪辑名。
     * @param playbackSpeed 速度倍率，1 为原速。
     */
    private applyPlaybackSpeed(clipName: string, playbackSpeed: number): void {
        if (!this.animation) {
            return;
        }

        const state = this.animation.getState(clipName);

        if (state) {
            state.speed = playbackSpeed > 0 ? playbackSpeed : 1;
        }
    }

    /**
     * 确保剪辑已经加入 Animation.clips。
     * 正常流程应在编辑器的 Animation 组件中配置；
     * 这里只是运行时兜底，避免忘记拖入剪辑时播放失败。
     */
    private ensureClipRegistered(clip: AnimationClip): void {
        if (!this.animation) {
            return;
        }

        // 用 indexOf 而不是 includes：项目编译目标是 ES2015，没有 includes 的类型声明。
        if (this.animation.clips.indexOf(clip) === -1) {
            this.animation.clips.push(clip);
        }
    }

    /**
     * 动画结束事件处理。
     *
     * 不同 Cocos 版本可能传入 (state) 或 (type, state)，
     * 因此这里不写死参数位置，而是在参数列表中查找 AnimationState。
     */
    private handleAnimationFinished(...args: unknown[]): void {
        const state = args.find(
            (arg): arg is AnimationState => arg instanceof AnimationState,
        );

        if (!state || state.name !== this.currentClipName || !this.currentState) {
            return;
        }

        const payload: CharacterAnimationFinishedPayload = {
            state: this.currentState,
            clipName: this.currentClipName,
        };

        this.events.emit(CharacterAnimationEvent.Finished, payload);
    }
}
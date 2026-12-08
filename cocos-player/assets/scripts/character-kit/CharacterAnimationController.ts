/**
 * CharacterAnimationController.ts
 * ------------------------------------------------------------
 * 角色动画播放模块。
 *
 * 状态机只传入“逻辑状态”和对应的 AnimationClip，
 * 由本模块负责：
 * - 播放动画；
 * - 避免同一状态重复播放；
 * - 监听非循环动画结束事件；
 * - 兼容不同 Cocos 版本的事件参数形式。
 */

import { _decorator, Animation, AnimationClip, AnimationState, Component } from 'cc';
import { CharacterStateName } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('CharacterAnimationController')
export class CharacterAnimationController extends Component {
    /** 角色 Animation 组件；未手动指定时自动从当前节点获取。 */
    @property({
        type: Animation,
        tooltip: '角色 Animation 组件；未指定时自动从当前节点获取',
    })
    public animation: Animation | null = null;

    /**
     * 非循环动画结束回调。
     * AttackState 会在进入攻击时设置它，在退出攻击时清空。
     */
    public onAnimationFinished:
        | ((state: CharacterStateName) => void)
        | null = null;

    /** 当前正在播放的逻辑状态，用于去重。 */
    private currentState: CharacterStateName | null = null;

    /** 当前动画剪辑名称，用于判断 FINISHED 事件是否来自目标剪辑。 */
    private currentClipName = '';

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
        state: CharacterStateName,
        clip: AnimationClip | null,
        playbackSpeed = 1,
    ): void {
        if (!this.animation || !clip) {
            console.warn(
                `[CharacterAnimationController] 无法播放 ${state}：Animation 或 Clip 未配置。`,
            );
            return;
        }

        // 同一状态不重复 play，否则动画可能每次都从头开始。
        if (this.currentState === state) {
            return;
        }

        this.ensureClipRegistered(clip);

        this.currentState = state;
        this.currentClipName = clip.name;
        this.animation.play(clip.name);
        this.applyPlaybackSpeed(clip.name, playbackSpeed);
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
     * 重置播放状态。
     *
     * 换角色时必须调用：内部用 currentState 做去重，
     * 如果不清空，换完人再请求同一个 Idle 状态会被判定为“已经在播”而跳过，
     * 画面上就会继续显示上一个角色。
     */
    public reset(): void {
        this.animation?.stop();
        this.currentState = null;
        this.currentClipName = '';
        this.onAnimationFinished = null;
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

        this.onAnimationFinished?.(this.currentState);
    }
}

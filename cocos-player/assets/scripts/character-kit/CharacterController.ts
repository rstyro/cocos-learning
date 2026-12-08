/**
 * CharacterController.ts
 * ------------------------------------------------------------
 * 角色总控制器，也是状态机的驱动入口。
 *
 * 它负责：
 * 1. 自动查找同一节点上的配置、移动器、动画器、输入组件；
 * 2. 收集节点上所有能力组件（CharacterAbility 的子类）；
 * 3. 检查必要组件是否缺失；
 * 4. 把配置中的攻击缓冲时间同步给输入模块；
 * 5. 按角色表应用初始角色数据（速度、剪辑、体型、启用的能力）；
 * 6. 在 update 中把每帧时间传给状态机。
 *
 * 注意这里没有任何“箭”的字眼：弓箭只是挂在节点上的一个能力组件，
 * 靠 CharacterRoster 里的 abilities 列入开关，所以换个项目照样能用。
 *
 * 新手通常只需要把这个组件挂到 Player 根节点，
 * 并在编辑器中拖入对应组件和动画剪辑。
 */

import { _decorator, AnimationClip, Component, resources } from 'cc';
import { CharacterAbility } from './CharacterAbility';
import { CharacterAnimationController } from './CharacterAnimationController';
import { CharacterConfig } from './CharacterConfig';
import { CharacterMotor } from './CharacterMotor';
import type { CharacterProfile } from './CharacterProfile';
import { CHARACTER_ROSTER, findProfileIndex } from './CharacterRoster';
import { CharacterStateMachine } from './CharacterStateMachine';
import { CharacterStateName } from './CharacterTypes';
import type { ICharacterContext } from './CharacterTypes';
import { KeyboardCharacterInput } from './KeyboardCharacterInput';

const { ccclass, property } = _decorator;

@ccclass('CharacterController')
export class CharacterController extends Component implements ICharacterContext {
    /** 角色配置：动画剪辑、速度、攻击时长等。 */
    @property({
        type: CharacterConfig,
        tooltip: '角色动画、速度和攻击节奏配置',
    })
    public config!: CharacterConfig;

    /** 移动与朝向模块。 */
    @property({
        type: CharacterMotor,
        tooltip: '移动与朝向模块',
    })
    public motor!: CharacterMotor;

    /** 动画播放模块。 */
    @property({
        type: CharacterAnimationController,
        tooltip: '动画播放模块',
    })
    public animator!: CharacterAnimationController;

    /** 键盘输入模块。 */
    @property({
        type: KeyboardCharacterInput,
        tooltip: '键盘输入模块；接入触屏时可替换为其他 ICharacterInput 实现',
    })
    public input!: KeyboardCharacterInput;

    /**
     * 启动时使用哪个角色。
     *
     * 对应 CharacterRoster 里的 key；留空表示用角色表第 0 项。
     * 想从存档恢复角色，把 key 写进来即可。
     */
    @property({
        tooltip: '启动角色（角色表的 key）；留空使用角色表第 0 项',
    })
    public characterKey = '';

    /** 状态机实例。 */
    private readonly stateMachine = new CharacterStateMachine();

    /** 节点上收集到的全部能力组件（含当前未启用的）。 */
    private abilityComponents: CharacterAbility[] = [];

    /** 当前角色启用的能力，状态机每帧只遍历这一份。 */
    private activeAbilityComponents: CharacterAbility[] = [];

    /** 依赖是否准备完成；未完成时不驱动状态机，避免空引用报错。 */
    private ready = false;

    /**
     * 预制体上原始配置的三个剪辑。
     *
     * 切换角色后 CharacterConfig 里的剪辑会被替换，
     * 切回默认角色时用这份快照还原，避免资源越换越乱。
     */
    private defaultClips: Record<
        'idle' | 'walk' | 'attack',
        AnimationClip | null
    > = {
        idle: null,
        walk: null,
        attack: null,
    };

    /** 当前角色启用的能力列表，供状态机读取。 */
    public get abilities(): readonly CharacterAbility[] {
        return this.activeAbilityComponents;
    }

    protected onLoad(): void {
        this.autoBindComponents();

        if (!this.validateDependencies()) {
            // 组件缺失时禁用当前控制器，避免每帧刷空引用错误。
            this.enabled = false;
            return;
        }

        // 收集节点上所有能力组件，先全部关掉，等角色数据决定开哪些。
        this.abilityComponents = this.getComponents(CharacterAbility);

        // 配置中的缓冲时间优先，保证策划调整时不需要改输入脚本。
        this.input.attackBufferDuration = this.config.attackInputBuffer;

        // 记录预制体上的初始剪辑，作为“切回默认角色”的还原点。
        this.defaultClips = {
            idle: this.config.idleClip,
            walk: this.config.walkClip,
            attack: this.config.attackClip,
        };

        this.ready = true;

        // 按角色表应用启动角色：速度、剪辑、体型、能力开关一次到位。
        this.applyInitialProfile();

        // 游戏开始时进入待机状态。
        this.stateMachine.change(CharacterStateName.Idle, this);
    }

    /**
     * 每帧驱动状态机。
     * @param dt 帧间隔，单位秒。
     */
    protected update(dt: number): void {
        if (!this.ready) {
            return;
        }

        this.stateMachine.update(this, dt);
    }

    /**
     * 对外暴露的状态切换方法。
     * @param state 目标状态名称。
     */
    public changeState(state: CharacterStateName): void {
        if (!this.ready) {
            return;
        }

        this.stateMachine.change(state, this);
    }

    /**
     * 切换角色。
     *
     * 流程：按数据表加载三个剪辑 → 应用角色数据（含能力开关）→
     * 重置动画器 → 强制重新进入 Idle，让新动作立刻生效。
     * @param profile 目标角色数据，见 CharacterRoster.ts。
     * @returns 切换完成时 resolve；剪辑全缺失时 reject，由调用方回滚。
     */
    public async switchCharacter(profile: CharacterProfile): Promise<void> {
        if (!this.ready) {
            return;
        }

        const clips = await Promise.all([
            this.loadClip(profile.idleClipPath),
            this.loadClip(profile.walkClipPath),
            this.loadClip(profile.attackClipPath),
        ]);

        // 加载是异步的，期间节点可能已被销毁，这里必须再检查一次。
        if (!this.isValid) {
            return;
        }

        // 三个剪辑一个都没拿到，说明这套角色的资源没配好。
        // 此时如果继续切，角色会套着上一个角色的动作，界面对不上更难排查，
        // 所以直接抛回失败，让调用方（tab 按钮）回滚选中态。
        const needsExternalClips = !!(
            profile.idleClipPath ||
            profile.walkClipPath ||
            profile.attackClipPath
        );

        if (needsExternalClips && clips.every((clip) => clip === null)) {
            throw new Error(
                `[CharacterController] 角色 ${profile.key} 的动画剪辑全部未找到，已取消切换。`,
            );
        }

        this.applyProfile(profile, clips);

        // force = true：即使当前就是 Idle，也要重新进入一次以播放新剪辑。
        this.stateMachine.change(CharacterStateName.Idle, this, true);
    }

    /**
     * 应用启动角色。
     *
     * onLoad 是同步的，没法 await 资源加载，所以这里只查「剪辑列表」，
     * 找不到就用预制体上的默认剪辑。启动角色通常就是列表里的那一套。
     */
    private applyInitialProfile(): void {
        const index =
            this.characterKey === '' ? 0 : findProfileIndex(this.characterKey);
        const profile = CHARACTER_ROSTER[index] ?? CHARACTER_ROSTER[0];

        if (!profile) {
            // 角色表是空的：不套任何数据，只关掉所有能力，直接用默认剪辑跑。
            this.applyAbilities([]);
            return;
        }

        const clips = [
            this.findClipSync(profile.idleClipPath),
            this.findClipSync(profile.walkClipPath),
            this.findClipSync(profile.attackClipPath),
        ];

        this.applyProfile(profile, clips);
    }

    /**
     * 把角色数据写进配置、体型和能力开关。
     * @param profile 角色数据。
     * @param clips 已解析的 idle / walk / attack 剪辑，null 表示回退默认值。
     */
    private applyProfile(
        profile: CharacterProfile,
        clips: readonly (AnimationClip | null)[],
    ): void {
        // 路径为 null 或加载失败时回退到预制体上的原始剪辑。
        this.config.idleClip = clips[0] ?? this.defaultClips.idle;
        this.config.walkClip = clips[1] ?? this.defaultClips.walk;
        this.config.attackClip = clips[2] ?? this.defaultClips.attack;

        // 手感参数跟随角色走。
        this.config.speed = profile.speed;
        this.config.attackDuration = profile.attackDuration;
        this.config.attackReleaseTime = profile.attackReleaseTime;

        // 不同角色贴图的画布尺寸不同，用根节点缩放对齐视觉高度。
        this.node.setScale(profile.visualScale, profile.visualScale, 1);

        // 只启用角色表里列出的能力，其余一律关掉。
        this.applyAbilities(profile.abilities);

        // 清空动画器的去重状态，保证新剪辑一定会重新播放。
        this.animator.reset();

        this.characterKey = profile.key;
    }

    /**
     * 按能力标识开关能力组件。
     * @param keys 本角色要启用的 abilityKey 列表。
     */
    private applyAbilities(keys: readonly string[]): void {
        this.activeAbilityComponents = [];

        for (const ability of this.abilityComponents) {
            const shouldEnable =
                ability.abilityKey !== '' && keys.indexOf(ability.abilityKey) >= 0;

            // 组件 enabled 同时控制它的 onEnable/onDisable，
            // 所以能力自己可以在 onEnable 里做复位（例如收起搭好的箭）。
            ability.enabled = shouldEnable;

            if (shouldEnable) {
                this.activeAbilityComponents.push(ability);
            }
        }
    }

    /**
     * 同步取一个动画剪辑：只查 Animation 组件的「剪辑列表」。
     * @param path 剪辑标识；null 返回 null。
     */
    private findClipSync(path: string | null): AnimationClip | null {
        if (!path) {
            return null;
        }

        return this.findClipInPool(this.clipNameOf(path));
    }

    /**
     * 取一个动画剪辑（异步，允许从 resources 兜底）。
     *
     * 查找顺序：
     * 1. 先在 Visual 节点的 Animation 组件「剪辑列表」里按名字找——
     *    剪辑放在 assets/animations 这类非 resources 目录时必须走这条路，
     *    因为 resources 包只包含 assets/resources 下的资源，按路径是找不到的；
     * 2. 再退回按路径从 resources 加载，兼容「剪辑放在 resources 里」的布局。
     * @param path 剪辑的配置值，形如 player1_attack 或 player/player1/player1_attack。
     */
    private loadClip(path: string | null): Promise<AnimationClip | null> {
        if (!path) {
            return Promise.resolve(null);
        }

        const clipName = this.clipNameOf(path);
        const pooled = this.findClipInPool(clipName);

        if (pooled) {
            return Promise.resolve(pooled);
        }

        return new Promise((resolve) => {
            resources.load(path, AnimationClip, (error, clip) => {
                if (error) {
                    console.warn(
                        `[CharacterController] 找不到动画剪辑：${clipName}。` +
                            `请把该剪辑加进 Visual 节点 Animation 组件的「剪辑列表」。` +
                            `当前列表里已有：[${this.pooledClipNames().join(', ')}]`,
                        error,
                    );
                    resolve(null);
                    return;
                }

                resolve(clip);
            });
        });
    }

    /**
     * 从配置值里取出剪辑名：只保留最后一段。
     * @param path 形如 player/player1/player1_attack。
     */
    private clipNameOf(path: string): string {
        return path.slice(path.lastIndexOf('/') + 1);
    }

    /**
     * 在 Animation 组件的剪辑列表里按名字找剪辑。
     * @param clipName 剪辑资源名，例如 player1_attack。
     */
    private findClipInPool(clipName: string): AnimationClip | null {
        const clips = this.animator.animation?.clips;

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

    /** 剪辑列表里现有的剪辑名，出错时打进日志方便对照。 */
    private pooledClipNames(): string[] {
        const names: string[] = [];
        const clips = this.animator.animation?.clips;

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
     * 自动绑定未在编辑器中手动拖入的组件。
     * 推荐仍在编辑器中显式拖入，自动查找只是兜底。
     */
    private autoBindComponents(): void {
        if (!this.config) {
            this.config = this.getComponent(CharacterConfig);
        }

        if (!this.motor) {
            this.motor = this.getComponent(CharacterMotor);
        }

        if (!this.animator) {
            this.animator = this.getComponent(CharacterAnimationController);
        }

        if (!this.input) {
            this.input = this.getComponent(KeyboardCharacterInput);
        }
    }

    /**
     * 检查所有必要组件是否存在。
     *
     * 能力组件不在必需列表里：一个角色完全可以没有任何能力。
     * @returns 依赖完整返回 true，否则返回 false。
     */
    private validateDependencies(): boolean {
        const missing: string[] = [];

        if (!this.config) missing.push('CharacterConfig');
        if (!this.motor) missing.push('CharacterMotor');
        if (!this.animator) missing.push('CharacterAnimationController');
        if (!this.input) missing.push('KeyboardCharacterInput');

        if (missing.length > 0) {
            console.error(
                `[CharacterController] 缺少必要组件：${missing.join(', ')}。`,
            );
            return false;
        }

        return true;
    }
}
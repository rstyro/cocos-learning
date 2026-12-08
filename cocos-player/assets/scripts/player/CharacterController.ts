/**
 * CharacterController.ts
 * ------------------------------------------------------------
 * 角色总控制器，也是状态机的驱动入口。
 *
 * 它负责：
 * 1. 自动查找同一节点上的配置、移动器、动画器、弓箭发射器和输入组件；
 * 2. 检查必要组件是否缺失；
 * 3. 把配置中的攻击缓冲时间同步给输入模块；
 * 4. 在 onLoad 中进入初始 Idle 状态；
 * 5. 在 update 中把每帧时间传给状态机。
 *
 * 新手通常只需要把这个组件挂到 Player 根节点，
 * 并在编辑器中拖入对应组件和动画剪辑。
 */

import { _decorator, AnimationClip, Component, resources } from 'cc';
import { ArrowLauncher } from '../combat/ArrowLauncher';
import { CharacterAnimationController } from './CharacterAnimationController';
import type { CharacterProfile } from './CharacterProfile';
import { CharacterConfig } from './CharacterConfig';
import { CharacterMotor } from './CharacterMotor';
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

    /** 弓箭发射模块。 */
    @property({
        type: ArrowLauncher,
        tooltip: '弓箭发射模块：攻击时搭箭并射出箭矢',
    })
    public arrows!: ArrowLauncher;

    /** 键盘输入模块。 */
    @property({
        type: KeyboardCharacterInput,
        tooltip: '键盘输入模块；接入触屏时可替换为其他 ICharacterInput 实现',
    })
    public input!: KeyboardCharacterInput;

    /** 状态机实例。 */
    private readonly stateMachine = new CharacterStateMachine();

    /** 依赖是否准备完成；未完成时不驱动状态机，避免空引用报错。 */
    private ready = false;

    /**
     * 预制体上原始配置的三个剪辑。
     *
     * 切换角色后 CharacterConfig 里的剪辑会被替换，
     * 切回弓箭手时用这份快照还原，避免资源越换越乱。
     */
    private defaultClips: Record<
        'idle' | 'walk' | 'attack',
        AnimationClip | null
    > = {
        idle: null,
        walk: null,
        attack: null,
    };

    /** 当前角色标识；外部可读，也可在初始化时写入用于存档恢复。 */
    public characterKey = '';

    protected onLoad(): void {
        this.autoBindComponents();

        if (!this.validateDependencies()) {
            // 组件缺失时禁用当前控制器，避免每帧刷空引用错误。
            this.enabled = false;
            return;
        }

        // 配置中的缓冲时间优先，保证策划调整时不需要改输入脚本。
        this.input.attackBufferDuration = this.config.attackInputBuffer;

        // 记录预制体上的初始剪辑，作为“切回默认角色”的还原点。
        this.defaultClips = {
            idle: this.config.idleClip,
            walk: this.config.walkClip,
            attack: this.config.attackClip,
        };

        this.ready = true;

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
     * 流程：按数据表加载三个剪辑 → 写回 CharacterConfig → 调整体型 →
     * 重置动画器 → 强制重新进入 Idle，让新动作立刻生效。
     * @param profile 目标角色数据，见 CharacterRoster.ts。
     * @returns 切换完成时 resolve；加载失败时也会 resolve，只是沿用默认剪辑。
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

        // 路径为 null 或加载失败时回退到预制体上的原始剪辑。
        this.config.idleClip = clips[0] ?? this.defaultClips.idle;
        this.config.walkClip = clips[1] ?? this.defaultClips.walk;
        this.config.attackClip = clips[2] ?? this.defaultClips.attack;

        // 手感参数跟随角色走。
        this.config.speed = profile.speed;
        this.config.attackDuration = profile.attackDuration;
        this.config.arrowReleaseTime = profile.arrowReleaseTime;
        this.config.hasRangedAttack = profile.hasRangedAttack;

        // 三套贴图的画布尺寸不同，用根节点缩放对齐视觉高度。
        this.node.setScale(profile.visualScale, profile.visualScale, 1);

        // 收起上一个角色没射出去的箭，清空动画器的去重状态。
        this.arrows.cancel();
        this.animator.reset();

        this.characterKey = profile.key;

        // force = true：即使当前就是 Idle，也要重新进入一次以播放新剪辑。
        this.stateMachine.change(CharacterStateName.Idle, this, true);
    }

    /**
     * 从 resources 加载一个动画剪辑。
     * @param path 相对于 assets/resources 的路径，不带扩展名；传 null 直接返回 null。
     */
    private loadClip(path: string | null): Promise<AnimationClip | null> {
        if (!path) {
            return Promise.resolve(null);
        }

        return new Promise((resolve) => {
            resources.load(path, AnimationClip, (error, clip) => {
                if (error) {
                    console.warn(
                        `[CharacterController] 加载动画失败：${path}`,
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

        if (!this.arrows) {
            this.arrows = this.getComponent(ArrowLauncher);
        }

        if (!this.input) {
            this.input = this.getComponent(KeyboardCharacterInput);
        }
    }

    /**
     * 检查所有必要组件是否存在。
     * @returns 依赖完整返回 true，否则返回 false。
     */
    private validateDependencies(): boolean {
        const missing: string[] = [];

        if (!this.config) missing.push('CharacterConfig');
        if (!this.motor) missing.push('CharacterMotor');
        if (!this.animator) missing.push('CharacterAnimationController');
        if (!this.arrows) missing.push('ArrowLauncher');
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

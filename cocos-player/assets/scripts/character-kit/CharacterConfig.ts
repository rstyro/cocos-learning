/**
 * CharacterConfig.ts
 * ------------------------------------------------------------
 * 角色配置组件。
 *
 * 它的作用是把“每个角色可能不同的数据”集中放在 Cocos 编辑器里配置，
 * 例如动画剪辑、移动速度、攻击时长。
 *
 * 通用状态机和移动代码不需要知道当前是弓箭手还是后续的其他角色，
 * 只需要读取这份配置。复制预制体后替换这些字段，就能复用同一套逻辑。
 */

import { _decorator, AnimationClip, Component, Enum } from 'cc';
import { MovementMode } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('CharacterConfig')
export class CharacterConfig extends Component {
    /** 待机动画剪辑。建议在动画编辑器中把 Wrap Mode 设为 Loop。 */
    @property({
        type: AnimationClip,
        tooltip: '待机动画剪辑',
    })
    public idleClip: AnimationClip | null = null;

    /** 行走动画剪辑。建议设置为 Loop。 */
    @property({
        type: AnimationClip,
        tooltip: '行走动画剪辑',
    })
    public walkClip: AnimationClip | null = null;

    /** 攻击动画剪辑。建议设置为 Once，否则 FINISHED 事件可能不会按预期触发。 */
    @property({
        type: AnimationClip,
        tooltip: '攻击动画剪辑；建议 Wrap Mode 设为 Once',
    })
    public attackClip: AnimationClip | null = null;

    /**
     * 移动速度。
     * 注意：这里的单位是 Cocos 节点坐标单位/秒，不是像素/秒。
     * 如果角色移动过快或过慢，优先调整这个数值。
     */
    @property({
        tooltip: '移动速度，单位与节点坐标一致',
    })
    public speed = 240;

    /** 移动方式：直接改坐标，或使用 2D 物理刚体。 */
    @property({
        type: Enum(MovementMode),
        tooltip: '移动实现方式：直接改坐标或使用 RigidBody2D',
    })
    public movementMode: MovementMode = MovementMode.Transform;

    /**
     * 攻击动画兜底时长，单位秒。
     *
     * 正常情况下，攻击状态会等待动画 FINISHED 事件。
     * 如果动画事件因为剪辑配置、平台差异等原因没有触发，
     * 会使用这个时间强制结束攻击状态，避免角色一直卡在攻击动作。
     */
    @property({
        tooltip: '攻击动画兜底时长（秒）。正常情况下以动画 FINISHED 事件为准',
    })
    public attackDuration = 0.67;

    /**
     * 攻击动作的“生效瞬间”，单位秒，从攻击动画开始算起。
     *
     * 这个时间点会触发所有已启用能力的 onAttackRelease()：
     * 弓箭手在这里放箭，剑士以后可以在这里开挥剑判定框。
     * 所以它属于角色模块的通用参数，不含任何“箭”的语义。
     */
    @property({
        tooltip: '攻击生效瞬间（秒），从攻击动画开始算；应小于 attackDuration',
    })
    public attackReleaseTime = 0.42;

    /**
     * 攻击速度倍率。
     *
     * 1 = 原速，2 = 动作和节奏都快一倍（动画播放速度、放箭时机、收招时间同步加速）。
     * 调它就是调“攻速”，不需要改 attackDuration 那串秒数。
     * 运行时可随时改，下一次攻击立刻生效。
     */
    @property({
        tooltip: '攻击速度倍率：1 = 原速，2 = 快一倍；运行时可实时修改',
        range: [0.2, 5, 0.1],
    })
    public attackSpeedScale = 1;

    /**
     * 攻击输入缓冲时间，单位秒。
     *
     * 例如玩家在攻击动画还没结束时提前按了攻击，
     * 只要距离上一次输入还在这个时间窗口内，就会被缓存，
     * 攻击结束后自动衔接下一次攻击。
     */
    @property({
        tooltip: '攻击输入缓冲时间（秒），提前按下攻击也会在窗口内生效',
    })
    public attackInputBuffer = 0.15;

    /** 攻击期间是否禁止移动。 */
    @property({
        tooltip: '攻击期间是否禁止移动',
    })
    public lockMovementDuringAttack = true;

    /**
     * 攻击期间允许移动时的速度比例。
     * 0 表示攻击时完全不能移动；0.5 表示以一半速度移动。
     */
    @property({
        tooltip: '攻击期间允许移动时的速度比例；0 表示攻击时不能移动',
    })
    public attackMoveSpeedScale = 0;
}

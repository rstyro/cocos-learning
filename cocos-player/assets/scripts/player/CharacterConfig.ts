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
     * 放箭时间点，单位秒，从攻击动画开始算起。
     *
     * 弓箭手攻击动画共 8 帧、12fps，约 0.667 秒。
     * 这里默认 0.42 秒（约第 5 帧，松手瞬间），
     * 如果箭矢明显早于或晚于松手动作，只调这个数值即可。
     */
    @property({
        tooltip: '放箭时间点（秒），从攻击动画开始算；应小于 attackDuration',
    })
    public arrowReleaseTime = 0.42;

    /**
     * 是否远程攻击。
     *
     * 为 false 时攻击状态不会搭箭、不会生成箭矢，
     * 适合剑士、刺客这类近战角色（近战判定后续单独接）。
     */
    @property({
        tooltip: '是否远程攻击：为 false 时攻击不生成箭矢',
    })
    public hasRangedAttack = true;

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

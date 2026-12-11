/**
 * CharacterConfig.ts
 * ------------------------------------------------------------
 * 表现参数：播什么剪辑、攻击节奏怎么走。
 *
 * 数值（HP、攻击力、移速、射程）不在这里——那些属于 CombatUnit，
 * 换阵容、调平衡只动数据，不碰动画配置。
 */

import { _decorator, AnimationClip, CCFloat, Component } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('CharacterConfig')
export class CharacterConfig extends Component {
    /** 待机剪辑，建议 Loop。 */
    @property({ type: AnimationClip, tooltip: '待机剪辑，建议 Loop' })
    public idleClip: AnimationClip | null = null;

    /** 行走剪辑，建议 Loop。 */
    @property({ type: AnimationClip, tooltip: '行走剪辑，建议 Loop' })
    public walkClip: AnimationClip | null = null;

    /** 攻击剪辑，建议 Once；留空时按攻击时长精确控制节奏。 */
    @property({ type: AnimationClip, tooltip: '攻击剪辑，建议 Once' })
    public attackClip: AnimationClip | null = null;

    /** 死亡剪辑，建议 Once。 */
    @property({ type: AnimationClip, tooltip: '死亡剪辑，建议 Once' })
    public deathClip: AnimationClip | null = null;

    /**
     * 攻击生效瞬间，单位秒，从攻击动作开始算。
     *
     * 这个时间点会广播 AttackRelease，职业脚本收到后再结算伤害或放箭。
     * 配了 attackPhases 时本字段只作为兜底。
     */
    @property({
        tooltip: '攻击生效瞬间（秒）；配了多段时仅作兜底',
        range: [0, 3, 0.01],
    })
    public attackReleaseTime = 0.35;

    /**
     * 多段攻击的生效时间点，单位秒。
     *
     * 留空 = 单段；填 [0.2, 0.5, 0.8] = 三段连击，
     * 职业脚本收到的 phaseIndex 依次是 0、1、2。
     */
    @property({
        type: [CCFloat],
        tooltip: '多段攻击的生效时间点（秒）；留空则只用 attackReleaseTime',
    })
    public attackPhases: number[] = [];

    /**
     * 攻击动作兜底时长，单位秒。
     *
     * 动画事件没触发时（剪辑没配、Wrap Mode 不对、平台差异）用它在到点后强制收招，
     * 避免单位卡在攻击状态里不动。
     */
    @property({
        tooltip: '攻击兜底时长（秒）；动画事件没触发时用它收招',
        range: [0.1, 5, 0.01],
    })
    public attackDuration = 0.6;
}
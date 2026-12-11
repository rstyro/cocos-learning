/**
 * CombatTypes.ts
 * ------------------------------------------------------------
 * combat-kit 的契约：阵营、索敌策略、事件与载荷。
 *
 * 这一层只管“谁打谁、掉多少血、谁赢了”，完全不知道动画怎么播。
 */

import type { CombatUnit } from './CombatUnit';

/** 阵营。自动战斗固定两队。 */
export enum TeamId {
    /** 左侧队伍。 */
    A = 0,

    /** 右侧队伍。 */
    B = 1,
}

/** 索敌策略。 */
export type TargetStrategy =
    /** 最近的敌人。 */
    | 'nearest'

    /** 血量最低的敌人（补刀优先）。 */
    | 'lowest-hp'

    /** 最远的敌人（后排切入）。 */
    | 'farthest';

/** 战斗事件名。 */
export const CombatEvent = {
    /** 受到伤害。payload: CombatDamagePayload */
    Damaged: 'combat:damaged',

    /** 死亡。payload: CombatDeathPayload */
    Died: 'combat:died',

    /** 一方全灭，战斗结束。payload: CombatBattleEndPayload */
    BattleEnd: 'combat:battle-end',
} as const;

/** 受伤事件数据。 */
export interface CombatDamagePayload {
    readonly target: CombatUnit;
    readonly amount: number;
    readonly remain: number;
    readonly source: CombatUnit | null;
}

/** 死亡事件数据。 */
export interface CombatDeathPayload {
    readonly unit: CombatUnit;
}

/** 战斗结束事件数据。 */
export interface CombatBattleEndPayload {
    /** 胜方；同时全灭时为 null。 */
    readonly winner: TeamId | null;
}

/** 一个单位的战斗数值，由职业预制体或代码表提供。 */
export interface CombatStats {
    /** 最大生命值。 */
    maxHp: number;

    /** 单次攻击伤害。 */
    attack: number;

    /** 两次攻击的最小间隔，单位秒。 */
    attackInterval: number;

    /** 出手距离（像素）；远程职业填大值。 */
    range: number;

    /** 移动速度。 */
    moveSpeed: number;
}
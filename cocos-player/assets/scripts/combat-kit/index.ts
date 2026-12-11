/**
 * combat-kit 导出入口（战斗层）。
 *
 * 只负责：谁打谁、掉多少血、谁赢了。
 * 表现交给 character-kit，决策交给 characters/ 里的职业脚本。
 */

export type {
    CombatBattleEndPayload,
    CombatDamagePayload,
    CombatDeathPayload,
    CombatStats,
    TargetStrategy,
} from './CombatTypes';
export { CombatEvent, TeamId } from './CombatTypes';

export { BattleManager } from './BattleManager';
export { CombatUnit } from './CombatUnit';
export { selectTarget } from './TargetSelector';
/**
 * TargetSelector.ts
 * ------------------------------------------------------------
 * 索敌：从一个单位的角度，在候选列表里挑一个打谁。
 *
 * 单独成文件是为了让“换索敌策略”变成一行参数，而不是改职业脚本。
 * 想加策略（最近的治疗、攻击力最高）在这里加一个分支即可。
 */

import type { CombatUnit } from './CombatUnit';
import type { TargetStrategy } from './CombatTypes';

/**
 * 在候选单位里选一个目标。
 * @param self 发起索敌的单位。
 * @param candidates 候选敌人（应已过滤掉死亡单位）。
 * @param strategy 策略。
 * @returns 选中的目标；没有可用目标返回 null。
 */
export function selectTarget(
    self: CombatUnit,
    candidates: readonly CombatUnit[],
    strategy: TargetStrategy = 'nearest',
): CombatUnit | null {
    const selfPosition = self.node.worldPosition;

    let best: CombatUnit | null = null;
    let bestValue = 0;

    for (const candidate of candidates) {
        if (!candidate.alive || candidate === self) {
            continue;
        }

        const dx = candidate.node.worldPosition.x - selfPosition.x;
        const dy = candidate.node.worldPosition.y - selfPosition.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // 不同策略比较的量不同，但都取“最值”，所以统一用 value 比较。
        let value = distance;

        if (strategy === 'lowest-hp') {
            value = candidate.hp;
        } else if (strategy === 'farthest') {
            value = -distance;
        }

        if (!best || value < bestValue) {
            best = candidate;
            bestValue = value;
        }
    }

    return best;
}
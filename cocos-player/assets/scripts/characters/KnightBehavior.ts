/**
 * KnightBehavior.ts
 * ------------------------------------------------------------
 * 剑士：近战横扫，血厚、出手慢，一次攻击打到身边所有敌人。
 *
 * 这是三个职业里最简单的一份——只有“打谁、打几个”的差异，
 * 走位、索敌、冷却全部复用 CombatBehaviorBase。
 */

import { _decorator } from 'cc';
import { CombatUnit } from '../combat-kit/CombatUnit';
import { CombatBehaviorBase } from './CombatBehaviorBase';

const { ccclass } = _decorator;

/** 横扫判定的额外容差，让贴脸站位的敌人也能被打到。 */
const CLEAVE_TOLERANCE = 24;

@ccclass('KnightBehavior')
export class KnightBehavior extends CombatBehaviorBase {
    protected onSetup(): void {
        // 剑士盯最近的，优先把贴上来的人推开。
        this.strategy = 'nearest';
        this.rangeTolerance = CLEAVE_TOLERANCE;
    }

    /**
     * 横扫：命中射程内所有敌人。
     * @param target 出手时锁定的目标。
     * @param phaseIndex 段序号。
     */
    protected onAttackHit(target: CombatUnit, phaseIndex: number): void {
        const battle = this.unit.battle;
        const enemies = battle ? battle.getEnemies(this.unit) : [target];

        for (const enemy of enemies) {
            // 横扫是范围判定，用直线距离，斜着站过来的也算。
            if (this.distanceTo(enemy.node) <= this.unit.range + CLEAVE_TOLERANCE) {
                enemy.takeDamage(this.unit.attack, this.unit);
            }
        }

        // 多段配置时每段都扫一次，由角色配置决定节奏。
        if (phaseIndex > 0) {
            console.log(`[Knight] 第 ${phaseIndex + 1} 段横扫`);
        }
    }
}
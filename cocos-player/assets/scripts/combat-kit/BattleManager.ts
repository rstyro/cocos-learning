/**
 * BattleManager.ts
 * ------------------------------------------------------------
 * 战场：登记单位、按阵营检索、判定胜负。
 *
 * 它不做决策也不结算伤害，只提供两件战场级的能力：
 * 1. “我的敌人有哪些” —— 供 TargetSelector 使用；
 * 2. “一方全灭” —— 广播 BattleEnd，交给上层（结算界面、关卡流程）。
 */

import { _decorator, Component, EventTarget } from 'cc';
import type { CombatUnit } from './CombatUnit';
import type { CombatBattleEndPayload, TargetStrategy } from './CombatTypes';
import { CombatEvent, TeamId } from './CombatTypes';
import { selectTarget } from './TargetSelector';

const { ccclass } = _decorator;

@ccclass('BattleManager')
export class BattleManager extends Component {
    /** 战场事件通道；BattleEnd 从这里发出。 */
    public readonly events = new EventTarget();

    /** 已登记的单位（含尸体）。 */
    private readonly units: CombatUnit[] = [];

    /** 是否已经判定过胜负，避免重复广播。 */
    private settled = false;

    /** 全部单位。 */
    public get all(): readonly CombatUnit[] {
        return this.units;
    }

    /**
     * 登记一个单位，并把它挂到本战场。
     * @param unit 待登记单位。
     */
    public register(unit: CombatUnit): void {
        if (this.units.indexOf(unit) >= 0) {
            return;
        }

        this.units.push(unit);
        unit.battle = this;

        // 有新单位进场，之前判定的结果作废（例如中途增援）。
        this.settled = false;
    }

    /**
     * 注销一个单位（死亡后如果要从列表里移除，用于复用对象池）。
     * @param unit 待注销单位。
     */
    public unregister(unit: CombatUnit): void {
        const index = this.units.indexOf(unit);

        if (index >= 0) {
            this.units.splice(index, 1);
            unit.battle = null;
        }
    }

    /**
     * 取某阵营的存活单位。
     * @param team 阵营。
     */
    public getAlive(team: TeamId): CombatUnit[] {
        const result: CombatUnit[] = [];

        for (const unit of this.units) {
            if (unit.team === team && unit.alive) {
                result.push(unit);
            }
        }

        return result;
    }

    /**
     * 取某单位的存活敌人。
     * @param unit 发起者。
     */
    public getEnemies(unit: CombatUnit): CombatUnit[] {
        return this.getAlive(unit.team === TeamId.A ? TeamId.B : TeamId.A);
    }

    /**
     * 为某个单位选目标。
     * @param unit 发起者。
     * @param strategy 索敌策略。
     */
    public selectTarget(unit: CombatUnit, strategy: TargetStrategy = 'nearest'): CombatUnit | null {
        return selectTarget(unit, this.getEnemies(unit), strategy);
    }

    /**
     * 单位死亡回报；一方全灭时广播 BattleEnd。
     * @param unit 已死亡的单位。
     */
    public reportDeath(unit: CombatUnit): void {
        if (this.settled) {
            return;
        }

        const aliveA = this.getAlive(TeamId.A).length;
        const aliveB = this.getAlive(TeamId.B).length;

        if (aliveA > 0 && aliveB > 0) {
            return;
        }

        this.settled = true;

        const payload: CombatBattleEndPayload = {
            winner: aliveA === 0 && aliveB === 0 ? null : aliveA > 0 ? TeamId.A : TeamId.B,
        };

        console.log(
            `[BattleManager] 战斗结束，胜方：${payload.winner === null ? '平局' : TeamId[payload.winner]}`,
            unit.node.name,
        );

        this.events.emit(CombatEvent.BattleEnd, payload);
    }

    /** 清空战场记录，用于重开一局。 */
    public reset(): void {
        this.units.length = 0;
        this.settled = false;
    }
}
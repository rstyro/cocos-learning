/**
 * CombatUnit.ts
 * ------------------------------------------------------------
 * 一个可战斗单位：阵营、血量、攻击力、射程，以及死亡。
 *
 * 它是“数值与生死”的唯一来源。表现层（character-kit）不存 HP，
 * 职业脚本（CharacterBehavior 子类）只负责调用 takeDamage / 读 range。
 *
 * 组件添加顺序提示：CombatUnit 可以早于 CharacterController 添加，
 * 所以这里用 getter 延迟获取控制器，而不是在 onLoad 里缓存一次。
 */

import { _decorator, Component, Enum, EventTarget } from 'cc';
import { CharacterController } from '../character-kit/CharacterController';
import type { BattleManager } from './BattleManager';
import type { CombatStats, CombatDamagePayload, TargetStrategy } from './CombatTypes';
import { CombatEvent, TeamId } from './CombatTypes';

const { ccclass, property } = _decorator;

@ccclass('CombatUnit')
export class CombatUnit extends Component {
    /** 所属队伍。 */
    @property({ type: Enum(TeamId), tooltip: '所属队伍' })
    public team: TeamId = TeamId.A;

    /** 最大生命值。 */
    @property({ tooltip: '最大生命值' })
    public maxHp = 100;

    /** 单次攻击伤害。 */
    @property({ tooltip: '单次攻击伤害' })
    public attack = 10;

    /** 两次攻击的最小间隔，单位秒。 */
    @property({ tooltip: '攻击间隔（秒）' })
    public attackInterval = 1.2;

    /** 出手距离（像素）。 */
    @property({ tooltip: '出手距离（像素）' })
    public range = 80;

    /** 移动速度。 */
    @property({ tooltip: '移动速度' })
    public moveSpeed = 160;

    /** 单位事件通道：受伤、死亡。 */
    public readonly events = new EventTarget();

    /** 所属战场，由 BattleManager.register 注入。 */
    public battle: BattleManager | null = null;

    /** 当前血量；负数表示还没初始化。 */
    private hpValue = -1;

    /** 缓存的控制器引用。 */
    private controllerCache: CharacterController | null = null;

    protected onLoad(): void {
        if (this.hpValue < 0) {
            this.hpValue = this.maxHp;
        }
    }

    /** 当前血量。 */
    public get hp(): number {
        return Math.max(0, this.hpValue < 0 ? this.maxHp : this.hpValue);
    }

    /** 是否存活。 */
    public get alive(): boolean {
        return this.hp > 0;
    }

    /** 同节点的表现层控制器；没有则 null。 */
    public get character(): CharacterController | null {
        if (!this.controllerCache) {
            this.controllerCache = this.getComponent(CharacterController);
        }

        return this.controllerCache;
    }

    /**
     * 写入数值并回满血；生成单位时调用。
     * @param stats 战斗数值，未提供的字段保持原值。
     */
    public configure(stats: Partial<CombatStats>): void {
        if (stats.maxHp !== undefined) {
            this.maxHp = stats.maxHp;
        }

        if (stats.attack !== undefined) {
            this.attack = stats.attack;
        }

        if (stats.attackInterval !== undefined) {
            this.attackInterval = stats.attackInterval;
        }

        if (stats.range !== undefined) {
            this.range = stats.range;
        }

        if (stats.moveSpeed !== undefined) {
            this.moveSpeed = stats.moveSpeed;
        }

        this.hpValue = this.maxHp;
    }

    /**
     * 受到伤害；血量归零时通知表现层死亡并广播事件。
     * @param amount 伤害值。
     * @param source 伤害来源，可为空。
     * @returns 实际扣除的血量。
     */
    public takeDamage(amount: number, source: CombatUnit | null = null): number {
        if (!this.alive || amount <= 0) {
            return 0;
        }

        const actual = Math.min(this.hp, amount);

        this.hpValue = this.hp - actual;

        const payload: CombatDamagePayload = {
            target: this,
            amount: actual,
            remain: this.hp,
            source,
        };

        this.character?.notifyDamaged(actual, this.hp);
        this.events.emit(CombatEvent.Damaged, payload);

        if (this.hpValue <= 0) {
            this.hpValue = 0;
            this.die();
        }

        return actual;
    }

    /**
     * 治疗，不超过上限。
     * @param amount 治疗量。
     * @returns 实际恢复量。
     */
    public heal(amount: number): number {
        if (!this.alive || amount <= 0) {
            return 0;
        }

        const actual = Math.min(this.maxHp - this.hp, amount);

        this.hpValue = this.hp + actual;

        return actual;
    }

    /**
     * 按策略找敌人。
     * @param strategy 索敌策略，默认最近。
     * @returns 找到的敌人，没有则 null。
     */
    public findTarget(strategy: TargetStrategy = 'nearest'): CombatUnit | null {
        return this.battle ? this.battle.selectTarget(this, strategy) : null;
    }

    /**
     * 是否敌对。
     * @param other 另一个单位。
     */
    public isEnemy(other: CombatUnit): boolean {
        return other !== this && other.team !== this.team;
    }

    /** 死亡处理：通知表现层、广播事件、报告战场。 */
    private die(): void {
        this.character?.die();

        this.events.emit(CombatEvent.Died, { unit: this });
        this.battle?.reportDeath(this);
    }
}
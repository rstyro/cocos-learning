/**
 * CombatBehaviorBase.ts
 * ------------------------------------------------------------
 * 所有“会打架的职业”的公共套路：
 * 冷却计时 → 索敌 → 追到射程内 → 出手 → 在生效帧结算。
 *
 * 这里只放“每个职业都一样”的部分。差异（打几个、怎么打）留在子类的
 * onAttackHit() 里——那是真正该按职业写代码的地方。
 *
 * 注意：本文件属于项目侧（characters/），不属于 character-kit。
 * kit 不依赖战斗层，依赖方向是 角色脚本 → kit + combat-kit。
 */

import type { CharacterAttackPayload } from '../character-kit/CharacterTypes';
import { CharacterEvent, CharacterStateName } from '../character-kit/CharacterTypes';
import { CharacterBehavior } from '../character-kit/CharacterBehavior';
import { CombatUnit } from '../combat-kit/CombatUnit';
import type { TargetStrategy } from '../combat-kit/CombatTypes';

export abstract class CombatBehaviorBase extends CharacterBehavior {
    /** 同节点的战斗单位。 */
    protected unit: CombatUnit = null!;

    /** 距离下次可出手的剩余时间，单位秒。 */
    protected cooldown = 0;

    /** 当前锁定的目标，用于生效帧结算。 */
    protected target: CombatUnit | null = null;

    /** 索敌策略，子类可改。 */
    protected strategy: TargetStrategy = 'nearest';

    /**
     * 换目标的门槛：新目标要比当前目标近这么多像素才换。
     * 没有它，两个敌人一样近时单位会在中间来回抖。
     */
    protected retargetMargin = 24;

    /**
     * 生效帧的容差：目标稍微走出射程仍算命中。
     * 远程职业把它调大（箭已经离手），近战保持小值（目标跑掉就算空挥）。
     */
    protected rangeTolerance = 24;

    protected onReady(): void {
        this.unit = this.getComponent(CombatUnit)!;
        this.cooldown = 0;

        this.controller.events.on(CharacterEvent.AttackRelease, this.handleRelease, this);

        this.onSetup();
    }

    protected onDestroy(): void {
        if (!this.controller) {
            return;
        }

        this.controller.events.off(CharacterEvent.AttackRelease, this.handleRelease, this);
    }

    /** 子类初始化（拿组件、设策略）。 */
    protected onSetup(): void {
        // 子类按需重写。
    }

    /**
     * 生效帧真正造成影响：近战扣血、远程放箭、范围横扫。
     * @param target 出手时锁定的目标。
     * @param phaseIndex 段序号，单段为 0。
     */
    protected abstract onAttackHit(target: CombatUnit, phaseIndex: number): void;

    protected onThink(dt: number): void {
        // 攻击动作进行中不做别的决策，等它自己收招。
        if (this.controller.currentState === CharacterStateName.Attack) {
            return;
        }

        if (this.cooldown > 0) {
            this.cooldown = Math.max(0, this.cooldown - dt);
        }

        const target = this.pickTarget();

        this.target = target;

        if (!target) {
            // 场上没敌人了：站着等结算。
            this.controller.changeState(CharacterStateName.Idle);
            return;
        }

        const goal = target.node.worldPosition;
        const distance = this.distanceTo(target.node);

        this.controller.face(goal.x - this.node.worldPosition.x);

        // 走位交给子类：默认是“远了就追，到位就停”，弓箭手会在这里插风筝逻辑。
        this.updatePosition(target, distance, dt);

        if (distance > this.unit.range) {
            return;
        }

        if (this.cooldown <= 0 && this.controller.playAttack()) {
            this.cooldown = this.unit.attackInterval;
        }
    }

    /**
     * 走位决策：默认把距离压进射程，到位就停。
     *
     * 子类重写它可以改变“怎么接近目标”，攻击判定仍然由基类统一处理，
     * 所以弓箭手的后撤不需要动任何伤害逻辑。
     * @param target 当前目标。
     * @param distance 与目标的直线距离。
     * @param dt 帧间隔，单位秒。
     */
    protected updatePosition(target: CombatUnit, distance: number, dt: number): void {
        if (distance > this.unit.range) {
            const goal = target.node.worldPosition;

            this.controller.moveTowardPoint(goal.x, goal.y, dt, this.unit.moveSpeed);
            this.controller.changeState(CharacterStateName.Walk);
            return;
        }

        // 到位就停，别在射程边缘来回抖。
        this.controller.motor.stopHorizontal();
        this.controller.changeState(CharacterStateName.Idle);
    }

    /**
     * 选目标：优先维持当前目标，除非有别人明显更近。
     * @returns 本帧要追打的目标。
     */
    private pickTarget(): CombatUnit | null {
        const nearest = this.unit.findTarget(this.strategy);
        const current = this.target;

        if (!current || !current.alive || !nearest || current === nearest) {
            return nearest;
        }

        // 当前目标还在射程附近就继续打，避免两个等距敌人之间来回切换。
        const keep = this.distanceTo(current.node) <= this.distanceTo(nearest.node) + this.retargetMargin;

        return keep ? current : nearest;
    }

    /**
     * 攻击生效帧回调：目标已经跑掉就判定空挥，避免隔空掉血。
     * @param payload 攻击事件数据。
     */
    private handleRelease(payload: CharacterAttackPayload): void {
        const target = this.target;

        if (!target || !target.alive) {
            return;
        }

        if (this.distanceTo(target.node) > this.unit.range + this.rangeTolerance) {
            return;
        }

        this.onAttackHit(target, payload.phaseIndex);
    }
}
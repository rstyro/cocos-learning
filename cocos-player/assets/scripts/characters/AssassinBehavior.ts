/**
 * AssassinBehavior.ts
 * ------------------------------------------------------------
 * 刺客：全场最快，靠走位贴身，开打后才有资格谈爆发。
 *
 * 定位变化（v3）：早期版本让它“专挑残血 + 直接瞬移到后排”，结果一开场就
 * 越过前排把对面的弓箭手秒掉，战斗节奏完全不成型。现在改为：
 * 1. 索敌和所有人一样打最近的，不再跨排补刀；
 * 2. 默认关闭瞬移（dashRange = 0），必须自己走过去；
 * 3. 背刺倍率只在“刚突进完的第一刀”生效，没有突进就没有加成。
 *
 * 想保留原来那套刺客手感，把 dashRange 填 120~200 即可，它依然要先接近。
 */

import { _decorator, Vec3 } from 'cc';
import { CharacterStateName } from '../character-kit/CharacterTypes';
import { CombatUnit } from '../combat-kit/CombatUnit';
import { CombatBehaviorBase } from './CombatBehaviorBase';

const { ccclass, property } = _decorator;

@ccclass('AssassinBehavior')
export class AssassinBehavior extends CombatBehaviorBase {
    /** 可以发起突进的最大距离；0 = 关闭瞬移，只靠走位接近。 */
    @property({ tooltip: '可以发起突进的最大距离；0 = 关闭瞬移' })
    public dashRange = 0;

    /** 突进冷却，单位秒。 */
    @property({ tooltip: '突进冷却（秒）；dashRange 为 0 时无效' })
    public dashCooldown = 4;

    /** 突进后第一刀的伤害倍率（背刺）。 */
    @property({ tooltip: '突进后第一刀的伤害倍率（背刺）' })
    public backstabMultiplier = 1.6;

    /** 突进剩余冷却。 */
    private dashTimer = 0;

    /** 是否刚突进完、下一刀带背刺加成。 */
    private backstabReady = false;

    protected onSetup(): void {
        // 和所有人一样打最近的：跨排补刀会让开场变成“秒对面后排”，节奏直接崩。
        this.strategy = 'nearest';
    }

    protected onThink(dt: number): void {
        if (this.dashTimer > 0) {
            this.dashTimer = Math.max(0, this.dashTimer - dt);
        }

        this.tryDash();
        super.onThink(dt);
    }

    /**
     * 突进：只有在 dashRange 打开、且目标在射程外但仍够得着时才闪。
     * 默认 dashRange = 0，等于完全没有瞬移，刺客必须自己走过去。
     */
    private tryDash(): void {
        if (this.dashRange <= 0 || this.dashTimer > 0) {
            return;
        }

        if (this.controller.currentState === CharacterStateName.Attack) {
            return;
        }

        const target = this.unit.findTarget(this.strategy);

        if (!target) {
            return;
        }

        const distance = this.distanceTo(target.node);

        if (distance <= this.unit.range || distance > this.dashRange) {
            return;
        }

        const goal = target.node.worldPosition;
        const self = this.node.worldPosition;

        // 落在目标前方一点，别和它重叠在一起看不出谁是谁。
        const dx = self.x - goal.x;
        const dy = self.y - goal.y;
        const length = Math.hypot(dx, dy) || 1;
        const stop = this.unit.range * 0.7;
        const landX = goal.x + (dx / length) * stop;
        const landY = goal.y + (dy / length) * stop;
        const parent = this.node.parent;

        if (parent) {
            const local = parent.inverseTransformPoint(new Vec3(), new Vec3(landX, landY, 0));

            this.node.setPosition(local.x, local.y, this.node.position.z);
        } else {
            this.node.setWorldPosition(landX, landY, 0);
        }

        this.dashTimer = this.dashCooldown;
        this.backstabReady = true;
    }

    /**
     * 单体伤害；只有刚突进完的第一刀带背刺加成。
     *
     * 早期版本按“每段第一刀”算，等于每次普攻都 1.6 倍，
     * 刺客的常态输出被抬高了 60%，弓箭手三刀就没了。现在倍率跟着突进走。
     * @param target 目标。
     * @param phaseIndex 段序号。
     */
    protected onAttackHit(target: CombatUnit, phaseIndex: number): void {
        const backstab = this.backstabReady && phaseIndex === 0;

        if (backstab) {
            this.backstabReady = false;
        }

        const damage = backstab ? this.unit.attack * this.backstabMultiplier : this.unit.attack;

        target.takeDamage(damage, this.unit);
    }
}
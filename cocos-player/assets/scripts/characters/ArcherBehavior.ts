/**
 * ArcherBehavior.ts
 * ------------------------------------------------------------
 * 弓箭手：远程，箭矢自己飞过去结算，挨近了会主动后撤（风筝）。
 *
 * 三件事决定了它是远程而不是近战：
 * 1. 出手那一刻不扣血，而是丢出一个 ArrowProjectile，命中时才结算；
 * 2. 射程容差放大——箭离手之后目标再跑，也算这一箭还在路上；
 * 3. 冷却期间敌人贴上来就往后走，把“贴脸”这件事尽量拖后。
 *
 * 后撤只改走位（重写 updatePosition），伤害、索敌、冷却全部还走基类，
 * 所以风筝不会影响任何结算逻辑。
 */

import { _decorator, Prefab } from 'cc';
import { CharacterStateName } from '../character-kit/CharacterTypes';
import { CombatUnit } from '../combat-kit/CombatUnit';
import { ArrowProjectile } from './ArrowProjectile';
import { CombatBehaviorBase } from './CombatBehaviorBase';

const { ccclass, property } = _decorator;

/** 判定“走不动了”的位移阈值（像素），用来发现被战场边界顶住。 */
const STUCK_EPSILON = 0.5;

/** keepDistance 留 0 时，自动取射程的这个比例作为保持距离。 */
const AUTO_KEEP_RATIO = 0.85;

/** 保持距离最多取射程的这个比例，保证它一定落在射程内。 */
const KEEP_LIMIT_RATIO = 0.95;

@ccclass('ArcherBehavior')
export class ArcherBehavior extends CombatBehaviorBase {
    /** 箭矢预制体；留空则用代码画的占位箭，方便先跑通逻辑。 */
    @property({ type: Prefab, tooltip: '箭矢预制体；留空用占位箭' })
    public arrowPrefab: Prefab | null = null;

    /**
     * 想保持的距离（像素）。
     *
     * 填 0 = 自动取射程的 85%，射程改了不用跟着改这里——这是默认值，
     * 因为射程从 100 调到 300 时，写死的 90 会让它站在原地不动。
     * 手填时会被夹进射程的 95% 以内，避免“刚退到保持距离就已经在射程外”的抖动。
     */
    @property({ tooltip: '保持距离（像素）；0 = 自动取射程的 85%，敌人更近且正在冷却就后撤' })
    public keepDistance = 0;

    /** 后撤速度倍率：1 = 正常移速，大于 1 更容易拖住突进。 */
    @property({ tooltip: '后撤速度倍率，1 = 正常移速' })
    public retreatSpeedScale = 1.3;

    /** 实际生效的保持距离：手填优先生效，但一定落在射程内。 */
    private get holdDistance(): number {
        const limit = this.unit.range * KEEP_LIMIT_RATIO;

        if (this.keepDistance > 0) {
            return Math.min(this.keepDistance, limit);
        }

        return this.unit.range * AUTO_KEEP_RATIO;
    }

    protected onSetup(): void {
        this.strategy = 'nearest';

        // 箭已经离手，目标走出射程也应该被打到，否则远程会显得很无力。
        this.rangeTolerance = 9999;
    }

    /**
     * 放箭：伤害在箭命中时结算，不在这里扣血。
     * @param target 出手时锁定的目标。
     * @param phaseIndex 段序号，可用于一次射多支。
     */
    protected onAttackHit(target: CombatUnit, phaseIndex: number): void {
        ArrowProjectile.spawn(
            this.node.parent,
            this.node.worldPosition,
            target,
            this.unit.attack,
            this.unit,
            this.arrowPrefab,
        );
    }

    /**
     * 风筝走位。
     *
     * 三段判断，顺序不能换：
     * 1. 够不着 → 压上去（和基类一样）；
     * 2. 冷却好了 → 站定输出，这时候后撤只会把自己退出射程；
     * 3. 正在冷却且敌人贴得比保持距离还近 → 往后撤。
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

        if (this.cooldown <= 0 || distance >= this.holdDistance) {
            this.controller.motor.stopHorizontal();
            this.controller.changeState(CharacterStateName.Idle);
            return;
        }

        this.retreat(target, dt);
    }

    /**
     * 朝“远离目标”的方向挪一帧。
     *
     * 用“前方 60 像素的撤退点”而不是直接反向移动，是为了复用 moveTowardPoint 的
     * 归一化与边界夹取；被战场边缘顶住时会停下，不会原地踏步播走路动画。
     * @param target 当前目标。
     * @param dt 帧间隔，单位秒。
     */
    private retreat(target: CombatUnit, dt: number): void {
        const self = this.node.worldPosition;
        const goal = target.node.worldPosition;

        let awayX = self.x - goal.x;
        let awayY = self.y - goal.y;
        const length = Math.hypot(awayX, awayY) || 1;

        awayX /= length;
        awayY /= length;

        const beforeX = self.x;
        const beforeY = self.y;

        this.controller.moveTowardPoint(
            beforeX + awayX * 60,
            beforeY + awayY * 60,
            dt,
            this.unit.moveSpeed * this.retreatSpeedScale,
        );

        const moved = Math.hypot(this.node.worldPosition.x - beforeX, this.node.worldPosition.y - beforeY);

        if (moved < STUCK_EPSILON) {
            // 贴到战场边界了：站着等下一箭，别原地抖。
            this.controller.motor.stopHorizontal();
            this.controller.changeState(CharacterStateName.Idle);
            return;
        }

        this.controller.changeState(CharacterStateName.Walk);

        // moveTowardPoint 会把朝向改成撤退方向，看起来像转身逃跑；再转回来盯着敌人。
        this.controller.face(goal.x - this.node.worldPosition.x);
    }
}

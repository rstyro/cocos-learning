/**
 * ArrowProjectile.ts
 * ------------------------------------------------------------
 * 箭矢：自己飞向目标、到达才结算伤害。
 *
 * 之所以不直接扣血，是因为“箭还在飞”这件事本身就是玩法：
 * 目标可能在飞行途中死亡、被治疗、换位；伤害应该在命中那一刻结算。
 * 这也是远程职业与近战职业最本质的差别。
 */

import {
    _decorator,
    Color,
    Component,
    Graphics,
    instantiate,
    Node,
    Prefab,
    UITransform,
    Vec3,
} from 'cc';
import { CombatUnit } from '../combat-kit/CombatUnit';

const { ccclass, property } = _decorator;

@ccclass('ArrowProjectile')
export class ArrowProjectile extends Component {
    /** 飞行速度（像素/秒）。 */
    @property({ tooltip: '飞行速度（像素/秒）' })
    public speed = 780;

    /** 超过这个时间还没命中就自毁，避免残留节点。 */
    @property({ tooltip: '飞行超时（秒），超时自毁' })
    public lifetime = 2;

    /** 目标单位。 */
    private target: CombatUnit | null = null;

    /** 伤害值。 */
    private damage = 0;

    /** 伤害来源。 */
    private source: CombatUnit | null = null;

    /** 已飞行时间。 */
    private elapsed = 0;

    /**
     * 生成一支箭。
     * @param parent 挂载父节点（通常是战场节点）。
     * @param from 起点世界坐标。
     * @param target 目标单位。
     * @param damage 伤害。
     * @param source 伤害来源。
     * @param prefab 可选箭矢预制体；留空则用代码画的占位箭。
     */
    public static spawn(
        parent: Node | null,
        from: Vec3,
        target: CombatUnit,
        damage: number,
        source: CombatUnit | null,
        prefab: Prefab | null = null,
    ): ArrowProjectile | null {
        const node = ArrowProjectile.createNode(prefab);

        if (!node) {
            return null;
        }

        if (parent) {
            node.parent = parent;
            node.layer = parent.layer;
        }

        node.setWorldPosition(from.x, from.y, 0);

        const projectile = node.getComponent(ArrowProjectile) || node.addComponent(ArrowProjectile);

        projectile.launch(target, damage, source);

        return projectile;
    }

    /**
     * 初始化飞行参数。
     * @param target 目标单位。
     * @param damage 伤害。
     * @param source 伤害来源。
     */
    public launch(target: CombatUnit, damage: number, source: CombatUnit | null): void {
        this.target = target;
        this.damage = damage;
        this.source = source;
        this.elapsed = 0;
    }

    protected update(dt: number): void {
        this.elapsed += dt;

        const target = this.target;

        // 目标死了、被回收了，箭就消失（不做穿透）。
        if (!target || !target.alive) {
            this.destroySelf();
            return;
        }

        if (this.elapsed > this.lifetime) {
            this.destroySelf();
            return;
        }

        const goal = target.node.worldPosition;
        const current = this.node.worldPosition;
        const dx = goal.x - current.x;
        const dy = goal.y - current.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const step = this.speed * dt;

        if (distance <= step) {
            target.takeDamage(this.damage, this.source);
            this.destroySelf();
            return;
        }

        this.node.setWorldPosition(current.x + (dx / distance) * step, current.y + (dy / distance) * step, 0);
        this.node.angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    }

    /** 销毁自身节点。 */
    private destroySelf(): void {
        if (this.node && this.node.isValid) {
            this.node.destroy();
        }
    }

    /**
     * 建节点：优先用预制体，没有就用代码画的占位箭。
     * @param prefab 箭矢预制体。
     */
    private static createNode(prefab: Prefab | null): Node | null {
        if (prefab) {
            return instantiate(prefab);
        }

        const node = new Node('Arrow');

        node.addComponent(UITransform).setContentSize(24, 8);

        const graphics = node.addComponent(Graphics);

        graphics.fillColor = new Color(255, 225, 140, 255);
        graphics.rect(-12, -2, 24, 4);
        graphics.fill();

        return node;
    }
}
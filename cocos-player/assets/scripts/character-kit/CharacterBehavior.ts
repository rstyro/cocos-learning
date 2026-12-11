/**
 * CharacterBehavior.ts
 * ------------------------------------------------------------
 * 每个职业的脚本父类——这是“职业逻辑”唯一该待的地方。
 *
 * 分工：
 * - character-kit 提供动作能力（走、放动画、切状态），不提供任何决策；
 * - 本类由 CharacterController 每帧调用 think(dt)，子类在这里索敌、走位、出手；
 * - combat-kit 负责 HP、阵营、伤害结算，本类通过 CombatUnit 与它打交道。
 *
 * 一个职业一份子类，写在项目侧（assets/scripts/characters/），
 * character-kit 里不认识任何具体职业。
 */

import { _decorator, Component, Node } from 'cc';
import type { CharacterController } from './CharacterController';

const { ccclass } = _decorator;

@ccclass('CharacterBehavior')
export abstract class CharacterBehavior extends Component {
    /** 绑定时注入的表现层控制器；子类直接用，不要自己 getComponent。 */
    protected controller: CharacterController = null!;

    /**
     * 由控制器在 onLoad 末尾调用：先注册私有状态，再进入就绪回调。
     * @param controller 同节点上的控制器。
     */
    public bind(controller: CharacterController): void {
        this.controller = controller;
        this.registerStates();
        this.onReady();
    }

    /**
     * 每帧决策入口，由控制器驱动。
     * @param dt 帧间隔，单位秒。
     */
    public think(dt: number): void {
        this.onThink(dt);
    }

    /**
     * 受伤通知，由战斗层经控制器转发。
     * @param amount 本次伤害值。
     * @param remain 剩余生命值。
     */
    public notifyDamaged(amount: number, remain: number): void {
        this.onDamaged(amount, remain);
    }

    /** 死亡通知。控制器已经把状态切到 dead。 */
    public notifyDeath(): void {
        this.onDeath();
    }

    /** 注册职业私有状态；默认什么都不注册。 */
    protected registerStates(): void {
        // 子类按需重写。
    }

    /** 状态注册完毕、可以拿组件引用了。 */
    protected onReady(): void {
        // 子类按需重写。
    }

    /**
     * 每帧决策。
     * @param dt 帧间隔，单位秒。
     */
    protected abstract onThink(dt: number): void;

    /**
     * 受伤回调。
     * @param amount 本次伤害。
     * @param remain 剩余生命值。
     */
    protected onDamaged(_amount: number, _remain: number): void {
        // 子类按需重写，例如播受击音效、进入硬直。
    }

    /** 死亡回调，用于播放特效或掉落。 */
    protected onDeath(): void {
        // 子类按需重写。
    }

    /**
     * 两个节点之间的水平距离绝对值。
     * @param target 目标节点。
     */
    protected distanceX(target: Node): number {
        return Math.abs(target.worldPosition.x - this.node.worldPosition.x);
    }

    /**
     * 两个节点之间的直线距离。
     * @param target 目标节点。
     */
    protected distanceTo(target: Node): number {
        const dx = target.worldPosition.x - this.node.worldPosition.x;
        const dy = target.worldPosition.y - this.node.worldPosition.y;

        return Math.sqrt(dx * dx + dy * dy);
    }
}
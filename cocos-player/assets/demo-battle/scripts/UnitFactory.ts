/**
 * UnitFactory.ts
 * ------------------------------------------------------------
 * 把「一个职业模板」变成「场上一个能打的单位」。
 *
 * 两条路径：
 * 1. 有预制体 → instantiate，然后只检查组件是否齐（缺了告警，不硬补）；
 * 2. 没预制体 → 按固定顺序挂齐组件，用代码画占位方块。
 *
 * 为什么组件顺序写死在这里：CharacterController 的 onLoad 要绑定职业脚本，
 * 所以 Behavior 必须在它之前加。这件事只该有一个地方知道。
 *
 * 预制体里组件的顺序也该照这个来，否则控制器启动时绑不到行为。
 *
 * 
 */

import { Color, instantiate, Node, UITransform } from 'cc';
import { CharacterAnimationController } from '../../scripts/character-kit/CharacterAnimationController';
import { CharacterBehavior } from '../../scripts/character-kit/CharacterBehavior';
import { CharacterConfig } from '../../scripts/character-kit/CharacterConfig';
import { CharacterController } from '../../scripts/character-kit/CharacterController';
import { CharacterMotor } from '../../scripts/character-kit/CharacterMotor';
import { ArcherBehavior } from '../../scripts/characters/ArcherBehavior';
import { AssassinBehavior } from '../../scripts/characters/AssassinBehavior';
import { KnightBehavior } from '../../scripts/characters/KnightBehavior';
import type { BattleManager } from '../../scripts/combat-kit/BattleManager';
import { CombatUnit } from '../../scripts/combat-kit/CombatUnit';
import { TeamId } from '../../scripts/combat-kit/CombatTypes';
import { HitFeedback } from './HitFeedback';
import { SpriteAnimator } from './SpriteAnimator';
import type { UnitEntry, UnitKind } from './UnitEntry';
import { UnitView } from './UnitView';

export class UnitFactory {
    /** 战场根节点，单位都挂在它下面。 */
    private readonly parent: Node;

    /** 战场管理器，生成后立即登记。 */
    private readonly manager: BattleManager;

    /** A 队占位色。 */
    private readonly colorA: Color;

    /** B 队占位色。 */
    private readonly colorB: Color;

    /** 单位离战场边缘的留白。 */
    private readonly screenPadding = 12;

    /**
     * @param parent 战场根节点。
     * @param manager 战场管理器。
     * @param colorA A 队占位色。
     * @param colorB B 队占位色。
     */
    constructor(parent: Node, manager: BattleManager, colorA: Color, colorB: Color) {
        this.parent = parent;
        this.manager = manager;
        this.colorA = colorA;
        this.colorB = colorB;
    }

    /**
     * 生成一个单位。
     * @param entry 职业模板。
     * @param team 所属队伍。
     * @param x 横坐标。
     * @param y 纵坐标。
     * @returns 生成好的战斗单位；失败返回 null。
     */
    public create(entry: UnitEntry, team: TeamId, x: number, y: number): CombatUnit | null {
        const node = this.createNode(entry);

        if (!node) {
            return null;
        }

        node.parent = this.parent;
        node.name = `${team === TeamId.A ? 'A' : 'B'}-${entry.displayName || entry.key}`;

        // 运行时建的节点默认在 DEFAULT 层，跟 Canvas 的 UI_2D 层不一致，
        // 某些相机配置下会渲染不出来；直接继承父节点的层最稳。
        node.layer = this.parent.layer;
        node.setPosition(x, y, 0);

        this.ensureTransform(node, entry);

        const unit = node.getComponent(CombatUnit) || node.addComponent(CombatUnit);

        unit.team = team;
        unit.configure(entry.toStats());

        this.ensureKit(node, entry);

        const hasArt = !!(entry.art && entry.art.idle);
        const teamColor = team === TeamId.A ? this.colorA : this.colorB;

        // 血条始终要：有美术时只画血条，没美术时连身体方块一起画。
        const view = node.getComponent(UnitView) || node.addComponent(UnitView);

        view.setup(
            unit,
            teamColor,
            entry.width,
            entry.height,
            entry.placeholderArt && !hasArt && !entry.prefab,
        );

        if (hasArt) {
            const controller = node.getComponent(CharacterController);

            if (controller) {
                const animator = node.getComponent(SpriteAnimator) || node.addComponent(SpriteAnimator);

                animator.setup(controller, entry, node.getComponent(CharacterMotor), this.tintOf(teamColor));
            }
        }

        const feedback = node.getComponent(HitFeedback) || node.addComponent(HitFeedback);

        feedback.setup(unit, node.getComponent(CharacterMotor));

        this.manager.register(unit);

        return unit;
    }

    /**
     * 建节点：有预制体就实例化，没有就空节点。
     * @param entry 职业模板。
     */
    private createNode(entry: UnitEntry): Node | null {
        if (entry.prefab) {
            return instantiate(entry.prefab);
        }

        return new Node('Unit');
    }

    /**
     * 保证有 UITransform 且尺寸可用（移动边界要靠它算半身位）。
     * @param node 单位节点。
     * @param entry 职业模板。
     */
    private ensureTransform(node: Node, entry: UnitEntry): void {
        const existing = node.getComponent(UITransform);

        // 代码新建的节点，UITransform 默认 100×100 只是占位值，必须按模板覆盖；
        // 只有预制体里真的手摆过尺寸（>1）才保留。
        if (existing && existing.contentSize.width > 1 && existing.contentSize.height > 1) {
            return;
        }

        const transform = existing || node.addComponent(UITransform);

        transform.setContentSize(entry.width, entry.height);
    }

    /**
     * 补齐表现层组件。
     *
     * 已经有 CharacterController 的（即预制体自带）只做检查：
     * 在已绑定之后再加 Behavior 会漏掉绑定，还会重复订阅攻击事件。
     * @param node 单位节点。
     * @param entry 职业模板。
     */
    private ensureKit(node: Node, entry: UnitEntry): void {
        if (node.getComponent(CharacterController)) {
            const missing: string[] = [];

            if (!node.getComponent(CharacterConfig)) {
                missing.push('CharacterConfig');
            }

            if (!node.getComponent(CharacterMotor)) {
                missing.push('CharacterMotor');
            }

            if (!node.getComponent(CharacterAnimationController)) {
                missing.push('CharacterAnimationController');
            }

            if (!node.getComponent(CharacterBehavior)) {
                missing.push('职业脚本');
            }

            if (missing.length > 0) {
                console.warn(
                    `[UnitFactory] 预制体 ${entry.key} 已有 CharacterController，` +
                        `但缺少：${missing.join('、')}。请补齐后重新运行。`,
                );
            }

            return;
        }

        node.addComponent(CharacterConfig);

        const motor = node.addComponent(CharacterMotor);

        motor.screenPadding = this.screenPadding;
        motor.refreshBounds();

        node.addComponent(CharacterAnimationController);

        const behavior = this.addBehavior(node, entry.kind);
        const controller = node.addComponent(CharacterController);

        // 显式把职业脚本塞进去：getComponent(抽象基类) 在运行时挂载时不一定稳，
        // 一旦拿不到 behavior，控制器就不会驱动任何决策（单位会一直站着）。
        controller.behavior = behavior;
        controller.bindBehavior();
    }

    /**
     * 按职业挂脚本；写错时回退剑士并告警。
     * @param node 单位节点。
     * @param kind 职业种类。
     * @returns 挂上的职业脚本组件。
     */
    private addBehavior(node: Node, kind: UnitKind): CharacterBehavior {
        if (kind === 'archer') {
            return node.addComponent(ArcherBehavior);
        }

        if (kind === 'assassin') {
            return node.addComponent(AssassinBehavior);
        }

        if (kind !== 'knight') {
            console.warn(`[UnitFactory] 未知职业 kind = ${kind}，回退成剑士。`);
        }

        return node.addComponent(KnightBehavior);
    }

    /**
     * 由队伍色派生一个很淡的染色。
     *
     * 两队用的是同一套序列帧，光靠血条分不出人；给 Sprite 乘一个 25% 的队伍色，
     * 蓝白 vs 红白一眼能分开，又不至于把原画糊成色块。
     * @param color 队伍色。
     * @returns 与白色混合后的染色。
     */
    private tintOf(color: Color): Color {
        const mix = 0.25;
        const rest = 1 - mix;

        return new Color(
            Math.round(255 * rest + color.r * mix),
            Math.round(255 * rest + color.g * mix),
            Math.round(255 * rest + color.b * mix),
            255,
        );
    }
}
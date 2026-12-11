/**
 * HitFeedback.ts
 * ------------------------------------------------------------
 * 打击反馈：被打的人被推开一点，并在头上冒一个伤害数字。
 *
 * 挂载方式：和 CombatUnit 同一个节点，setup() 时把单位和移动组件传进来。
 * 它不参与结算，只订阅 Damaged 事件做表现——所以关掉它，战斗结果完全不变。
 */

import { _decorator, Color, Component } from 'cc';
import { CharacterMotor } from '../../scripts/character-kit/CharacterMotor';
import type { CombatDamagePayload } from '../../scripts/combat-kit/CombatTypes';
import { CombatEvent } from '../../scripts/combat-kit/CombatTypes';
import { CombatUnit } from '../../scripts/combat-kit/CombatUnit';
import { DamagePop } from './DamagePop';

const { ccclass, property } = _decorator;

@ccclass('HitFeedback')
export class HitFeedback extends Component {
    /** 每次受击被推开的距离（像素）。 */
    @property({ tooltip: '每次受击被推开的距离（像素）' })
    public knockbackDistance = 12;

    /** 是否显示伤害数字。 */
    @property({ tooltip: '是否显示伤害数字' })
    public showDamageNumber = true;

    /** 伤害数字颜色。 */
    private readonly popColor = new Color(255, 240, 200, 255);

    /** 绑定的战斗单位。 */
    private unit: CombatUnit | null = null;

    /** 同节点的移动组件，用来施加击退。 */
    private motor: CharacterMotor | null = null;

    /**
     * 绑定单位并开始监听。
     * @param unit 战斗单位。
     * @param motor 移动组件。
     */
    public setup(unit: CombatUnit, motor: CharacterMotor | null): void {
        this.unit = unit;
        this.motor = motor;

        unit.events.on(CombatEvent.Damaged, this.handleDamaged, this);
    }

    protected onDestroy(): void {
        if (this.unit) {
            this.unit.events.off(CombatEvent.Damaged, this.handleDamaged, this);
        }
    }

    /**
     * 受击：沿“来源 → 自己”的方向推开，并冒伤害数字。
     * @param payload 伤害数据。
     */
    private handleDamaged(payload: CombatDamagePayload): void {
        const target = payload.target;
        const source = payload.source;

        if (this.motor && source) {
            // 从来源指向自己的方向 = 被推开的方向。
            const away = target.node.worldPosition.x - source.node.worldPosition.x;

            this.motor.applyRecoil(away, this.knockbackDistance);
        }

        if (this.showDamageNumber) {
            // 挂在战场节点上，飘字才不会跟着单位一起走。
            DamagePop.spawn(this.node.parent, target.node.worldPosition, payload.amount, this.popColor);
        }
    }
}
/**
 * UnitView.ts
 * ------------------------------------------------------------
 * 占位美术：用 Graphics 画一个方块 + 血条，让逻辑能被肉眼验证。
 *
 * 有正式美术之后整个文件可以直接删掉，换成 Sprite + 序列帧，
 * 逻辑层（character-kit / combat-kit / characters）一行都不用改。
 *
 * 这里只管“长什么样”：闪白、伤害数字、击退分别在下面的 flash() 与
 * HitFeedback / DamagePop 里，各管一件事。
 */

import { _decorator, Color, Component, Graphics, Node, UITransform } from 'cc';
import { CombatUnit } from '../../scripts/combat-kit/CombatUnit';
import { CombatEvent } from '../../scripts/combat-kit/CombatTypes';

const { ccclass } = _decorator;

/** 血条高度。 */
const BAR_HEIGHT = 6;

/** 血条描边宽度。 */
const BAR_BORDER = 1;

/** 血条与身体之间的间隙。 */
const BAR_GAP = 8;

/** 脚下阵营环的纵向半径。 */
const RING_RADIUS_Y = 7;

/** 脚下阵营环与脚底的间隙。 */
const RING_GAP = 3;

/** 血量低于这个比例时，血条转成红色告警。 */
const LOW_HP_RATIO = 0.3;

/** 闪白持续时长，单位秒。 */
const FLASH_DURATION = 0.08;

@ccclass('UnitView')
export class UnitView extends Component {
    /** 绑定的战斗单位。 */
    private unit: CombatUnit | null = null;

    /** 绘制组件。 */
    private graphics: Graphics | null = null;

    /** 身体颜色（按队伍区分）。 */
    private bodyColor = new Color(200, 200, 200, 255);

    /** 身体尺寸。 */
    private width = 44;

    private height = 62;

    /** 是否正在闪白。 */
    private flashing = false;

    /** 是否画身体方块；用序列帧美术时只画血条。 */
    private drawBody = true;

    /**
     * 绑定单位并绘制。
     * @param unit 战斗单位。
     * @param bodyColor 身体颜色。
     * @param width 身体宽。
     * @param height 身体高。
     * @param drawBody 是否画身体方块；有序列帧美术时传 false，只留血条。
     */
    public setup(
        unit: CombatUnit,
        bodyColor: Color,
        width: number,
        height: number,
        drawBody = true,
    ): void {
        this.unit = unit;
        this.bodyColor = bodyColor;
        this.width = width;
        this.height = height;
        this.drawBody = drawBody;

        // Graphics 挂子节点：父节点自己的渲染排在子节点之前，
        // 直接挂在单位节点上的话，血条会被后加的美术盖住。
        const bar = new Node('Bar');

        bar.parent = this.node;
        bar.layer = this.node.layer;
        bar.addComponent(UITransform);

        this.graphics = bar.addComponent(Graphics);

        this.redraw();

        unit.events.on(CombatEvent.Damaged, this.handleDamaged, this);
        unit.events.on(CombatEvent.Died, this.handleDied, this);
    }

    protected onDestroy(): void {
        if (!this.unit) {
            return;
        }

        this.unit.events.off(CombatEvent.Damaged, this.handleDamaged, this);
        this.unit.events.off(CombatEvent.Died, this.handleDied, this);
    }

    /** 闪白一帧，让“打中了”这件事有反馈。 */
    public flash(): void {
        if (this.flashing || !this.unit || !this.unit.alive) {
            return;
        }

        this.flashing = true;
        this.redraw(true);

        this.scheduleOnce(() => {
            this.flashing = false;
            this.redraw();
        }, FLASH_DURATION);
    }

    /** 受伤：闪白 + 重画血条。 */
    private handleDamaged(): void {
        this.flash();
    }

    /** 死亡：重画一次，变成灰色不显示血条。 */
    private handleDied(): void {
        this.redraw();
    }

    /**
     * 重绘身体与血条。
     * @param white 是否画成闪白状态。
     */
    private redraw(white = false): void {
        const graphics = this.graphics;
        const unit = this.unit;

        if (!graphics || !unit) {
            return;
        }

        const halfWidth = this.width / 2;
        const halfHeight = this.height / 2;

        graphics.clear();

        // 身体：闪白 > 存活队伍色 > 死亡灰。有序列帧美术时不画方块。
        if (this.drawBody) {
            if (white) {
                graphics.fillColor = new Color(255, 255, 255, 255);
            } else if (unit.alive) {
                graphics.fillColor = this.bodyColor;
            } else {
                graphics.fillColor = new Color(70, 70, 78, 255);
            }

            graphics.rect(-halfWidth, -halfHeight, this.width, this.height);
            graphics.fill();
        }

        // 脚下阵营环：两队美术完全一样时，这是第一时间能分出敌我的东西，
        // 所以不管有没有序列帧都画，死亡后也保留（尸体的归属同样要看得出）。
        this.drawTeamRing(graphics, halfWidth, halfHeight);

        if (!unit.alive) {
            return;
        }

        const ratio = unit.maxHp > 0 ? unit.hp / unit.maxHp : 0;
        const barY = halfHeight + BAR_GAP;

        // 血条底板。
        graphics.fillColor = new Color(0, 0, 0, 170);
        graphics.rect(-halfWidth, barY, this.width, BAR_HEIGHT);
        graphics.fill();

        // 血条填充：队伍色为主，残血时统一转红告警。
        if (ratio <= LOW_HP_RATIO) {
            graphics.fillColor = new Color(216, 82, 72, 255);
        } else if (ratio <= 0.6) {
            graphics.fillColor = this.mixWithWhite(this.bodyColor, 0.45);
        } else {
            graphics.fillColor = this.bodyColor;
        }

        graphics.rect(-halfWidth, barY, this.width * ratio, BAR_HEIGHT);
        graphics.fill();

        // 队伍色描边：即使只剩一丝血，条也能看出是哪一队。
        graphics.lineWidth = BAR_BORDER;
        graphics.strokeColor = new Color(this.bodyColor.r, this.bodyColor.g, this.bodyColor.b, 200);
        graphics.rect(-halfWidth, barY, this.width, BAR_HEIGHT);
        graphics.stroke();
    }

    /**
     * 画脚下的队伍色椭圆环。
     * @param graphics 绘制组件。
     * @param halfWidth 单位半宽，用来定椭圆横向半径。
     * @param halfHeight 单位半高，环贴在脚底。
     */
    private drawTeamRing(graphics: Graphics, halfWidth: number, halfHeight: number): void {
        const color = this.bodyColor;
        const y = -halfHeight - RING_GAP;
        const radiusX = halfWidth * 0.85;

        graphics.fillColor = new Color(color.r, color.g, color.b, 80);
        graphics.ellipse(0, y, radiusX, RING_RADIUS_Y);
        graphics.fill();

        graphics.lineWidth = 1.5;
        graphics.strokeColor = new Color(color.r, color.g, color.b, 220);
        graphics.ellipse(0, y, radiusX, RING_RADIUS_Y);
        graphics.stroke();
    }

    /**
     * 把颜色往白色混一点，用于血条渐变。
     * @param color 原色。
     * @param amount 白色占比，0~1。
     */
    private mixWithWhite(color: Color, amount: number): Color {
        const rest = 1 - amount;

        return new Color(
            Math.round(color.r * rest + 255 * amount),
            Math.round(color.g * rest + 255 * amount),
            Math.round(color.b * rest + 255 * amount),
            255,
        );
    }
}
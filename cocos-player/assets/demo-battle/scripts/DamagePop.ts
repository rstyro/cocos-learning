/**
 * DamagePop.ts
 * ------------------------------------------------------------
 * 伤害飘字：在受击位置生成一个数字，向上飘并淡出。
 *
 * 纯表现，不参与任何结算。想换成图片飘字（暴击、格挡样式）就在这里改，
 * 战斗层与职业脚本都不用动。
 */

import { _decorator, Color, Component, Label, Node, tween, UIOpacity, UITransform, Vec3 } from 'cc';

const { ccclass } = _decorator;

/** 飘字上升距离（像素）。 */
const RISE = 48;

/** 飘字时长，单位秒。 */
const DURATION = 0.5;

@ccclass('DamagePop')
export class DamagePop extends Component {
    /**
     * 生成一个飘字。
     * @param parent 挂载父节点（建议用战场节点，别挂在单位身上，否则会跟着单位跑）。
     * @param worldPosition 起点世界坐标。
     * @param amount 伤害值。
     * @param color 文字颜色。
     * @param fontSize 字号。
     */
    public static spawn(
        parent: Node | null,
        worldPosition: Vec3,
        amount: number,
        color: Color = new Color(255, 240, 200, 255),
        fontSize = 26,
    ): void {
        const node = new Node('DamagePop');

        if (parent) {
            node.parent = parent;
            node.layer = parent.layer;
        }

        node.setWorldPosition(worldPosition.x, worldPosition.y + 40, 0);
        node.addComponent(UITransform).setContentSize(80, fontSize + 8);

        const label = node.addComponent(Label);

        label.string = `-${Math.round(amount)}`;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.color = color;
        label.isBold = true;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;

        const opacity = node.addComponent(UIOpacity);

        opacity.opacity = 255;

        // 上升与淡出同时进行，结束后销毁节点。
        tween(node).by(DURATION, { position: new Vec3(0, RISE, 0) }).start();
        tween(opacity)
            .to(DURATION, { opacity: 0 })
            .call(() => {
                if (node.isValid) {
                    node.destroy();
                }
            })
            .start();
    }
}
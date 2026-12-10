import { _decorator, Color, Component, Graphics } from 'cc';

const { ccclass, property, executeInEditMode } = _decorator;

/**
 * Demo3_RangeRing
 * ------------------------------------------------------------
 * 射程圈：在角色脚下画一个空心圆，半径 = 射手的 `attackRange`。
 *
 * 为什么必须用脚本补"那一笔"：`cc.Graphics` 的路径（moveTo / lineTo / circle）**不参与序列化**，
 * 预制体里只能存线宽、颜色这些属性，圆的几何每次加载都得重画一遍。
 * 这和 demo2 靶子那套是同一个坑，解法也一样：挂脚本 + `@executeInEditMode`，
 * 让编辑器里也能看到圆，而不是只有运行时才有。
 *
 * 圆的坐标是节点本地坐标，所以把这个节点放在角色根节点下、位置 (0,0)，
 * 圆心就正好落在角色脚下（角色的判定圆、出箭点都以这个点为原点）。
 */
@ccclass('Demo3_RangeRing')
@executeInEditMode
export class Demo3_RangeRing extends Component {
    /** 半径（像素）。运行时由射手写入；编辑器里手填一个值也能预览。 */
    @property({ tooltip: '半径（像素）' })
    public radius = 0;

    /** 线宽。 */
    @property({ tooltip: '线宽' })
    public lineWidth = 2;

    /** 线条颜色。默认透明度很低，只做提示，不挡角色。 */
    @property({ tooltip: '线条颜色' })
    public lineColor: Color = new Color(122, 214, 255, 255);

    /** 分段数，越大越圆。96 段在 1280 高下已经看不出棱角。 */
    @property({ tooltip: '分段数' })
    public segments = 96;

    /** Graphics 引用，第一次画的时候懒取。 */
    private graphics: Graphics | null = null;

    protected onLoad(): void {
        this.redraw();
    }

    protected onEnable(): void {
        // 节点被 setActive 切换回来时 Graphics 的内容会保留，但保险起见重画一次。
        this.redraw();
    }

    /**
     * 设定半径并重画。半径没变就不重画，避免每帧 clear 一次。
     * @param radius 新的半径（像素），<= 0 表示不画。
     */
    public setRadius(radius: number): void {
        const next = Number.isFinite(radius) && radius > 0 ? radius : 0;

        if (Math.abs(next - this.radius) < 0.5) {
            return;
        }

        this.radius = next;
        this.redraw();
    }

    /**
     * 显示 / 隐藏射程圈。
     * @param visible 是否显示。
     */
    public setRingVisible(visible: boolean): void {
        if (this.node.active !== visible) {
            this.node.active = visible;
        }
    }

    /** 清掉旧路径并按当前半径重画。 */
    private redraw(): void {
        if (!this.graphics) {
            this.graphics = this.getComponent(Graphics);
        }

        const graphics = this.graphics;

        if (!graphics) {
            return;
        }

        graphics.clear();

        if (this.radius <= 0) {
            return;
        }

        graphics.lineWidth = this.lineWidth;
        graphics.strokeColor = this.lineColor;

        const segments = Math.max(24, Math.floor(this.segments));
        const stepAngle = (Math.PI * 2) / segments;

        // 从正右方起笔，顺时针绕一圈。close() 收口，避免首尾差半个像素的缝。
        graphics.moveTo(this.radius, 0);

        for (let i = 1; i <= segments; i += 1) {
            const angle = stepAngle * i;

            graphics.lineTo(Math.cos(angle) * this.radius, Math.sin(angle) * this.radius);
        }

        graphics.close();
        graphics.stroke();
    }
}

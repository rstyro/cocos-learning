import { _decorator, Color, Component, Graphics, UITransform } from 'cc';

const { ccclass, property, executeInEditMode } = _decorator;

/** 血条在三个血量区间的填充色：健康 / 警戒 / 濒死。 */
const COLOR_HEALTHY = new Color(94, 190, 92, 255);
const COLOR_WARNING = new Color(232, 156, 48, 255);
const COLOR_DANGER = new Color(214, 62, 52, 255);

/** 换成橙色、红色的分界，按剩余比例算。 */
const WARNING_RATIO = 0.55;
const DANGER_RATIO = 0.25;

/**
 * Demo3_HealthBar
 * ------------------------------------------------------------
 * 血条组件，挂在 `HpBar` 这个容器节点上。玩家和 BOSS 共用同一份实现——
 * 它们只是预制体里的节点尺寸不同，逻辑一模一样。
 *
 * 预制体结构（玩家和 BOSS 的 HpBar 都是这三层）
 * ------------------------------------------------------------
 * HpBar    （本组件挂在这里）
 * ├── HpFrame   描边（lineWidth > 0）
 * ├── HpBg      深灰底槽
 * └── HpFill    彩色填充，宽度按比例
 *
 * 尺寸全部读子节点的 `UITransform`，颜色读子节点 `Graphics` 上配好的值，
 * 所以改血条粗细长短只需要拉 UITransform，不用碰代码。
 *
 * 为什么用 Graphics 而不是两张图
 * ------------------------------------------------------------
 * 一根矩形而已，画出来比引入图片资源便宜。描边和底槽跟血量无关，画一次就不动；
 * 掉血只重画 HpFill 那一根，成本几乎为零。
 *
 * 为什么要 @executeInEditMode
 * ------------------------------------------------------------
 * Graphics 的路径不参与序列化，不跑脚本就没有矩形。加上这个装饰器后，
 * 编辑器加载场景/预制体时也会执行绘制，所以在编辑器里能直接看到满血血条。
 */
@ccclass('Demo3_HealthBar')
@executeInEditMode
export class Demo3_HealthBar extends Component {
    /** 当前展示的比例，0 空 1 满。只读给人看，改值走 setRatio。 */
    @property({ tooltip: '预览用的比例（只在编辑器里生效）', range: [0, 1, 0.05] })
    public previewRatio = 1;

    /** 描边层，只画一次。 */
    private frame: Graphics | null = null;

    /** 底槽，只画一次。 */
    private background: Graphics | null = null;

    /** 填充层，每次血量变化重画。 */
    private fill: Graphics | null = null;

    /** 当前比例，运行时的真值。 */
    private ratio = 1;

    protected onLoad(): void {
        this.findParts();
        this.drawCasing();

        // 编辑器里没有任何人会调 setRatio，用面板上的预览值画一根。
        this.ratio = this.previewRatio;
        this.refresh();
    }

    /**
     * 设置血量比例。0 空、1 满，超出范围会被夹住。
     * @param ratio 剩余血量比例。
     */
    public setRatio(ratio: number): void {
        this.ratio = Math.max(0, Math.min(1, ratio));
        this.previewRatio = this.ratio;
        this.refresh();
    }

    /** 当前比例。 */
    public getRatio(): number {
        return this.ratio;
    }

    /** 按名字找三层子节点。缺哪层就跳过哪层，不报错。 */
    private findParts(): void {
        const frameNode = this.node.getChildByName('HpFrame');
        const backgroundNode = this.node.getChildByName('HpBg');
        const fillNode = this.node.getChildByName('HpFill');

        this.frame = frameNode ? frameNode.getComponent(Graphics) : null;
        this.background = backgroundNode ? backgroundNode.getComponent(Graphics) : null;
        this.fill = fillNode ? fillNode.getComponent(Graphics) : null;
    }

    /** 描边和底槽跟血量无关，画一次就够。 */
    private drawCasing(): void {
        this.paintRect(this.frame, 1);
        this.paintRect(this.background, 1);
    }

    /** 按当前比例重画填充层，顺便按比例换色。 */
    private refresh(): void {
        if (!this.fill) {
            return;
        }

        if (this.ratio > WARNING_RATIO) {
            this.fill.fillColor = COLOR_HEALTHY;
        } else if (this.ratio > DANGER_RATIO) {
            this.fill.fillColor = COLOR_WARNING;
        } else {
            this.fill.fillColor = COLOR_DANGER;
        }

        this.paintRect(this.fill, this.ratio);
    }

    /**
     * 按节点的 UITransform 尺寸画一根水平矩形。
     *
     * `lineWidth > 0` 画描边，否则画填充（和靶子的圆环用同一套约定）。
     * 描边会把线宽吃掉一半，所以描边时把矩形往里缩，保证线条不出节点边界。
     * 宽度从左边固定、往右缩：起点固定在 -width/2，只改宽度，
     * 锚点居中也不会出现"两头一起缩"的怪相。
     * @param graphics 目标 Graphics。
     * @param widthRatio 宽度比例，1 满宽、0 空。
     */
    private paintRect(graphics: Graphics | null, widthRatio: number): void {
        if (!graphics) {
            return;
        }

        const transform = graphics.node.getComponent(UITransform);

        if (!transform) {
            return;
        }

        const size = transform.contentSize;
        const width = size.width * Math.max(0, Math.min(1, widthRatio));

        graphics.clear();

        if (width <= 0) {
            return;
        }

        const inset = graphics.lineWidth * 0.5;

        graphics.rect(
            -size.width * 0.5 + inset,
            -size.height * 0.5 + inset,
            width - inset * 2,
            size.height - inset * 2,
        );

        if (graphics.lineWidth > 0) {
            graphics.stroke();
        } else {
            graphics.fill();
        }
    }
}

import { _decorator, Color, Component, Graphics, tween, Tween, UITransform, Vec3 } from 'cc';

const { ccclass, property, executeInEditMode } = _decorator;

/** 击倒时的缩小时长 / 复活的放大时长 / 命中反馈时长，单位秒。 */
const KNOCK_DOWN_TIME = 0.16;
const RESPAWN_TIME = 0.2;
const POP_TIME = 0.1;

/** 血条在三个血量区间的填充色：健康 / 警戒 / 濒死。 */
const HP_COLOR_HEALTHY = new Color(94, 190, 92, 255);
const HP_COLOR_WARNING = new Color(232, 156, 48, 255);
const HP_COLOR_DANGER = new Color(214, 62, 52, 255);

/**
 * Demo2_Target
 * ------------------------------------------------------------
 * 靶子，挂在 Target.prefab 的根节点上。
 *
 * 这个组件的职责被刻意压到最小：**结构、尺寸、颜色全在预制体里配**，
 * 代码只做三件事：
 * 1. 把每个子节点的 UITransform 尺寸画出来（圆环画圆、血条画矩形）；
 * 2. 提供圆判定 `hitTest()` 给箭矢用；
 * 3. 命中后扣血、刷新血条、弹一下、击倒、自动复活。
 *
 * 预制体结构（在 assets/demo2/prefabs/Target.prefab 里看得见）
 * ------------------------------------------------------------
 * Target              UITransform 76×76 + 本组件
 * ├── RingWhite       76×76  填充 米白
 * ├── RingRed         54×54  填充 红
 * ├── RingWhiteInner  34×34  填充 米白
 * ├── RingBullseye    17×17  填充 红
 * ├── RingEdge        76×76  描边（lineWidth > 0）
 * └── HpBar           UITransform 64×12，纯容器，不画东西
 *     ├── HpFrame     64×12  描边（lineWidth > 0）
 *     ├── HpBg        60×8   填充 深灰，血条的槽
 *     └── HpFill      60×8   填充 绿/橙/红，按剩余血量比例绘制
 *
 * 想改大小就改 UITransform 的宽高，想改颜色就改对应 Graphics 的填充色。
 * 判定半径取根节点的 UITransform 宽度的一半，所以改大小时不会和判定脱节。
 *
 * 为什么半径和血条尺寸都是"读"而不是"填"
 * ------------------------------------------------------------
 * 如果组件上再放一个 radius 或 barWidth 属性，改预制体尺寸时就得记得同步改它，
 * 迟早会漂。直接量 UITransform，尺寸只有一个来源。
 *
 * 为什么每层圆环是独立子节点
 * ------------------------------------------------------------
 * Graphics.fill() 不会清空已有路径：在同一个 Graphics 上连续 circle + fill，
 * 后一次填充会把前面画的圆一起重涂成新颜色，最后变成一坨纯色圆饼。
 * 每层各有一个 Graphics，路径互相独立，顺序和颜色才可控。
 *
 * 血条为什么不用两张图叠着做
 * ------------------------------------------------------------
 * 血条只有三根矩形，画出来比引入图片资源便宜：底槽和描边画一次就不动，
 * 每次掉血只重画 HpFill 那一根。填充色按剩余比例换档，一眼能看出还剩多少。
 *
 * 为什么加 @executeInEditMode
 * ------------------------------------------------------------
 * 路径不参与序列化，意味着"存进预制体的圆和矩形"是不存在的——不跑脚本就没有画面。
 * 加上这个装饰器后，编辑器加载场景/预制体时也会执行 onLoad 里的绘制，
 * 所以场景视图里能直接看到靶子和满血血条，改 UITransform 或颜色会立刻反映出来。
 * 运行时逻辑（扣血、击倒、复活）在编辑器里不会被触发，因为没有箭去撞它。
 */
@ccclass('Demo2_Target')
@executeInEditMode
export class Demo2_Target extends Component {
    /** 场景里所有活着的靶子。箭矢每帧遍历它做命中检测，所以数量要克制。 */
    public static readonly all: Demo2_Target[] = [];

    /** 累计命中次数。放静态字段，HUD 直接读，不用层层回调。 */
    public static hits = 0;

    /** 需要命中几次才会被击倒。 */
    @property({ tooltip: '命中几次后击倒' })
    public maxHp = 3;

    /** 被击倒后多久重新立起来，单位秒。 */
    @property({ tooltip: '击倒后重新立起的时间（秒）' })
    public respawnDelay = 1.2;

    /** 当前血量，命中一次减一，归零就击倒。 */
    private hp = 3;

    /** 是否处于击倒状态。击倒期间不参与命中判定，避免"打空气也被计数"。 */
    private down = false;

    /** 判定半径，onLoad 时从根节点的 UITransform 量出来。 */
    private radius = 38;

    /** 缩放动画的复用向量，免得每次 tween 都 new 一个。 */
    private readonly unitScale = new Vec3(1, 1, 1);

    /** 血条的描边层，只画一次。预制体里没有血条时保持 null。 */
    private hpFrame: Graphics | null = null;

    /** 血条的底槽，只画一次。 */
    private hpBackground: Graphics | null = null;

    /** 血条的填充层，每次血量变化重画。 */
    private hpFill: Graphics | null = null;

    protected onLoad(): void {
        this.hp = this.maxHp;

        this.measureRadius();
        this.drawRings();

        this.findBar();
        this.drawBarCasing();
        this.refreshBar();
    }

    protected onEnable(): void {
        // 用 indexOf 而不是 includes：项目的 lib 是 ES2015，没有 includes。
        if (Demo2_Target.all.indexOf(this) < 0) {
            Demo2_Target.all.push(this);
        }
    }

    protected onDisable(): void {
        const index = Demo2_Target.all.indexOf(this);

        if (index >= 0) {
            Demo2_Target.all.splice(index, 1);
        }
    }

    /**
     * 命中判定：靶面当作圆，箭尖当作点。
     * @param x 判定点的横坐标（与靶子同一坐标系）。
     * @param y 判定点的纵坐标。
     * @param padding 额外放宽的像素，箭尖比贴图短一点时给点宽容度。
     * @returns 命中返回 true；已击倒的靶子恒为 false。
     */
    public hitTest(x: number, y: number, padding = 6): boolean {
        if (this.down) {
            return false;
        }

        const position = this.node.position;
        const deltaX = x - position.x;
        const deltaY = y - position.y;
        const limit = this.radius + padding;

        // 开平方比乘法贵，能不比距离就不比。
        return deltaX * deltaX + deltaY * deltaY <= limit * limit;
    }

    /**
     * 挨一箭。
     *
     * 扣血 → 刷新血条 → 要么弹一下（还活着），要么直接击倒（血量归零）。
     * 计数放在这里而不是箭矢那边，是为了保证"命中"永远只算一次。
     */
    public takeHit(): void {
        if (this.down) {
            return;
        }

        Demo2_Target.hits += 1;
        this.hp -= 1;
        this.refreshBar();

        if (this.hp <= 0) {
            this.knockDown();
            return;
        }

        this.pop();
    }

    /**
     * 从根节点的 UITransform 量出判定半径。
     * 取宽高里较小的那个的一半，这样即使被拉成椭圆，判定也不会超出靶面。
     */
    private measureRadius(): void {
        const transform = this.getComponent(UITransform);

        if (!transform) {
            return;
        }

        const size = transform.contentSize;
        this.radius = Math.min(size.width, size.height) * 0.5;
    }

    /**
     * 逐个子节点画圆。
     *
     * 尺寸来自子节点的 UITransform，颜色来自子节点 Graphics 上已经配好的
     * fillColor / strokeColor——也就是说外观完全由预制体决定，这里不写死任何数值。
     *
     * `lineWidth > 0` 的那个子节点（RingEdge）画描边，其余画填充。
     * 这是预制体里唯一需要遵守的约定，改颜色、改粗细都不影响。
     */
    private drawRings(): void {
        const children = this.node.children;

        for (let i = 0; i < children.length; i += 1) {
            const graphics = children[i].getComponent(Graphics);
            const transform = children[i].getComponent(UITransform);

            // HpBar 这类容器节点没有 Graphics，直接跳过。
            if (!graphics || !transform) {
                continue;
            }

            const size = transform.contentSize;
            const radius = Math.min(size.width, size.height) * 0.5;

            if (radius <= 0) {
                continue;
            }

            graphics.clear();
            graphics.circle(0, 0, radius);

            if (graphics.lineWidth > 0) {
                graphics.stroke();
            } else {
                graphics.fill();
            }
        }
    }

    /** 按名字从预制体里找血条的三层。找不到就等于这个靶子没有血条，静默跳过。 */
    private findBar(): void {
        const bar = this.node.getChildByName('HpBar');

        if (!bar) {
            return;
        }

        const frame = bar.getChildByName('HpFrame');
        const background = bar.getChildByName('HpBg');
        const fill = bar.getChildByName('HpFill');

        this.hpFrame = frame ? frame.getComponent(Graphics) : null;
        this.hpBackground = background ? background.getComponent(Graphics) : null;
        this.hpFill = fill ? fill.getComponent(Graphics) : null;
    }

    /** 描边和底槽跟血量无关，开局画一次就够；掉血只重画填充层。 */
    private drawBarCasing(): void {
        this.paintRect(this.hpFrame, 1);
        this.paintRect(this.hpBackground, 1);
    }

    /**
     * 按剩余血量重画填充层。
     *
     * 比例取 `hp / maxHp`，宽度按比例缩，颜色按三档换：
     * 六成以上绿、三成以上橙、再往下红。
     */
    private refreshBar(): void {
        if (!this.hpFill) {
            return;
        }

        const ratio = this.maxHp > 0 ? Math.max(0, Math.min(1, this.hp / this.maxHp)) : 0;

        if (ratio > 0.6) {
            this.hpFill.fillColor = HP_COLOR_HEALTHY;
        } else if (ratio > 0.3) {
            this.hpFill.fillColor = HP_COLOR_WARNING;
        } else {
            this.hpFill.fillColor = HP_COLOR_DANGER;
        }

        this.paintRect(this.hpFill, ratio);
    }

    /**
     * 按节点的 UITransform 尺寸画一根水平矩形。
     *
     * 和圆环一样用 `lineWidth > 0` 区分描边与填充；描边会把线宽吃掉一半，
     * 所以描边时把矩形往内缩，保证线条不会画到节点外面去。
     * @param graphics 目标 Graphics，为空时直接返回。
     * @param widthRatio 宽度比例，1 是满宽，0 是空。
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

    /** 命中的反馈：瞬间放大一点再弹回来，纯粹是让人知道"打到了"。 */
    private pop(): void {
        if (!this.node.isValid) {
            return;
        }

        Tween.stopAllByTarget(this.node);
        this.node.setScale(1.18, 1.18, 1);
        tween(this.node)
            .to(POP_TIME, { scale: this.unitScale.clone() }, { easing: 'quadOut' })
            .start();
    }

    /**
     * 击倒：缩成 0 而不是 `active = false`。
     *
     * 这里有个容易被忽略的点：组件调度器（scheduleOnce）在节点失活时会暂停，
     * 一旦 `active = false`，复活计时就永远不会走，靶子会永久消失。
     */
    private knockDown(): void {
        this.down = true;

        Tween.stopAllByTarget(this.node);
        tween(this.node)
            .to(KNOCK_DOWN_TIME, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' })
            .start();

        this.scheduleOnce(this.respawn, this.respawnDelay);
    }

    /** 复活：回满血、血条回满，从 0 弹回原大小。 */
    private respawn(): void {
        this.hp = this.maxHp;
        this.down = false;
        this.refreshBar();

        this.node.setScale(0, 0, 1);
        tween(this.node)
            .to(RESPAWN_TIME, { scale: this.unitScale.clone() }, { easing: 'backOut' })
            .start();
    }
}

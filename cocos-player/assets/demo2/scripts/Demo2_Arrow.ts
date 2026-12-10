import { _decorator, Component, Node, UITransform, Vec2, Vec3 } from 'cc';
import { Demo2_Target } from './Demo2_Target';

const { ccclass, property } = _decorator;

/** 弧度 → 角度。Math.atan2 返回弧度，node.angle 要的是度。 */
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Demo2_Arrow
 * ------------------------------------------------------------
 * 飞行中的箭，挂在 Arrow2 预制体的根节点上。
 *
 * 和 Demo1_Arrow 相比只差三处，但三处都是为"加数量、加攻速"服务的：
 *
 * 1. **方向改成真正的向量**。Demo1 的 launch 只认 ±1 的水平方向，
 *    这里收 (dx, dy) 并归一化，所以扇形散射只要把每个角度的 cos/sin 传进来即可。
 * 2. **会命中靶子**。每帧拿"箭尖"点和 Demo2_Target.all 做圆判定，
 *    命中就回调目标、并把自己交还对象池。
 * 3. **不销毁自己，而是回收**。10 发/秒 × 5 支 = 每秒 50 个节点，
 *    instantiate/destroy 的 GC 抖动在手机上会直接变成可见的卡顿，
 *    所以生死都交给调用方的 NodePool。
 *
 * 它依旧只管自己这一支：不知道谁射的、从哪射的、射向谁。
 */
@ccclass('Demo2_Arrow')
export class Demo2_Arrow extends Component {
    /** 飞行速度，单位：像素/秒。可以由发射方覆盖。 */
    @property({
        tooltip: '飞行速度（像素/秒）',
        range: [100, 2000, 1],
    })
    public speed = 900;

    /** 存活时间，单位秒。超时自动回收，兜底防止漏网的箭永远飞。 */
    @property({
        tooltip: '存活时间（秒），超时自动回收',
    })
    public lifetime = 1.4;

    /** 箭尖到节点中心的距离，命中判定用箭尖而不是箭头中心，手感更准。 */
    @property({
        tooltip: '箭尖长度（像素），命中判定用',
        range: [0, 40, 1],
    })
    public tipLength = 14;

    /** 命中判定的宽容度，箭尖贴着靶边擦过也算中。 */
    @property({
        tooltip: '命中判定的额外宽容度（像素）',
        range: [0, 30, 1],
    })
    public hitPadding = 6;

    /** 飞出可视矩形这么多像素后直接回收，别让它在屏幕外继续算。 */
    @property({
        tooltip: '飞出屏幕多远后回收（像素）',
        range: [0, 400, 1],
    })
    public boundaryPadding = 60;

    /** 归一化后的飞行方向，默认朝右。 */
    private readonly direction = new Vec2(1, 0);

    /** 剩余存活时间；小于等于 0 表示还没发射或已经结束。 */
    private remainingLife = 0;

    /** 回收回调，由发射方（Demo2）注入；为空时退化成 destroy。 */
    private recycler: ((node: Node) => void) | null = null;

    /** 父节点（Canvas）的可视矩形，发射时缓存一次，省得每帧 getComponent。 */
    private bounds: UITransform | null = null;

    /** 复用临时向量，避免每帧 new Vec3 产生垃圾。 */
    private readonly tempPosition = new Vec3();

    /** 是否正在飞行。 */
    public get isFlying(): boolean {
        return this.remainingLife > 0;
    }

    /**
     * 注入回收方式。对象池、销毁、或者别的什么，箭自己不关心。
     * @param callback 收尾时调用，参数是箭自己所在的节点。
     */
    public setRecycler(callback: ((node: Node) => void) | null): void {
        this.recycler = callback;
    }

    /**
     * 发射。
     *
     * 传进来的方向不需要是单位向量，内部会归一化，
     * 保证斜着飞不会比直着飞快。这也是散射能直接工作的前提。
     * @param directionX 水平分量：正数向右。
     * @param directionY 垂直分量：正数向上，默认 0（水平飞）。
     * @param customSpeed 可选的速度覆盖值；不传则沿用预制体上配置的 speed。
     */
    public launch(directionX: number, directionY = 0, customSpeed?: number): void {
        // 速度只表示"多快"，必须是正的；想反着飞请把方向传成负的。
        // 这里同时挡掉 NaN / Infinity，避免它们污染节点坐标后极难排查。
        if (customSpeed !== undefined) {
            if (Number.isFinite(customSpeed) && customSpeed > 0) {
                this.speed = customSpeed;
            } else {
                console.warn(`[Demo2_Arrow] 速度必须是正数，收到 ${customSpeed}，已忽略。`);
            }
        }

        const length = Math.hypot(directionX, directionY);

        if (length === 0) {
            // 零向量无法归一化，按向右处理，避免箭矢原地不动。
            console.warn('[Demo2_Arrow] 发射方向是零向量，已按向右处理。');
            this.direction.set(1, 0);
        } else {
            this.direction.set(directionX / length, directionY / length);
        }

        this.updateAim();

        // 缓存父节点的可视矩形，用于判断是否飞出屏幕。
        this.bounds = this.node.parent?.getComponent(UITransform) ?? null;

        this.remainingLife = this.lifetime;
    }

    /**
     * 让贴图指向飞行方向（顺带处理朝左时的镜像）。
     *
     * 引擎的变换顺序是「先缩放、再旋转」，即 世界方向 = R(angle) · S · 本地朝右。
     * - 不镜像 S = (1,1)：世界方向 = angle，取 angle = θ 即可；
     * - 镜像后 S = (-1,1)：世界方向 = angle + 180°，所以要减掉这 180°，
     *   否则箭头会上下颠倒（羽毛方向会反）。
     */
    private updateAim(): void {
        const theta = Math.atan2(this.direction.y, this.direction.x) * RAD_TO_DEG;
        const mirrored = this.direction.x < 0;

        this.node.setScale(mirrored ? -1 : 1, 1, 1);
        this.node.angle = mirrored ? theta - 180 : theta;
    }

    /**
     * 每帧：推进位置 → 判命中 → 判出界 → 扣存活时间。
     *
     * 顺序很重要：先移动再判定，箭才不会"卡在半路"就已经算命中。
     * 没发射（remainingLife 为 0）时什么都不做，
     * 所以这个组件挂在预制体上被预览、被池子复用时都不会乱飞。
     * @param deltaTime 帧间隔，单位秒。
     */
    protected update(deltaTime: number): void {
        if (this.remainingLife <= 0) {
            return;
        }

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += this.direction.x * this.speed * deltaTime;
        this.tempPosition.y += this.direction.y * this.speed * deltaTime;
        this.node.setPosition(this.tempPosition);

        if (this.tryHit()) {
            return;
        }

        if (this.isOutOfBounds()) {
            this.recycle();
            return;
        }

        this.remainingLife -= deltaTime;

        if (this.remainingLife <= 0) {
            this.recycle();
        }
    }

    /**
     * 用箭尖和所有靶子做圆判定。
     * @returns 命中了返回 true（此时自己已经被回收）。
     */
    private tryHit(): boolean {
        const position = this.node.position;
        const tipX = position.x + this.direction.x * this.tipLength;
        const tipY = position.y + this.direction.y * this.tipLength;

        const targets = Demo2_Target.all;

        for (let i = 0; i < targets.length; i += 1) {
            const target = targets[i];

            if (!target || !target.isValid) {
                continue;
            }

            if (!target.hitTest(tipX, tipY, this.hitPadding)) {
                continue;
            }

            target.takeHit();
            this.recycle();
            return true;
        }

        return false;
    }

    /** 是否已经飞出父节点的可视矩形（外扩 boundaryPadding）。 */
    private isOutOfBounds(): boolean {
        if (!this.bounds) {
            // 父节点不是 UI 节点时不做边界判定，靠 lifetime 兜底。
            return false;
        }

        const size = this.bounds.contentSize;
        const limitX = size.width * 0.5 + this.boundaryPadding;
        const limitY = size.height * 0.5 + this.boundaryPadding;

        const position = this.node.position;

        return Math.abs(position.x) > limitX || Math.abs(position.y) > limitY;
    }

    /**
     * 结束这一支箭的生命：优先交还对象池，没有池子才 destroy。
     *
     * 回调只取一次并立刻置空，避免回收瞬间又有别的分支重复调用，
     * 把一个节点往池子里塞两遍（那会得到两个指向同一节点的入口）。
     */
    private recycle(): void {
        this.remainingLife = 0;

        const callback = this.recycler;
        this.recycler = null;

        if (callback) {
            callback(this.node);
            return;
        }

        this.node.destroy();
    }
}

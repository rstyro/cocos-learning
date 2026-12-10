import { _decorator, Component, Vec2, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

/** 弧度 → 角度。Math.atan2 返回的是弧度，node.angle 要的是度。 */
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Demo1_Arrow
 * ------------------------------------------------------------
 * 飞行中的箭，挂在 Arrow 预制体的根节点上。
 *
 * 它只负责「自己这一支箭」：
 * 1. 按传入的方向匀速飞行（直线，不含重力）；
 * 2. 让贴图指向飞行方向，朝左时水平镜像；
 * 3. 存活时间到了自己销毁。
 *
 * 它不知道是谁射的、从哪射的、射向谁——那些是 Demo1（发射方）的事。
 * 这样换成飞刀、火球，只要换预制体和贴图，这个脚本一行都不用改。
 *
 * 使用方式：
 * ```ts
 * const arrow = instantiate(this.arrowPrefab);
 * arrow.setParent(this.node.parent);
 * arrow.setPosition(x, y, 0);
 * arrow.getComponent(Demo1_Arrow)!.launch(this.facing, 0);
 * ```
 */
@ccclass('Demo1_Arrow')
export class Demo1_Arrow extends Component {
    /** 飞行速度，单位：像素/秒。 */
    @property({
        tooltip: '飞行速度（像素/秒）',
        range: [100, 2000, 1],
    })
    public speed = 900;

    /** 存活时间，单位秒。超时自动销毁，避免飞出屏幕的箭越积越多。 */
    @property({
        tooltip: '存活时间（秒），超时自动销毁',
    })
    public lifetime = 1.5;

    /** 归一化后的飞行方向，默认朝右。 */
    private readonly direction = new Vec2(1, 0);

    /** 剩余存活时间；小于等于 0 表示还没发射或已经结束。 */
    private remainingLife = 0;

    /** 复用临时向量，避免每帧 new Vec3 产生垃圾。 */
    private readonly tempPosition = new Vec3();

    /** 是否正在飞行。 */
    public get isFlying(): boolean {
        return this.remainingLife > 0;
    }

    /**
     * 发射。
     *
     * 传进来的方向不需要是单位向量，方法内部会归一化，
     * 保证斜着飞不会比直着飞快。
     * @param directionX 水平方向：1 向右、-1 向左。
     * @param directionY 垂直方向：向上为正，默认 0（水平飞）。
     * @param customSpeed 可选的速度覆盖值；不传则沿用预制体上配置的 speed。
     */
    public launch(directionX: number, directionY = 0, customSpeed?: number): void {
        // 速度只表示"多快"，必须是正的；想反着飞请把 directionX 传成 -1。
        // 这里同时挡掉 NaN / Infinity，避免它们污染节点坐标后极难排查。
        if (customSpeed !== undefined) {
            if (Number.isFinite(customSpeed) && customSpeed > 0) {
                this.speed = customSpeed;
            } else {
                // 不静默吞掉：打日志才能发现自己传错了。箭照常发射，用默认速度。
                console.warn(`[Demo1_Arrow] 速度必须是正数，收到 ${customSpeed}，已忽略。`);
            }
        }

        // 二维向量的长度，可以理解为直角三角形的斜边
        const length = Math.hypot(directionX, directionY);

        if (length === 0) {
            // 零向量无法归一化，按向右处理，避免箭矢原地不动。
            console.warn('[Demo1_Arrow] 发射方向是零向量，已按向右处理。');
            this.direction.set(1, 0);
        } else {
            this.direction.set(directionX / length, directionY / length);
        }

        this.updateAim();

        this.remainingLife = this.lifetime;
    }

    /**
     * 让贴图指向飞行方向（顺带处理朝左时的镜像）。
     *
     * 位移方向（direction）和贴图姿态（angle）是两件独立的事：
     * 只算位置不改角度，斜着飞的时候就是一张横着的箭在「斜着平移」。
     *
     * 引擎的变换顺序是「先缩放、再旋转」，即 世界方向 = R(angle) · S · 本地朝右。
     * - 不镜像 S = (1,1)：世界方向 = angle，取 angle = θ 即可；
     * - 镜像后 S = (-1,1)：世界方向 = angle + 180°，所以要减掉这 180°。
     */
    private updateAim(): void {
        // θ = 速度矢量的角度，也就是"箭该指哪"
        const theta = Math.atan2(this.direction.y, this.direction.x) * RAD_TO_DEG;

        // 朝左时水平镜像，避免箭头上下颠倒（羽毛方向会反）
        const mirrored = this.direction.x < 0;

        this.node.setScale(mirrored ? -1 : 1, 1, 1);
        this.node.angle = mirrored ? theta - 180 : theta;
    }

    /**
     * 每帧推进位置。
     *
     * 没发射（remainingLife 为 0）时什么都不做，
     * 所以这个组件挂在预制体上被预览、被复用都不会乱飞。
     *
     * 目前 direction 恒定，轨迹是直线。若以后要加抛物线，
     * 在这里每帧改完 direction 后补一行 this.updateAim()，箭头才会跟着转向。
     *
     * @param deltaTime 帧间隔，单位秒。
     */
    protected update(deltaTime: number): void {
        if (this.remainingLife <= 0) {
            return;
        }

        this.remainingLife -= deltaTime;

        if (this.remainingLife <= 0) {
            this.node.destroy();
            return;
        }

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += this.direction.x * this.speed * deltaTime;
        this.tempPosition.y += this.direction.y * this.speed * deltaTime;
        this.node.setPosition(this.tempPosition);
    }
}
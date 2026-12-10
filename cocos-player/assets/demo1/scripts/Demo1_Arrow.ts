import { _decorator, Component, Vec2, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

/**
 * Demo1_Arrow
 * ------------------------------------------------------------
 * 飞行中的箭，挂在 Arrow 预制体的根节点上。
 *
 * 它只负责「自己这一支箭」：
 * 1. 按传入的方向匀速飞行；
 * 2. 朝左时把贴图镜像；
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
 * arrow.getComponent(Demo1_Arrow)!.launch(this.facing);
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
     * @param speedNum 速度
     */
    public launch(directionX: number, directionY = 0,speedNum:number = 500): void {
        // 二维向量的长度，可以理解为直角三角形的斜边
        const length = Math.hypot(directionX, directionY);
        if(speedNum>0){
            this.speed=speedNum;
        }

        if (length === 0) {
            // 零向量无法归一化，按向右处理，避免箭矢原地不动。
            console.warn('[Demo1_Arrow] 发射方向是零向量，已按向右处理。');
            this.direction.set(1, 0);
        } else {
            this.direction.set(directionX / length, directionY / length);
        }

        // 贴图默认朝右，朝左飞时把节点水平镜像。
        this.node.setScale(this.direction.x < 0 ? -1 : 1, 1, 1);

        this.remainingLife = this.lifetime;
    }

    /**
     * 每帧推进位置。
     *
     * 没发射（remainingLife 为 0）时什么都不做，
     * 所以这个组件挂在预制体上被预览、被复用都不会乱飞。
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
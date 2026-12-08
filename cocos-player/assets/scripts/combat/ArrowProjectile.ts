/**
 * ArrowProjectile.ts
 * ------------------------------------------------------------
 * 飞行中的箭矢。
 *
 * 挂在“箭矢预制体”的根节点上，由 ArrowLauncher 在放箭时实例化并调用 launch()。
 *
 * 它只负责两件事：
 * 1. 沿给定方向匀速平移节点；
 * 2. 超出存活时间后自行销毁，避免飞出屏幕的箭矢越积越多。
 *
 * 后续要做命中判定，可以在这里加碰撞回调，
 * 或者另外挂一个碰撞组件，命中时调用 destroy()。
 */

import { _decorator, Component, Vec2, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ArrowProjectile')
export class ArrowProjectile extends Component {
    /** 飞行速度，单位与节点坐标一致。 */
    @property({
        tooltip: '飞行速度，单位与节点坐标一致',
    })
    public speed = 900;

    /** 最长存活时间，单位秒。超时自动销毁。 */
    @property({
        tooltip: '最长存活时间（秒），超时后自动销毁',
    })
    public lifetime = 1.5;

    /** 归一化后的飞行方向。默认朝右。 */
    private readonly direction = new Vec2(1, 0);

    /** 剩余存活时间；为 0 表示尚未发射或已结束。 */
    private remainingLife = 0;

    /** 复用临时向量，避免每帧 new Vec3。 */
    private readonly tempPosition = new Vec3();

    /**
     * 发射。
     *
     * 传入方向不需要是单位向量，方法内部会做归一化，
     * 保证斜向飞行的速度不会变快。
     * @param direction 飞行方向，例如 (1, 0) 向右、(-1, 0) 向左。
     */
    public launch(direction: Vec2): void {
        const length = Math.hypot(direction.x, direction.y);

        if (length === 0) {
            // 方向为零向量时无法归一化，按向右处理，避免箭矢原地不动。
            this.direction.set(1, 0);
        } else {
            this.direction.set(direction.x / length, direction.y / length);
        }

        // 箭矢贴图默认朝右，朝左飞行时水平翻转。
        if (this.direction.x !== 0) {
            this.node.setScale(this.direction.x < 0 ? -1 : 1, 1, 1);
        }

        this.remainingLife = this.lifetime;
    }

    /**
     * 每帧推进位置。
     * 未发射（remainingLife 为 0）时不移动，方便预制体复用到其他场合。
     * @param dt 帧间隔，单位秒。
     */
    protected update(dt: number): void {
        if (this.remainingLife <= 0) {
            return;
        }

        this.remainingLife -= dt;

        if (this.remainingLife <= 0) {
            this.node.destroy();
            return;
        }

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += this.direction.x * this.speed * dt;
        this.tempPosition.y += this.direction.y * this.speed * dt;
        this.node.setPosition(this.tempPosition);
    }
}
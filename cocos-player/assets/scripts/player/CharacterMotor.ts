/**
 * CharacterMotor.ts
 * ------------------------------------------------------------
 * 角色移动与朝向模块。
 *
 * 状态机只告诉移动器“向左、向右还是停止”，不直接操作节点坐标。
 * 这样可以在不修改状态机的情况下切换：
 * - 直接坐标移动；
 * - RigidBody2D 物理移动；
 * - 后续加入跳跃、冲刺、击退等移动能力。
 */

import { _decorator, Component, Enum, Node, RigidBody2D, Vec2, Vec3 } from 'cc';
import { MovementMode } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('CharacterMotor')
export class CharacterMotor extends Component {
    /**
     * 视觉节点。
     * 推荐把 Sprite 和 Animation 放在 Visual 子节点上，
     * 朝向翻转只修改 Visual.scale，不影响根节点的碰撞体和物理位置。
     */
    @property({
        type: Node,
        tooltip: '视觉节点；朝向翻转作用于此节点，避免影响物理碰撞体',
    })
    public visual: Node | null = null;

    /** 物理模式使用的刚体；不指定时自动从当前节点获取。 */
    @property({
        type: RigidBody2D,
        tooltip: '物理模式下使用的刚体；未指定时自动从当前节点获取',
    })
    public body: RigidBody2D | null = null;

    /** 移动模式：坐标移动或物理速度移动。 */
    @property({
        type: Enum(MovementMode),
        tooltip: '移动实现方式',
    })
    public movementMode: MovementMode = MovementMode.Transform;

    /** 当前朝向：1 右，-1 左。 */
    private facing = 1;

    /** 复用临时向量，避免每帧 new Vec3 产生额外垃圾对象。 */
    private readonly tempPosition = new Vec3();

    /** 物理组件缺失时只警告一次，避免每帧刷日志。 */
    private physicsWarningShown = false;

    protected onLoad(): void {
        if (!this.visual) {
            this.visual = this.node;
        }

        if (this.movementMode === MovementMode.Physics && !this.body) {
            this.body = this.getComponent(RigidBody2D);
        }
    }

    /** 当前朝向。 */
    public get currentFacing(): number {
        return this.facing;
    }

    /**
     * 设置角色朝向。
     * @param direction 水平方向，只处理 -1 和 1；0 不改变朝向。
     */
    public setFacing(direction: number): void {
        if (direction === 0 || direction === this.facing) {
            return;
        }

        this.facing = direction;

        // 横向翻转视觉节点。Cocos 中 scale.x 为负数时，图片会左右镜像。
        this.visual?.setScale(direction, 1, 1);
    }

    /**
     * 执行二维移动。
     * @param moveX 水平方向：-1 左、0 无输入、1 右。
     * @param moveY 垂直方向：-1 下、0 无输入、1 上。
     * @param dt 帧间隔，单位秒。
     * @param speed 移动速度。
     */
    public move(moveX: number, moveY: number, dt: number, speed: number): void {
        if (moveX === 0 && moveY === 0) {
            this.stopHorizontal();
            return;
        }

        if (speed <= 0) {
            return;
        }

        // 斜向移动时向量长度会变成 sqrt(2)，这里归一化，避免斜向速度变快。
        const length = Math.hypot(moveX, moveY);
        if (length > 1) {
            moveX /= length;
            moveY /= length;
        }

        // 只有存在水平输入时才翻转角色；纯上下移动保持当前朝向。
        if (moveX !== 0) {
            this.setFacing(moveX);
        }

        if (this.movementMode === MovementMode.Physics) {
            this.moveByPhysics(moveX, moveY, speed);
            return;
        }

        this.moveByTransform(moveX, moveY, dt, speed);
    }

    /**
     * 停止水平速度。
     * 物理模式下只把 X 速度清零；如果当前没有垂直输入，则同时停止 Y 速度。
     * 若后续接入重力/跳跃，可在垂直输入为 0 时保留刚体原有 Y 速度。
     */
    public stopHorizontal(): void {
        if (this.movementMode !== MovementMode.Physics || !this.body) {
            return;
        }

        const velocity = this.body.linearVelocity;
        this.body.linearVelocity = new Vec2(0, velocity.y);
    }

    /** 直接修改节点坐标的移动方式。 */
    private moveByTransform(
        moveX: number,
        moveY: number,
        dt: number,
        speed: number,
    ): void {
        // 先读取当前坐标，再修改 X/Y，最后写回节点。
        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += moveX * speed * dt;
        this.tempPosition.y += moveY * speed * dt;
        this.node.setPosition(this.tempPosition);
    }

    /** 使用刚体速度的移动方式。 */
    private moveByPhysics(
        moveX: number,
        moveY: number,
        speed: number,
    ): void {
        if (!this.body) {
            if (!this.physicsWarningShown) {
                console.warn(
                    '[CharacterMotor] 已选择 Physics 模式，但未找到 RigidBody2D。',
                );
                this.physicsWarningShown = true;
            }
            return;
        }

        const velocity = this.body.linearVelocity;

        // 有垂直输入时覆盖 Y 速度；没有垂直输入时保留原 Y 速度，便于重力和跳跃继续生效。
        const nextY = moveY !== 0 ? moveY * speed : velocity.y;
        this.body.linearVelocity = new Vec2(moveX * speed, nextY);
    }
}

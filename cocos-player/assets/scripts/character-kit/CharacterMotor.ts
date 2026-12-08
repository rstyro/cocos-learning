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

import {
    _decorator,
    Component,
    Enum,
    Node,
    RigidBody2D,
    UITransform,
    Vec2,
    Vec3,
    view,
} from 'cc';
import { MovementMode } from './CharacterTypes';

const { ccclass, property } = _decorator;

/** 移动范围，坐标空间与角色节点自身的局部坐标一致。 */
interface MoveBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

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

    /**
     * 是否把角色限制在父节点（通常是 Canvas）的可视区域内。
     * 打开后角色走到画面边缘会被挡住，不会走出屏幕。
     */
    @property({
        tooltip: '是否把角色限制在父节点（通常是 Canvas）的可视区域内',
    })
    public limitToScreen = true;

    /**
     * 屏幕边缘额外留白（像素）。
     * 数值越大，角色停下时离画面边缘越远。
     */
    @property({
        tooltip: '屏幕边缘额外留白（像素），越大离画面边缘越远',
        range: [0, 300, 1],
    })
    public screenPadding = 0;

    /** 当前朝向：1 右，-1 左。 */
    private facing = 1;

    /** 计算好的移动范围；父节点没有 UITransform 时为 null。 */
    private bounds: MoveBounds | null = null;

    /** 计算边界时父节点的尺寸，用来发现运行时的分辨率变化。 */
    private boundsWidth = 0;

    private boundsHeight = 0;

    /** 缓存父节点与视觉节点的 UITransform，避免每帧 getComponent。 */
    private parentTransform: UITransform | null = null;

    private visualTransform: UITransform | null = null;

    /** 边界计算失败时只提示一次，避免每帧刷日志。 */
    private boundsWarningShown = false;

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

        this.refreshBounds();

        // 出生点如果落在画面外，开局先拉回边界内。
        this.node.getPosition(this.tempPosition);
        this.clampPosition(this.tempPosition);
        this.node.setPosition(this.tempPosition);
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

        // 越界就把坐标夹回可视区域，角色因此停在画面边缘。
        this.clampPosition(this.tempPosition);
        this.node.setPosition(this.tempPosition);
    }

    /**
     * 物理模式下节点坐标由刚体驱动，这里在物理步进之后再夹一次边界。
     * 撞到边界时顺手把水平速度清零，避免刚体一直顶着边界抖动。
     */
    protected lateUpdate(): void {
        if (!this.limitToScreen || this.movementMode !== MovementMode.Physics) {
            return;
        }

        this.node.getPosition(this.tempPosition);
        const beforeX = this.tempPosition.x;
        const beforeY = this.tempPosition.y;

        this.clampPosition(this.tempPosition);

        if (this.tempPosition.x !== beforeX || this.tempPosition.y !== beforeY) {
            this.node.setPosition(this.tempPosition);
            this.stopHorizontal();
        }
    }

    /** 重新计算可视区域边界；改了分辨率或 Canvas 尺寸后可以手动调用。 */
    public refreshBounds(): void {
        this.bounds = this.limitToScreen ? this.computeBounds() : null;
    }

    /**
     * 按父节点（通常是 Canvas）的可视矩形算出角色中心可到达的范围。
     * 计算时会扣掉角色自身占的半个身位，所以贴边时不会露出半个身子。
     * @returns 移动范围；父节点信息不可用时返回 null。
     */
    private computeBounds(): MoveBounds | null {
        const parent = this.node.parent;

        if (!this.parentTransform) {
            this.parentTransform = parent ? parent.getComponent(UITransform) : null;
        }

        const parentTransform = this.parentTransform;

        let width = 0;
        let height = 0;
        let anchorX = 0.5;
        let anchorY = 0.5;

        if (parentTransform) {
            width = parentTransform.contentSize.width;
            height = parentTransform.contentSize.height;
            anchorX = parentTransform.anchorPoint.x;
            anchorY = parentTransform.anchorPoint.y;
        } else {
            // 父节点不是 UI 节点时退回屏幕可视尺寸，避免完全失去限制。
            const size = view.getVisibleSize();
            width = size.width;
            height = size.height;

            if (!this.boundsWarningShown) {
                console.warn(
                    '[CharacterMotor] 父节点没有 UITransform，改用屏幕可视尺寸作为移动边界。',
                );
                this.boundsWarningShown = true;
            }
        }

        if (width <= 0 || height <= 0) {
            return null;
        }

        // 父节点局部坐标下的可视范围。
        const parentMinX = -width * anchorX;
        const parentMaxX = width * (1 - anchorX);
        const parentMinY = -height * anchorY;
        const parentMaxY = height * (1 - anchorY);

        // 角色自身占的半宽/半高，按视觉节点的尺寸、锚点和缩放换算。
        const visualNode = this.visual ?? this.node;

        if (!this.visualTransform) {
            this.visualTransform = visualNode.getComponent(UITransform);
        }

        const visualTransform = this.visualTransform;

        let halfLeft = 0;
        let halfRight = 0;
        let halfBottom = 0;
        let halfTop = 0;

        if (visualTransform) {
            const visualWidth =
                visualTransform.contentSize.width * Math.abs(visualNode.scale.x);
            const visualHeight =
                visualTransform.contentSize.height * Math.abs(visualNode.scale.y);
            const visualAnchorX = visualTransform.anchorPoint.x;
            const visualAnchorY = visualTransform.anchorPoint.y;
            const offsetX = visualNode.position.x;
            const offsetY = visualNode.position.y;

            halfLeft = visualWidth * visualAnchorX + offsetX;
            halfRight = visualWidth * (1 - visualAnchorX) - offsetX;
            halfBottom = visualHeight * visualAnchorY + offsetY;
            halfTop = visualHeight * (1 - visualAnchorY) - offsetY;
        }

        const minX = parentMinX + halfLeft + this.screenPadding;
        const maxX = parentMaxX - halfRight - this.screenPadding;
        const minY = parentMinY + halfBottom + this.screenPadding;
        const maxY = parentMaxY - halfTop - this.screenPadding;

        // 留白给得过大时上下限会反过来，这里退化成“钉在正中”。
        const centerX = (parentMinX + parentMaxX) * 0.5;
        const centerY = (parentMinY + parentMaxY) * 0.5;

        this.boundsWidth = width;
        this.boundsHeight = height;

        return {
            minX: minX <= maxX ? minX : centerX,
            maxX: minX <= maxX ? maxX : centerX,
            minY: minY <= maxY ? minY : centerY,
            maxY: minY <= maxY ? maxY : centerY,
        };
    }

    /**
     * 把坐标夹进可视区域。
     * @param position 待修正的坐标，原地修改。
     */
    private clampPosition(position: Vec3): void {
        if (!this.limitToScreen) {
            return;
        }

        // 运行时才打开限制、或画布尺寸变了（不同分辨率），这里补算一次。
        const parentSize = this.parentTransform?.contentSize;
        const sizeChanged =
            !!parentSize &&
            (parentSize.width !== this.boundsWidth ||
                parentSize.height !== this.boundsHeight);

        if (!this.bounds || sizeChanged) {
            this.refreshBounds();
        }

        const bounds = this.bounds;

        if (!bounds) {
            return;
        }

        position.x = Math.min(bounds.maxX, Math.max(bounds.minX, position.x));
        position.y = Math.min(bounds.maxY, Math.max(bounds.minY, position.y));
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

/**
 * CharacterMotor.ts
 * ------------------------------------------------------------
 * 移动与朝向。
 *
 * 三个要点：
 * 1. 朝向只改 Visual 缩放的**符号**，保留它原本的绝对缩放；
 * 2. 屏幕边界按“节点缩放 × 视觉缩放”算，换角色改了 visualScale 也准；
 * 3. 移动方式只有一份配置（本组件），曾经 Config 上还有一份重复字段，
 *    出现过“改了配置没反应”，已经删掉。
 *
 * 边界算法刻意做了一层简化：假定视觉节点锚点居中（2D 角色几乎都是），
 * 于是半身位 = 尺寸 × 缩放 ÷ 2。要支持偏移/非居中锚点再另外算，
 * 不值得为少数情况让每个读代码的人先看懂四个 half 值。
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

/** 移动范围，坐标空间是角色节点的父节点局部坐标。 */
interface MoveBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

@ccclass('CharacterMotor')
export class CharacterMotor extends Component {
    /** 视觉节点；翻转作用于此节点，避免影响根节点的碰撞体。 */
    @property({
        type: Node,
        tooltip: '视觉节点；朝向翻转作用于此节点；留空则用当前节点',
    })
    public visual: Node | null = null;

    /** 物理模式使用的刚体；不指定时自动从当前节点获取。 */
    @property({
        type: RigidBody2D,
        tooltip: '物理模式使用的刚体；未指定时自动获取',
    })
    public body: RigidBody2D | null = null;

    /** 移动方式：改坐标或推刚体速度。这是移动方式的唯一来源。 */
    @property({
        type: Enum(MovementMode),
        tooltip: '移动实现方式：直接改坐标或使用 RigidBody2D',
    })
    public movementMode: MovementMode = MovementMode.Transform;

    /** 是否把角色限制在父节点（通常是 Canvas）的可视区域内。 */
    @property({
        tooltip: '是否限制在父节点（通常是 Canvas）的可视区域内',
    })
    public limitToScreen = true;

    /** 屏幕边缘额外留白（像素）。 */
    @property({
        tooltip: '屏幕边缘额外留白（像素），越大离边缘越远',
        range: [0, 300, 1],
    })
    public screenPadding = 0;

    /** 当前朝向：1 右，-1 左。 */
    private facing = 1;

    /** Visual 的基准缩放（取绝对值），翻转只改符号。 */
    private readonly baseScale = new Vec3(1, 1, 1);

    /** 基准缩放是否已采样。 */
    private baseScaleReady = false;

    /** 计算好的移动范围；拿不到父节点尺寸时为 null。 */
    private bounds: MoveBounds | null = null;

    /** 算边界时用的父节点尺寸与有效缩放，用来发现尺寸/体型变化。 */
    private boundsWidth = 0;

    private boundsHeight = 0;

    private boundsScaleX = 0;

    private boundsScaleY = 0;

    /** 缓存父节点的 UITransform，避免每帧 getComponent。 */
    private parentUi: UITransform | null = null;

    /** 复用的临时坐标，避免每帧 new Vec3。 */
    private readonly tempPosition = new Vec3();

    /** 击退剩余位移（像素）。 */
    private recoilRemain = 0;

    /** 击退方向：1 右、-1 左、0 无。 */
    private recoilDirection = 0;

    /** 绑定失败只提示一次，避免每帧刷日志。 */
    private warned = false;

    protected onLoad(): void {
        if (!this.visual) {
            this.visual = this.node;
        }

        if (this.movementMode === MovementMode.Physics && !this.body) {
            this.body = this.getComponent(RigidBody2D);
        }

        this.refreshVisualScale();
        this.refreshBounds();

        // 出生点在画面外时先拉回来。
        this.node.getPosition(this.tempPosition);
        this.clampPosition(this.tempPosition);
        this.node.setPosition(this.tempPosition);
    }

    /** 当前朝向。 */
    public get currentFacing(): number {
        return this.facing;
    }

    /**
     * 重新采样视觉节点的基准缩放。
     *
     * 换角色会改根节点缩放（visualScale），此时必须调用，
     * 否则下一次翻转会把新的体型又抹成 ±1。
     */
    public refreshVisualScale(): void {
        const scale = (this.visual ?? this.node).scale;

        this.baseScale.set(
            Math.abs(scale.x) || 1,
            Math.abs(scale.y) || 1,
            Math.abs(scale.z) || 1,
        );
        this.baseScaleReady = true;
    }

    /**
     * 设置朝向。
     * @param direction 水平方向；只取符号，0 不改变朝向。
     */
    public setFacing(direction: number): void {
        if (direction === 0) {
            return;
        }

        const next = direction > 0 ? 1 : -1;

        if (next === this.facing) {
            return;
        }

        this.facing = next;

        if (!this.baseScaleReady) {
            this.refreshVisualScale();
        }

        // 只改符号，保留 Visual 原本的缩放绝对值。
        (this.visual ?? this.node).setScale(
            this.baseScale.x * next,
            this.baseScale.y,
            this.baseScale.z,
        );
    }

    /**
     * 按当前朝向立刻重刷一次镜像。
     *
     * 换美术（改 visual 或改体型缩放）之后必须调用：
     * 那一瞬间缩放会被写成正数，而 facing 已经记住方向，setFacing 会去重不再翻转，
     * 结果就是“只有一边朝错”。
     */
    public applyFacingNow(): void {
        this.refreshVisualScale();

        const target = this.visual ?? this.node;

        target.setScale(this.baseScale.x * this.facing, this.baseScale.y, this.baseScale.z);
    }

    /**
     * 执行二维移动。
     * @param moveX 水平方向：-1 左、0 无、1 右。
     * @param moveY 垂直方向：-1 下、0 无、1 上。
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

        // 斜向要归一化，否则 √2 倍速。
        let x = moveX;
        let y = moveY;
        const length = Math.hypot(x, y);

        if (length > 1) {
            x /= length;
            y /= length;
        }

        // 只有水平输入才翻转；纯上下移动保持朝向。
        if (x !== 0) {
            this.setFacing(x);
        }

        if (this.movementMode === MovementMode.Physics) {
            this.moveByPhysics(x, y, speed);
            return;
        }

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += x * speed * dt;
        this.tempPosition.y += y * speed * dt;
        this.clampPosition(this.tempPosition);
        this.node.setPosition(this.tempPosition);
    }

    /** 停止水平速度；Transform 模式没有持续速度，是空操作。 */
    public stopHorizontal(): void {
        if (this.movementMode !== MovementMode.Physics || !this.body) {
            return;
        }

        this.body.linearVelocity = new Vec2(0, this.body.linearVelocity.y);
    }

    /**
     * 施加一次击退。
     *
     * 击退不改速度、不改移动逻辑，只是在 update 里额外推一段固定距离，
     * 所以它和 AI 的追击不会互相打断——被打的人会先被推一下，然后继续走。
     * @param direction 方向：正为右、负为左、0 无效。
     * @param distance 推开的距离（像素）。
     */
    public applyRecoil(direction: number, distance = 12): void {
        const sign = direction === 0 ? 0 : direction > 0 ? 1 : -1;

        if (sign === 0 || distance <= 0) {
            return;
        }

        this.recoilDirection = sign;
        this.recoilRemain = distance;
    }

    /**
     * 处理击退位移。
     * @param dt 帧间隔，单位秒。
     */
    protected update(dt: number): void {
        if (this.recoilRemain <= 0 || this.recoilDirection === 0) {
            return;
        }

        // 固定 240 像素/秒：击退是“一下一下”的，不是慢慢滑走。
        const step = Math.min(this.recoilRemain, 240 * dt);

        this.recoilRemain -= step;

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += this.recoilDirection * step;
        this.clampPosition(this.tempPosition);
        this.node.setPosition(this.tempPosition);

        if (this.recoilRemain <= 0) {
            this.recoilDirection = 0;
        }
    }

    /** 重新计算边界；改了分辨率、Canvas 尺寸或角色缩放后调用。 */
    public refreshBounds(): void {
        this.bounds = this.limitToScreen ? this.computeBounds() : null;
    }

    /**
     * 物理模式下坐标由刚体驱动，这里在物理步进后兜底夹一次边界。
     *
     * 注意：直接改节点坐标属于纠偏手段；要严格物理正确，
     * 应该把边界做成静态碰撞体，让刚体自己撞停。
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

    /**
     * 按父节点可视矩形算出角色中心的可达范围。
     * @returns 移动范围；尺寸不可用时 null。
     */
    private computeBounds(): MoveBounds | null {
        const parent = this.node.parent;

        // 父节点被换掉时缓存失效。
        if (this.parentUi && this.parentUi.node !== parent) {
            this.parentUi = null;
        }

        if (!this.parentUi) {
            this.parentUi = parent ? parent.getComponent(UITransform) : null;
        }

        const parentUi = this.parentUi;

        let width = 0;
        let height = 0;
        let anchorX = 0.5;
        let anchorY = 0.5;

        if (parentUi) {
            width = parentUi.contentSize.width;
            height = parentUi.contentSize.height;
            anchorX = parentUi.anchorPoint.x;
            anchorY = parentUi.anchorPoint.y;
        } else {
            const size = view.getVisibleSize();
            width = size.width;
            height = size.height;

            if (!this.warned) {
                console.warn(
                    '[CharacterMotor] 父节点没有 UITransform，改用屏幕可视尺寸作为边界。',
                );
                this.warned = true;
            }
        }

        if (width <= 0 || height <= 0) {
            return null;
        }

        // 角色半身位：视觉尺寸 × 有效缩放 ÷ 2（假定锚点居中）。
        const visual = this.visual ?? this.node;
        const visualUi = visual.getComponent(UITransform);
        const scaleX = this.effectiveScaleX();
        const scaleY = this.effectiveScaleY();
        const halfWidth = visualUi ? (visualUi.contentSize.width * scaleX) / 2 : 0;
        const halfHeight = visualUi ? (visualUi.contentSize.height * scaleY) / 2 : 0;

        const padding = this.screenPadding;

        this.boundsWidth = width;
        this.boundsHeight = height;
        this.boundsScaleX = scaleX;
        this.boundsScaleY = scaleY;

        return {
            minX: -width * anchorX + halfWidth + padding,
            maxX: width * (1 - anchorX) - halfWidth - padding,
            minY: -height * anchorY + halfHeight + padding,
            maxY: height * (1 - anchorY) - halfHeight - padding,
        };
    }

    /** 有效水平缩放：根节点缩放 × 视觉节点缩放。 */
    private effectiveScaleX(): number {
        const nodeScale = Math.abs(this.node.scale.x) || 1;
        const visual = this.visual;

        if (!visual || visual === this.node) {
            return nodeScale;
        }

        return nodeScale * (Math.abs(visual.scale.x) || 1);
    }

    /** 有效垂直缩放：根节点缩放 × 视觉节点缩放。 */
    private effectiveScaleY(): number {
        const nodeScale = Math.abs(this.node.scale.y) || 1;
        const visual = this.visual;

        if (!visual || visual === this.node) {
            return nodeScale;
        }

        return nodeScale * (Math.abs(visual.scale.y) || 1);
    }

    /**
     * 把坐标夹进可达范围。
     * @param position 待修正的坐标，原地修改。
     */
    private clampPosition(position: Vec3): void {
        if (!this.limitToScreen) {
            return;
        }

        // 分辨率变了、换角色改了体型，都要重算一次。
        const parentSize = this.parentUi?.contentSize;
        const restartNeeded =
            !!parentSize &&
            (parentSize.width !== this.boundsWidth ||
                parentSize.height !== this.boundsHeight ||
                this.boundsScaleX !== this.effectiveScaleX() ||
                this.boundsScaleY !== this.effectiveScaleY());

        if (!this.bounds || restartNeeded) {
            this.refreshBounds();
        }

        const bounds = this.bounds;

        if (!bounds) {
            return;
        }

        position.x = Math.min(bounds.maxX, Math.max(bounds.minX, position.x));
        position.y = Math.min(bounds.maxY, Math.max(bounds.minY, position.y));
    }

    /**
     * 用刚体速度移动。
     * @param moveX 水平方向。
     * @param moveY 垂直方向。
     * @param speed 移动速度。
     */
    private moveByPhysics(moveX: number, moveY: number, speed: number): void {
        if (!this.body) {
            if (!this.warned) {
                console.warn('[CharacterMotor] 选了 Physics 模式但没找到 RigidBody2D。');
                this.warned = true;
            }
            return;
        }

        // 没有垂直输入时保留原 Y 速度，方便重力和跳跃继续生效。
        const nextY = moveY !== 0 ? moveY * speed : this.body.linearVelocity.y;

        this.body.linearVelocity = new Vec2(moveX * speed, nextY);
    }
}
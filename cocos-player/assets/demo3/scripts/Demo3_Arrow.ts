import { _decorator, Component, Node, UITransform, Vec2 } from 'cc';
import { CombatRegistry, Faction } from './Demo3_Combat';

const { ccclass, property } = _decorator;

/**
 * 发射参数。用对象而不是一长串位置参数，是因为每支箭要带的东西不一样：
 * 玩家的箭要报命中数，BOSS 的箭不需要；以后加穿透、弹道也往这里加。
 */
export interface ArrowLaunchOptions {
    /** 飞行速度（像素/秒），不传就用预制体上的默认值。 */
    speed?: number;

    /** 阵营，决定这支箭去撞哪一边，默认 player。 */
    faction?: Faction;

    /** 命中伤害，不传就用预制体上的默认值。 */
    damage?: number;

    /** 命中回调，命中即触发一次（回收前）。 */
    onHit?: () => void;

    /** 最大飞行距离（像素）。飞满这段距离还没打中就消失；不传则用预制体上的 maxDistance。 */
    range?: number;
}

/**
 * Demo3_Arrow
 * ------------------------------------------------------------
 * 一支箭。玩家和 BOSS 用的是**同一个预制体**，靠 `launch()` 传入的阵营区分敌我：
 * 阵营是 player 的箭只查 enemy 名册，反之亦然——所以箭永远不会打到放箭的人。
 *
 * 命中判定用箭尖而不是节点中心：箭的贴图是横向的，中心比箭头靠后半个箭身，
 * 用中心会明显"扎进靶子里才算中"。箭尖 = 位置 + 方向 × tipLength。
 *
 * 四个回收出口（缺一个都会漏节点）：
 * 1. 打中人 → 交还对象池；
 * 2. 飞满射程没打中 → 交还对象池；
 * 3. 飞出父节点边界 → 交还对象池；
 * 4. 存活超时 → 交还对象池。
 * 第 3 条比第 4 条重要：只靠超时的话，高攻速时屏幕外会堆一大片"还活着"的箭。
 * 第 2 条是"攻击范围"的落点：射程由发射方传进来（玩家 700、BOSS 640），
 * 箭自己不知道谁是射手，只知道自己该飞多远。
 */
@ccclass('Demo3_Arrow')
export class Demo3_Arrow extends Component {
    /** 默认飞行速度（像素/秒）。launch 时可以覆盖。 */
    @property({ tooltip: '飞行速度（像素/秒）' })
    public speed = 900;

    /** 存活时间（秒）。超时自动回收，防止漏网之箭永远活着。 */
    @property({ tooltip: '存活时间（秒）' })
    public lifetime = 1.6;

    /** 箭尖在节点中心前方多远，命中点从这里算。 */
    @property({ tooltip: '箭尖前伸长度（像素）' })
    public tipLength = 14;

    /** 判定额外放宽的像素，给视觉和判定之间留点宽容度。 */
    @property({ tooltip: '判定宽容度（像素）' })
    public hitPadding = 6;

    /** 飞出父节点边界多少像素后才回收，避免贴边就被吃掉。 */
    @property({ tooltip: '出界回收余量（像素）' })
    public boundaryPadding = 60;

    /** 默认最大飞行距离（像素），0 表示不限。launch 时可以覆盖。 */
    @property({ tooltip: '最大飞行距离（像素），0 表示不限' })
    public maxDistance = 0;

    /** 飞行方向（单位向量）。 */
    private readonly direction = new Vec2(1, 0);

    /** 这支箭属于哪一边。 */
    private faction: Faction = 'player';

    /** 打中后给对方多少伤害。 */
    private damage = 10;

    /** 剩余存活时间。 */
    private remaining = 0;

    /** 射程上限（像素），0 表示不限。 */
    private limit = 0;

    /** 已经飞了多远，用于判断是否飞出射程。 */
    private traveled = 0;

    /** 父节点的可视区域，发射时缓存一次。 */
    private bounds: UITransform | null = null;

    /** 回收回调，由发射方注入（一般指向自己的对象池）。 */
    private recycler: ((node: Node) => void) | null = null;

    /** 命中回调，由发射方注入（玩家用它累计命中数）。 */
    private hitNotify: (() => void) | null = null;

    /**
     * 发射。
     * @param directionX 方向向量的 x 分量，不必归一化。
     * @param directionY 方向向量的 y 分量。
     * @param options 速度 / 阵营 / 伤害 / 命中回调。
     */
    public launch(directionX: number, directionY: number, options: ArrowLaunchOptions = {}): void {
        const length = Math.hypot(directionX, directionY);

        if (length > 0.0001) {
            this.direction.set(directionX / length, directionY / length);
        } else {
            // 方向退化（两个分量都是 0）时给个默认朝向，别让箭原地不动。
            this.direction.set(1, 0);
        }

        this.speed = options.speed ?? this.speed;
        this.faction = options.faction ?? 'player';
        this.damage = options.damage ?? this.damage;
        this.hitNotify = options.onHit ?? null;
        this.limit = options.range ?? this.maxDistance;
        this.traveled = 0;
        this.remaining = this.lifetime;
        this.bounds = this.node.parent ? this.node.parent.getComponent(UITransform) : null;

        this.updateAim();
    }

    /**
     * 注入回收回调。
     *
     * 用回调而不是直接依赖对象池，是为了让"谁发箭谁回收"这件事留在发射方，
     * 箭本身不需要知道自己是从池子里拿的还是现场 new 的。
     * @param callback 回收函数。
     */
    public setRecycler(callback: ((node: Node) => void) | null): void {
        this.recycler = callback;
    }

    protected update(deltaTime: number): void {
        const step = this.speed * deltaTime;
        const position = this.node.position;

        this.node.setPosition(
            position.x + this.direction.x * step,
            position.y + this.direction.y * step,
            position.z,
        );

        this.traveled += step;

        // 先判命中再判射程：正好卡在射程尽头上打中的箭，算它中。
        if (this.tryHit()) {
            return;
        }

        if (this.isOutOfRange()) {
            this.recycle();
            return;
        }

        if (this.isOutOfBounds()) {
            this.recycle();
            return;
        }

        this.remaining -= deltaTime;

        if (this.remaining <= 0) {
            this.recycle();
        }
    }

    /** 是否已经飞满射程。射程内没打中人，箭就到这里散掉。 */
    private isOutOfRange(): boolean {
        return this.limit > 0 && this.traveled >= this.limit;
    }

    /** 用箭尖去撞对面阵营，撞到就结算伤害并回收。 */
    private tryHit(): boolean {
        const position = this.node.position;
        const tipX = position.x + this.direction.x * this.tipLength;
        const tipY = position.y + this.direction.y * this.tipLength;
        const victim = CombatRegistry.hitAt(this.opposite(), tipX, tipY, this.hitPadding);

        if (!victim) {
            return false;
        }

        victim.takeHit(this.damage);

        const notify = this.hitNotify;
        this.hitNotify = null;

        if (notify) {
            notify();
        }

        this.recycle();

        return true;
    }

    /** 对面的阵营。 */
    private opposite(): Faction {
        return this.faction === 'player' ? 'enemy' : 'player';
    }

    /** 是否已经飞出父节点的可视区域。 */
    private isOutOfBounds(): boolean {
        if (!this.bounds) {
            return false;
        }

        const size = this.bounds.contentSize;
        const position = this.node.position;
        const halfWidth = size.width * 0.5 + this.boundaryPadding;
        const halfHeight = size.height * 0.5 + this.boundaryPadding;

        return Math.abs(position.x) > halfWidth || Math.abs(position.y) > halfHeight;
    }

    /** 按方向摆正角度与朝向。箭头默认朝右，朝左时镜像并补 180°。 */
    private updateAim(): void {
        const theta = Math.atan2(this.direction.y, this.direction.x);

        if (this.direction.x < 0) {
            this.node.setScale(-1, 1, 1);
            this.node.angle = theta * (180 / Math.PI) - 180;
            return;
        }

        this.node.setScale(1, 1, 1);
        this.node.angle = theta * (180 / Math.PI);
    }

    /** 交还对象池；没有注入回调就直接销毁。 */
    private recycle(): void {
        const callback = this.recycler;
        this.recycler = null;

        if (callback) {
            callback(this.node);
            return;
        }

        this.node.destroy();
    }
}

import {
    _decorator,
    Animation,
    AnimationState,
    Color,
    Component,
    EventKeyboard,
    Input,
    input,
    instantiate,
    KeyCode,
    Label,
    Node,
    NodePool,
    Prefab,
    UITransform,
    Vec3,
    view,
} from 'cc';
import { Demo2_Arrow } from './Demo2_Arrow';
import { Demo2_Target } from './Demo2_Target';

const { ccclass, property } = _decorator;

/**
 * Demo2：在 Demo1 的「移动 + 攻击」骨架上，加上弓箭、攻速与数量。
 *
 * 核心改造：把攻击从「动画驱动」换成「冷却驱动」
 * ------------------------------------------------------------
 * Demo1 里 `isAttacking` 是被 Animation 的 FINISHED 事件解锁的，
 * 等于把「能不能再射」绑死在动画时长上。一旦攻速快过动画，
 * FINISHED 永远赶不上下一次按键，角色就会永久卡在攻击态，再也射不出箭。
 *
 * Demo2 的分工变成：
 * - `attackCooldown` 唯一决定「什么时候能再射」；
 * - 动画只是表现：每射一发就把 attack 剪辑从头播一次，
 *   播放速度按 `剪辑时长 / 射击间隔` 缩放，攻速越快动作越利索；
 * - FINISHED 只负责把 `isAttacking` 复位，让停手后能回到 idle / walk。
 *
 * 数量怎么加
 * ------------------------------------------------------------
 * 箭矢脚本收的是方向向量而不是「左/右」，所以一次齐射只要算出每支箭的角度：
 * 角度 = 基准角 + (i - (n-1)/2) × 散布角，
 * 再把 (cos, sin) 传进去。单发时散布角自然退化为 0，就是 Demo1 的水平直射。
 *
 * 节点约定（与 Demo1 一致）
 * ------------------------------------------------------------
 * Player2（逻辑根节点，本脚本挂这里）
 * └── Visual（UITransform + Sprite + Animation）
 *
 * 按键
 * ------------------------------------------------------------
 * WASD / 方向键：移动
 * J / 空格：按住连射（松手停）
 * 1：攻速 +（射击间隔 × attackSpeedStep）
 * 2：箭数 +1
 * 3：重置参数
 */
@ccclass('Demo2')
export class Demo2 extends Component {
    /** 视觉节点：朝向翻转只作用在它身上，根节点始终保持 scale = 1。 */
    @property({
        type: Node,
        tooltip: '视觉节点（Player2 下的 Visual）',
    })
    public visual: Node | null = null;

    /** Visual 节点上的 Animation 组件。 */
    @property({
        type: Animation,
        tooltip: 'Visual 上的 Animation 组件',
    })
    public animation: Animation | null = null;

    /** 移动速度，单位：像素/秒。与帧率无关。 */
    @property({
        tooltip: '移动速度（像素/秒）',
        range: [50, 800, 1],
    })
    public speed = 240;

    /** 待机剪辑名，必须和 Animation 组件 Clips 列表里的名字完全一致。 */
    @property({ tooltip: '待机剪辑名' })
    public idleClip = 'archer_idle';

    /** 行走剪辑名。 */
    @property({ tooltip: '行走剪辑名' })
    public walkClip = 'archer_walk';

    /** 攻击剪辑名。 */
    @property({ tooltip: '攻击剪辑名' })
    public attackClip = 'archer_attack';

    /** 攻击期间是否锁住移动；关掉就是「边走边射」。 */
    @property({ tooltip: '攻击期间禁止移动' })
    public lockMoveWhenAttacking = false;

    /** 箭矢预制体；留空则攻击时不射箭。 */
    @property({ type: Prefab, tooltip: '箭矢预制体（assets/demo2/prefabs/Arrow2.prefab）' })
    public arrowPrefab: Prefab | null = null;

    /** 出箭点相对角色中心的水平偏移，会按朝向自动镜像。 */
    @property({ tooltip: '出箭点水平偏移（像素）' })
    public arrowOffsetX = 42;

    /** 出箭点相对角色中心的垂直偏移。 */
    @property({ tooltip: '出箭点垂直偏移（像素）' })
    public arrowOffsetY = 8;

    /** 攻击动画开始后第几秒放箭，对应「松手帧」，会按播放速度换算成真实时间。 */
    @property({ tooltip: '攻击开始后多少秒放箭（秒）' })
    public arrowReleaseTime = 0.28;

    /** 射击间隔：两发之间隔多少秒。数值越小攻速越快。 */
    @property({
        tooltip: '射击间隔（秒）——越小攻速越快',
        range: [0.08, 3, 0.01],
    })
    public attackInterval = 0.6;

    /** 攻速上限：射击间隔不能短于这个值，防止按下 1 按到出不来箭。 */
    @property({
        tooltip: '射击间隔下限（秒）',
        range: [0.02, 0.5, 0.01],
    })
    public minAttackInterval = 0.08;

    /** 每次按 1 时，射击间隔乘以这个系数：0.85 就是快 15%。 */
    @property({
        tooltip: '每次升级攻速的间隔乘数（0.85 = 快 15%）',
        range: [0.5, 1, 0.01],
    })
    public attackSpeedStep = 0.85;

    /** 每发箭数。 */
    @property({
        tooltip: '每发箭数（散射数量）',
        range: [1, 15, 1],
    })
    public arrowCount = 1;

    /** 箭数上限。 */
    @property({
        tooltip: '箭数上限',
        range: [1, 21, 1],
    })
    public maxArrowCount = 9;

    /**
     * 相邻两支箭之间的夹角，单位度。箭数越多扇形越宽。
     *
     * 默认 18° 是和下面的靶位配套算出来的：靶子摆在 x=250、y=±80，
     * 出箭点到靶心的水平距离约 208 像素，tan(18°) × 208 ≈ 68，
     * 加上出箭点自身 8 像素的抬升，三支箭正好一支打一个。
     */
    @property({
        tooltip: '相邻箭矢夹角（度）',
        range: [0, 45, 1],
    })
    public spreadAngle = 3;

    /** 箭的飞行速度，覆盖预制体上的默认值。 */
    @property({
        tooltip: '箭矢飞行速度（像素/秒）',
        range: [200, 2000, 1],
    })
    public arrowSpeed = 900;

    /** 是否显示左上角的状态面板。 */
    @property({ tooltip: '显示左上角状态面板' })
    public showHud = true;

    /** 左移键：A 或 ←。 */
    private static readonly LEFT_KEYS = [KeyCode.KEY_A, KeyCode.ARROW_LEFT];

    /** 右移键：D 或 →。 */
    private static readonly RIGHT_KEYS = [KeyCode.KEY_D, KeyCode.ARROW_RIGHT];

    /** 上移键：W 或 ↑。 */
    private static readonly UP_KEYS = [KeyCode.KEY_W, KeyCode.ARROW_UP];

    /** 下移键：S 或 ↓。 */
    private static readonly DOWN_KEYS = [KeyCode.KEY_S, KeyCode.ARROW_DOWN];

    /** 当前按住的键。用 Set 存，天然支持同时按多个键。 */
    private readonly pressedKeys = new Set<KeyCode>();

    /** 箭矢对象池：高攻速下每秒可能几十支箭，反复 instantiate/destroy 会抖。 */
    private readonly arrowPool = new NodePool();

    /** 箭矢飞完后的回收逻辑。做成箭头函数，池子和 this 都天然正确。 */
    private readonly arrowRecycler = (node: Node): void => {
        if (this.arrowPool.size() < 80) {
            this.arrowPool.put(node);
            return;
        }

        node.destroy();
    };

    /** 当前朝向：1 右、-1 左。0 是非法值，永远不要往这里写 0。 */
    private facing = 1;

    /** 是否按住攻击键。按住 = 按冷却连续射。 */
    private attackHeld = false;

    /** 是否正在播攻击动画（只影响表现，不再决定能不能射箭）。 */
    private isAttacking = false;

    /** 距离下一发还有多少秒。 */
    private attackCooldown = 0;

    /** 正在播放的剪辑名，用来避免同一剪辑被重复 play（重复 play 会从头开始）。 */
    private currentClip = '';

    /** 角色占的半宽 / 半高，用于边界计算。 */
    private halfBodyWidth = 0;
    private halfBodyHeight = 0;

    /** 父节点（Canvas）的 UITransform，用于算可视范围。 */
    private parentTransform: UITransform | null = null;

    /** 复用临时向量，避免每帧 new Vec3 产生垃圾。 */
    private readonly tempPosition = new Vec3();

    /** 左上角状态文字。 */
    private hudLabel: Label | null = null;

    /** HUD 刷新节流计时，字符串拼接不用每帧做。 */
    private hudTimer = 0;

    /** 只警告一次「没配 arrowPrefab」，别刷屏。 */
    private warnedNoArrow = false;

    /** 开局时的射击间隔，用于重置。 */
    private defaultAttackInterval = 0.6;

    /** 开局时的箭数，用于重置。 */
    private defaultArrowCount = 1;

    protected onLoad(): void {
        // 没在编辑器里拖引用时，按约定的节点名自动找一次。
        if (!this.visual) {
            this.visual = this.node.getChildByName('Visual');
        }

        if (!this.animation && this.visual) {
            this.animation = this.visual.getComponent(Animation);
        }

        this.parentTransform = this.node.parent?.getComponent(UITransform) ?? null;

        this.measureBody();
        this.validateClips();

        // 攻击动画播完要靠这个事件把 isAttacking 复位，必须监听。
        this.animation?.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);

        // 记下开局参数，"3" 键回到这里。
        this.defaultAttackInterval = this.attackInterval;
        this.defaultArrowCount = this.arrowCount;

        // 命中数是静态字段，重开场景不会自动归零，这里手动清一次。
        Demo2_Target.hits = 0;

        if (this.showHud) {
            this.createHud();
        }
    }

    protected onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);

        // 组件被禁用时键可能还按着，不清理会「卡键」：松开后依然一直走。
        this.pressedKeys.clear();
        this.attackHeld = false;

        // 取消还没到点的放箭回调，避免禁用后凭空射出一支箭。
        this.unscheduleAllCallbacks();
    }

    protected onDestroy(): void {
        this.animation?.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.unscheduleAllCallbacks();

        // 池里的箭已经被摘下挂在池子上，Canvas 销毁管不到它们，得自己清。
        this.arrowPool.clear();
    }

    /**
     * 每帧：冷却 → 输入 → 位移 → 动画。
     * @param deltaTime 上一帧到当前帧经过的秒数。
     */
    protected update(deltaTime: number): void {
        // 冷却先走：即使这一帧被锁定移动，射击节奏也不能停。
        this.tickAttack(deltaTime);

        // 攻击中锁移动：跳过移动与状态切换，但射击与动画照旧。
        if (this.isAttacking && this.lockMoveWhenAttacking) {
            this.tickHud(deltaTime);
            return;
        }

        const directionX = this.readAxis(Demo2.LEFT_KEYS, Demo2.RIGHT_KEYS);
        const directionY = this.readAxis(Demo2.DOWN_KEYS, Demo2.UP_KEYS);

        this.setFacing(directionX);
        this.move(directionX, directionY, deltaTime);

        // 攻击动画播到一半时，不允许被 walk / idle 顶掉。
        if (this.isAttacking) {
            this.tickHud(deltaTime);
            return;
        }

        const isMoving = directionX !== 0 || directionY !== 0;
        this.playClip(isMoving ? this.walkClip : this.idleClip);

        this.tickHud(deltaTime);
    }

    /**
     * 推进射击冷却；按住攻击键且冷却到点就开一轮。
     *
     * 注意冷却只在按住时才走：松手立刻归零，
     * 下次按下就是立刻一发，不需要等上一次的间隔走完。
     * @param deltaTime 帧间隔，秒。
     */
    private tickAttack(deltaTime: number): void {
        if (!this.attackHeld) {
            return;
        }

        this.attackCooldown -= deltaTime;

        if (this.attackCooldown > 0) {
            return;
        }

        this.beginShotCycle();
    }

    /**
     * 开始一轮「拉弓 → 放箭」。
     *
     * 这里刻意每次都把攻击剪辑从头 play：
     * 间隔比剪辑短时，动画会被下一次射击打断重来，看起来就是急促连射；
     * 间隔比剪辑长时，`state.speed` 会把动作放慢，一个循环正好等于一发。
     */
    private beginShotCycle(): void {
        const interval = Math.max(this.minAttackInterval, this.attackInterval);

        this.isAttacking = true;
        this.currentClip = this.attackClip;

        if (this.animation) {
            this.animation.play(this.attackClip);

            const state = this.animation.getState(this.attackClip);
            const clipLength = state?.length ?? 0.6;

            // 一个循环 ≈ 一发：攻速快就快放，攻速慢就慢放，夹在 0.4~4 倍速之间。
            if (state) {
                state.speed = Math.min(4, Math.max(0.4, clipLength / interval));
            }
        }

        // 放箭点按播放速度换算：动画快放时，松手帧到的也更早。
        const speedScale = this.getAttackSpeedScale();
        const release = Math.min(this.arrowReleaseTime / speedScale, interval * 0.9);

        // 间隔至少覆盖「放箭点 + 一点点」，否则会出现一支箭还没出去就开始下一轮。
        this.attackCooldown = Math.max(interval, release + 0.01);

        this.scheduleOnce(this.fireVolley, release);
    }

    /** 当前攻击动画的播放倍速，取不到状态时按 1 处理。 */
    private getAttackSpeedScale(): number {
        const state = this.animation?.getState(this.attackClip);

        if (!state) {
            return 1;
        }

        return Math.max(0.4, state.speed || 1);
    }

    /**
     * 齐射：一次放出 arrowCount 支箭，按 spreadAngle 均匀铺开。
     *
     * 基准角按朝向取 0 或 π，单发时偏移量为 0，
     * 逻辑自然退化成 Demo1 里的水平直射，不需要额外的分支。
     */
    private fireVolley(): void {
        const parent = this.node.parent;

        if (!parent) {
            return;
        }

        if (!this.arrowPrefab) {
            if (!this.warnedNoArrow) {
                this.warnedNoArrow = true;
                console.warn('[Demo2] 没有配置 arrowPrefab，跳过射箭。');
            }

            return;
        }

        const count = Math.max(1, Math.round(this.arrowCount));
        const baseAngle = this.facing > 0 ? 0 : Math.PI;
        const stepRad = (this.spreadAngle * Math.PI) / 180;

        for (let i = 0; i < count; i += 1) {
            const offset = (i - (count - 1) / 2) * stepRad;
            const angle = baseAngle + offset;

            this.spawnArrow(Math.cos(angle), Math.sin(angle));
        }
    }

    /**
     * 从对象池取（或新造）一支箭，摆到出箭点并发射。
     *
     * 箭挂在 Canvas 下而不是 Player 下：挂在 Player 下会跟着角色走、跟着翻转，
     * 出膛之后就成了「长在身上的箭」。
     * @param directionX 方向水平分量。
     * @param directionY 方向垂直分量。
     */
    private spawnArrow(directionX: number, directionY: number): void {
        const parent = this.node.parent;

        if (!parent || !this.arrowPrefab) {
            return;
        }

        let arrowNode = this.arrowPool.get();

        if (!arrowNode) {
            arrowNode = instantiate(this.arrowPrefab);
        }

        arrowNode.setParent(parent);
        arrowNode.active = true;

        this.node.getPosition(this.tempPosition);
        arrowNode.setPosition(
            this.tempPosition.x + this.arrowOffsetX * this.facing,
            this.tempPosition.y + this.arrowOffsetY,
            0,
        );

        const arrow = arrowNode.getComponent(Demo2_Arrow);

        if (!arrow) {
            console.error('[Demo2] 箭矢预制体根节点缺少 Demo2_Arrow 组件。');
            arrowNode.destroy();
            return;
        }

        arrow.setRecycler(this.arrowRecycler);
        arrow.launch(directionX, directionY, this.arrowSpeed);
    }

    /**
     * 读取一个轴上的输入。
     * @param negativeKeys 产生 -1 的按键。
     * @param positiveKeys 产生 +1 的按键。
     * @returns -1、0 或 1；左右键同时按住会互相抵消成 0。
     */
    private readAxis(negativeKeys: readonly KeyCode[], positiveKeys: readonly KeyCode[]): number {
        let value = 0;

        for (const key of negativeKeys) {
            if (this.pressedKeys.has(key)) {
                value -= 1;
            }
        }

        for (const key of positiveKeys) {
            if (this.pressedKeys.has(key)) {
                value += 1;
            }
        }

        return value;
    }

    /**
     * 改变朝向。
     * 只有方向非 0 才允许翻转，否则松手时会把 scale.x 设成 0，人物直接消失。
     * @param directionX 水平输入，-1 / 0 / 1。
     */
    private setFacing(directionX: number): void {
        if (directionX === 0) {
            return;
        }

        const nextFacing = directionX > 0 ? 1 : -1;

        if (nextFacing === this.facing) {
            return;
        }

        this.facing = nextFacing;
        this.visual?.setScale(this.facing, 1, 1);
    }

    /**
     * 按方向推进坐标。
     * @param directionX 水平输入。
     * @param directionY 垂直输入。
     * @param deltaTime 帧间隔（秒）。
     */
    private move(directionX: number, directionY: number, deltaTime: number): void {
        if (directionX === 0 && directionY === 0) {
            return;
        }

        // 斜向时 (1,1) 的长度是 1.414，不归一化会比直着走快 41%。
        const length = Math.hypot(directionX, directionY);
        const stepX = (directionX / length) * this.speed * deltaTime;
        const stepY = (directionY / length) * this.speed * deltaTime;

        this.node.getPosition(this.tempPosition);
        this.tempPosition.x += stepX;
        this.tempPosition.y += stepY;

        this.clampToCanvas(this.tempPosition);
        this.node.setPosition(this.tempPosition);
    }

    /**
     * 把坐标夹进父节点的可视矩形，防止角色走出屏幕。
     * @param position 待修正的坐标，原地修改。
     */
    private clampToCanvas(position: Vec3): void {
        let halfCanvasWidth: number;
        let halfCanvasHeight: number;

        if (this.parentTransform) {
            halfCanvasWidth = this.parentTransform.contentSize.width * 0.5;
            halfCanvasHeight = this.parentTransform.contentSize.height * 0.5;
        } else {
            const size = view.getVisibleSize();
            halfCanvasWidth = size.width * 0.5;
            halfCanvasHeight = size.height * 0.5;
        }

        const limitX = Math.max(0, halfCanvasWidth - this.halfBodyWidth);
        const limitY = Math.max(0, halfCanvasHeight - this.halfBodyHeight);

        position.x = Math.min(limitX, Math.max(-limitX, position.x));
        position.y = Math.min(limitY, Math.max(-limitY, position.y));
    }

    /** 量出 Visual 占的半宽半高，供边界计算使用（开局算一次即可）。 */
    private measureBody(): void {
        if (!this.visual) {
            return;
        }

        const transform = this.visual.getComponent(UITransform);

        if (!transform) {
            return;
        }

        this.halfBodyWidth = transform.contentSize.width * Math.abs(this.visual.scale.x) * 0.5;
        this.halfBodyHeight = transform.contentSize.height * Math.abs(this.visual.scale.y) * 0.5;
    }

    /**
     * 播放剪辑，同一剪辑不重复播。
     * @param clipName 剪辑名，必须是 Animation 组件 Clips 列表里已有的。
     */
    private playClip(clipName: string): void {
        if (!this.animation || this.currentClip === clipName) {
            return;
        }

        this.currentClip = clipName;
        this.animation.play(clipName);
    }

    /**
     * 非循环动画播完的回调。
     * 只关心攻击：播完就把 isAttacking 复位，让 update 下一帧切回 idle / walk。
     * @param args 不同 Cocos 版本参数个数不同，这里按类型找 AnimationState。
     */
    private onAnimationFinished(...args: unknown[]): void {
        const state = args.find((arg): arg is AnimationState => arg instanceof AnimationState);

        if (!state || state.name !== this.attackClip) {
            return;
        }

        this.isAttacking = false;

        // 清空去重标记，否则切回 idle 时会因为「已经在播」而被跳过。
        this.currentClip = '';
    }

    /** 开局检查三个剪辑名是否真的在 Clips 列表里，配错时给一条明确日志。 */
    private validateClips(): void {
        if (!this.animation) {
            console.error('[Demo2] 缺少 Animation 组件，动画不会播放。');
            return;
        }

        const clips = this.animation.clips;
        const names = [this.idleClip, this.walkClip, this.attackClip];
        const missing = names.filter((name) => !clips.some((clip) => clip && clip.name === name));

        if (missing.length > 0) {
            console.warn(
                `[Demo2] 这些剪辑不在 Animation 的 Clips 列表里：${missing.join(', ')}。` +
                    `现有剪辑：[${clips.map((clip) => clip?.name).join(', ')}]`,
            );
        }
    }

    /** 造一个左上角的状态面板：一行参数 + 一行操作提示。 */
    private createHud(): void {
        const canvas = this.node.parent;

        if (!canvas) {
            return;
        }

        const node = new Node('HUD');
        node.layer = canvas.layer;
        node.setParent(canvas);
        node.setPosition(-340, 612, 0);

        const transform = node.addComponent(UITransform);
        transform.setAnchorPoint(0, 1);

        const label = node.addComponent(Label);
        label.fontSize = 26;
        label.lineHeight = 34;
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;
        label.color = new Color(240, 240, 240, 255);
        label.overflow = Label.Overflow.NONE;

        this.hudLabel = label;
        this.refreshHud();
    }

    /** 按帧间隔节流刷新 HUD，字符串拼接不用每帧做。 */
    private tickHud(deltaTime: number): void {
        if (!this.hudLabel) {
            return;
        }

        this.hudTimer -= deltaTime;

        if (this.hudTimer > 0) {
            return;
        }

        this.hudTimer = 0.15;
        this.refreshHud();
    }

    /** 立即刷新状态文字。 */
    private refreshHud(): void {
        if (!this.hudLabel) {
            return;
        }

        const interval = Math.max(this.minAttackInterval, this.attackInterval);
        const perSecond = 1 / interval;

        this.hudLabel.string =
            `攻速  ${perSecond.toFixed(1)} 发/秒（间隔 ${interval.toFixed(2)}s）\n` +
            `每发  ${this.arrowCount} 支    散布  ${this.spreadAngle}°\n` +
            `命中  ${Demo2_Target.hits}\n` +
            `[1] 攻速+   [2] 箭数+   [3] 重置`;
    }

    /**
     * 按下按键。
     * @param event 键盘事件。
     */
    public onKeyDown(event: EventKeyboard): void {
        this.pressedKeys.add(event.keyCode);

        switch (event.keyCode) {
            case KeyCode.KEY_J:
            case KeyCode.SPACE:
                this.attackHeld = true;
                break;

            case KeyCode.DIGIT_1:
                this.upgradeAttackSpeed();
                break;

            case KeyCode.DIGIT_2:
                this.upgradeArrowCount();
                break;

            case KeyCode.DIGIT_3:
                this.resetTuning();
                break;

            default:
                break;
        }
    }

    /**
     * 松开按键。
     * @param event 键盘事件。
     */
    public onKeyUp(event: EventKeyboard): void {
        this.pressedKeys.delete(event.keyCode);

        if (event.keyCode === KeyCode.KEY_J || event.keyCode === KeyCode.SPACE) {
            this.attackHeld = false;

            // 松手把冷却清零：下次按下立刻一发，不用等残余间隔。
            this.attackCooldown = 0;
        }
    }

    /** 攻速 +：乘一个系数，夹在下限之上。 */
    private upgradeAttackSpeed(): void {
        this.attackInterval = Math.max(
            this.minAttackInterval,
            Number((this.attackInterval * this.attackSpeedStep).toFixed(3)),
        );

        this.refreshHud();
    }

    /** 箭数 +1，夹在上限之内。 */
    private upgradeArrowCount(): void {
        if (this.arrowCount >= this.maxArrowCount) {
            return;
        }

        this.arrowCount += 1;
        this.refreshHud();
    }

    /** 回到开局参数，并把命中计数清零。 */
    private resetTuning(): void {
        this.attackInterval = this.defaultAttackInterval;
        this.arrowCount = this.defaultArrowCount;
        this.attackCooldown = 0;
        Demo2_Target.hits = 0;

        this.refreshHud();
    }
}

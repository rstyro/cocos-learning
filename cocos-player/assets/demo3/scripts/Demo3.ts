import {
    _decorator,
    Animation,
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
    Sprite,
    tween,
    Tween,
    UITransform,
    Vec3,
} from 'cc';
import { CombatRegistry, Hurtable } from './Demo3_Combat';
import { Demo3_Arrow } from './Demo3_Arrow';
import { Demo3_Boss } from './Demo3_Boss';
import { Demo3_HealthBar } from './Demo3_HealthBar';
import { Demo3_RangeRing } from './Demo3_RangeRing';

const { ccclass, property } = _decorator;

/** 玩家阵亡缩小时长 / 复活弹出时长，单位秒。 */
const DOWN_TIME = 0.22;
const REVIVE_TIME = 0.28;

/** 受击闪红的持续时间。 */
const FLASH_TIME = 0.08;

/** 复活后额外的无敌时间，避免刚站起来就被连续命中。 */
const REVIVE_GUARD = 1.0;

/** 场地边缘留白。 */
const ARENA_MARGIN = 60;

/**
 * Demo3
 * ------------------------------------------------------------
 * Demo3 的玩家控制器。在 demo2 那套「冷却驱动 + 扇形齐射 + 对象池」之上，
 * 为 BOSS 战补了三件事：
 *
 * 1. **射程内自动锁敌**：BOSS 是会跑的目标，纯横向射击根本打不着。
 *    BOSS 进入 `attackRange` 时出箭方向取"指向 BOSS 的向量"，出了射程退回朝向水平直射；
 *    `spreadAngle` 的扇形几何原样保留，所以箭数加成依然有效。
 * 2. **玩家也有血**：挨打掉血、血条跟着掉、短时间无敌防止一轮齐射吃满伤害、
 *    血空倒地后原地满血复活（demo 不做结算，重开场景就是新一局）。
 * 3. **阵营登记**：把自己登记进 `CombatRegistry` 的 player 名册，
 *    BOSS 的箭靠这份名册找到人。
 *
 * 射击节奏仍然是 demo2 的冷却驱动，不是动画驱动：
 * 能不能再射由 `attackCooldown` 说了算，动画只是表现，跟着节奏压缩播放速度。
 */
@ccclass('Demo3')
export class Demo3 extends Component implements Hurtable {
    /** 表现层节点，翻朝向和闪红都作用在它身上。 */
    @property({ type: Node, tooltip: '表现层节点（含 Sprite）' })
    public visual: Node | null = null;

    /** 动画组件。 */
    @property({ type: Animation, tooltip: '动画组件' })
    public animation: Animation | null = null;

    /** 血条组件。 */
    @property({ type: Demo3_HealthBar, tooltip: '血条组件' })
    public healthBar: Demo3_HealthBar | null = null;

    /** 射程圈。不拖就按名字找 `RangeRing`。 */
    @property({ type: Demo3_RangeRing, tooltip: '射程圈（留空则按名字找 RangeRing）' })
    public rangeRing: Demo3_RangeRing | null = null;

    /** 是否显示射程圈。 */
    @property({ tooltip: '显示射程圈' })
    public showRangeRing = true;

    /** 箭矢预制体，和 BOSS 共用同一个。 */
    @property({ type: Prefab, tooltip: '箭矢预制体' })
    public arrowPrefab: Prefab | null = null;

    /** 移动速度（像素/秒）。 */
    @property({ tooltip: '移动速度（像素/秒）' })
    public speed = 260;

    /** 最大血量。 */
    @property({ tooltip: '最大血量' })
    public maxHp = 100;

    /** 受击后的无敌时间（秒），防止一轮齐射把三支箭全吃下。 */
    @property({ tooltip: '受击无敌时间（秒）' })
    public invulnerableTime = 0.45;

    /** 倒地后多久复活（秒）。 */
    @property({ tooltip: '倒地后复活时间（秒）' })
    public reviveDelay = 1.6;

    /** 射击间隔（秒）。 */
    @property({ tooltip: '射击间隔（秒）' })
    public attackInterval = 0.6;

    /** 间隔下限，防止按到出不来箭。 */
    @property({ tooltip: '间隔下限（秒）' })
    public minAttackInterval = 0.08;

    /** 按 1 时的攻速乘数。 */
    @property({ tooltip: '攻速提升乘数' })
    public attackSpeedStep = 0.85;

    /** 每轮箭数。 */
    @property({ tooltip: '每轮箭数' })
    public arrowCount = 1;

    /** 箭数上限。 */
    @property({ tooltip: '箭数上限' })
    public maxArrowCount = 9;

    /** 相邻箭矢夹角（度）。 */
    @property({ tooltip: '相邻箭矢夹角（度）' })
    public spreadAngle = 14;

    /** 箭速（像素/秒）。 */
    @property({ tooltip: '箭速（像素/秒）' })
    public arrowSpeed = 950;

    /** 每支箭的伤害。 */
    @property({ tooltip: '每支箭的伤害' })
    public arrowDamage = 12;

    /** 射程：箭飞到这个距离还没打中就消失，不会一直飞到屏幕外。 */
    @property({ tooltip: '射程（像素）：箭飞到这个距离就消失' })
    public attackRange = 300;

    /** 出箭点沿瞄准方向前伸多远。 */
    @property({ tooltip: '出箭点前伸（像素）' })
    public arrowOffset = 42;

    /** 剪辑里的"松手帧"时间。 */
    @property({ tooltip: '松手帧时间（秒）' })
    public arrowReleaseTime = 0.28;

    /** 是否显示状态面板。 */
    @property({ tooltip: '显示状态面板' })
    public showHud = true;

    /** idle 剪辑名。 */
    @property({ tooltip: '待机剪辑名' })
    public idleClip = 'archer_idle';

    /** walk 剪辑名。 */
    @property({ tooltip: '行走剪辑名' })
    public walkClip = 'archer_walk';

    /** attack 剪辑名。 */
    @property({ tooltip: '攻击剪辑名' })
    public attackClip = 'archer_attack';

    /** 左移键：A 或 ←。 */
    private static readonly LEFT_KEYS = [KeyCode.KEY_A, KeyCode.ARROW_LEFT];

    /** 右移键：D 或 →。 */
    private static readonly RIGHT_KEYS = [KeyCode.KEY_D, KeyCode.ARROW_RIGHT];

    /** 上移键：W 或 ↑。 */
    private static readonly UP_KEYS = [KeyCode.KEY_W, KeyCode.ARROW_UP];

    /** 下移键：S 或 ↓。 */
    private static readonly DOWN_KEYS = [KeyCode.KEY_S, KeyCode.ARROW_DOWN];

    /** 当前按住的键。 */
    private readonly pressedKeys = new Set<KeyCode>();

    /** 箭矢对象池。 */
    private readonly arrowPool = new NodePool();

    /** 动画剪辑时长缓存。 */
    private readonly clipLengths = new Map<string, number>();

    /** 回收逻辑，做成箭头函数，池子和 this 都天然正确。 */
    private readonly arrowRecycler = (node: Node): void => {
        if (this.arrowPool.size() < 80) {
            this.arrowPool.put(node);
            return;
        }

        node.destroy();
    };

    /** 箭命中回调，挂在每支箭上，命中才计一次数。 */
    private readonly onArrowHit = (): void => {
        this.countHit();
    };

    /** 当前血量。 */
    private hp = 100;

    /** 是否倒地。 */
    private down = false;

    /** 是否处于无敌时间（受击后或复活后）。 */
    private invulnerable = false;

    /** 无敌剩余时间。 */
    private guardTimer = 0;

    /** 是否按住射击键。 */
    private attackHeld = false;

    /** 射击冷却。 */
    private attackCooldown = 0;

    /** 是否正在拉弓。 */
    private isAttacking = false;

    /** 当前播放的剪辑名。 */
    private currentClip = '';

    /** 朝向：1 右、-1 左。 */
    private facing = 1;

    /** 本帧的瞄准方向，算出箭和翻朝向都用它。 */
    private aimX = 1;

    /** 本帧的瞄准方向的 y 分量。 */
    private aimY = 0;

    /** 出生点。 */
    private readonly spawnPosition = new Vec3();

    /** 表现层精灵，闪红用。 */
    private visualSprite: Sprite | null = null;

    /** 状态面板。 */
    private hudLabel: Label | null = null;

    /** 面板刷新计时。 */
    private hudTimer = 0;

    /** 累计命中 BOSS 的次数。 */
    private hitCount = 0;

    /** 累计被射中的次数。 */
    private hurtCount = 0;

    /** 开局时的射击间隔，用于重置。 */
    private defaultAttackInterval = 0.6;

    /** 开局时的箭数，用于重置。 */
    private defaultArrowCount = 1;

    /** 当前血量，给 HUD 读。 */
    public get currentHp(): number {
        return this.hp;
    }

    // ---------------- Hurtable ----------------

    public hitTestRadius(): number {
        const transform = this.getComponent(UITransform);

        if (!transform) {
            return 50;
        }

        const size = transform.contentSize;

        return Math.min(size.width, size.height) * 0.5;
    }

    public isTargetable(): boolean {
        return !this.down && this.node.activeInHierarchy;
    }

    /**
     * 挨一箭。
     *
     * 有无敌时间挡着：BOSS 一次三连散射若同时落在身上，只结算第一支，
     * 不然玩家会在一瞬间掉三倍血，手感极差。
     * @param damage 伤害值。
     */
    public takeHit(damage: number): void {
        if (this.down || this.invulnerable) {
            return;
        }

        this.hurtCount += 1;
        this.hp = Math.max(0, this.hp - damage);
        this.syncBar();
        this.flash();

        if (this.hp <= 0) {
            this.downAndRevive();
            return;
        }

        this.startGuard(this.invulnerableTime);
    }

    // ---------------- 生命周期 ----------------

    protected onLoad(): void {
        if (!this.visual) {
            this.visual = this.node.getChildByName('Visual');
        }

        if (!this.animation && this.visual) {
            this.animation = this.visual.getComponent(Animation);
        }

        if (!this.healthBar) {
            const bar = this.node.getChildByName('HpBar');
            this.healthBar = bar ? bar.getComponent(Demo3_HealthBar) : null;
        }

        this.visualSprite = this.visual ? this.visual.getComponent(Sprite) : null;

        if (!this.rangeRing) {
            const ring = this.node.getChildByName('RangeRing');
            this.rangeRing = ring ? ring.getComponent(Demo3_RangeRing) : null;
        }

        // 圈的半径直接取射程，改射程参数圈会跟着变，不用手动对两次数。
        this.rangeRing?.setRadius(this.attackRange);
        this.rangeRing?.setRingVisible(this.showRangeRing);

        this.hp = this.maxHp;
        this.spawnPosition.set(this.node.position);
        this.defaultAttackInterval = this.attackInterval;
        this.defaultArrowCount = this.arrowCount;

        this.cacheClipLengths();
        this.syncBar();

        if (this.animation) {
            this.animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }

        if (this.showHud) {
            this.createHud();
        }
    }

    protected onEnable(): void {
        CombatRegistry.register('player', this);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    protected onDisable(): void {
        CombatRegistry.unregister('player', this);
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);

        // 组件被禁用时键可能还按着，不清理会"卡键"。
        this.pressedKeys.clear();
        this.attackHeld = false;

        // 取消还没到点的放箭回调，避免禁用后凭空射出一支箭。
        this.unscheduleAllCallbacks();
    }

    protected onDestroy(): void {
        this.animation?.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.unscheduleAllCallbacks();

        // 池里的箭挂在池子上，Canvas 销毁管不到，得自己清。
        this.arrowPool.clear();
    }

    // ---------------- 每帧 ----------------

    protected update(deltaTime: number): void {
        this.tickGuard(deltaTime);
        this.tickAttack(deltaTime);

        if (!this.down) {
            const directionX = this.readAxis(Demo3.LEFT_KEYS, Demo3.RIGHT_KEYS);
            const directionY = this.readAxis(Demo3.DOWN_KEYS, Demo3.UP_KEYS);

            this.move(directionX, directionY, deltaTime);
            this.updateAim(directionX);
        }

        // 攻击动画播到一半时，不允许被 walk / idle 顶掉。
        if (!this.isAttacking && !this.down) {
            const moving = this.isMoving();
            this.playClip(moving ? this.walkClip : this.idleClip);
        }

        this.tickHud(deltaTime);
    }

    /**
     * 推进射击冷却。
     *
     * 冷却只在按住射击键时走：松手立刻归零，下次按下就是立刻一发。
     * @param deltaTime 帧间隔。
     */
    private tickAttack(deltaTime: number): void {
        if (!this.attackHeld || this.down) {
            this.attackCooldown = 0;
            return;
        }

        this.attackCooldown -= deltaTime;

        if (this.attackCooldown > 0) {
            return;
        }

        this.beginShotCycle();
    }

    /** 拉弓：播动画、把动画压到射击节奏上、到"松手帧"放箭。 */
    private beginShotCycle(): void {
        const interval = Math.max(this.attackInterval, this.minAttackInterval);
        const clipLength = this.clipLengths.get(this.attackClip) ?? 0;

        // 动画跟着节奏压缩，最多 4 倍，再快就只剩一团抽动。
        const speedScale = clipLength > 0 ? Math.max(0.4, Math.min(4, clipLength / interval)) : 1;
        const release = Math.min(this.arrowReleaseTime / speedScale, interval * 0.9);

        this.isAttacking = true;
        this.attackCooldown = Math.max(interval, release + 0.01);
        this.playClip(this.attackClip, speedScale);
        this.scheduleOnce(this.fireVolley, release);
    }

    /** 放箭：以瞄准方向为中心扇形展开。 */
    private fireVolley(): void {
        const count = this.arrowCount;
        const step = (this.spreadAngle * Math.PI) / 180;
        const baseAngle = Math.atan2(this.aimY, this.aimX);

        for (let i = 0; i < count; i += 1) {
            // count = 1 时 offset 自动为 0，单发不会偏。
            const angle = baseAngle + (i - (count - 1) * 0.5) * step;
            const directionX = Math.cos(angle);
            const directionY = Math.sin(angle);

            this.spawnArrow(directionX, directionY);
        }
    }

    /**
     * 从对象池取一支箭并发射。
     * @param directionX 飞行方向 x。
     * @param directionY 飞行方向 y。
     */
    private spawnArrow(directionX: number, directionY: number): void {
        if (!this.arrowPrefab) {
            return;
        }

        const canvas = this.node.parent;

        if (!canvas) {
            return;
        }

        const node = this.arrowPool.size() > 0 ? this.arrowPool.get() : instantiate(this.arrowPrefab);

        if (!node) {
            return;
        }

        node.setParent(canvas);

        const position = this.node.position;

        // 出箭点沿瞄准方向前伸，射斜上方时箭也不会从脚底冒出来。
        node.setPosition(
            position.x + directionX * this.arrowOffset,
            position.y + directionY * this.arrowOffset,
            0,
        );

        const arrow = node.getComponent(Demo3_Arrow);

        if (!arrow) {
            node.destroy();
            return;
        }

        arrow.setRecycler(this.arrowRecycler);
        arrow.launch(directionX, directionY, {
            speed: this.arrowSpeed,
            faction: 'player',
            damage: this.arrowDamage,
            range: this.attackRange,
            onHit: this.onArrowHit,
        });
    }

    /**
     * 按位移移动，并夹在场地内。
     * @param directionX -1 左 / 0 / 1 右。
     * @param directionY -1 下 / 0 / 1 上。
     * @param deltaTime 帧间隔。
     */
    private move(directionX: number, directionY: number, deltaTime: number): void {
        if (directionX === 0 && directionY === 0) {
            return;
        }

        // 斜向同时按两个键时归一化，否则斜着走会快 1.41 倍。
        const length = Math.hypot(directionX, directionY);
        const step = this.speed * deltaTime;
        const position = this.node.position;
        const arena = this.node.parent ? this.node.parent.getComponent(UITransform) : null;

        let nextX = position.x + (directionX / length) * step;
        let nextY = position.y + (directionY / length) * step;

        if (arena) {
            const halfWidth = arena.contentSize.width * 0.5 - ARENA_MARGIN;
            const halfHeight = arena.contentSize.height * 0.5 - ARENA_MARGIN;

            nextX = Math.max(-halfWidth, Math.min(halfWidth, nextX));
            nextY = Math.max(-halfHeight, Math.min(halfHeight, nextY));
        }

        this.node.setPosition(nextX, nextY, position.z);
    }

    /**
     * 算出这一帧的瞄准方向。
     *
     * 锁定只在射程内生效：BOSS 进了 `attackRange` 就自动指向它，出了射程退回水平朝向、
     * 跟着人射。这样射程圈既是"打得到"的范围，也是"会自动锁"的范围，
     * 圈外乱射不会出现"人朝左、箭却莫名拐向右边远处"的怪事。
     * @param directionX 这一帧的水平输入，用来更新朝向；射程外也用它决定出箭方向。
     */
    private updateAim(directionX: number): void {
        // 朝向先更新：射程外的出箭方向要取"这一帧"的朝向，否则转身那一帧会慢一格。
        if (directionX !== 0) {
            this.facing = directionX > 0 ? 1 : -1;
        }

        this.visual?.setScale(this.facing, 1, 1);

        const boss = CombatRegistry.first('enemy');

        if (boss && boss.isTargetable) {
            const position = this.node.position;
            const bossPosition = boss.node.position;
            const deltaX = bossPosition.x - position.x;
            const deltaY = bossPosition.y - position.y;
            const distance = Math.hypot(deltaX, deltaY);

            // 射程内才锁敌；射程外保持水平射击，不让箭拐弯。
            if (distance <= this.attackRange && distance > 0.001) {
                this.aimX = deltaX / distance;
                this.aimY = deltaY / distance;

                return;
            }
        }

        this.aimX = this.facing;
        this.aimY = 0;
    }

    /** 是否正在移动（用于切 walk / idle）。 */
    private isMoving(): boolean {
        return this.readAxis(Demo3.LEFT_KEYS, Demo3.RIGHT_KEYS) !== 0
            || this.readAxis(Demo3.DOWN_KEYS, Demo3.UP_KEYS) !== 0;
    }

    /**
     * 读一组方向键。
     * @param negative 负方向键。
     * @param positive 正方向键。
     * @returns -1 / 0 / 1。
     */
    private readAxis(negative: readonly KeyCode[], positive: readonly KeyCode[]): number {
        let value = 0;

        if (negative.some((key) => this.pressedKeys.has(key))) {
            value -= 1;
        }

        if (positive.some((key) => this.pressedKeys.has(key))) {
            value += 1;
        }

        return value;
    }

    /** 播剪辑。同名且正在播就不重复 play。 */
    private playClip(name: string, speed = 1): void {
        if (!this.animation || this.currentClip === name) {
            return;
        }

        const state = this.animation.getState(name);

        if (!state) {
            return;
        }

        state.speed = speed;
        this.animation.play(name);
        this.currentClip = name;
    }

    /** 攻击动画播完后解锁，让下一步能回到 idle / walk。 */
    private onAnimationFinished(): void {
        if (this.currentClip === this.attackClip) {
            this.isAttacking = false;
            this.currentClip = '';
        }
    }

    /** 缓存剪辑时长。 */
    private cacheClipLengths(): void {
        if (!this.animation) {
            return;
        }

        const clips = this.animation.clips;

        for (let i = 0; i < clips.length; i += 1) {
            const clip = clips[i];

            if (clip) {
                this.clipLengths.set(clip.name, clip.duration);
            }
        }
    }

    /** 计时无敌时间。 */
    private tickGuard(deltaTime: number): void {
        if (!this.invulnerable) {
            return;
        }

        this.guardTimer -= deltaTime;

        if (this.guardTimer <= 0) {
            this.invulnerable = false;
        }
    }

    /** 开始一段无敌时间。 */
    private startGuard(duration: number): void {
        this.invulnerable = true;
        this.guardTimer = duration;
    }

    /** 受击闪红。 */
    private flash(): void {
        if (!this.visualSprite) {
            return;
        }

        this.visualSprite.color = new Color(255, 120, 120, 255);

        this.unschedule(this.resetFlash);
        this.scheduleOnce(this.resetFlash, FLASH_TIME);
    }

    /** 恢复表现层原色。 */
    private resetFlash(): void {
        if (this.visualSprite && this.visualSprite.isValid) {
            this.visualSprite.color = new Color(255, 255, 255, 255);
        }
    }

    /** 血条跟随血量。 */
    private syncBar(): void {
        if (this.healthBar) {
            this.healthBar.setRatio(this.maxHp > 0 ? this.hp / this.maxHp : 0);
        }
    }

    /**
     * 倒地 → 延时原地满血复活。
     *
     * 同样不能用 `active = false`：节点失活会让组件调度器暂停，复活计时就不会走。
     */
    private downAndRevive(): void {
        this.down = true;
        this.invulnerable = true;
        this.attackHeld = false;
        this.isAttacking = false;
        this.currentClip = '';
        this.unscheduleAllCallbacks();

        this.node.setScale(0.0001, 0.0001, 1);
        tween(this.node).to(DOWN_TIME, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' }).start();

        this.scheduleOnce(this.revive, this.reviveDelay);
    }

    /** 复活：回出生点、回满血、弹回原大小，并给一小段护体时间。 */
    private revive(): void {
        this.hp = this.maxHp;
        this.down = false;
        this.node.setPosition(this.spawnPosition);
        this.node.setScale(0, 0, 1);
        this.visual?.setScale(this.facing, 1, 1);
        this.syncBar();
        this.currentClip = '';

        Tween.stopAllByTarget(this.node);
        tween(this.node).to(REVIVE_TIME, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

        this.startGuard(REVIVE_GUARD);
    }

    // ---------------- 状态面板 ----------------

    /** 左上角状态面板，运行时用 Label 拼出来，不依赖预制体。 */
    private createHud(): void {
        const canvas = this.node.parent;

        if (!canvas) {
            return;
        }

        const node = new Node('Demo3_Hud');
        node.layer = this.node.layer;
        canvas.addChild(node);

        const transform = node.addComponent(UITransform);
        transform.setAnchorPoint(0, 1);
        transform.setContentSize(430, 190);
        node.setPosition(-330, 610, 0);

        const label = node.addComponent(Label);
        label.fontSize = 26;
        label.lineHeight = 34;
        label.color = new Color(255, 255, 255, 255);
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;
        label.overflow = Label.Overflow.NONE;

        this.hudLabel = label;
        this.refreshHud();
    }

    /** 按固定间隔刷新面板，别每帧拼字符串。 */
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

    /** 立刻刷新面板文字。 */
    private refreshHud(): void {
        if (!this.hudLabel) {
            return;
        }

        const boss = Demo3_Boss.current;
        const interval = Math.max(this.attackInterval, this.minAttackInterval) * 1000;
        const bossLine = boss
            ? `BOSS  ${Math.ceil(boss.currentHp)}/${boss.maxHp}${boss.isDead ? '（倒地）' : ''}   击败 ${Demo3_Boss.defeats}`
            : `BOSS  --/--   击败 ${Demo3_Boss.defeats}`;

        this.hudLabel.string =
            `生命  ${Math.ceil(this.hp)}/${this.maxHp}\n` +
            `${bossLine}\n` +
            `攻速  ${(1000 / interval).toFixed(1)} 发/秒   每发 ${this.arrowCount} 支   散布 ${this.spreadAngle}°   射程 ${this.attackRange}\n` +
            `命中 ${this.hitCount}   被击中 ${this.hurtCount}\n` +
            `[J] 射击   [WASD] 移动   [1] 攻速+   [2] 箭数+   [3] 重置`;
    }

    // ---------------- 输入 ----------------

    private onKeyDown(event: EventKeyboard): void {
        const key = event.keyCode;

        if (Demo3.LEFT_KEYS.indexOf(key) >= 0 || Demo3.RIGHT_KEYS.indexOf(key) >= 0
            || Demo3.UP_KEYS.indexOf(key) >= 0 || Demo3.DOWN_KEYS.indexOf(key) >= 0) {
            this.pressedKeys.add(key);
            return;
        }

        if (key === KeyCode.KEY_J || key === KeyCode.SPACE) {
            this.attackHeld = true;
            return;
        }

        if (key === KeyCode.DIGIT_1) {
            this.attackInterval = Math.max(this.minAttackInterval, this.attackInterval * this.attackSpeedStep);
            this.refreshHud();
            return;
        }

        if (key === KeyCode.DIGIT_2) {
            this.arrowCount = Math.min(this.maxArrowCount, this.arrowCount + 1);
            this.refreshHud();
            return;
        }

        if (key === KeyCode.DIGIT_3) {
            this.attackInterval = this.defaultAttackInterval;
            this.arrowCount = this.defaultArrowCount;
            this.hp = this.maxHp;
            this.hurtCount = 0;
            this.hitCount = 0;
            this.syncBar();
            this.refreshHud();
        }
    }

    private onKeyUp(event: EventKeyboard): void {
        this.pressedKeys.delete(event.keyCode);

        if (event.keyCode === KeyCode.KEY_J || event.keyCode === KeyCode.SPACE) {
            this.attackHeld = false;
            this.attackCooldown = 0;
        }
    }

    /**
     * 累计命中数。由箭矢的命中回调触发，一箭一次。
     *
     * 放在玩家这边而不是 BOSS 那边，是因为 HUD 归玩家管；
     * 箭只负责"我打中了"，不关心谁在统计。
     */
    public countHit(): void {
        this.hitCount += 1;

        // 每三次刷一下，避免每帧拼字符串，又不至于数字跳得太滞后。
        if (this.hitCount % 3 === 0) {
            this.refreshHud();
        }
    }
}

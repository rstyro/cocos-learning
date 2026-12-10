import {
    _decorator,
    Animation,
    Color,
    Component,
    instantiate,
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
import { Demo3_HealthBar } from './Demo3_HealthBar';
import { Demo3_RangeRing } from './Demo3_RangeRing';

const { ccclass, property } = _decorator;

/** 死亡缩小 / 复活弹出的时长，单位秒。 */
const DEATH_TIME = 0.28;
const REVIVE_TIME = 0.3;

/** 受击闪白的持续时间。 */
const FLASH_TIME = 0.08;

/** 边缘留白，BOSS 不会走到屏幕最边上把自己挤出画面。 */
const ARENA_MARGIN = 90;

/**
 * Demo3_Boss
 * ------------------------------------------------------------
 * AI 弓箭手 BOSS：自己找玩家、走到射程内、拉弓放箭，挨打掉血，血空倒下再重生。
 *
 * 它和玩家共用一套美术（archer 的 idle / walk / attack）和同一个箭矢预制体，
 * 区别只在阵营：BOSS 登记到 enemy 名册，射出的箭 `faction = 'enemy'`，
 * 所以它的箭只会打玩家，也只会被玩家的箭打中。
 *
 * 决策循环（每帧）
 * ------------------------------------------------------------
 * 1. 冷却先走，不管这一帧能不能动；
 * 2. 从登记表里找玩家，找不到就站桩待机；
 * 3. 按距离决定走位：
 *    - 比 `keepDistance + distanceSlack` 远 → 朝玩家走；
 *    - 比 `keepDistance - distanceSlack` 近 → 后退拉开；
 *    - 在带内 → 绕着玩家侧向走位（斜着慢慢绕，看起来在"找角度"）；
 *    - 这条带子的中心和半宽都会被 `attackRange * 0.75` 夹住，改小射程不会出现"绕着圈永远不开火"。
 * 4. 在 `attackRange` 内且冷却到点 → 拉弓 → 放箭；
 * 5. 拉弓期间锁移动、锁动画，让它看起来是在瞄准而不是边走边射。
 *
 * 二阶段
 * ------------------------------------------------------------
 * 血量掉到 `enrageThreshold` 以下进入狂暴：一次三连散射、间隔缩短。
 * 这不是炫技——它正好把 demo2 里"加数量"那套散射几何从敌人视角复用了一遍。
 */
@ccclass('Demo3_Boss')
export class Demo3_Boss extends Component implements Hurtable {
    /** 当前场上的 BOSS，HUD 直接读它显示血量。 */
    public static current: Demo3_Boss | null = null;

    /** 累计被击倒次数。 */
    public static defeats = 0;

    /** 表现层节点，翻朝向和闪白都作用在它身上。 */
    @property({ type: Node, tooltip: '表现层节点（含 Sprite）' })
    public visual: Node | null = null;

    /** 动画组件，放 idle / walk / attack。 */
    @property({ type: Animation, tooltip: '动画组件' })
    public animation: Animation | null = null;

    /** 头顶血条，不拖就按名字找 HpBar。 */
    @property({ type: Demo3_HealthBar, tooltip: '血条组件' })
    public healthBar: Demo3_HealthBar | null = null;

    /** 射程圈。不拖就按名字找 `RangeRing`。 */
    @property({ type: Demo3_RangeRing, tooltip: '射程圈（留空则按名字找 RangeRing）' })
    public rangeRing: Demo3_RangeRing | null = null;

    /** 是否显示射程圈。关掉就是纯靠手感判断距离。 */
    @property({ tooltip: '显示射程圈' })
    public showRangeRing = true;

    /** 箭矢预制体，和玩家共用同一个。 */
    @property({ type: Prefab, tooltip: '箭矢预制体' })
    public arrowPrefab: Prefab | null = null;

    /** 满血值。 */
    @property({ tooltip: '最大血量' })
    public maxHp = 300;

    /** 移动速度（像素/秒）。 */
    @property({ tooltip: '移动速度（像素/秒）' })
    public moveSpeed = 150;

    /** 想和玩家保持的距离。 */
    @property({ tooltip: '想保持的距离（像素）' })
    public keepDistance = 300;

    /** 距离带宽，在 keepDistance ± 这个值之内就不前后调整。 */
    @property({ tooltip: '距离带宽（像素）' })
    public distanceSlack = 70;

    /** 射程，超出这个距离不放箭。 */
    @property({ tooltip: '射程（像素）' })
    public attackRange = 300;

    /** 射击间隔（秒）。 */
    @property({ tooltip: '射击间隔（秒）' })
    public attackInterval = 1.5;

    /** 箭速（像素/秒）。 */
    @property({ tooltip: '箭速（像素/秒）' })
    public arrowSpeed = 560;

    /** 每支箭的伤害。 */
    @property({ tooltip: '每支箭的伤害' })
    public arrowDamage = 10;

    /** 常态每轮放几支。 */
    @property({ tooltip: '常态每轮箭数' })
    public arrowCount = 1;

    /** 狂暴后每轮放几支。 */
    @property({ tooltip: '狂暴后每轮箭数' })
    public enragedArrowCount = 3;

    /** 相邻箭矢夹角（度）。 */
    @property({ tooltip: '相邻箭矢夹角（度）' })
    public spreadAngle = 10;

    /** 剪辑里的"松手帧"，比这个更早出箭会显得箭不是弓射出来的。 */
    @property({ tooltip: '松手帧时间（秒）' })
    public arrowReleaseTime = 0.3;

    /** 出箭点在朝向前方多远。 */
    @property({ tooltip: '出箭点前伸（像素）' })
    public arrowOffset = 48;

    /** 被打倒后多久重生（秒）。 */
    @property({ tooltip: '重生间隔（秒）' })
    public respawnDelay = 3;

    /** 血量降到这个比例进入狂暴。 */
    @property({ tooltip: '狂暴血量比例', range: [0, 1, 0.05] })
    public enrageThreshold = 0.5;

    /** idle 剪辑名。 */
    @property({ tooltip: '待机剪辑名' })
    public idleClip = 'archer_idle';

    /** walk 剪辑名。 */
    @property({ tooltip: '行走剪辑名' })
    public walkClip = 'archer_walk';

    /** attack 剪辑名。 */
    @property({ tooltip: '攻击剪辑名' })
    public attackClip = 'archer_attack';

    /** 当前血量。 */
    private hp = 300;

    /** 是否已经被打倒（倒地动画到重生之间）。 */
    private dead = false;

    /** 是否进入狂暴。 */
    private enraged = false;

    /** 射击冷却。 */
    private attackCooldown = 1;

    /** 是否正在拉弓（这段时间不移动、不换动画）。 */
    private isAttacking = false;

    /** 当前播放的剪辑名，避免每帧重复 play。 */
    private currentClip = '';

    /** 朝向：1 右、-1 左。 */
    private facing = -1;

    /** 走位相位，用来让侧向绕圈的方向缓慢左右翻转。 */
    private strafePhase = 0;

    /** 出生点，重生时回到这里。 */
    private spawnPosition = new Vec3();

    /** 表现层精灵，闪白用。 */
    private visualSprite: Sprite | null = null;

    /** 动画剪辑时长缓存，用来把动画压到射击节奏上。 */
    private readonly clipLengths = new Map<string, number>();

    /** 箭矢对象池。 */
    private readonly arrowPool = new NodePool();

    /** 回收逻辑，做成箭头函数，池子和 this 都天然正确。 */
    private readonly arrowRecycler = (node: Node): void => {
        if (this.arrowPool.size() < 60) {
            this.arrowPool.put(node);
            return;
        }

        node.destroy();
    };

    /** 当前血量，给 HUD 读。 */
    public get currentHp(): number {
        return this.hp;
    }

    /** 是否处于倒地状态。 */
    public get isDead(): boolean {
        return this.dead;
    }

    // ---------------- Hurtable ----------------

    public hitTestRadius(): number {
        const transform = this.getComponent(UITransform);

        if (!transform) {
            return 60;
        }

        const size = transform.contentSize;

        return Math.min(size.width, size.height) * 0.5;
    }

    public isTargetable(): boolean {
        return !this.dead && this.node.activeInHierarchy;
    }

    /**
     * 挨一箭。
     *
     * 扣血 → 更新血条 → 闪白 → 判定狂暴或死亡。
     * 伤害由箭矢决定，BOSS 不关心这一箭是谁射的。
     * @param damage 伤害值。
     */
    public takeHit(damage: number): void {
        if (this.dead) {
            return;
        }

        this.hp = Math.max(0, this.hp - damage);
        this.syncBar();
        this.flash();

        if (this.hp <= 0) {
            this.die();
            return;
        }

        if (!this.enraged && this.hp <= this.maxHp * this.enrageThreshold) {
            this.enraged = true;
            // 进入狂暴的瞬间给个立刻出箭的机会，压迫感更强。
            this.attackCooldown = 0;
        }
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

        // 圈的半径取自 attackRange，所以"开火距离"和"画出来的圈"永远是同一个数。
        this.rangeRing?.setRadius(this.attackRange);
        this.rangeRing?.setRingVisible(this.showRangeRing);

        // 开局就把贴图缩放对齐 facing 初值。
        // 预制体里 Visual 的缩放是 (1,1,1)，而 facing 初值是 -1（默认面朝左）；
        // 不做这一步，要等玩家第一次绕到它右边再回来，镜像才会"突然生效"。
        this.visual?.setScale(this.facing, 1, 1);

        this.hp = this.maxHp;
        this.spawnPosition.set(this.node.position);
        this.cacheClipLengths();

        if (this.animation) {
            this.animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }

        this.syncBar();
    }

    protected onEnable(): void {
        CombatRegistry.register('enemy', this);
        Demo3_Boss.current = this;
    }

    protected onDisable(): void {
        CombatRegistry.unregister('enemy', this);

        if (Demo3_Boss.current === this) {
            Demo3_Boss.current = null;
        }
    }

    protected onDestroy(): void {
        this.animation?.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);

        // 池里的箭已经挂在池子上，Canvas 销毁管不到它们，得自己清。
        this.arrowPool.clear();
    }

    // ---------------- 每帧 ----------------

    protected update(deltaTime: number): void {
        if (this.dead) {
            return;
        }

        // 冷却永远先走：被锁住的只是位移和换动画，节奏不能停。
        this.tickAttack(deltaTime);

        if (this.isAttacking) {
            // 拉弓期间不位移，但身子得跟着玩家转。
            // 抬手到松手有近 1 秒，玩家完全可能绕到另一侧；朝向要是冻在原地，
            // 就会出现"箭往左飞、人朝右"的错位。
            const aimTarget = CombatRegistry.first('player');

            if (aimTarget) {
                this.applyFacing(aimTarget.node.position.x - this.node.position.x);
            }

            return;
        }

        const target = CombatRegistry.first('player');

        if (!target) {
            this.playClip(this.idleClip);
            return;
        }

        this.strafePhase += deltaTime;

        const moved = this.updateMovement(target, deltaTime);

        this.playClip(moved ? this.walkClip : this.idleClip);
    }

    /**
     * 按距离决定怎么走，并把位置夹在场地内。
     * @param target 玩家。
     * @param deltaTime 帧间隔。
     * @returns 这一帧是否发生了位移（决定播 walk 还是 idle）。
     */
    private updateMovement(target: Hurtable, deltaTime: number): boolean {
        const playerPosition = target.node.position;
        const position = this.node.position;
        const deltaX = playerPosition.x - position.x;
        const deltaY = playerPosition.y - position.y;
        const distance = Math.hypot(deltaX, deltaY) || 1;
        const unitX = deltaX / distance;
        const unitY = deltaY / distance;

        // 朝向跟着玩家走，和玩家一致：朝左镜像。
        this.applyFacing(deltaX);

        // 舒适区的中心与半宽都要被射程压住。
        // 不压会出事：侧向绕圈只有切向分量、没有径向修正，半径一旦停在射程之外，
        // 它就会绕着玩家一直转圈——既"在带内"不靠近，又"超出射程"不开火，看起来像找不到人。
        // 取 0.75 是给松手前的收势留余量：弓拉到 0.3 秒才松，这段时间玩家可能又退了一点。
        const rangeCap = this.attackRange > 0 ? this.attackRange * 0.75 : this.keepDistance;
        const desired = Math.min(this.keepDistance, rangeCap);
        const slack = Math.min(this.distanceSlack, desired * 0.3);
        const inner = desired - slack;
        const outer = desired + slack;

        let moveX = 0;
        let moveY = 0;

        if (distance > outer) {
            moveX = unitX;
            moveY = unitY;
        } else if (distance < inner) {
            moveX = -unitX;
            moveY = -unitY;
        } else {
            // 侧向绕圈：方向按正弦缓慢翻转，看起来是在找射击角度。
            const sign = Math.sin(this.strafePhase * 0.7) >= 0 ? 1 : -1;
            moveX = -unitY * sign * 0.45;
            moveY = unitX * sign * 0.45;
        }

        const step = this.moveSpeed * deltaTime;
        const arena = this.node.parent ? this.node.parent.getComponent(UITransform) : null;

        let nextX = position.x + moveX * step;
        let nextY = position.y + moveY * step;

        if (arena) {
            const halfWidth = arena.contentSize.width * 0.5 - ARENA_MARGIN;
            const halfHeight = arena.contentSize.height * 0.5 - ARENA_MARGIN;

            nextX = Math.max(-halfWidth, Math.min(halfWidth, nextX));
            nextY = Math.max(-halfHeight, Math.min(halfHeight, nextY));
        }

        const moved = Math.abs(nextX - position.x) > 0.01 || Math.abs(nextY - position.y) > 0.01;

        if (moved) {
            this.node.setPosition(nextX, nextY, position.z);
        }

        return moved;
    }

    /**
     * 按水平方向翻身体朝向。
     *
     * 翻转的是 `Visual` 子节点而不是根节点：根节点缩放会被当成"倒地"的缩放，
     * 而且根节点还要被血条、判定圆共用。
     *
     * @param directionX 目标相对自己的水平差值，只看符号，不看长度。
     */
    private applyFacing(directionX: number): void {
        // 玩家正好在正上/正下时不要抖，保持原朝向。
        if (Math.abs(directionX) < 0.001) {
            return;
        }

        const nextFacing = directionX > 0 ? 1 : -1;

        this.facing = nextFacing;

        // 每帧都写一次缩放，而不是"变了才写"。
        // setScale 写同值不会触发重排，但能保证 `facing` 的值和贴图实际朝向永远一致：
        // 只在变化时写的话，预制体里的初始缩放 (1,1,1) 和 facing 初值 (-1) 会一直对不上，
        // 表现就是"站在玩家右边却朝右"，直到玩家第一次绕到它右边才会突然镜像。
        this.visual?.setScale(this.facing, 1, 1);
    }

    /**
     * 推进射击冷却。
     * @param deltaTime 帧间隔。
     */
    private tickAttack(deltaTime: number): void {
        if (this.attackCooldown > 0) {
            this.attackCooldown -= deltaTime;
            return;
        }

        const target = CombatRegistry.first('player');

        if (!target) {
            return;
        }

        const position = this.node.position;
        const playerPosition = target.node.position;
        const distance = Math.hypot(playerPosition.x - position.x, playerPosition.y - position.y);

        if (distance > this.attackRange) {
            return;
        }

        this.attackCooldown = this.enraged ? this.attackInterval * 0.72 : this.attackInterval;
        this.beginShotCycle();
    }

    /** 拉弓：播动画、把动画压到射击节奏上、到"松手帧"放箭。 */
    private beginShotCycle(): void {
        const interval = this.attackCooldown;
        const clipLength = this.clipLengths.get(this.attackClip) ?? 0;

        // 动画跟着节奏压缩，但最多 3 倍，再快就只剩一团抽动。
        const speedScale = clipLength > 0 ? Math.max(0.5, Math.min(3, clipLength / interval)) : 1;
        const release = Math.min(this.arrowReleaseTime / speedScale, interval * 0.9);

        this.isAttacking = true;
        this.playClip(this.attackClip, speedScale);
        this.scheduleOnce(this.fireVolley, release);
    }

    /** 放箭。朝向在"松手"这一刻才取，所以玩家移动是能甩开箭的。 */
    private fireVolley(): void {
        const target = CombatRegistry.first('player');
        const position = this.node.position;

        let aimX = this.facing;
        let aimY = 0;

        if (target) {
            const playerPosition = target.node.position;

            aimX = playerPosition.x - position.x;
            aimY = playerPosition.y - position.y;
        }

        const length = Math.hypot(aimX, aimY) || 1;

        aimX /= length;
        aimY /= length;

        // 松手这一帧的方向才是箭真正飞出去的方向，用它对最后一次朝向。
        // 拉弓期间的跟随只保证"看着像在瞄"，这里才是权威值：
        // 万一玩家在抬手窗口里绕到另一侧，也不会出现"箭向左、人朝右"。
        this.applyFacing(aimX);

        const count = this.enraged ? this.enragedArrowCount : this.arrowCount;
        const step = (this.spreadAngle * Math.PI) / 180;
        const baseAngle = Math.atan2(aimY, aimX);

        for (let i = 0; i < count; i += 1) {
            // 以瞄准方向为中心左右对称展开，count = 1 时 offset 自动为 0。
            const angle = baseAngle + (i - (count - 1) * 0.5) * step;

            this.spawnArrow(Math.cos(angle), Math.sin(angle), aimX, aimY);
        }
    }

    /**
     * 从对象池取一支箭并发射。
     * @param directionX 飞行方向 x。
     * @param directionY 飞行方向 y。
     * @param originX 出箭方向 x（用于算出箭点位置）。
     * @param originY 出箭方向 y。
     */
    private spawnArrow(directionX: number, directionY: number, originX: number, originY: number): void {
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

        node.setPosition(
            position.x + originX * this.arrowOffset,
            position.y + originY * this.arrowOffset,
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
            faction: 'enemy',
            damage: this.arrowDamage,
            // 箭和"能不能开火"用同一个数：开火距离 640，那么箭也只飞 640。
            // 不然 BOSS 会在射程边缘放一支飞得更远的箭，规则看着就自相矛盾。
            range: this.attackRange,
        });
    }

    /** 播剪辑。同名且正在播就不重复 play，否则每帧重置会卡在第 0 帧。 */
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

    /** 攻击动画播完后解锁移动。 */
    private onAnimationFinished(): void {
        if (this.currentClip === this.attackClip) {
            this.isAttacking = false;
            this.currentClip = '';
        }
    }

    /** 缓存剪辑时长，用来算动画倍速。 */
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

    /** 受击闪白：把表现层染色，很快恢复。 */
    private flash(): void {
        if (!this.visualSprite) {
            return;
        }

        this.visualSprite.color = new Color(255, 140, 140, 255);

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
     * 倒下。
     *
     * 这里同样不能用 `active = false`：组件调度器在节点失活时会暂停，
     * 一旦失活，重生计时就永远不会走。所以只把缩放做到 0，节点保持激活。
     */
    private die(): void {
        this.dead = true;
        this.isAttacking = false;
        this.currentClip = '';
        this.unscheduleAllCallbacks();

        this.node.setScale(0.0001, 0.0001, 1);
        tween(this.node).to(DEATH_TIME, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' }).start();

        Demo3_Boss.defeats += 1;
        this.scheduleOnce(this.revive, this.respawnDelay);
    }

    /** 重生：回出生点、回满血、弹回原大小。 */
    private revive(): void {
        this.hp = this.maxHp;
        this.dead = false;
        this.enraged = false;
        this.attackCooldown = this.attackInterval;

        this.node.setPosition(this.spawnPosition);
        this.node.setScale(0, 0, 1);
        this.visual?.setScale(this.facing, 1, 1);
        this.syncBar();
        this.currentClip = '';

        Tween.stopAllByTarget(this.node);
        tween(this.node).to(REVIVE_TIME, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    }
}

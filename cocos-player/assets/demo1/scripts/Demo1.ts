import {
    _decorator,
    Animation,
    AnimationState,
    Component,
    EventKeyboard,
    Input,
    input,
    instantiate,
    KeyCode,
    Node,
    Prefab,
    UITransform,
    Vec3,
    view,
} from 'cc';
import { Demo1_Arrow } from './Demo1_Arrow';

const { ccclass, property } = _decorator;

/**
 * demo1：角色的移动与攻击。
 *
 * 全部逻辑集中在本文件，只做三件事：
 * 1. 读键盘输入，算出这一帧想往哪个方向走；
 * 2. 按「方向 × 速度 × deltaTime」把坐标往前推，并夹在 Canvas 范围内；
 * 3. 根据「有没有移动 / 有没有在攻击」切换 idle、walk、attack 三个剪辑。
 *
 * 节点约定
 * Player（逻辑根节点，脚本挂这里）
 * └── Visual（UITransform + Sprite + Animation）
 */

/**
 * 生命周期速记：
 * onLoad    —— 节点首次激活时调用一次，适合取引用、算初始值；
 * onEnable  —— 组件启用时调用，适合注册事件监听；
 * start     —— 首次 update 之前调用一次；
 * update    —— 每帧渲染前调用，deltaTime 为上一帧到当前帧的秒数；
 * onDisable —— 组件禁用时调用，适合注销监听；
 * onDestroy —— 节点销毁时调用，适合释放资源。
 */
@ccclass('Demo1')
export class Demo1 extends Component {
    /** 视觉节点：朝向翻转只作用在它身上，根节点始终保持 scale = 1。 */
    @property({
        type: Node,
        tooltip: '视觉节点（Player 下的 Visual）',
    })
    public visual: Node | null = null;

    /** Visual 节点上的 Animation 组件。 */
    @property({
        type: Animation,
        tooltip: 'Visual 上的 Animation 组件',
    })
    public animation: Animation | null = null;

    /** 移动速度，单位：像素/秒。与帧率无关，60fps 和 30fps 走得一样快。 */
    @property({
        tooltip: '移动速度（像素/秒）',
        range: [50, 800, 1],
    })
    public speed = 220;

    /** 待机剪辑名，必须和 Animation 组件 Clips 列表里的名字完全一致。 */
    @property({ tooltip: '待机剪辑名' })
    public idleClip = 'demo1_idle';

    /** 行走剪辑名。 */
    @property({ tooltip: '行走剪辑名' })
    public walkClip = 'demo1_walk';

    /** 攻击剪辑名。 */
    @property({ tooltip: '攻击剪辑名' })
    public attackClip = 'demo1_attack';

    /** 攻击期间是否锁住移动；关掉就是「边走边砍」。 */
    @property({ tooltip: '攻击期间禁止移动' })
    public lockMoveWhenAttacking = false;

    /** 箭矢预制体；留空则攻击时不射箭。 */
    @property({ type: Prefab, tooltip: '箭矢预制体（assets/demo1/prefabs/Arrow.prefab）' })
    public arrowPrefab: Prefab | null = null;

    /** 出箭点相对角色中心的水平偏移，会按朝向自动镜像。 */
    @property({ tooltip: '出箭点水平偏移（像素）' })
    public arrowOffsetX = 32;

    /** 出箭点相对角色中心的垂直偏移。 */
    @property({ tooltip: '出箭点垂直偏移（像素）' })
    public arrowOffsetY = 6;

    /** 攻击开始后第几秒放箭，对应攻击动画里的「松手帧」。 */
    @property({ tooltip: '攻击开始后多少秒放箭（秒）' })
    public arrowReleaseTime = 0.45;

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

    /** 当前朝向：1 右、-1 左。0 是非法值，永远不要往这里写 0。 */
    private facing = 1;

    /** 是否正在播攻击动画。 */
    private isAttacking = false;

    /** 正在播放的剪辑名，用来避免同一剪辑被重复 play（重复 play 会从头开始）。 */
    private currentClip = '';

    /** 角色占的半宽 / 半高，用于边界计算。 */
    private halfBodyWidth = 0;
    private halfBodyHeight = 0;

    /** 父节点（Canvas）的 UITransform，用于算可视范围。 */
    private parentTransform: UITransform | null = null;

    /** 复用临时向量，避免每帧 new Vec3 产生垃圾。 */
    private readonly tempPosition = new Vec3();

    protected onLoad(): void {
        // 没在编辑器里拖引用时，按约定的节点名自动找一次。
        if (!this.visual) {
            this.visual = this.node.getChildByName('Visual');
        }

        if (!this.animation && this.visual) {
            this.animation = this.visual.getComponent(Animation);
        }

        this.parentTransform =
            this.node.parent?.getComponent(UITransform) ?? null;

        //量出 Visual 占的半宽半高
        this.measureBody();
        // 检查三个剪辑名是否真的在 Clips 列表里
        this.validateClips();

        // 攻击动画播完要靠这个事件回到待机，必须监听。
        this.animation?.on(
            Animation.EventType.FINISHED,
            this.onAnimationFinished,
            this,
        );
    }

    protected onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);

        // 组件被禁用时键可能还按着，不清理会“卡键”：松开后依然一直走。
        this.pressedKeys.clear();

        // 取消还没到点的放箭回调，避免禁用后凭空射出一支箭。
        this.unscheduleAllCallbacks();
    }


    protected onDestroy(): void {
        this.animation?.off(
            Animation.EventType.FINISHED,
            this.onAnimationFinished,
            this,
        );

        this.unscheduleAllCallbacks();
    }

    /**
     * 每帧更新：输入 → 位移 → 动画。
     * @param deltaTime 上一帧到当前帧经过的秒数。
     */
    protected update(deltaTime: number): void {
        // 攻击中锁移动：直接跳过这一帧的移动与状态切换，动画继续由 Animation 自己播。
        if (this.isAttacking && this.lockMoveWhenAttacking) {
            return;
        }

        // 第一步：把「按了哪些键」翻译成方向。斜着按就是 (1,1) 这种组合。
        const directionX = this.readAxis(Demo1.LEFT_KEYS, Demo1.RIGHT_KEYS);
        const directionY = this.readAxis(Demo1.DOWN_KEYS, Demo1.UP_KEYS);

        // 第二步：只有存在水平输入时才改朝向；上下移动保持原来的朝向。
        this.setFacing(directionX);

        // 第三步：真正移动。
        this.move(directionX, directionY, deltaTime);

        // 攻击动画播到一半时，不允许被 walk / idle 顶掉（边走边砍的情况下）。
        if (this.isAttacking) {
            return;
        }

        // 第四步：动画跟着状态走。
        const isMoving = directionX !== 0 || directionY !== 0;
        this.playClip(isMoving ? this.walkClip : this.idleClip);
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
     * 注意：只有方向非 0 才允许翻转，否则松手时会把 scale.x 设成 0，人物直接消失。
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

        // 负缩放就是横向镜像，只改 Visual，根节点和将来的碰撞体不受影响。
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
            // 父节点不是 UI 节点时退回屏幕尺寸，避免完全失去限制。
            const size = view.getVisibleSize();
            halfCanvasWidth = size.width * 0.5;
            halfCanvasHeight = size.height * 0.5;
        }

        // 再扣掉角色自身半个身位，贴边时不会露半个身子。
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

        // 用绝对值：翻转后 scale.x 是 -1，宽度不会因此变化。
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

    /** 尝试发起一次攻击；攻击中重复按无效。 */
    private tryAttack(): void {
        if (!this.animation || this.isAttacking) {
            return;
        }

        this.isAttacking = true;
        this.currentClip = this.attackClip;
        this.animation.play(this.attackClip);

        // 不立刻出箭：等动画播到松手那一帧再生成，看起来才是「射出去」的。
        this.scheduleOnce(this.spawnArrow, this.arrowReleaseTime);
    }

    /**
     * 在角色身前生成一支箭，并交给 Demo1_Arrow 自己去飞。
     *
     * Demo1 只决定「何时、在哪、往哪」，
     * 速度、存活时间、贴图镜像这些都由箭自己负责。
     */
    private spawnArrow(): void {
        if (!this.arrowPrefab) {
            console.warn('[Demo1] 没有配置 arrowPrefab，跳过射箭。');
            return;
        }

        // 箭挂在 Canvas 下，不能挂在 Player 下，否则会跟着角色走、跟着翻转。
        const parent = this.node.parent;

        if (!parent) {
            return;
        }

        const arrowNode = instantiate(this.arrowPrefab);
        arrowNode.setParent(parent);

        // 获取player1的本地坐标（即相对父节点 Canvas 的位置），写入到tempPosition变量
        this.node.getPosition(this.tempPosition);
        // 角色和箭是同一个父节点，坐标系相同，可以直接相加。
        arrowNode.setPosition(
            this.tempPosition.x + this.arrowOffsetX * this.facing,
            this.tempPosition.y + this.arrowOffsetY,
            0,
        );

        // 获取箭上的脚本
        const arrow = arrowNode.getComponent(Demo1_Arrow);

        if (!arrow) {
            console.error('[Demo1] 箭矢预制体根节点缺少 Demo1_Arrow 组件。');
            arrowNode.destroy();
            return;
        }
        // 调用脚本的 射箭方法
        arrow.launch(this.facing, 0,900);
    }

    /**
     * 非循环动画播完的回调。
     * 只关心攻击：播放结束就解锁，让 update 下一帧切回 idle / walk。
     * @param args 不同 Cocos 版本参数个数不同，这里按类型找 AnimationState。
     */
    private onAnimationFinished(...args: unknown[]): void {
        const state = args.find(
            (arg): arg is AnimationState => arg instanceof AnimationState,
        );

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
            console.error('[Demo1] 缺少 Animation 组件，动画不会播放。');
            return;
        }

        const clips = this.animation.clips;
        const names = [this.idleClip, this.walkClip, this.attackClip];
        const missing = names.filter(
            (name) => !clips.some((clip) => clip && clip.name === name),
        );

        if (missing.length > 0) {
            console.warn(
                `[Demo1] 这些剪辑不在 Animation 的 Clips 列表里：${missing.join(', ')}。` +
                    `现有剪辑：[${clips.map((clip) => clip?.name).join(', ')}]`,
            );
        }
    }

    /**
     * 按下按键。
     * @param event 键盘事件。
     */
    onKeyDown(event: EventKeyboard): void {
        this.pressedKeys.add(event.keyCode);

        if (event.keyCode === KeyCode.KEY_J || event.keyCode === KeyCode.SPACE) {
            this.tryAttack();
        }
    }

    /**
     * 松开按键。
     * @param event 键盘事件。
     */
    onKeyUp(event: EventKeyboard): void {
        this.pressedKeys.delete(event.keyCode);
    }
}
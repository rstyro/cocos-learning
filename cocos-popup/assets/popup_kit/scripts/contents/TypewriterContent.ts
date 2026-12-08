import { _decorator, AudioClip, AudioSource, Label, Layout, Node, ScrollView, UITransform, warn } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
import { TypewriterOptions, hexColor } from '../core/PopupTypes';
import { PopupSkinData } from '../skin/PopupSkin';
const { ccclass, property } = _decorator;

/** 末尾光标。用全角竖条，中文字体里不会缺字。 */
const CURSOR = '▌';
/** 光标闪烁周期（秒） */
const CURSOR_BLINK = 0.5;
/** 打字过程中"滚动跟随"的节流间隔（秒），每帧滚会打架 */
const SCROLL_FOLLOW = 0.25;

/** 打字机正文的入参：正文 + 播放参数 */
export type TypewriterParams = { text: string } & TypewriterOptions;

/**
 * 剧情/故事正文内容组件（打字机效果）。挂到 TypewriterContent.prefab 根节点。
 *
 * Prefab 节点结构：
 *   TypewriterContent   UITransform(504×N, 锚点 0.5/0.5) + 本脚本
 *   └── Text            UITransform(504×N, 锚点 0.5/1) + Label(RESIZE_HEIGHT, 顶对齐, 左对齐)
 *
 * 三个关键设计：
 * 1. **面板不跟着打字抖**：`init` 里先按"全文 + 光标"量一次高度并缓存，`getPreferredHeight()`
 *    返回这个值，壳在挂载时就把面板撑到最终尺寸。之后逐字显示只改字符串，不再动面板。
 * 2. **逐字驱动用 `update(dt)` 累加器**，不是每个字一个 `scheduleOnce`——几百个字就是几百个
 *    定时器，既费又难停。累加器还能顺手做"标点后多停一会儿"。
 * 3. **先量后清**：`Label.overflow = RESIZE_HEIGHT` 时高度跟着文字长，量完立刻切回按行增长
 *    的正常流程；配合每帧 `syncLayout()` 把根节点高度与正文高度对齐，滚动模式下 ScrollView
 *    content 的高度就等于"已经写到哪"，`scrollToBottom` 才能跟着笔尖走而不是跳到空行。
 *
 * 交互约定：
 * - 打字中点正文 / 点 X / 点底部按钮 → 只补全全文，不关闭（`canClose` 返回 false）。
 * - 打完后再点正文 → 触发 `params.onAdvance`，关不关由业务决定（不擅自关，避免误杀剧情）。
 */
@ccclass('TypewriterContent')
export class TypewriterContent extends PopupContentBase {
    /** 正文 Label，Inspector 拖引用 */
    @property(Label) lbl: Label = null!;
    /** 每显示 N 个字播一次打字音；填 0 关闭 */
    @property({ tooltip: '每显示 N 个字播一次打字音，避免糊成一片；0 = 不播' })
    soundEvery = 2;
    /** 打字音（可选，不填则静音） */
    @property(AudioClip) typeClip: AudioClip = null!;

    /** 拆成单字后的正文。用 Array.from 而不是 split('')，emoji 这类代理对不会被劈成两半 */
    private _chars: string[] = [];
    /** 已显示的字数 */
    private _shown = 0;
    /** 已显示的字符串缓存，避免每帧 slice + join */
    private _head = '';
    /** 打字节奏累加器（秒）。允许为负——负值就是"标点后的额外等待" */
    private _acc = 0;
    /** 每个字的间隔（秒） */
    private _interval = 1 / 24;
    private _playing = false;
    private _done = false;
    private _skipped = false;
    private _opts: TypewriterOptions = {};
    /** 全文排版高度（面板按它一次性撑开） */
    private _fullHeight = 0;
    /** 正文排版宽度 */
    private _width = 504;
    private _cursorOn = true;
    private _cursorTimer = 0;
    private _scrollTimer = 0;
    private _soundCount = 0;
    private _audio: AudioSource | null = null;
    /** 当前父节点，用来判断是否需要手工贴顶、是否处在 ScrollView 里 */
    private _parent: Node | null = null;
    private _scroll: ScrollView | null = null;

    /** 是否还在打字（业务侧可用来判断要不要显示"点击继续"提示） */
    get isPlaying() { return this._playing; }

    init(params: TypewriterParams) {
        this._opts = params ?? {};
        const text = params?.text ?? '';

        this._chars = Array.from(text);
        this._head = '';
        this._shown = 0;
        this._acc = 0;
        this._playing = false;
        this._done = false;
        this._skipped = false;
        this._cursorOn = true;
        this._cursorTimer = 0;
        this._scrollTimer = 0;
        this._soundCount = 0;
        this._interval = 1 / Math.max(1, this._opts.cps ?? 24);
        this._width = this.node.getComponent(UITransform)?.contentSize.width || 504;

        if (!this.lbl) {
            warn('[TypewriterContent] lbl 未绑定，请在 Prefab 上把 Text 节点的 Label 拖进来');
            return;
        }

        // ① 先按「全文 + 光标」量高度并缓存：壳拿它一次性把面板撑到最终尺寸
        const measure = text + (this._opts.showCursor === false ? '' : CURSOR);
        this.lbl.overflow = Label.Overflow.RESIZE_HEIGHT;
        this.lbl.string = measure;
        this.lbl.updateRenderData(true);
        const measured = this.lbl.node.getComponent(UITransform)?.contentSize.height ?? 0;
        this._fullHeight = Math.max(measured, this.lbl.lineHeight) + 2;

        // ② 清空，从第一个字开始；先认父级，syncLayout 才知道该怎么贴顶
        this.lbl.string = '';
        this.lbl.updateRenderData(true);
        this.bindParent();
        this.syncLayout();

        // ③ 点正文 = 补全 / 继续
        this.node.off(Node.EventType.TOUCH_END, this.onTouch, this);
        this.node.on(Node.EventType.TOUCH_END, this.onTouch, this);

        this._playing = this._chars.length > 0;
        if (!this._playing) this.finish(false);
    }

    update(dt: number) {
        if (!this._playing) return;

        let dirty = false;

        // 按时间累加推进字数：不受帧率影响，掉帧时也不会一次蹦出好几个字。
        // 单帧最多补 0.1 秒的量——切后台回来时不会一口气把整段话吐出来。
        this._acc += Math.min(dt, 0.1);
        while (this._shown < this._chars.length && this._acc >= this._interval) {
            this._acc -= this._interval;
            const ch = this._chars[this._shown++];
            this._head += ch;
            this._acc -= this.pauseFor(ch);
            dirty = true;

            if (this.typeClip && this.soundEvery > 0 && ++this._soundCount >= this.soundEvery) {
                this._soundCount = 0;
                this.playTypeSound();
            }
        }

        if (this._opts.showCursor !== false) {
            this._cursorTimer += dt;
            if (this._cursorTimer >= CURSOR_BLINK) {
                this._cursorTimer = 0;
                this._cursorOn = !this._cursorOn;
                dirty = true;
            }
        }

        if (dirty) this.render();
        if (this._shown >= this._chars.length) { this.finish(false); return; }
        this.followScroll(dt);
    }

    /**
     * 每帧再对齐一次尺寸/位置。
     *
     * 为什么不在 init 里算一次就完事：壳的顺序是「先挂内容，再按内容高度重排面板」，
     * init 那一刻 PlainRoot 还是 Prefab 里的旧高度，贴顶会算偏几十像素；
     * 等它排完再对齐才准。每帧只是读高度 + 两次 setPosition / setContentSize，开销可忽略。
     */
    lateUpdate() {
        if (!this.lbl) return;
        // 父级可能被壳换过（普通模式内容超长 → 升级成滚动态），每帧重认一次，没变就是一次引用比较
        this.bindParent();
        this.syncLayout();
    }

    /** 立刻补全全文（跳过打字动画）。点正文、点关闭按钮都会走到这里。 */
    skip() {
        if (!this._playing) return;
        this.finish(true);
    }

    /**
     * 打字中点 X / 底部按钮：第一次只补全，不关闭。
     * 剧情弹框最常见的事故就是手滑把还没读的文案点没了。
     */
    canClose(): boolean {
        if (!this._playing) return true;
        if (this._opts.skippable === false) return true; // 明确不许跳过，那就直接关
        this.skip();
        return false;
    }

    /** 关闭时回传播放结果：skipped = 是否是玩家点出来的补全 */
    getResult() {
        return { completed: this._done, skipped: this._skipped };
    }

    /** 面板高度按「全文排完」的高度算，而不是按当前已显示的字数 */
    getPreferredHeight(): number {
        return this._fullHeight;
    }

    /**
     * 只套颜色，不动字号。
     * 面板高度是 init 里按当前字号量出来的，这里改字号会让高度失准（壳只排一次版）。
     * 要换字号，请改 Prefab 上的 Label。
     */
    applySkin(skin: PopupSkinData) {
        if (!this.lbl || !skin?.content) return;
        this.lbl.color = hexColor(skin.content.textColor);
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_END, this.onTouch, this);
    }

    // ---- 内部实现 ----

    /** 重绘正文（含光标），并同步尺寸 */
    private render() {
        const cursor = this._opts.showCursor !== false && this._cursorOn ? CURSOR : '';
        this.lbl.string = this._head + cursor;
        // 强制当场排版：不这样做，本帧量到的还是上一帧的高度，滚动会慢半拍
        this.lbl.updateRenderData(true);
        this.syncLayout();
    }

    /**
     * 把根节点 / 正文框尺寸对齐到"当前文字高度"，并做贴顶定位。
     * Label 锚点在顶边(0.5,1)，位置 y = 高度/2 时，它的顶边正好压在根节点顶边上。
     */
    private syncLayout() {
        const lblUt = this.lbl.node.getComponent(UITransform);
        const h = Math.max(lblUt?.contentSize.height ?? 0, this.lbl.lineHeight);
        this.lbl.node.setPosition(0, h / 2, 0);

        const ut = this.node.getComponent(UITransform);
        if (ut) ut.setContentSize(this._width, h);

        // 普通模式（PlainRoot 没有 Layout）：父节点以中心为原点，
        // 不修正的话短文本会先出现在内容区正中间，然后向上下两头长。
        if (!this._parent) return;
        if (!this._parent.getComponent(Layout)) {
            const pUt = this._parent.getComponent(UITransform);
            if (pUt) this.node.setPosition(0, pUt.contentSize.height / 2 - h / 2, 0);
        }
    }

    /** 记住父节点与可能所在的 ScrollView；父级换过（如壳把内容升级成滚动态）就重绑 */
    private bindParent() {
        const p = this.node.parent;
        if (p === this._parent) return;
        this._parent = p;

        // 注意：3.8 的 Node 上没有 getComponentInParent（只有 getComponentInChildren），
        // 这里自己往上爬，顺便兼容 3.x 各小版本
        let cur: Node | null = p;
        this._scroll = null;
        while (cur) {
            const sv = cur.getComponent(ScrollView);
            if (sv) { this._scroll = sv; break; }
            cur = cur.parent;
        }
    }

    /** 长文在滚动模式里让视窗跟着"正在写的这一行"走，别让新字写到裁剪区外面 */
    private followScroll(dt: number) {
        if (!this._scroll || this._opts.autoScroll === false) return;
        this._scrollTimer += dt;
        if (this._scrollTimer < SCROLL_FOLLOW) return;
        this._scrollTimer = 0;

        const viewUt = this._scroll.content?.parent?.getComponent(UITransform);
        const contentUt = this._scroll.content?.getComponent(UITransform);
        if (!viewUt || !contentUt) return;
        if (contentUt.contentSize.height > viewUt.contentSize.height + 1) {
            this._scroll.scrollToBottom(0.15);
        }
    }

    /** 标点后的额外停顿（秒）。长句一点不停顿会很"机器味" */
    private pauseFor(ch: string): number {
        if (this._opts.punctuationPause === false) return 0;
        if ('。！？!?…'.includes(ch)) return 0.18;
        if ('，、；：,;:'.includes(ch)) return 0.08;
        if (ch === '\n') return 0.12;
        return 0;
    }

    private playTypeSound() {
        if (!this._audio || !this._audio.isValid) {
            this._audio = this.node.addComponent(AudioSource);
        }
        this._audio.playOneShot(this.typeClip!, 0.5);
    }

    /** 收尾：补全全文、去光标、回调业务 */
    private finish(skipped: boolean) {
        if (this._done) return;
        this._done = true;
        this._playing = false;
        this._skipped = skipped;
        this._shown = this._chars.length;
        this._head = this._chars.join('');
        this._cursorOn = false;
        this.lbl.string = this._head;
        this.lbl.updateRenderData(true);
        this.syncLayout();
        this._opts.onComplete?.(skipped);
    }

    private onTouch() {
        if (this._playing) {
            if (this._opts.skippable === false) return;
            this.skip();
            return;
        }
        // 已经打完：交给业务决定"继续/关闭"，这里不擅自关弹框
        this._opts.onAdvance?.();
    }
}
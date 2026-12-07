import {
    _decorator, Component, Node, Sprite, Label, Button, UITransform,
    instantiate, tween, Vec3, UIOpacity, Font, AudioSource,
    AudioClip, Layers, ScrollView, Mask, Widget, Layout, isValid,
} from 'cc';
import { PopupSkin, PopupSkinData, ButtonSkinSet } from '../skin/PopupSkin';
import { PopupContentBase } from './PopupContentBase';
import { PopupButton } from '../widget/PopupButton';
import {
    PopupOpenOpts, NormalizedAction,
    normalizeActions, normalizeScroll, hexColor,
} from './PopupTypes';

const { ccclass, property } = _decorator;

/**
 * 弹框"壳"。所有弹框共用这一个脚本与 Prefab。
 *
 * 四类形态开关（见 PopupOpenOpts）：
 *   1) actions       —— 底部按钮栏：0/1/2 个按钮
 *   2) showClose     —— 右上角关闭 X
 *   3) clickToClose  —— 点遮罩是否关闭
 *   4) scroll        —— 内容区是否滚动
 *
 * Prefab 节点结构要求（详见落地指南第三节）：
 *   PopupDialog
 *   ├── Mask                   PopupMask + BlockInputEvents + Sprite + Widget
 *   └── Panel                  Sprite(Sliced)
 *       ├── TitleBar
 *       │   ├── TitleLabel
 *       │   └── BtnClose       Button + PopupButton
 *       ├── ContentRoot        UITransform + Widget
 *       │   ├── ContentBg      Sprite(Sliced) + Widget
 *       │   ├── PlainRoot      UITransform + Widget   ← 不滚动内容挂这里
 *       │   └── ScrollRoot     UITransform + Widget   ← 滚动模式整支启用
 *       │       └── ScrollView
 *       │           └── view   Mask + UITransform
 *       │               └── content UITransform      ← 滚动内容挂这里
 *       └── ButtonBar          Layout
 *           ├── BtnPrimary     Button + PopupButton + Label
 *           └── BtnSecondary   Button + PopupButton + Label
 *
 * 所有 Button 组件的 Click Events 留空，点击逻辑统一由本脚本注入 PopupButton.onSafeClick。
 */
@ccclass('PopupDialog')
export class PopupDialog extends Component {
    // ---- Prefab 节点引用（在 Inspector 里拖好）----
    @property(Node) mask: Node = null!;
    @property(Node) panel: Node = null!;
    @property(Node) contentRoot: Node = null!;
    /** 不滚动内容的挂载点 */
    @property(Node) plainRoot: Node = null!;
    /** 滚动模式整支容器的开关节点 */
    @property(Node) scrollRoot: Node = null!;
    @property(ScrollView) scrollView: ScrollView = null!;
    /** 滚动内容的挂载点（ScrollView.content） */
    @property(Node) scrollContent: Node = null!;
    @property(Label) lblTitle: Label = null!;
    @property(Node) btnClose: Node = null!;
    @property(Node) buttonBar: Node = null!;
    @property(Button) btnPrimary: Button = null!;
    @property(Button) btnSecondary: Button = null!;
    @property(Label) lblPrimary: Label = null!;
    @property(Label) lblSecondary: Label = null!;
    /** 内容区九宫格底板（可为 null，则不加底板） */
    @property(Sprite) contentBgSprite: Sprite = null!;

    private skin: PopupSkinData | null = null;
    private skinName = '';
    private contentComp: PopupContentBase | null = null;
    private audio: AudioSource | null = null;
    private clips: Record<string, AudioClip | null> = {};
    /** 本帧是否存在底部按钮栏（决定面板底部的留白高度，影响自动高度） */
    private _hasActions = false;
    /** 关闭完成后的回调，由 PopupManager 注入，用于出栈 + 触发排队 */
    private _onClosed: ((result?: any) => void) | null = null;
    /** ContentRoot 初始尺寸快照（每次 open 抓一次）；面板高度是算出来的，实际只用到 .x 当正文排版基准 */
    private _baseContentSize = new Vec3();
    /** 防止动画期间重复触发关闭 */
    private _busy = false;

    /** 标题条高度（含标题上方的留白） */
    private static readonly TITLE_H = 88;
    /** 内容区左右留白，面板宽 600 - 28*2 = 544 */
    private static readonly CONTENT_SIDE = 28;
    /** 内容区最小高度：再短的内容也保留这个高度，避免出现「一条缝」的弹框 */
    private static readonly CONTENT_MIN_H = 120;
    /** 内容区最大高度：超过这个高度才开始滚动（720×1280 下留出上下安全区） */
    private static readonly CONTENT_MAX_H = 640;
    /** 有按钮栏时的底部块：68 按钮 + 24 边距 + 4 间隙 */
    private static readonly BOTTOM_WITH_BAR = 96;
    /** 无按钮栏时的底部留白 */
    private static readonly BOTTOM_NO_BAR = 28;
    /** 正文上下内边距，与 content 上 Layout 的 paddingTop/Bottom 保持一致 */
    private static readonly TEXT_PAD_Y = 18;

    /**
     * 打开弹框。由 PopupManager 调用，业务侧一般不直接调。
     * @param opts 形态参数
     * @param onClosed 关闭完成回调（Manager 传进来做出栈）
     */
    async open(opts: PopupOpenOpts, onClosed?: (result?: any) => void) {
        this._onClosed = onClosed ?? null;
        this._busy = false;
        // v1 隐患：上次的内容组件没清，本次不传内容时残留 → close 里可能访问已销毁组件
        this.contentComp = null;
        const rootUtInit = this.contentRoot.getComponent(UITransform)!;
        this._baseContentSize.set(rootUtInit.contentSize.width, rootUtInit.contentSize.height, 0);

        // 皮肤是异步加载的，必须先加载完再做所有套皮操作
        this.skinName = opts.skin ?? 'default';
        this.skin = await PopupSkin.load(this.skinName);
        await this.applySkin(opts);

        // —— 开关 1：标题 + 关闭 X ——
        this.lblTitle.string = opts.title ?? '';
        this.btnClose.active = opts.showClose !== false;

        // 按钮栏先定好（面板底部留白取决于有没有按钮栏，必须早于内容挂载）
        const acts = normalizeActions(opts.actions);
        this._hasActions = acts.length > 0;
        this.applyActions(acts);

        // —— 开关 3：遮罩点击 ——
        const maskComp = this.mask.getComponent('PopupMask') as any;
        maskComp?.init(() => this.close(), opts.clickToClose ?? false);
        const mSprite = this.mask.getComponent(Sprite)!;
        mSprite.color = hexColor(this.skin.mask.color, opts.maskAlpha ?? this.skin.mask.alpha);

        // —— 进场前先把节点亮起来（隐藏态下 Label 不会排版，量不到正文高度）——
        //    面板此刻已套好皮肤、透明度置 0，不会露馅
        this.panel.setScale(new Vec3(0.6, 0.6, 1));
        const op = this.panel.getComponent(UIOpacity) ?? this.panel.addComponent(UIOpacity);
        op.opacity = 0;
        this.node.active = true;

        // —— 开关 2：内容区（普通 / 滚动）+ 按内容自动算面板高度 ——
        this.mountContent(opts);

        // —— 进场动画 + 打开音效 ——
        this.playClip('open');
        tween(op).to(0.18, { opacity: 255 }).start();
        tween(this.panel)
            .to(0.18, { scale: new Vec3(1.05, 1.05, 1) }, { easing: 'backOut' })
            .to(0.08, { scale: new Vec3(1, 1, 1) })
            .start();
        opts.onOpen?.();
    }

    /** 按皮肤配置给壳的各个部位套图/色/字体/音效。 */
    private async applySkin(opts: PopupOpenOpts) {
        const s = this.skin!;
        // 主底板
        const panelSprite = this.panel.getComponent(Sprite)!;
        panelSprite.spriteFrame = await PopupSkin.loadFrame(this.skinName, s.panel.spriteFrame);
        panelSprite.type = Sprite.Type.SLICED; // 九宫格，避免拉伸变形

        // 内容区底板（v1 声明了 contentBg 却从没用，这里真正应用）
        if (this.contentBgSprite) {
            this.contentBgSprite.spriteFrame = await PopupSkin.loadFrame(this.skinName, s.contentBg.spriteFrame);
            this.contentBgSprite.type = Sprite.Type.SLICED;
        }

        // 遮罩颜色与透明度
        this.mask.getComponent(Sprite)!.color = hexColor(s.mask.color, opts.maskAlpha ?? s.mask.alpha);

        // 标题字体与字号
        if (s.title.font) {
            this.lblTitle.font = await PopupSkin.loadFont(this.skinName, s.title.font) as Font;
        }
        this.lblTitle.color = hexColor(s.title.color);
        this.lblTitle.fontSize = s.title.fontSize;

        // 按钮三态贴图
        await this.applyButtonSet(this.btnPrimary, s.buttons.primary);
        await this.applyButtonSet(this.btnSecondary, s.buttons.secondary);
        await this.applySingleFrame(this.btnClose, s.close.spriteFrame);

        // 音效缓存（加载失败不致命，忽略即可）
        this.clips['click'] = await PopupSkin.loadAudio(this.skinName, s.audio.click).catch(() => null);
        this.clips['open'] = await PopupSkin.loadAudio(this.skinName, s.audio.open).catch(() => null);
        this.clips['close'] = await PopupSkin.loadAudio(this.skinName, s.audio.close).catch(() => null);

        // 给所有按钮注入点击音效（业务逻辑稍后由 applyActions 注入 onSafeClick）
        [this.btnPrimary, this.btnSecondary].forEach((b) => {
            const pb = b.node.getComponent(PopupButton) ?? b.node.addComponent(PopupButton);
            pb.clickClip = this.clips['click'] ?? null;
        });
        const closePb = this.btnClose.getComponent(PopupButton) ?? this.btnClose.addComponent(PopupButton);
        closePb.clickClip = this.clips['click'] ?? null;
        closePb.onSafeClick = () => this.close(); // 关闭按钮固定行为：关闭
    }

    /** 给一个 Button 套上 normal/pressed/disabled 三态 SpriteFrame。 */
    private async applyButtonSet(btn: Button, set: ButtonSkinSet) {
        const sp = btn.node.getComponent(Sprite);
        if (!sp) return;
        btn.transition = Button.Transition.SPRITE;
        btn.normalSprite = await PopupSkin.loadFrame(this.skinName, set.normal);
        btn.pressedSprite = await PopupSkin.loadFrame(this.skinName, set.pressed);
        btn.disabledSprite = await PopupSkin.loadFrame(this.skinName, set.disabled);
        sp.spriteFrame = btn.normalSprite;
        sp.type = Sprite.Type.SLICED;
    }

    /** 给单图按钮（如关闭 X）套 SpriteFrame。 */
    private async applySingleFrame(btn: Node, frameName: string) {
        const sp = btn.getComponent(Sprite);
        if (sp) sp.spriteFrame = await PopupSkin.loadFrame(this.skinName, frameName);
    }

    /**
     * 配置按钮栏：actions 为空时整条 ButtonBar 隐藏（帮助/纯展示弹框），
     * 否则按数量显示 1 或 2 个按钮。
     * 回调只通过 PopupButton.onSafeClick 注入——外部不碰 CLICK 事件（见 PopupButton 注释）。
     */
    private applyActions(actions: NormalizedAction[]) {
        this.buttonBar.active = actions.length > 0;
        if (actions.length === 0) return;
        this.bindSlot(this.btnPrimary, this.lblPrimary, actions[0]);
        if (actions[1]) {
            this.btnSecondary.node.active = true;
            this.bindSlot(this.btnSecondary, this.lblSecondary, actions[1]);
        } else {
            this.btnSecondary.node.active = false;
        }
    }

    /** 把单个按钮的文字与回调绑好。onClick 支持 Promise，异步完成后再决定是否关闭。 */
    private bindSlot(btn: Button, label: Label, action: NormalizedAction) {
        if (label) label.string = action.text;
        const pb = btn.node.getComponent(PopupButton) ?? btn.node.addComponent(PopupButton);
        pb.onSafeClick = () => {
            Promise.resolve(action.onClick?.()).then(() => {
                if (action.closeOnClick) this.close();
            });
        };
    }

    /**
     * 内容挂载：根据 scroll 开关在 PlainRoot / ScrollRoot 之间二选一。
     *
     * 为什么用两个互斥容器：如果共用一个容器，滚动模式的 Mask 会裁剪普通内容，
     * 导致确认弹框里稍长的文本被切掉。互斥切换可彻底隔离两种模式。
     */
    private mountContent(opts: PopupOpenOpts) {
        const sc = normalizeScroll(opts.scroll);
        let useScroll = sc.enabled; // 内容超上限时会自动升级成滚动模式
        this.scrollRoot.active = useScroll;
        this.plainRoot.active = !useScroll;

        const host = useScroll ? this.scrollContent : this.plainRoot;
        // v1 隐患：removeAllChildren 是延迟销毁，先移除再 instantiate 避免同帧重叠
        host.removeAllChildren();
        this.contentComp = null;

        // ① 先量内容自然高度（不夹取）
        let naturalH = 0;
        if (opts.contentPrefab) {
            // 自定义内容 Prefab：实例化后挂到宿主节点
            const node = instantiate(opts.contentPrefab);
            node.layer = Layers.Enum.UI_2D;
            node.parent = host;
            this.contentComp = node.getComponent(PopupContentBase);
            this.contentComp?.init(opts.params);
            // 皮肤就绪后回调内容自己的换肤钩子（如 ConfirmContent 加载 icon）
            if (this.skin) this.contentComp?.applySkin?.(this.skin);
            // 内容自己报高度（基类默认读 Layout 算完后的节点高度）。
            // 报的是内容自身高度，不含宿主 Layout 的上下留白（content 上 Layout 各 18），
            // 这里补齐，否则面板会比正文矮 36px，正文底部恰好压在裁剪线上。
            const ownH = this.contentComp?.getPreferredHeight?.()
                ?? node.getComponent(UITransform)?.contentSize.height
                ?? 0;
            naturalH = ownH + PopupDialog.TEXT_PAD_Y * 2;
        } else if (opts.contentText != null && this.skin) {
            // 纯文本：动态建 Label，RESIZE_HEIGHT 量出真实高度
            naturalH = this.renderText(host, opts.contentText) + PopupDialog.TEXT_PAD_Y * 2;
        }

        // ② 夹在上下限之间：短内容收高，长内容封顶后交给 ScrollView
        //    scroll.viewHeight 传了值就当本次上限用（比默认 640 更严格时生效）
        const maxH = Math.max(sc.viewHeight > 0 ? sc.viewHeight : PopupDialog.CONTENT_MAX_H, PopupDialog.CONTENT_MIN_H);
        const contentH = Math.min(Math.max(naturalH, PopupDialog.CONTENT_MIN_H), maxH);

        // ③ 内容超过上限却没过滚动开关：自动升级为滚动，避免正文漏出底板
        if (!useScroll && naturalH > contentH + 0.5) {
            useScroll = true;
            this.scrollRoot.active = true;
            this.plainRoot.active = false;
            const mounted = host.children[0]; // 刚挂上去的那份内容
            if (mounted) {
                mounted.parent = this.scrollContent;
                // 新宿主上有 Layout，先排一遍，避免第一帧内容还停在居中位置
                this.scrollContent.getComponent(Layout)?.updateLayout();
            }
        }

        // ④ 按内容高度重排面板（标题条贴顶、按钮栏贴底、内容区居中）
        this.resizeByContent(contentH);

        if (useScroll) {
            // 滚动手感开关。注意 3.8 里回弹属性叫 elastic，不是 bounce
            this.scrollView.inertia = sc.inertia !== false;
            this.scrollView.elastic = sc.bounce !== false;
            // 等一帧：让 Label/Layout 把 content 撑高后再做两件事——
            // ① 重设 scrollView.content，让 ScrollView 记下真实尺寸，否则内容超出也滚不动；
            // ② 重算 view 的裁剪区，否则文字会顶出内容底板。
            this.scheduleOnce(() => {
                if (!isValid(this.node)) return; // 异步回调里节点可能已销毁
                if (!isValid(this.scrollView, true)) return;
                this.scrollView.content = this.scrollContent;
                this.refreshClip();
            }, 0);
        } else {
            // 普通模式没有裁剪，但底板尺寸变了，同样补一次（幂等）
            this.scheduleOnce(() => {
                if (isValid(this.node)) this.refreshClip();
            }, 0);
        }
    }

    /**
     * 按内容区高度重排整个壳。
     *
     * 面板高度 = 标题条(88) + 内容区 + 底部块(有按钮 96 / 无按钮 28)，
     * 面板保持垂直居中，所以上下留白随内容对称增减。
     * 内容区、底板、两个宿主、滚动视窗按"四边 0"的关系一起跟随，
     * **Prefab 不用改**——只要 Widget 的 top/bottom 与这里的常量一致。
     * @param contentH 已夹过上下限的内容区高度
     */
    private resizeByContent(contentH: number) {
        const bottom = this._hasActions ? PopupDialog.BOTTOM_WITH_BAR : PopupDialog.BOTTOM_NO_BAR;
        const panelUt = this.panel.getComponent(UITransform)!;
        const width = panelUt.contentSize.width || 600;
        const height = PopupDialog.TITLE_H + contentH + bottom;
        panelUt.setContentSize(width, height);

        // 标题条贴顶
        const titleBar = this.panel.getChildByName('TitleBar');
        if (titleBar) {
            titleBar.getComponent(UITransform)?.setContentSize(width, PopupDialog.TITLE_H);
            titleBar.setPosition(0, height / 2 - PopupDialog.TITLE_H / 2, 0);
        }

        // 内容区：顶边距 88、底边距 bottom，垂直位置由两边间距推出
        const contentW = width - PopupDialog.CONTENT_SIDE * 2;
        this.contentRoot.getComponent(UITransform)!.setContentSize(contentW, contentH);
        this.contentRoot.setPosition(0, bottom / 2 - PopupDialog.TITLE_H / 2, 0);
        // 同步 Widget 的 bottom，否则下一帧 Widget 会把内容区拉回 Prefab 里写的 96
        const cWidget = this.contentRoot.getComponent(Widget);
        if (cWidget) {
            cWidget.bottom = bottom;
            cWidget.updateAlignment();
        }

        // 内容区内部四边 0 的节点：底板 / 两个宿主 / 滚动视窗
        const stretched = [
            this.contentBgSprite?.node,
            this.plainRoot,
            this.scrollRoot,
            this.scrollView?.node,
            this.scrollContent?.parent, // view
        ];
        stretched.forEach((n) => {
            if (!n || !isValid(n, true)) return;
            n.getComponent(UITransform)?.setContentSize(contentW, contentH);
            n.setPosition(0, 0, 0);
        });

        // 滚动内容锚点在顶边(0.5,1)，位置要跟着视窗高度走，
        // 否则视窗变矮后内容会整体往下掉（ScrollView 下一次拖动才纠正回来）
        if (this.scrollContent && isValid(this.scrollContent, true)) {
            this.scrollContent.setPosition(0, contentH / 2, 0);
        }

        // 按钮栏贴底：下边距 24，按钮高 68
        const barUt = this.buttonBar.getComponent(UITransform);
        if (barUt) {
            barUt.setContentSize(width - 80, barUt.contentSize.height);
            this.buttonBar.setPosition(0, -height / 2 + 24 + barUt.contentSize.height / 2, 0);
        }
    }

    /**
     * 纯文本内容渲染，返回量出来的正文高度。
     *
     * 文本框宽度固定（内容区宽 − 40），高度用 `RESIZE_HEIGHT` 随文本增长，
     * 字号保持皮肤配置不变；超出内容区的部分由滚动态的 `view` 裁剪，靠 ScrollView 拖动查看。
     * 量高度调了 `updateRenderData(true)`，是为了让 Label 当场算出节点高度，
     * 而不是等下一帧渲染——否则面板会先按旧高度排一次、再跳一次。
     */
    private renderText(host: Node, text: string): number {
        const node = new Node('TextContent');
        node.layer = Layers.Enum.UI_2D;
        const ut = node.addComponent(UITransform);
        const label = node.addComponent(Label);

        // 宽度基准用壳的原始内容区宽度，不受每次重排影响
        const baseW = this._baseContentSize.x || this.contentRoot.getComponent(UITransform)!.contentSize.width;
        const padX = 20; // 左右内边距，让正文离底板边缘留出呼吸位
        const width = Math.max(1, baseW - padX * 2);

        label.overflow = Label.Overflow.RESIZE_HEIGHT; // 宽度固定，高度跟文本走
        label.fontSize = this.skin!.content.fontSize;
        label.lineHeight = Math.round(this.skin!.content.fontSize * 1.4);
        label.color = hexColor(this.skin!.content.textColor);
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;
        label.string = text;

        node.parent = host;
        ut.setContentSize(width, label.lineHeight);
        // 强制同步排版，让 RESIZE_HEIGHT 立刻把真实高度写回 UITransform
        label.updateRenderData(true);
        return ut.contentSize.height;
    }

    /**
     * 重建内容视窗的裁剪区域。
     *
     * `cc.Mask` 的矩形路径是在组件 `onEnable` 时按当时的节点尺寸生成的一次性图形，
     * 若节点尺寸随后被 Widget / 内容撑高改动过，裁剪区域可能还停在旧尺寸甚至空矩形上，
     * 表现就是「文字溢出底板却没被裁掉」。这里在内容挂好后再抖一次 enabled，
     * 强制 `_updateGraphics()` 用最终尺寸重算一次裁剪区。
     */
    private refreshClip() {
        const viewNode = this.scrollContent?.parent ?? this.scrollView?.node;
        const mask = viewNode?.getComponent(Mask) as any;
        if (!mask) return;
        if (mask._graphics) {
            // 私有 API：按节点当前尺寸重算裁剪矩形（幂等，尺寸没变时等于空跑）
            mask._updateGraphics?.();
        } else {
            // 组件没建出 Graphics 属于异常状态，抖一次 enabled 让它走完整初始化
            mask.enabled = false;
            mask.enabled = true;
        }
    }

    /** 播放一个缓存的音效，没有则静默返回。 */
    private playClip(key: 'open' | 'close') {
        const clip = this.clips[key];
        if (!clip) return;
        this.audio = this.audio ?? this.node.addComponent(AudioSource);
        this.audio.playOneShot(clip);
    }

    /**
     * 关闭弹框。返回 Promise 便于外部 await。
     * canClose() 返回 false 会阻止关闭（如表单必填未填）。
     */
    close(): Promise<void> {
        return new Promise((resolve) => {
            if (this._busy || !this.node.active) { resolve(); return; }
            if (this.contentComp && !this.contentComp.canClose()) { resolve(); return; }
            this._busy = true;
            this.playClip('close');

            const op = this.panel.getComponent(UIOpacity)!;
            tween(op).to(0.12, { opacity: 0 }).start();
            tween(this.panel).to(0.12, { scale: new Vec3(0.6, 0.6, 1) })
                .call(() => {
                    this.node.active = false;
                    // 顺序不能反：先取内容脚本的返回值，再清空组件引用
                    const result = this.contentComp?.getResult?.() ?? undefined;
                    this.plainRoot.removeAllChildren();
                    this.scrollContent.removeAllChildren();
                    this.contentComp = null;
                    // 通知 Manager 出栈 + 触发同层排队队列
                    const cb = this._onClosed;
                    this._onClosed = null;
                    cb?.(result);
                    this._busy = false;
                    resolve();
                }).start();
        });
    }
}

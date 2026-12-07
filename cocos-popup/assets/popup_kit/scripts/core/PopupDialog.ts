import {
    _decorator, Component, Node, Sprite, Label, Button, UITransform,
    instantiate, tween, Vec3, UIOpacity, Font, AudioSource,
    AudioClip, Layers, ScrollView, Mask, isValid,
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
    /** 关闭完成后的回调，由 PopupManager 注入，用于出栈 + 触发排队 */
    private _onClosed: ((result?: any) => void) | null = null;
    /** ContentRoot 的初始尺寸，切回普通模式时用于还原 */
    private _baseContentSize = new Vec3();
    /** 防止动画期间重复触发关闭 */
    private _busy = false;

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

        // —— 开关 2：内容区（普通 / 滚动）——
        this.mountContent(opts);

        // —— 开关 3：底部按钮栏（0/1/2 个按钮）——
        this.applyActions(normalizeActions(opts.actions));

        // —— 开关 4：遮罩点击 ——
        const maskComp = this.mask.getComponent('PopupMask') as any;
        maskComp?.init(() => this.close(), opts.clickToClose ?? false);
        const mSprite = this.mask.getComponent(Sprite)!;
        mSprite.color = hexColor(this.skin.mask.color, opts.maskAlpha ?? this.skin.mask.alpha);

        // —— 进场动画 + 打开音效 ——
        this.node.active = true;
        this.playClip('open');
        this.panel.setScale(new Vec3(0.6, 0.6, 1));
        const op = this.panel.getComponent(UIOpacity) ?? this.panel.addComponent(UIOpacity);
        op.opacity = 0;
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
        this.scrollRoot.active = sc.enabled;
        this.plainRoot.active = !sc.enabled;

        const rootUt = this.contentRoot.getComponent(UITransform)!;
        if (sc.enabled) {
            // 滚动模式：给 ContentRoot 固定视窗高度，view 靠 Widget 撑满它
            rootUt.setContentSize(this._baseContentSize.x, sc.viewHeight || this._baseContentSize.y);
        } else {
            rootUt.setContentSize(this._baseContentSize.x, this._baseContentSize.y);
        }

        const host = sc.enabled ? this.scrollContent : this.plainRoot;
        // v1 隐患：removeAllChildren 是延迟销毁，先移除再 instantiate 避免同帧重叠
        host.removeAllChildren();
        this.contentComp = null;

        if (opts.contentPrefab) {
            // 自定义内容 Prefab：实例化后挂到宿主节点
            const node = instantiate(opts.contentPrefab);
            node.layer = Layers.Enum.UI_2D;
            node.parent = host;
            this.contentComp = node.getComponent(PopupContentBase);
            this.contentComp?.init(opts.params);
            // 皮肤就绪后回调内容自己的换肤钩子（如 ConfirmContent 加载 icon）
            if (this.skin) this.contentComp?.applySkin?.(this.skin);
        } else if (opts.contentText != null && this.skin) {
            // 纯文本：动态建 Label，走 RESIZE_HEIGHT 自适应高度
            this.renderText(host, opts.contentText);
        }

        if (sc.enabled) {
            // 滚动手感开关。注意 3.8 里回弹属性叫 elastic，不是 bounce
            this.scrollView.inertia = sc.inertia !== false;
            this.scrollView.elastic = sc.bounce !== false;
            // 等一帧：让 Label/Layout 把 content 撑高后再做两件事——
            // ① 重设 scrollView.content，让 ScrollView 记下真实尺寸，否则内容超出也滚不动；
            // ② 重算 view 的裁剪区，否则文字会顶出内容底板。
            this.scheduleOnce(() => {
                if (!isValid(this.node)) return; // 异步回调里节点可能已销毁
                this.scrollView.content = this.scrollContent;
                this.refreshClip();
            }, 0);
        }
    }

    /**
     * 纯文本内容渲染。
     *
     * 文本框宽度固定（内容区宽 − 40），高度用 `RESIZE_HEIGHT` 随文本增长，
     * 字号保持皮肤配置不变；超出内容区的部分由滚动态的 `view` 裁剪，靠 ScrollView 拖动查看。
     * 这样长文案不会缩字号，阅读观感稳定。
     */
    private renderText(host: Node, text: string) {
        const node = new Node('TextContent');
        node.layer = Layers.Enum.UI_2D;
        const ut = node.addComponent(UITransform);
        const label = node.addComponent(Label);

        // 内容区尺寸：用壳的原始内容区尺寸（而不是运行期被 viewHeight 改过的 ContentRoot），
        // 保证正文和内容底板始终是同一个宽度基准
        const areaUt = this.contentRoot?.getComponent(UITransform) ?? host.getComponent(UITransform);
        const baseW = this._baseContentSize.x || areaUt?.contentSize.width || 0;
        const padX = 20; // 左右内边距，让正文离底板边缘留出呼吸位

        label.string = text;
        label.overflow = Label.Overflow.RESIZE_HEIGHT; // 宽度固定，高度跟文本走
        label.fontSize = this.skin!.content.fontSize;
        label.lineHeight = Math.round(this.skin!.content.fontSize * 1.4);
        label.color = hexColor(this.skin!.content.textColor);
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;

        node.parent = host;
        ut.setContentSize(Math.max(1, baseW - padX * 2), label.lineHeight * 2);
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

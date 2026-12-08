import { Node, Prefab, instantiate, director, resources, warn, UITransform, Layers, view } from 'cc';
import { PopupDialog } from './PopupDialog';
import { PopupLayer, LAYER_ORDER, EXCLUSIVE_LAYERS } from './PopupLayer';
import { PopupOpenOpts } from './PopupTypes';
import { PopupSkin } from '../skin/PopupSkin';

/**
 * 弹框管理器（单例）。负责：
 * 1. 建常驻根节点与层级容器；
 * 2. 实例化壳 Prefab 并调用 open；
 * 3. 栈管理 + 模态层互斥排队 + key 去重；
 * 4. 提供业务侧快捷方法（openAlert/openConfirm/openHelp/openStory/openContent）。
 */
export class PopupManager {
    private static _i: PopupManager;
    static get instance() { return this._i ?? (this._i = new PopupManager()); }

    private root: Node | null = null;
    /** 层级枚举 → 层级容器节点 */
    private layers = new Map<PopupLayer, Node>();
    /** 活动弹框栈（打开顺序） */
    private stack: PopupDialog[] = [];
    /** key → 弹框，用于同 key 去重 */
    private keyMap = new Map<string, PopupDialog>();
    /** 模态层等待队列：层 → 待打开的参数闭包 */
    private queues = new Map<PopupLayer, Array<() => Promise<PopupDialog>>>();
    private dialogPrefab: Prefab | null = null;
    /** 打字机正文 Prefab（TypewriterContent），openStory 用；没登记时降级成纯文本 */
    private typewriterPrefab: Prefab | null = null;
    private defaultSkin = 'default';
    private initDone = false;

    /**
     * 游戏启动时调用一次。
     *
     * 推荐传 popupPrefab（Inspector 直接拖引用），零路径踩坑。
     * 备选传 popupPrefabPath：此时 Prefab 必须放在 resources/ 目录下，
     * 例如 resources/popup_prefabs/PopupDialog.prefab → 传 'popup_prefabs/PopupDialog'。
     * v1 的 bug 就是 Prefab 不在 resources 却用 resources.load，导致永远加载失败。
     *
     * typewriterPrefab 可选：登记后 openStory 就能直接开剧情弹框；
     * 不登记也可以每次 open 时自己传 contentPrefab。
     */
    async init(opts: {
        popupPrefab?: Prefab; popupPrefabPath?: string;
        defaultSkin?: string; typewriterPrefab?: Prefab;
    }) {
        if (this.initDone) return;
        this.defaultSkin = opts.defaultSkin ?? 'default';
        this.typewriterPrefab = opts.typewriterPrefab ?? null;
        if (opts.popupPrefab) {
            this.dialogPrefab = opts.popupPrefab;
        } else if (opts.popupPrefabPath) {
            this.dialogPrefab = await this.loadPrefab(opts.popupPrefabPath);
        } else {
            warn('[PopupManager] 需要 popupPrefab 或 popupPrefabPath 之一');
            return;
        }
        this.ensureRoot();
        this.initDone = true;
    }

    /** 建根节点与层级容器。重复调用安全。 */
    private ensureRoot() {
        if (this.root && this.root.isValid) return;
        const scene = director.getScene();
        if (!scene) { warn('[PopupManager] scene not ready'); return; }

        // 必须挂在 Canvas 下：
        // 1) 3.x 的 2D 渲染靠 Canvas 的 RenderRoot2D 收渲染数据，挂场景根节点不会被绘制；
        // 2) Canvas 自身位于设计分辨率中心（720×1280 → (360,640)），
        //    挂场景根节点相当于把弹框丢在画布左下角外面。
        const canvas = scene.getChildByName('Canvas');
        const host = canvas ?? scene;

        let root = host.getChildByName('PopupRoot');
        if (!root || !root.isValid) {
            root = new Node('PopupRoot');
            root.layer = Layers.Enum.UI_2D;
            // 必须传类引用而不是字符串：addComponent('UITransform') 走 js.getClassByName，
            // 引擎里注册的名字是 'cc.UITransform'，查不到会抛 "Failed to get class"
            root.addComponent(UITransform);
            host.addChild(root); // 本地坐标 (0,0) 即 Canvas 中心
        }
        this.root = root;

        // 根节点和层级容器都铺满父节点尺寸，Mask 的 Widget 是相对父节点拉伸的，
        // 父节点只有默认的 100×100 时遮罩就只剩中间一小块
        const size = this.hostSize(host);
        root.getComponent(UITransform)!.setContentSize(size.width, size.height);

        this.layers.clear();
        // 按 LAYER_ORDER 顺序添加：后添加的渲染在上，System 最终盖住一切
        LAYER_ORDER.forEach((name) => {
            let n = this.root!.getChildByName(name);
            if (!n) {
                n = new Node(name);
                n.layer = Layers.Enum.UI_2D;
                n.addComponent(UITransform);
                this.root!.addChild(n);
            }
            n.getComponent(UITransform)!.setContentSize(size.width, size.height);
            this.layers.set(name, n);
        });
    }

    /** 取宿主（Canvas）的尺寸；拿不到 UITransform 时退回屏幕可见尺寸。 */
    private hostSize(host: Node) {
        const ut = host.getComponent(UITransform);
        return ut && ut.contentSize.width > 0 ? ut.contentSize : view.getVisibleSize();
    }

    /** 从 resources 加载壳 Prefab（仅 popupPrefabPath 方案用到）。 */
    private loadPrefab(path: string): Promise<Prefab> {
        return new Promise((res, rej) =>
            resources.load(path, Prefab, (e, a) => e ? rej(e) : res(a!)));
    }

    /**
     * 打开弹框，返回壳组件。
     * 同 key 未关闭时忽略重复打开；模态层已有弹框时自动排队。
     */
    async open(opts: PopupOpenOpts = {}): Promise<PopupDialog> {
        this.ensureRoot();
        const layer = opts.layer ?? PopupLayer.Dialog;

        // 去重：同 key 还在显示 → 直接返回已有实例（防连点开出两个）
        if (opts.key) {
            const live = this.keyMap.get(opts.key);
            if (live && live.node.active) return live;
        }

        // 互斥排队：模态层同一时刻只显示一个，后来的压入队列等待
        if (EXCLUSIVE_LAYERS.has(layer) && this.hasActiveOn(layer)) {
            return new Promise<PopupDialog>((resolve) => {
                const q = this.queues.get(layer) ?? [];
                // 注意显式返回 d：若写成 .then(resolve)，resolve 返回 void
                // 会让闭包推断成 Promise<void|PopupDialog>，与队列类型不符（实测编译错误）
                q.push(async () => { const d = await this.open(opts); resolve(d); return d; });
                this.queues.set(layer, q);
            });
        }

        // 实例化壳并挂到对应层级容器
        const parent = this.layers.get(layer)!;
        const node = instantiate(this.dialogPrefab!);
        node.layer = Layers.Enum.UI_2D;
        // 壳 Prefab 根节点是 100×100，Mask 的 Widget 相对父节点拉伸，
        // 这里把它拉到和层级容器一样大（= Canvas 尺寸），遮罩才能铺满全屏
        const parentUt = parent.getComponent(UITransform)!;
        node.getComponent(UITransform)!.setContentSize(parentUt.contentSize.width, parentUt.contentSize.height);
        // 先隐藏再挂载：壳的 open() 里有 await（加载皮肤），若此时节点可见会在原地闪一下未套皮的原始面板
        node.active = false;
        parent.addChild(node);
        const dlg = node.getComponent(PopupDialog)!;
        this.stack.push(dlg);
        if (opts.key) this.keyMap.set(opts.key, dlg);

        await dlg.open(opts, (result) => {
            // 关闭回调：无论从 X / 遮罩 / 按钮 / closeAll 触发，统一在这里出栈。
            // v1 的 bug：内部关闭不回退栈，stack 只增不减。
            const i = this.stack.indexOf(dlg);
            if (i >= 0) this.stack.splice(i, 1);
            if (opts.key && this.keyMap.get(opts.key) === dlg) this.keyMap.delete(opts.key);
            this.pumpQueue(layer); // 同层还有等待的就打开下一个
            opts.onClose?.(result);
        });
        return dlg;
    }

    /** 指定层是否还有活动弹框。用 node.active 判断（关闭动画结束后才置 false）。 */
    private hasActiveOn(layer: PopupLayer) {
        return this.stack.some((d) => d.node.active && d.node.parent === this.layers.get(layer));
    }

    /** 从等待队列取出下一个打开。仅当该层已无活动弹框时才执行。 */
    private pumpQueue(layer: PopupLayer) {
        if (this.hasActiveOn(layer)) return;
        const q = this.queues.get(layer);
        if (!q || q.length === 0) return;
        const next = q.shift()!;
        next();
    }

    // ---- 业务侧快捷入口：只是几组开关的预设 ----

    /** 单按钮确认框：标题 + 正文 + 确定。onOk 可选。 */
    openAlert(title: string, text: string, onOk?: () => void, skin?: string) {
        return this.open({
            title, contentText: text, skin, clickToClose: false,
            actions: onOk ? [{ text: '确定', style: 'primary', onClick: onOk }] : 'ok',
            layer: PopupLayer.Dialog,
        });
    }

    /** 双按钮确认框：确定 / 取消。确定回调 onOk，取消直接关闭。 */
    openConfirm(title: string, text: string, onOk: () => void, skin?: string) {
        return this.open({
            title, contentText: text, skin, clickToClose: false,
            actions: [
                { text: '确定', style: 'primary', onClick: onOk },
                { text: '取消', style: 'secondary' },
            ],
            layer: PopupLayer.Dialog,
        });
    }

    /**
     * 帮助/纯展示弹框：无按钮栏、仅右上角 X、默认点遮罩可关、内容超出可滚动。
     *
     * 正文保持皮肤字号不缩放，内容比一屏长时由滚动态裁剪 + 拖动查看。
     * 额外参数通过 opts 覆盖预设（如换 layer、关掉点遮罩关闭、改 viewHeight）。
     */
    openHelp(title: string, contentText: string, opts?: Partial<PopupOpenOpts>) {
        return this.open({
            title, contentText, layer: PopupLayer.Popup,
            actions: 'none', showClose: true, clickToClose: true,
            scroll: true, // 内容超上限(640)才裁切滚动，正常短文案面板会自动收矮
            ...opts,
        });
    }

    /**
     * 剧情/故事弹框：正文逐字打字机显示（内容走 TypewriterContent.prefab）。
     *
     * 默认形态：无按钮栏、右上角 X、点遮罩不关、长文可滚动。
     * 交互：打字中点正文或点 X 先补全全文；打完再点正文触发 params.onAdvance，
     * 关不关由业务决定（不擅自关，避免把没读完的剧情点没了）。
     *
     * @param title 标题
     * @param text 正文
     * @param opts 覆盖预设；打字机参数放 opts.params（cps / showCursor / onAdvance 等，见 TypewriterOptions）
     */
    openStory(title: string, text: string, opts?: Partial<PopupOpenOpts>) {
        const prefab = opts?.contentPrefab ?? this.typewriterPrefab;
        const merged: PopupOpenOpts = {
            title,
            // 剧情放 Popup 层：压住 Dialog 层的常规弹框，又不会顶到 System 层
            layer: PopupLayer.Popup,
            actions: 'none',
            showClose: true,
            // 点遮罩关闭会和"点正文补全/继续"抢手势，默认关掉
            clickToClose: false,
            // 默认开滚动：短文案面板会自动收矮，长文案封顶 640 后拖动查看（打字时自动跟随）
            scroll: true,
            ...opts,
        };
        // params 单独合并：正文由本方法给，其余打字机参数允许调用方覆盖
        merged.params = { text, ...(opts?.params ?? {}) };

        if (prefab) {
            merged.contentPrefab = prefab;
        } else {
            // 没登记 Prefab 时降级成纯文本，而不是静默失败
            warn('[PopupManager] 未配置 typewriterPrefab，剧情正文降级为纯文本显示');
            merged.contentText = text;
        }
        return this.open(merged);
    }

    /** 自定义内容 Prefab 的弹框（如奖励展示），沿用单按钮确认形态。 */
    openContent(contentPrefab: Prefab, params?: any, title?: string, skin?: string) {
        return this.open({ title, contentPrefab, params, skin, actions: 'ok' });
    }

    /** 关闭栈顶弹框。 */
    closeTop() { const t = this.stack.pop(); t?.close(); }

    /** 关闭所有弹框。 */
    closeAll() { while (this.stack.length) this.stack.pop()!.close(); }

    /** 退出游戏/大版本换肤时释放皮肤资源。 */
    unloadSkin(skinName: string) { PopupSkin.unloadSkin(skinName); }
}

// 挂到全局方便在控制台调试（可选）
if (typeof globalThis !== 'undefined') (globalThis as any).PopupManager = PopupManager;

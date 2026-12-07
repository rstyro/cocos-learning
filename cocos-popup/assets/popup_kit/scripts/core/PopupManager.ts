import { Node, Prefab, instantiate, director, game, resources, warn } from 'cc';
import { PopupDialog } from './PopupDialog';
import { PopupLayer, LAYER_ORDER, EXCLUSIVE_LAYERS } from './PopupLayer';
import { PopupOpenOpts } from './PopupTypes';
import { PopupSkin } from '../skin/PopupSkin';

/**
 * 弹框管理器（单例）。负责：
 * 1. 建常驻根节点与层级容器；
 * 2. 实例化壳 Prefab 并调用 open；
 * 3. 栈管理 + 模态层互斥排队 + key 去重；
 * 4. 提供业务侧快捷方法（openAlert/openConfirm/openHelp/openContent）。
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
    private defaultSkin = 'default';
    private initDone = false;

    /**
     * 游戏启动时调用一次。
     *
     * 推荐传 popupPrefab（Inspector 直接拖引用），零路径踩坑。
     * 备选传 popupPrefabPath：此时 Prefab 必须放在 resources/ 目录下，
     * 例如 resources/popup_prefabs/PopupDialog.prefab → 传 'popup_prefabs/PopupDialog'。
     * v1 的 bug 就是 Prefab 不在 resources 却用 resources.load，导致永远加载失败。
     */
    async init(opts: { popupPrefab?: Prefab; popupPrefabPath?: string; defaultSkin?: string }) {
        if (this.initDone) return;
        this.defaultSkin = opts.defaultSkin ?? 'default';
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

    /** 建常驻根节点与层级容器。重复调用安全。 */
    private ensureRoot() {
        if (this.root && this.root.isValid) return;
        const scene = director.getScene();
        if (!scene) { warn('[PopupManager] scene not ready'); return; }

        // 判重：常驻节点切场景不销毁，重复 init 或热更时可能已存在，先找出来复用
        const existing = scene.getChildByName('PopupRoot');
        if (existing && existing.isValid) {
            this.root = existing;
        } else {
            this.root = new Node('PopupRoot');
            this.root.layer = 1 << 2; // UI_2D 层
            this.root.addComponent('UITransform' as any);
            scene.addChild(this.root);
            // 必须是场景根节点才能常驻，切场景不销毁
            game.addPersistRootNode(this.root);
        }

        this.layers.clear();
        // 按 LAYER_ORDER 顺序添加：后添加的渲染在上，System 最终盖住一切
        LAYER_ORDER.forEach((name) => {
            let n = this.root!.getChildByName(name);
            if (!n) {
                n = new Node(name);
                n.layer = 1 << 2;
                n.addComponent('UITransform' as any);
                this.root!.addChild(n);
            }
            this.layers.set(name, n);
        });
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
        node.layer = 1 << 2;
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
     * 帮助/纯展示弹框：无按钮栏、仅右上角 X、默认点遮罩可关、内容可滚动。
     * 额外参数通过 opts 覆盖预设（如改 viewHeight、关掉点遮罩关闭）。
     */
    openHelp(title: string, contentText: string, opts?: Partial<PopupOpenOpts>) {
        return this.open({
            title, contentText, layer: PopupLayer.Popup,
            actions: 'none', showClose: true, clickToClose: true,
            scroll: { viewHeight: 360, direction: 'vertical' },
            ...opts,
        });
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

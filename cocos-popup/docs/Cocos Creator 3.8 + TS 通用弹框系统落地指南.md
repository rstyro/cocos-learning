# Cocos Creator 3.8 + TS 通用弹框系统落地指南

> 版本 v2.0 ｜ 日期 2026-12-07 ｜ 引擎 Cocos Creator 3.8.x ｜ 目标平台 通用（Web / 小游戏 / 原生）
> 一句话定位：一套 `PopupDialog` 壳 + 外置皮肤 + 形态开关，同时支撑「确认弹框」与「帮助/纯展示弹框」，换皮不改任何 `.ts`。

本文替代 v1。v2 相对 v1 的修复清单见文末「变更记录」——上一版有 4 处照抄跑不通、5 处功能隐患，已全部修正。**先读第 0 节搞清两类弹框的差异，再照第 1–5 节落地。**

------

## 零、先看清目标：两类弹框，同一套壳

两类弹框不是两套 Prefab，而是 `PopupDialog.open(opts)` 传不同参数。壳里预置了四个可独立开关的区域：

| 区域 | 确认弹框 | 帮助/纯展示弹框 |
| --- | --- | --- |
| 标题栏 TitleBar | 显示 | 显示 |
| 右上角关闭 X | 可配（默认显示） | 必须显示 |
| 内容区 ContentRoot | 普通（内容撑高） | **滚动**（固定视窗高度） |
| 底部按钮栏 ButtonBar | 1 个或 2 个按钮 | **完全隐藏** |
| 点遮罩关闭 | 默认关 | 默认开 |
| 内容来源 | 纯文本 / 内容 Prefab | 纯文本 / 内容 Prefab |

**四个正交开关**（`PopupOpenOpts` 的字段）：

- `actions` — 按钮栏：`'ok'`（单按钮）/ `'ok-cancel'`（双按钮）/ `'none'`（无栏）/ 自定义数组
- `showClose` — 右上角 X
- `clickToClose` — 点遮罩关闭
- `scroll` — 内容区滚动：`false`（默认）/ `true` / `{ viewHeight, direction, ... }`

任意组合都合法，比如「无按钮 + 不滚动 + 点遮罩关」就是一个纯提示框。快捷方法只是这几组开关的预设。

------

## 一、第一步：建目录（修正版）

```
assets/
├── popup_kit/                          ← 整个文件夹可拷到别的项目
│   ├── scripts/
│   │   ├── core/
│   │   │   ├── PopupLayer.ts           层级枚举
│   │   │   ├── PopupTypes.ts           形态参数类型 + 颜色工具（新增）
│   │   │   ├── PopupContentBase.ts     内容基类
│   │   │   ├── PopupDialog.ts          弹框壳
│   │   │   └── PopupManager.ts         单例管理器 + 栈/队列
│   │   ├── skin/
│   │   │   └── PopupSkin.ts            皮肤加载器（全局资源缓存）
│   │   ├── widget/
│   │   │   ├── PopupButton.ts          防连点 + 音效（唯一 CLICK 监听）
│   │   │   └── PopupMask.ts            遮罩点击关闭
│   │   └── contents/
│   │       ├── TextContent.ts          纯文本内容
│   │       ├── ConfirmContent.ts       图文确认内容
│   │       └── RewardContent.ts        奖励格子内容
│   ├── prefabs/
│   │   ├── PopupDialog.prefab          壳（唯一）
│   │   └── contents/
│   │       ├── TextContent.prefab
│   │       ├── ConfirmContent.prefab
│   │       ├── RewardContent.prefab
│   │       └── RewardCell.prefab
│   └── placeholder/                    ← 编辑器占位灰图，不参与换皮
│       ├── panel_ph.png
│       ├── btn_ph.png
│       ├── close_ph.png
│       └── content_bg_ph.png
└── resources/
    └── popup_skins/
        ├── default/
        │   ├── skin_config.json
        │   ├── panel.png
        │   ├── content_bg.png
        │   ├── btn_primary_normal.png / _pressed.png / _disabled.png
        │   ├── btn_secondary_normal.png / _pressed.png / _disabled.png
        │   ├── btn_close.png
        │   ├── icon_success.png / icon_fail.png / icon_warning.png
        │   ├── font.ttf
        │   └── popup_open.mp3 / popup_close.mp3 / btn_click.mp3
        └── festival/                    ← 第二套皮肤，只换同名文件
            └── ...
```

**两个关键修正（v1 在这里跑不通）：**

1. **`resources.load` 只能加载 `resources/` 目录下的资源。** `PopupDialog.prefab` 默认放在 `assets/popup_kit/prefabs/`，**不进 resources**。所以启动时用「直接拖引用」的方式传进来（见第 5.9 节），不要写路径。若确实想用路径加载，必须把 Prefab 复制一份到 `resources/popup_prefabs/` 下再传 `'popup_prefabs/PopupDialog'`。
2. v1 的 `PopupSkinConfig.ts`（编辑器 Asset）在本版**删除**——`skin_config.json` 已能完整表达皮肤，多一层 Asset 只增加维护成本。

> 脚本共 **11 个**（core 5 + skin 1 + widget 2 + contents 3），验收清单按这个数核对。

------

## 二、第二步：素材规范

### 必须档（跑通最小可用）

| 文件 | 规格要求 |
| --- | --- |
| `panel.png` | **九宫格**：选中图片 → Inspector → SpriteFrame → 填 Border（如 40/40/40/40）；Sprite 用 `Sliced` |
| `content_bg.png` | 九宫格，Border 如 16/16/16/16，内容区底板 |
| `btn_primary_normal/pressed/disabled.png` | 同尺寸三态，九宫格 |
| `btn_secondary_normal/pressed/disabled.png` | 同上 |
| `btn_close.png` | 单图 32×32 或 48×48 |
| `font.ttf` | 标题 + 正文共用 |
| `popup_open/close.mp3`、`btn_click.mp3` | 3 个短音效 |

### 推荐档

`icon_success/fail/warning.png`（统一 64×64 画布，居中留 4px）、`title_bar.png`、6 色品质框 `cell_frame_*.png`。**本版的 `ConfirmContent` 会真正加载 icons**（见第 5.7 节），不再像 v1 那样只在 JSON 里声明。

### 素材硬性规范（发给美术）

- 九宫格图的 **Border 在编辑器里给 SpriteFrame 设置**；`skin_config.json` 里的 `border` 字段是规格记录/校验用，**运行时不强行改 SpriteFrame 的 border**（不同 3.x 小版本该 API 可见性有差异，以编辑器设置为准，避免版本坑）。
- 同组按钮四态尺寸一致；命名统一 `{控件}_{样式}_{状态}`。
- PNG-24 保留透明通道；字体 TTF。

### `skin_config.json` 格式（补全 contentBg / icons）

```json
{
  "name": "default",
  "panel":   { "spriteFrame": "panel", "border": [40, 40, 40, 40] },
  "contentBg": { "spriteFrame": "content_bg", "border": [16, 16, 16, 16] },
  "mask":    { "color": "#000000", "alpha": 150 },
  "title":   { "font": "font", "color": "#FFFFFF", "fontSize": 32 },
  "content": { "textColor": "#333333", "fontSize": 26 },
  "buttons": {
    "primary":   { "normal": "btn_primary_normal",   "pressed": "btn_primary_pressed",   "disabled": "btn_primary_disabled" },
    "secondary": { "normal": "btn_secondary_normal", "pressed": "btn_secondary_pressed", "disabled": "btn_secondary_disabled" }
  },
  "close": { "spriteFrame": "btn_close" },
  "icons": { "success": "icon_success", "fail": "icon_fail", "warning": "icon_warning" },
  "audio": { "open": "popup_open", "close": "popup_close", "click": "btn_click" }
}
```

------

## 三、第三步：搭 PopupDialog.prefab（编辑器里做）

新建场景节点，拖成下面结构，再存成 `assets/popup_kit/prefabs/PopupDialog.prefab`：

```
PopupDialog                          挂 PopupDialog.ts
├── Mask                             挂 PopupMask.ts + BlockInputEvents + Sprite(占位黑图,alpha 150) + Widget(四边=0 全屏)
└── Panel                            挂 Sprite(占位 panel_ph.png, Type=Sliced) + Widget(居中)
    ├── TitleBar
    │   ├── TitleLabel                Label（占位文字"标题"）
    │   └── BtnClose                  Button + PopupButton + Sprite(占位 close_ph.png)
    ├── ContentRoot                   UITransform + Widget(四边留 24)
    │   ├── ContentBg                 Sprite(占位 content_bg_ph.png, Type=Sliced) + Widget(四边=0) ← 底板
    │   ├── PlainRoot                 UITransform + Widget(四边=0)          ← 不滚动内容挂这里
    │   └── ScrollRoot                UITransform + Widget(四边=0)          ← 滚动模式整支启用
    │       └── ScrollView            挂 ScrollView
    │           └── view              Mask + UITransform
    │               └── content       UITransform（内容挂这里）
    └── ButtonBar                     Layout(Horizontal, 间距 16, 居中)
        ├── BtnPrimary                Button + PopupButton + Label
        └── BtnSecondary              Button + PopupButton + Label
        
        
```

具体步骤可看文档：[详细操作步骤.md](详细操作步骤.md)

**关键点：**

- `Mask` 挂 **BlockInputEvents**（官方组件），拦截节点尺寸内所有触摸，防止穿透到下层 UI。
- `Panel` 的 Sprite Type = **Sliced**，Border 已在图片 SpriteFrame 上设置好。
- `PlainRoot` / `ScrollRoot` 是**空容器**：`scroll=false` 用前者，`scroll=true` 用后者，两者互斥切换 `active`。这样滚动模式的 `Mask` 不会误裁剪普通内容。
- `ScrollView` 的 `view` 上必须有 `Mask`，`content` 必须有 `UITransform`（尺寸 > view 才能滚）。所有图片先用 `placeholder/` 灰图占位，运行时由 `PopupSkin` 覆盖。
- **Button 组件的 `Click Events` 全部留空**。本版所有按钮逻辑由 `PopupDialog` 通过 `PopupButton.onSafeClick` 注入（见 5.5），不再用 Inspector 绑事件——v1 的代码绑定和 Inspector 绑定互相 `off()` 覆盖，是死路。
- `ScrollRoot/view` 上的 Mask 会裁掉内容超出部分，这正是帮助弹框想要的；`content` 节点建议挂 `Layout`(Vertical, `ResizeMode=CONTAINER`) 让动态内容自动撑高。

------

## 四、第四步：形态参数类型（先定契约）

### 4.1 `PopupLayer.ts`

```ts
export enum PopupLayer {
    Popup  = 'Popup',   // 普通，可叠加
    Dialog = 'Dialog',  // 模态：同层同一时刻只显示一个，后来的排队
    System = 'System',  // 系统级（断线、更新），盖住一切
    Toast  = 'Toast',   // 飘字，不挡操作
}

/** 兄弟节点顺序 = 渲染优先级，后添加的在上。System 必须最后添加才能盖住一切。 */
export const LAYER_ORDER: PopupLayer[] = [
    PopupLayer.Popup,
    PopupLayer.Dialog,
    PopupLayer.Toast,
    PopupLayer.System,
];
/** 需要互斥排队的层 */
export const EXCLUSIVE_LAYERS = new Set<PopupLayer>([PopupLayer.Dialog, PopupLayer.System]);
```

### 4.2 `PopupTypes.ts`

```ts
import { Color, Prefab } from 'cc';
import { PopupLayer } from './PopupLayer';

/** 单个按钮的配置 */
export interface PopupAction {
    text: string;
    style?: 'primary' | 'secondary'; // 默认 primary
    onClick?: () => void | Promise<void>;
    closeOnClick?: boolean;          // 默认 true
}

/** 滚动配置 */
export interface ScrollOptions {
    viewHeight?: number;             // 视窗高度，如 360；不填则沿用 ContentRoot 高度
    direction?: 'vertical' | 'horizontal' | 'both';
    inertia?: boolean;
    bounce?: boolean;
}

/** 打开弹框的完整参数 —— 四类形态开关都在这里 */
export interface PopupOpenOpts {
    skin?: string;
    layer?: PopupLayer;
    title?: string;
    showClose?: boolean;             // 默认 true
    contentPrefab?: Prefab;          // 与 contentText 二选一，Prefab 优先
    contentText?: string;
    params?: any;                    // 传给内容脚本
    scroll?: boolean | ScrollOptions;
    actions?: PopupAction[] | 'ok' | 'ok-cancel' | 'none'; // 默认 'ok'
    clickToClose?: boolean;          // 默认 false
    maskAlpha?: number;              // 覆盖皮肤里的遮罩透明度
    key?: string;                    // 去重：同 key 未关闭时重复 open 直接忽略
    onOpen?: () => void;
    onClose?: (result?: any) => void;
}

export type NormalizedAction = Required<Pick<PopupAction, 'text' | 'style' | 'closeOnClick'>> & {
    onClick?: PopupAction['onClick'];
};

/** 把 'ok' / 'ok-cancel' / 数组 / undefined 归一成按钮数组 */
export function normalizeActions(input: PopupOpenOpts['actions']): NormalizedAction[] {
    const preset = (tag: string): PopupAction[] => {
        if (tag === 'none') return [];
        if (tag === 'ok') return [{ text: '确定', style: 'primary' }];
        return [
            { text: '确定', style: 'primary' },
            { text: '取消', style: 'secondary', closeOnClick: true },
        ];
    };
    const list = Array.isArray(input) ? input : preset(input ?? 'ok');
    return list.map((a) => ({
        text: a.text,
        style: a.style ?? 'primary',
        closeOnClick: a.closeOnClick !== false,
        onClick: a.onClick,
    }));
}

export function normalizeScroll(input: PopupOpenOpts['scroll']): ScrollOptions & { enabled: boolean } {
    if (!input) return { enabled: false, viewHeight: 0 };
    if (input === true) return { enabled: true, viewHeight: 0, direction: 'vertical' };
    return { enabled: true, direction: 'vertical', viewHeight: 0, ...input };
}

/** 自己解析 HEX，不依赖 Color.fromHEX 的签名（3.x 各小版本有差异） */
export function hexColor(hex: string, alpha = 255): Color {
    const h = hex.replace('#', '');
    return new Color(
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        alpha,
    );
}
```

------

## 五、第五步：核心脚本（可直接复制）

### 5.1 `PopupContentBase.ts`

```ts
import { _decorator, Component } from 'cc';
const { ccclass } = _decorator;

@ccclass('PopupContentBase')
export abstract class PopupContentBase extends Component {
    /** 弹框打开时调用 */
    abstract init(params?: any): void;
    /** 关闭前校验，返回 false 阻止关闭（如表单必填未填） */
    canClose(): boolean { return true; }
    /** 返回值给调用方 */
    getResult(): any { return null; }
    /** 内容自己的皮肤钩子，壳在皮肤就绪后调用 */
    applySkin?(skin: any): void;
}
```

### 5.2 `PopupSkin.ts`（全局缓存，修掉 v1 的引用泄漏）

```ts
import { resources, JsonAsset, SpriteFrame, Font, AudioClip, warn } from 'cc';

export interface ButtonSkinSet { normal: string; pressed: string; disabled: string; }
export interface PopupSkinData {
    name: string;
    panel: { spriteFrame: string; border: number[] };
    contentBg: { spriteFrame: string; border: number[] };
    mask: { color: string; alpha: number };
    title: { font: string; color: string; fontSize: number };
    content: { textColor: string; fontSize: number };
    buttons: { primary: ButtonSkinSet; secondary: ButtonSkinSet };
    close: { spriteFrame: string };
    icons: { success: string; fail: string; warning: string };
    audio: { open: string; close: string; click: string };
}

interface SkinBundle {
    data: PopupSkinData;
    frames: SpriteFrame[];
    fonts: Font[];
    clips: AudioClip[];
}

export class PopupSkin {
    static readonly BASE = 'popup_skins';
    /** 一套皮肤只加载一次、addRef 一次，常驻内存；避免"每次开关都 addRef 却从不 decRef" */
    private static bundles = new Map<string, SkinBundle>();
    private static pending = new Map<string, Promise<PopupSkinData>>();

    static load(skinName: string): Promise<PopupSkinData> {
        const b = this.bundles.get(skinName);
        if (b) return Promise.resolve(b.data);
        const p = this.pending.get(skinName);
        if (p) return p;

        const task = new Promise<PopupSkinData>((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/skin_config`, JsonAsset, (err, cfg) => {
                if (err || !cfg) { this.pending.delete(skinName); return reject(err); }
                const bundle: SkinBundle = {
                    data: cfg.json as PopupSkinData, frames: [], fonts: [], clips: [],
                };
                this.bundles.set(skinName, bundle);
                this.pending.delete(skinName);
                resolve(bundle.data);
            });
        });
        this.pending.set(skinName, task);
        return task;
    }

    /** 图片路径要带 /spriteFrame 子资源名；加载后 addRef，记录进 bundle 便于统一释放 */
    static loadFrame(skinName: string, frameName: string): Promise<SpriteFrame> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${frameName}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (err || !sf) return reject(err);
                sf.addRef();
                bundle?.frames.push(sf);
                resolve(sf);
            });
        });
    }

    static loadFont(skinName: string, fontName: string): Promise<Font> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${fontName}`, Font, (err, f) => {
                if (err || !f) return reject(err);
                f.addRef();
                bundle?.fonts.push(f);
                resolve(f);
            });
        });
    }

    static loadAudio(skinName: string, clipName: string): Promise<AudioClip> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${clipName}`, AudioClip, (err, c) => {
                if (err || !c) return reject(err);
                c.addRef();
                bundle?.clips.push(c);
                resolve(c);
            });
        });
    }

    /** 切换皮肤/退出游戏时调用：整套 decRef 并清缓存，之后可重新加载 */
    static unloadSkin(skinName: string) {
        const b = this.bundles.get(skinName);
        if (!b) return;
        b.frames.forEach((r) => r.isValid && r.decRef());
        b.fonts.forEach((r) => r.isValid && r.decRef());
        b.clips.forEach((r) => r.isValid && r.decRef());
        this.bundles.delete(skinName);
        warn(`[PopupSkin] unloaded ${skinName}`);
    }
}
```

> 为什么常驻？皮肤图片数量固定（几十张），换肤频率低；常驻可避免"开关弹框 → 反复 addRef → 永不 decRef"的泄漏。真正需要释放时走 `unloadSkin`。

### 5.3 `PopupButton.ts`（唯一 CLICK 监听 + 防连点，修掉 v1 的事件互删）

```ts
import { _decorator, Component, Button, AudioSource, AudioClip } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('PopupButton')
export class PopupButton extends Component {
    @property({ tooltip: '防连点间隔（秒）' }) lockTime = 0.5;
    /** 业务回调由 PopupDialog 注入；本组件是唯一的 CLICK 监听者 */
    onSafeClick: (() => void) | null = null;
    clickClip: AudioClip | null = null;

    private _locked = false;
    private _audio: AudioSource | null = null;
    private _bound = false;

    onLoad() {
        this._audio = this.getComponent(AudioSource) ?? this.addComponent(AudioSource);
    }
    onEnable() {
        if (!this._bound) {
            this.node.on(Button.EventType.CLICK, this._onClick, this);
            this._bound = true;
        }
    }
    onDisable() {
        if (this._bound) {
            this.node.off(Button.EventType.CLICK, this._onClick, this);
            this._bound = false;
        }
        this.unscheduleAllCallbacks();
        this._locked = false;
    }

    private _onClick() {
        if (this._locked) return;
        this._locked = true;
        if (this.clickClip && this._audio) this._audio.playOneShot(this.clickClip);
        this.onSafeClick?.();
        // 用 scheduleOnce 而非 setTimeout：节点销毁时自动取消，不会在销毁后回调
        this.scheduleOnce(() => { this._locked = false; }, this.lockTime);
    }
}
```

> v1 的 bug：`PopupDialog.setupButton` 里 `btn.off(CLICK)` 会把 `PopupButton.onLoad` 注册的防连点监听一起删掉。本版按钮逻辑**只从 `PopupButton.onSafeClick` 走**，外部不再 `on/off(CLICK)`，从根上消除冲突。

### 5.4 `PopupMask.ts`（onEnable/onDisable 配对，防止重复注册）

```ts
import { _decorator, Component, Node, EventTouch } from 'cc';
const { ccclass } = _decorator;

@ccclass('PopupMask')
export class PopupMask extends Component {
    clickToClose = true;
    private _onClose: (() => void) | null = null;
    private _bound = false;

    /** 只设置状态，不注册监听（注册交给 onEnable，天然幂等） */
    init(onClose: () => void, clickToClose: boolean) {
        this._onClose = onClose;
        this.clickToClose = clickToClose;
    }
    onEnable() {
        if (!this._bound) {
            this.node.on(Node.EventType.TOUCH_END, this._onTouch, this);
            this._bound = true;
        }
    }
    onDisable() {
        if (this._bound) {
            this.node.off(Node.EventType.TOUCH_END, this._onTouch, this);
            this._bound = false;
        }
    }
    private _onTouch(_e: EventTouch) {
        if (this.clickToClose) this._onClose?.();
    }
}
```

> `Mask` 与 `Panel` 是兄弟节点，点击 Panel 不会命中 Mask；`BlockInputEvents` 拦的是穿透到更下层 UI。触摸监听只绑在 Mask 自己身上，不冒泡吞掉 Panel 的点击。

### 5.5 `PopupDialog.ts`（壳：形态开关 + 滚动 + 关闭回调）

```ts
import { _decorator, Component, Node, Prefab, Sprite, Label, Button, UITransform,
         instantiate, tween, Vec3, UIOpacity, Font, AudioSource,
         AudioClip, Layers, ScrollView, isValid } from 'cc';
import { PopupSkin, PopupSkinData, ButtonSkinSet } from '../skin/PopupSkin';
import { PopupContentBase } from './PopupContentBase';
import { PopupButton } from '../widget/PopupButton';
import { PopupOpenOpts, NormalizedAction,
         normalizeActions, normalizeScroll, hexColor } from './PopupTypes';

const { ccclass, property } = _decorator;

@ccclass('PopupDialog')
export class PopupDialog extends Component {
    @property(Node)     mask: Node = null!;
    @property(Node)     panel: Node = null!;
    @property(Node)     contentRoot: Node = null!;
    @property(Node)     plainRoot: Node = null!;
    @property(Node)     scrollRoot: Node = null!;
    @property(ScrollView) scrollView: ScrollView = null!;
    @property(Node)     scrollContent: Node = null!;
    @property(Label)    lblTitle: Label = null!;
    @property(Node)     btnClose: Node = null!;
    @property(Node)     buttonBar: Node = null!;
    @property(Button)   btnPrimary: Button = null!;
    @property(Button)   btnSecondary: Button = null!;
    @property(Label)    lblPrimary: Label = null!;
    @property(Label)    lblSecondary: Label = null!;
    @property(Sprite)   contentBgSprite: Sprite = null!;

    private skin: PopupSkinData | null = null;
    private skinName = '';
    private contentComp: PopupContentBase | null = null;
    private audio: AudioSource | null = null;
    private clips: Record<string, AudioClip | null> = {};
    private _onClosed: ((result?: any) => void) | null = null;
    private _baseContentSize = new Vec3();
    private _busy = false;

    /** 由 PopupManager 调用 */
    async open(opts: PopupOpenOpts, onClosed?: (result?: any) => void) {
        this._onClosed = onClosed ?? null;
        this._busy = false;
        this.contentComp = null;                 // 修 v1：上次内容组件残留
        const rootUtInit = this.contentRoot.getComponent(UITransform)!;
        this._baseContentSize.set(rootUtInit.contentSize.width, rootUtInit.contentSize.height, 0);

        this.skinName = opts.skin ?? 'default';
        this.skin = await PopupSkin.load(this.skinName);
        await this.applySkin(opts);

        // —— 形态开关 1：标题 + 关闭 X ——
        this.lblTitle.string = opts.title ?? '';
        this.btnClose.active = opts.showClose !== false;

        // —— 形态开关 2：内容（普通 / 滚动）——
        this.mountContent(opts);

        // —— 形态开关 3：按钮栏 ——
        this.applyActions(normalizeActions(opts.actions));

        // —— 形态开关 4：遮罩点击 ——
        const maskComp = this.mask.getComponent('PopupMask') as any;
        maskComp?.init(() => this.close(), opts.clickToClose ?? false);
        const mSprite = this.mask.getComponent(Sprite)!;
        mSprite.color = hexColor(this.skin.mask.color, opts.maskAlpha ?? this.skin.mask.alpha);

        // —— 进场动画 + 音效 ——
        this.node.active = true;
        this.playClip('open');
        this.panel.setScale(new Vec3(0.6, 0.6, 1));
        const op = this.panel.getComponent(UIOpacity) ?? this.panel.addComponent(UIOpacity);
        op.opacity = 0;
        tween(op).to(0.18, { opacity: 255 }).start();
        tween(this.panel).to(0.18, { scale: new Vec3(1.05, 1.05, 1) }, { easing: 'backOut' })
                         .to(0.08, { scale: new Vec3(1, 1, 1) }).start();
        opts.onOpen?.();
    }

    private async applySkin(opts: PopupOpenOpts) {
        const s = this.skin!;
        // 底板
        const panelSprite = this.panel.getComponent(Sprite)!;
        panelSprite.spriteFrame = await PopupSkin.loadFrame(this.skinName, s.panel.spriteFrame);
        panelSprite.type = Sprite.Type.SLICED;
        // 内容区底板
        if (this.contentBgSprite) {
            this.contentBgSprite.spriteFrame = await PopupSkin.loadFrame(this.skinName, s.contentBg.spriteFrame);
            this.contentBgSprite.type = Sprite.Type.SLICED;
        }
        // 遮罩色
        this.mask.getComponent(Sprite)!.color = hexColor(s.mask.color, opts.maskAlpha ?? s.mask.alpha);
        // 标题
        if (s.title.font) {
            this.lblTitle.font = await PopupSkin.loadFont(this.skinName, s.title.font) as Font;
        }
        this.lblTitle.color = hexColor(s.title.color);
        this.lblTitle.fontSize = s.title.fontSize;
        // 按钮三态
        await this.applyButtonSet(this.btnPrimary, s.buttons.primary);
        await this.applyButtonSet(this.btnSecondary, s.buttons.secondary);
        await this.applySingleFrame(this.btnClose, s.close.spriteFrame);
        // 音效
        this.clips['click'] = await PopupSkin.loadAudio(this.skinName, s.audio.click).catch(() => null);
        this.clips['open']  = await PopupSkin.loadAudio(this.skinName, s.audio.open).catch(() => null);
        this.clips['close'] = await PopupSkin.loadAudio(this.skinName, s.audio.close).catch(() => null);
        [this.btnPrimary, this.btnSecondary].forEach((b) => {
            const pb = b.node.getComponent(PopupButton) ?? b.node.addComponent(PopupButton);
            pb.clickClip = this.clips['click'] ?? null;
        });
        const closePb = this.btnClose.getComponent(PopupButton) ?? this.btnClose.addComponent(PopupButton);
        closePb.clickClip = this.clips['click'] ?? null;
        closePb.onSafeClick = () => this.close();
    }

    private async applyButtonSet(btn: Button, set: ButtonSkinSet) {
        const sp = btn.node.getComponent(Sprite);
        if (!sp) return;
        btn.transition = Button.Transition.SPRITE;
        btn.normalSprite  = await PopupSkin.loadFrame(this.skinName, set.normal);
        btn.pressedSprite = await PopupSkin.loadFrame(this.skinName, set.pressed);
        btn.disabledSprite= await PopupSkin.loadFrame(this.skinName, set.disabled);
        sp.spriteFrame = btn.normalSprite;
        sp.type = Sprite.Type.SLICED;
    }

    private async applySingleFrame(btn: Node, frameName: string) {
        const sp = btn.getComponent(Sprite);
        if (sp) sp.spriteFrame = await PopupSkin.loadFrame(this.skinName, frameName);
    }

    /** 把按钮栏配置为 0/1/2 个按钮，回调只走 PopupButton.onSafeClick */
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

    private bindSlot(btn: Button, label: Label, action: NormalizedAction) {
        if (label) label.string = action.text;
        const pb = btn.node.getComponent(PopupButton) ?? btn.node.addComponent(PopupButton);
        pb.onSafeClick = () => {
            Promise.resolve(action.onClick?.()).then(() => {
                if (action.closeOnClick) this.close();
            });
        };
    }

    /** 内容挂载：普通 / 滚动二选一 */
    private mountContent(opts: PopupOpenOpts) {
        const sc = normalizeScroll(opts.scroll);
        this.scrollRoot.active = sc.enabled;
        this.plainRoot.active = !sc.enabled;

        const rootUt = this.contentRoot.getComponent(UITransform)!;
        if (sc.enabled) {
            // 滚动模式：给 ContentRoot 一个固定视窗高度，view 撑满它
            rootUt.setContentSize(this._baseContentSize.x, sc.viewHeight || this._baseContentSize.y);
        } else {
            rootUt.setContentSize(this._baseContentSize.x, this._baseContentSize.y);
        }

        const host = sc.enabled ? this.scrollContent : this.plainRoot;
        host.removeAllChildren();
        this.contentComp = null;

        if (opts.contentPrefab) {
            const node = instantiate(opts.contentPrefab);
            node.layer = Layers.Enum.UI_2D;
            node.parent = host;
            this.contentComp = node.getComponent(PopupContentBase);
            this.contentComp?.init(opts.params);
            if (this.skin) this.contentComp?.applySkin?.(this.skin);
        } else if (opts.contentText != null && this.skin) {
            this.renderText(host, opts.contentText, sc.enabled);
        }

        if (sc.enabled) {
            // 应用滚动手感开关（3.8 里回弹属性名是 elastic，不是 bounce）
            this.scrollView.inertia = sc.inertia !== false;   // 默认开惯性
            this.scrollView.elastic = sc.bounce !== false;    // 默认开回弹
            // 等一帧，让 Label/Layout 撑高完成后再重新绑定 content，触发 ScrollView 内部尺寸刷新
            this.scheduleOnce(() => {
                if (!isValid(this.node)) return;
                this.scrollView.content = this.scrollContent;
            }, 0);
        }
    }

    private renderText(host: Node, text: string, _scrolling: boolean) {
        const node = new Node('TextContent');
        node.layer = Layers.Enum.UI_2D;
        const ut = node.addComponent(UITransform);
        const label = node.addComponent(Label);
        label.string = text;
        label.overflow = Label.Overflow.RESIZE_HEIGHT; // 高度随文本自动撑开
        label.fontSize = this.skin!.content.fontSize;
        label.lineHeight = this.skin!.content.fontSize * 1.4;
        label.color = hexColor(this.skin!.content.textColor);
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;
        node.parent = host;
        // 宽度取视窗宽度，避免长文本横向溢出
        const refUt = (this.scrollView?.getComponent(UITransform) ?? host.getComponent(UITransform))!;
        ut.setContentSize(Math.max(1, refUt.contentSize.width - 8), ut.contentSize.height);
    }

    private playClip(key: 'open' | 'close') {
        const clip = this.clips[key];
        if (!clip) return;
        this.audio = this.audio ?? this.node.addComponent(AudioSource);
        this.audio.playOneShot(clip);
    }

    /** 关闭（返回 Promise 便于 await）；canClose 可阻止关闭 */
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
                    // 先取结果再清空组件（顺序不能反）
                    const result = this.contentComp?.getResult?.() ?? undefined;
                    this.plainRoot.removeAllChildren();
                    this.scrollContent.removeAllChildren();
                    this.contentComp = null;
                    const cb = this._onClosed;
                    this._onClosed = null;
                    cb?.(result);              // 通知 Manager 出栈 + 触发队列
                    this._busy = false;
                    resolve();
                }).start();
        });
    }
}
```

### 5.6 `PopupManager.ts`（单例 + 栈 + 互斥队列 + 去重）

```ts
import { Node, Prefab, instantiate, director, game, resources, warn } from 'cc';
import { PopupDialog } from './PopupDialog';
import { PopupLayer, LAYER_ORDER, EXCLUSIVE_LAYERS } from './PopupLayer';
import { PopupOpenOpts } from './PopupTypes';
import { PopupSkin } from '../skin/PopupSkin';

export class PopupManager {
    private static _i: PopupManager;
    static get instance() { return this._i ?? (this._i = new PopupManager()); }

    private root: Node | null = null;
    private layers = new Map<PopupLayer, Node>();
    private stack: PopupDialog[] = [];
    private keyMap = new Map<string, PopupDialog>();
    private queues = new Map<PopupLayer, Array<() => Promise<PopupDialog>>>();
    private dialogPrefab: Prefab | null = null;
    private defaultSkin = 'default';
    private initDone = false;

    /**
     * 游戏启动时调一次。
     * 推荐传 popupPrefab（Inspector 拖引用），无路径踩坑；
     * 备选传 popupPrefabPath，则 Prefab 必须在 resources/ 下，如 'popup_prefabs/PopupDialog'。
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

    private ensureRoot() {
        if (this.root && this.root.isValid) return;
        const scene = director.getScene();
        if (!scene) { warn('[PopupManager] scene not ready'); return; }
        // 判重：避免常驻节点在重复 init / 热更后堆叠多份
        const existing = scene.getChildByName('PopupRoot');
        if (existing && existing.isValid) {
            this.root = existing;
        } else {
            this.root = new Node('PopupRoot');
            this.root.layer = 1 << 2; // UI_2D
            this.root.addComponent('UITransform' as any);
            scene.addChild(this.root);
            game.addPersistRootNode(this.root); // 切场景不销毁，且必须是场景根节点
        }
        this.layers.clear();
        // 按 LAYER_ORDER 添加：后添加的渲染在上，System 最终盖住一切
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

    private loadPrefab(path: string): Promise<Prefab> {
        return new Promise((res, rej) =>
            resources.load(path, Prefab, (e, a) => e ? rej(e) : res(a!)));
    }

    /** 打开弹框；返回壳组件。同 key 未关闭时会忽略重复打开。 */
    async open(opts: PopupOpenOpts = {}): Promise<PopupDialog> {
        this.ensureRoot();
        const layer = opts.layer ?? PopupLayer.Dialog;

        // 去重：同 key 还在显示 → 返回已有实例
        if (opts.key) {
            const live = this.keyMap.get(opts.key);
            if (live && live.node.active) return live;
        }

        // 互斥层：已有活动弹框 → 入队，等它关闭后自动打开
        if (EXCLUSIVE_LAYERS.has(layer) && this.hasActiveOn(layer)) {
            return new Promise<PopupDialog>((resolve) => {
                const q = this.queues.get(layer) ?? [];
                q.push(async () => { const d = await this.open(opts); resolve(d); return d; });
                this.queues.set(layer, q);
            });
        }

        const parent = this.layers.get(layer)!;
        const node = instantiate(this.dialogPrefab!);
        node.layer = 1 << 2;
        parent.addChild(node);
        const dlg = node.getComponent(PopupDialog)!;
        this.stack.push(dlg);
        if (opts.key) this.keyMap.set(opts.key, dlg);

        await dlg.open(opts, (result) => {
            const i = this.stack.indexOf(dlg);
            if (i >= 0) this.stack.splice(i, 1);          // 修 v1：任何关闭路径都出栈
            if (opts.key && this.keyMap.get(opts.key) === dlg) this.keyMap.delete(opts.key);
            this.pumpQueue(layer);                        // 触发同层等待队列
            opts.onClose?.(result);
        });
        return dlg;
    }

    private hasActiveOn(layer: PopupLayer) {
        return this.stack.some((d) => d.node.active && d.node.parent === this.layers.get(layer));
    }
    private pumpQueue(layer: PopupLayer) {
        if (this.hasActiveOn(layer)) return;
        const q = this.queues.get(layer);
        if (!q || q.length === 0) return;
        const next = q.shift()!;
        next();
    }

    // ---- 两类弹框的快捷入口 ----

    /** 确认弹框：单按钮。onOk 可选，传了才显示底部按钮栏。 */
    openAlert(title: string, text: string, onOk?: () => void, skin?: string) {
        return this.open({
            title, contentText: text, skin, clickToClose: false,
            actions: onOk ? [{ text: '确定', style: 'primary', onClick: onOk }] : 'ok',
            layer: PopupLayer.Dialog,
        });
    }

    /** 确认弹框：确定 / 取消双按钮。 */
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

    /** 帮助/纯展示弹框：无按钮栏、仅关闭 X、默认点遮罩可关、内容可滚动。 */
    openHelp(title: string, contentText: string, opts?: Partial<PopupOpenOpts>) {
        return this.open({
            title, contentText, layer: PopupLayer.Popup,
            actions: 'none', showClose: true, clickToClose: true,
            scroll: { viewHeight: 360, direction: 'vertical' },
            ...opts,
        });
    }

    /** 自定义内容 Prefab 的弹框（如奖励），沿用默认确认形态。 */
    openContent(contentPrefab: Prefab, params?: any, title?: string, skin?: string) {
        return this.open({ title, contentPrefab, params, skin, actions: 'ok' });
    }

    closeTop() { const t = this.stack.pop(); t?.close(); }
    closeAll() { while (this.stack.length) this.stack.pop()!.close(); }

    /** 退出游戏/大版本换肤时释放皮肤资源 */
    unloadSkin(skinName: string) { PopupSkin.unloadSkin(skinName); }
}

if (typeof globalThis !== 'undefined') (globalThis as any).PopupManager = PopupManager;
```

### 5.7 内容示例（三个就够）

```ts
// TextContent.ts
import { _decorator, Component, Label } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
const { ccclass, property } = _decorator;

@ccclass('TextContent')
export class TextContent extends PopupContentBase {
    @property(Label) lbl: Label = null!;
    init(params: { text: string }) {
        if (params?.text) this.lbl.string = params.text;
    }
}

// ConfirmContent.ts —— 图标在 applySkin 里按皮肤加载（兑现 v1 的空承诺）
import { _decorator, Component, Label, Sprite } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
import { PopupSkin, PopupSkinData } from '../skin/PopupSkin';
const { ccclass, property } = _decorator;

@ccclass('ConfirmContent')
export class ConfirmContent extends PopupContentBase {
    @property(Label)  lbl: Label = null!;
    @property(Sprite) icon: Sprite = null!;
    private _iconKey: 'success' | 'fail' | 'warning' | null = null;
    private _skinName = 'default';

    init(params: { text: string; icon?: 'success' | 'fail' | 'warning'; skin?: string }) {
        this.lbl.string = params.text ?? '';
        this._iconKey = params.icon ?? null;
        this._skinName = params.skin ?? 'default';
        if (this.icon) this.icon.node.active = !!this._iconKey;
    }
    applySkin(skin: PopupSkinData) {
        if (!this._iconKey || !this.icon) return;
        PopupSkin.loadFrame(this._skinName, skin.icons[this._iconKey])
            .then((sf) => { if (this.icon?.isValid) this.icon.spriteFrame = sf; })
            .catch(() => {});
    }
}

// RewardContent.ts —— 动态生成格子
import { _decorator, Component, Node, Prefab, instantiate, Label } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
const { ccclass, property } = _decorator;

interface Reward { id: number; name: string; count: number; }

@ccclass('RewardContent')
export class RewardContent extends PopupContentBase {
    @property(Node)   grid: Node = null!;
    @property(Prefab) cellPrefab: Prefab = null!;
    init(params: { items: Reward[] }) {
        this.grid.removeAllChildren();
        (params.items ?? []).forEach((r) => {
            const n = instantiate(this.cellPrefab);
            n.parent = this.grid;
            const lb = n.getComponentInChildren(Label);
            if (lb) lb.string = `${r.name}×${r.count}`;
        });
    }
}
```

### 5.8 内容 Prefab 说明

在 `prefabs/contents/` 下建三个 Prefab，根节点分别挂 `TextContent` / `ConfirmContent` / `RewardContent`，根节点加 **Widget 四边=0** 撑满父容器。奖励格子 `RewardCell` 单独做 Prefab 被 `RewardContent` 引用。

**滚动内容的特殊要求**：若内容 Prefab 用于 `scroll=true`，根节点建议挂 `Layout`(Vertical, `ResizeMode=CONTAINER`) 让高度随子节点自动撑开；否则在脚本 `init` 末尾手动设置根节点 `UITransform` 高度。

### 5.9 调用示例（业务脚本里）

```ts
import { _decorator, Component, Prefab } from 'cc';
import { PopupManager } from '../popup_kit/scripts/core/PopupManager';
const { ccclass, property } = _decorator;

@ccclass('GameEntry')
export class GameEntry extends Component {
    @property(Prefab) popupPrefab: Prefab = null!;     // Inspector 拖 PopupDialog.prefab
    @property(Prefab) rewardPrefab: Prefab = null!;

    async start() {
        await PopupManager.instance.init({ popupPrefab: this.popupPrefab });

        // 确认弹框：单按钮
        PopupManager.instance.openAlert('提示', '背包已满');
        // 确认弹框：双按钮
        PopupManager.instance.openConfirm('确认', '确定出售？', () => console.log('ok'));
        // 帮助弹框：无按钮 + 可滚动 + 点遮罩关
        PopupManager.instance.openHelp('玩法说明', '第一行说明\n第二行说明\n……长文本可滚动');
        // 自定义内容
        PopupManager.instance.openContent(this.rewardPrefab,
            { items: [{ id: 1, name: '金币', count: 999 }] }, '获得奖励');

        // 换肤：只换资源，不改代码
        PopupManager.instance.openConfirm('确认', '确定出售？', () => {}, 'festival');
    }
}
```

------

## 六、注意事项（踩过的坑，v2 已逐条规避）

1. **Mask 必须挂 BlockInputEvents**，否则进场动画那 0.2 秒玩家能点到下层按钮。
2. **九宫格 Border 在编辑器的 SpriteFrame 上设置**，Sprite Type = Sliced；JSON 里的 `border` 只是规格记录，运行时不改。
3. **`resources.load` 路径不带扩展名**；加载 SpriteFrame 时路径要拼 `/spriteFrame`。**壳 Prefab 默认不进 resources，用拖引用传**。
4. **皮肤资源整套缓存 + addRef 一次**，切皮肤走 `unloadSkin` 统一 decRef；不要在每个弹框实例里 addRef 却永不释放。
5. **按钮逻辑只走 `PopupButton.onSafeClick`**，外部绝不 `on/off(CLICK)`；否则防连点监听会被误删。
6. **防连点用 `scheduleOnce` 不用 `setTimeout`**：节点销毁时定时器自动取消，且 `onDisable` 里 `unscheduleAllCallbacks`。
7. **事件监听在 `onEnable`/`onDisable` 配对注册与注销**，且传同一个 `this`；`PopupMask` 重复 `init` 不会重复注册。
8. **`removeAllChildren()` 是延迟销毁**，同帧 `addChild` 会短暂重叠；本版用「先 remove 再 instantiate」并在切模式下互斥显隐规避。
9. **常驻节点用 `game.addPersistRootNode` 且必须是场景根节点**；`ensureRoot` 里先按名字判重，避免重复 init 堆叠多份。
10. **层级顺序按 `LAYER_ORDER` 添加**（Popup → Dialog → Toast → System），System 最后添加才能盖住一切；v1 的枚举顺序把 Toast 放在 System 之上，是错的。
11. **滚动内容要在挂载后下一帧重新赋值 `scrollView.content`**，让 Label/Layout 撑高后再刷新内部尺寸，否则滚不动。
12. **换肤验收**：复制 `default` → 改名 `festival` → 换同名图片 → 调用处传 `skin: 'festival'`。**如果这一步改了任何 `.ts`，说明抽象没做好，回去重构。**

------

## 七、验收清单（逐条打勾）

**结构**
- [ ] 目录按第一节建好；`popup_kit` 与 `resources/popup_skins` 分离
- [ ] `PopupDialog.prefab` 节点结构与第三节一致（含 `ContentBg` / `PlainRoot` / `ScrollRoot` / `ButtonBar`）
- [ ] Mask 有 BlockInputEvents + Widget 四边=0；Panel Sprite = Sliced 且 Border 已设
- [ ] `ScrollView/view` 有 Mask，`content` 有 UITransform

**脚本**
- [x] 11 个脚本已用 Cocos Creator 3.8.8 自带 `cc.d.ts` 实测编译通过（`tsc --noEmit` 零错误）——v2 交付时已校验
- [ ] 拷入你的工程后仍无编译错误（工程版本/宏定义可能与本文不同）
- [ ] `PopupDialog` 所有 `@property` 在 Inspector 里都拖好了
- [ ] 三个内容 Prefab 根节点分别挂对应脚本，且继承 `PopupContentBase`
- [ ] `PopupManager.init` 在游戏启动时调过一次（传 prefab 引用或合法 resources 路径）

**形态 A：确认弹框**
- [ ] `openAlert` 弹出：标题 + 正文 + 单按钮，点按钮回调执行且关闭
- [ ] `openConfirm` 弹出：双按钮，确定走 `onOk`，取消关闭
- [ ] `actions: 'none'` 时 ButtonBar 整条隐藏，不留残留空白
- [ ] 快速双击按钮只触发一次（防连点生效）

**形态 B：帮助/纯展示弹框**
- [ ] `openHelp` 弹出：无 ButtonBar、仅右上角 X、可滚动
- [ ] 长文本超出视窗时能上下滚动，且 `view` 之外内容被裁掉
- [ ] 点 X 能关；点遮罩能关（`clickToClose: true`）
- [ ] 点内容区不会误触发遮罩关闭

**通用**
- [ ] 打开/关闭动画都播，三个音效都能响
- [ ] 复制 `default` 为 `festival` 只换图片，传 `skin: 'festival'` 后弹框完全变样，**且没改任何 `.ts`**
- [ ] 整个 `popup_kit` 拷到新项目，只改一行 `init({ popupPrefab })` 就能用
- [ ] 连续打开 5 个 Dialog：互斥排队、栈顺序正确、`closeAll` 能全关
- [ ] 同 `key` 重复 `open` 只显示一个
- [ ] 切换场景后管理器仍可用（常驻节点生效）
- [ ] 切皮肤后 `unloadSkin` 再打开，资源正常重新加载

------

## 八、变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.0 | — | 初版：目录 / 素材 / Prefab / 9 个脚本 / 验收清单 |
| v2.0 | 2026-12-07 | 整体重写。新增两类弹框形态开关（`actions` / `showClose` / `clickToClose` / `scroll` 四维正交）；新增 `PopupTypes.ts` 归一化参数；壳内 `PlainRoot`/`ScrollRoot` 双容器支持滚动内容；`PopupManager` 增加互斥排队、key 去重、任意关闭路径出栈。修复 v1 的 14 项问题（详见下表）。全部脚本已用 Cocos 3.8.8 自带 `cc.d.ts` 做 `tsc --noEmit` 实测，零错误。 |

> 校验附注：对照 3.8.8 引擎声明核过 API——ScrollView 回弹属性是 `elastic` 而非 `bounce`、滚动惯性是 `inertia`、`Label.Overflow.RESIZE_HEIGHT`、`isValid()`、`playOneShot()`、`addRef/decRef`、`Layers.Enum.UI_2D`、`JsonAsset.json` 均真实存在。文中代码按此修正。

**v1 → v2 修复对照：**

| # | v1 问题 | v2 修法 |
| --- | --- | --- |
| 1 | Prefab 放非 resources 却用 `resources.load`，跑不通 | 推荐 Inspector 拖引用；路径方案要求放 resources 并写明 |
| 2 | `btn.off(CLICK)` 把防连点监听一起删掉 | 按钮逻辑只走 `PopupButton.onSafeClick`，外部不碰 CLICK |
| 3 | `openText` 传 params 却不塞内容 Prefab，弹空框 | 内容统一走 `mountContent`，支持 `contentText` 动态建 Label |
| 4 | Inspector 绑 `onClickPrimary` 被 `off` 清掉且 `this.onPrimary` 从未赋值 | 删除 Inspector 绑定与死方法，回调由 `onSafeClick` 注入 |
| 5 | `addRef` 无 `decRef`，泄漏 | 皮肤整套缓存 addRef 一次，提供 `unloadSkin` 统一释放 |
| 6 | 弹框栈只增不减（内部关闭不回退） | 关闭回调统一移除栈中实例 |
| 7 | Dialog 注释说排队但没实现 | 实现互斥排队 `queues` + `pumpQueue` |
| 8 | `border`/`contentBg`/`icons` 声明了没用 | contentBg 应用到 ContentBg 节点；icons 由 ConfirmContent.applySkin 加载；border 明确为编辑器设置 |
| 9 | `cacheKey`/`cache` 死代码 | 改为真正可用的 `key` 去重（`keyMap`） |
| 10 | 目录 contents 脚本 vs prefab 混写 | 脚本 `scripts/contents/`，Prefab `prefabs/contents/` |
| 11 | "9 个脚本"对不上（实际 8/11） | 明确 11 个脚本并列入验收 |
| 12 | `PopupSkinConfig` 空壳 | 删除，纯 JSON 配置 |
| 13 | 防连点用 `setTimeout` | 改 `scheduleOnce` + `onDisable` 清理 |
| 14 | Toast 先于 System 添加，层级反了 | 用 `LAYER_ORDER` 固定顺序，System 最后添加 |

------

下一步可以把这套脚本落成**可直接拖进项目的 `.ts` 文件包**（含 `skin_config.json` 模板和占位图规范），解压即用。

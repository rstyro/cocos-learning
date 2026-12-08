# 弹框预制体（popup_kit v2）

Cocos Creator 3.8.8 + TypeScript 的通用弹框系统：**一个壳 Prefab + 一份参数契约**，确认框、帮助框、奖励框、剧情打字机全部由参数切换，不做第二套 Prefab。

项目根：`D:\Github_Repo\cocos-learning\cocos-popup`（下文相对路径均以项目根为基准）。

---

## 1. 功能概述

### 1.1 用途

给游戏提供统一外观、统一点击行为、统一层级管理的弹框能力。业务侧只描述“弹什么内容、要几个按钮、要不要滚动”，不碰节点、不碰动画、不碰遮罩。

### 1.2 适用场景

| 场景 | 入口 | 形态 |
| --- | --- | --- |
| 单条提示（背包已满、体力不足） | `openAlert` | 标题 + 正文 + 1 个「确定」 |
| 二次确认（退出关卡、消耗货币） | `openConfirm` / `open` | 标题 + 正文 + 确定/取消 |
| 帮助、规则、公告 | `openHelp` | 标题 + 长正文 + 无按钮栏 + 可滚动 + 点遮罩关闭 |
| 奖励展示、列表类内容 | `openContent` / `open` | 自定义内容 Prefab + 1 个「确定」 |
| 剧情 / AVG 正文 | `openStory` | 打字机逐字显示 + 点击补全 / 继续 |
| 系统级提示（断线、强更） | `open({ layer: PopupLayer.System })` | 盖住其它所有层 |

### 1.3 主要能力

- **四种形态开关**：底部按钮栏（0/1/2/任意个）、右上角关闭 X、点遮罩关闭、内容区滚动，全部由 `PopupOpenOpts` 控制。
- **面板高度自适应**：`H = 88（标题条） + clamp(内容自然高度, 120, 640) + 底部块（96 / 28）`，短内容自动收矮，长内容封顶后自动升级为滚动，不会出现“内容漏出底板”。
- **壳与内容解耦**：内容 Prefab 根节点挂 `PopupContentBase` 子类，壳只认基类的 5 个钩子。
- **皮肤系统**：一套皮肤 = 一个目录 + `skin_config.json`，图片/字体/音效按名加载，换 `skin` 参数即整体换肤，不动代码、不动 Prefab。
- **层级 + 互斥 + 去重**：四层渲染容器；`Dialog` / `System` 同层互斥排队；`key` 去重防连点叠层。
- **交互细节**：按钮防连点（默认 0.5 s）、点击音效、开关动画、`canClose()` 关闭拦截、`getResult()` 关闭回传。
- **资源引用计数**：皮肤资源统一 `addRef` / `unloadSkin` 统一 `decRef`，避免“每次开关都 addRef 却从不 decRef”的泄漏。

### 1.4 运行时依赖

- Cocos Creator **3.8.8**（`package.json` → `creator.version`），TypeScript，`tsconfig.json` 中 `strict: false`。
- 设计分辨率 **720 × 1280**（`settings/v2/packages/project.json` → `general.designResolution`）。
- 场景中必须有名为 `Canvas` 的节点（`PopupManager.ensureRoot` 按名字查找，把 `PopupRoot` 挂到其下）。

---

## 2. 文件与目录结构

```
cocos-popup/
├── package.json                        Creator 3.8.8 工程描述
├── tsconfig.json                       继承 temp/tsconfig.cocos.json，strict=false
├── assets/
│   ├── popup_kit/
│   │   ├── prefabs/
│   │   │   ├── PopupDialog.prefab      唯一的壳预制体
│   │   │   ├── ConfirmContent.prefab   图文确认内容（图标 + 正文）
│   │   │   ├── RewardContent.prefab    奖励列表容器（纵向 Layout）
│   │   │   ├── RewardCell.prefab       奖励单行（名称 + 数量）
│   │   │   └── TypewriterContent.prefab 打字机正文
│   │   ├── placeholder/                4 张占位图（当前 Prefab 未引用，可忽略）
│   │   └── scripts/
│   │       ├── core/
│   │       │   ├── PopupManager.ts     单例：根节点、层级、栈、队列、去重、快捷入口
│   │       │   ├── PopupDialog.ts      壳：形态开关、套皮、动画、内容挂载、自动高度
│   │       │   ├── PopupTypes.ts       参数契约 + normalizeActions / normalizeScroll / hexColor
│   │       │   ├── PopupLayer.ts       层级枚举、渲染顺序、模态层集合
│   │       │   └── PopupContentBase.ts 内容基类（壳与内容之间的唯一接口）
│   │       ├── skin/
│   │       │   └── PopupSkin.ts        皮肤配置/图/字体/音效加载、缓存、addRef/decRef
│   │       ├── widget/
│   │       │   ├── PopupButton.ts      防连点 + 点击音效，按钮节点上唯一的 CLICK 监听者
│   │       │   └── PopupMask.ts        遮罩点击关闭（onEnable/onDisable 配对注册）
│   │       └── contents/
│   │           ├── ConfirmContent.ts   图文确认（图标按皮肤切换）
│   │           ├── RewardContent.ts    按数据动态生成 N 行奖励
│   │           ├── TextContent.ts      纯文本内容（工程内暂无配套 Prefab，见 §7）
│   │           └── TypewriterContent.ts 打字机正文（窗口/停顿/光标/跟随滚动）
│   ├── resources/
│   │   └── popup_skins/                必须在 resources 下，才能被 resources.load 加载
│   │       ├── default/                skin_config.json + panel/content_bg/btn_*/icon_*
│   │       ├── christmas/              配置 + 全套贴图（可直接用）
│   │       ├── tribe/                  配置 + 全套贴图（可直接用）
│   │       └── festival/               仅 skin_config.json，贴图与字体缺失（见 §7）
│   ├── scenes/
│   │   └── Main.scene                  演示场景：Canvas → popupTest → 6 个示例按钮
│   └── scripts/
│       └── TestScript.ts               接入示例（6 个按钮回调都挂在这个组件上）
└── docs/
    ├── 详细操作步骤.md                  当前实装版的搭建/API/排错手册
    ├── Cocos Creator 3.8 + TS 通用弹框系统落地指南.md  设计推演与源码逐段说明
    ├── 示例素材图.png
    └── 霞鹜文楷-v1.530/                三档字重 TTF + OFL 授权（未放进 resources，见 §7）
```

### 2.1 脚本职责与依赖

| 文件 | 职责 | 依赖 | 何时需要改 |
| --- | --- | --- | --- |
| `core/PopupManager.ts` | 建常驻 `PopupRoot` 与 4 个层级容器；实例化壳；维护活动栈、模态队列、`keyMap`；提供 5 个业务入口 | `PopupDialog`、`PopupLayer`、`PopupTypes`、`PopupSkin` | 加层级、改排队策略、加快捷方法 |
| `core/PopupDialog.ts` | 壳。形态开关、套皮、开关动画、内容挂载、按内容重排面板、关闭拦截 | `PopupSkin`、`PopupContentBase`、`PopupButton`、`PopupTypes` | 改动画/版式常量/加形态开关 |
| `core/PopupTypes.ts` | `PopupOpenOpts` / `PopupAction` / `ScrollOptions` / `TypewriterOptions` + 三个归一化函数 | 无 | 加参数 |
| `core/PopupLayer.ts` | `PopupLayer` 枚举、`LAYER_ORDER`、`EXCLUSIVE_LAYERS` | 无 | 加层级 |
| `core/PopupContentBase.ts` | 内容基类：`init` / `canClose` / `getResult` / `applySkin` / `getPreferredHeight` | 无 | 基本不用动 |
| `skin/PopupSkin.ts` | 皮肤加载 + 缓存 + 引用计数 | 无 | 加资源类型 |
| `widget/PopupButton.ts` | 防连点 + 点击音效，唯一 CLICK 监听者 | 无 | 改连点间隔 |
| `widget/PopupMask.ts` | 遮罩点击关闭，幂等注册 | 无 | 基本不用动 |
| `contents/*.ts` | 四类内容范例 | `PopupContentBase`、`PopupSkin`、`PopupTypes` | 参照写自己的内容 |

### 2.2 Prefab 与资源配置

| 路径 | 作用 | 备注 |
| --- | --- | --- |
| `assets/popup_kit/prefabs/PopupDialog.prefab` | 唯一的壳，运行时由 Manager 实例化 | 根节点 720×1280，运行时被改成 Canvas 尺寸 |
| `assets/popup_kit/prefabs/ConfirmContent.prefab` | 图文确认内容 | 根节点 `Layout(Vertical, CONTAINER, SpacingY=14)` |
| `assets/popup_kit/prefabs/RewardContent.prefab` | 奖励列表容器 | `cellPrefab` 指向 `RewardCell.prefab` |
| `assets/popup_kit/prefabs/RewardCell.prefab` | 奖励单行 | 子节点名固定 `Name` / `Count` |
| `assets/popup_kit/prefabs/TypewriterContent.prefab` | 打字机正文 | 根 504 宽，子节点 `Text` |
| `assets/resources/popup_skins/<skin>/skin_config.json` | 该皮肤的全部可配置项 | 字段见 §5.8 |
| `assets/resources/popup_skins/<skin>/*.png` | 面板、内容底板、按钮三态、关闭 X、三个图标 | 必须按 SpriteFrame 导入（默认导入类型即满足） |
| `assets/scenes/Main.scene` | 演示场景 | 6 个按钮的 ClickEvents 指向 `popupTest` 上的 `TestScript` |
| `assets/scripts/TestScript.ts` | 接入示例 | 4 个 `@property(Prefab)` 必须在 Inspector 里拖 |

---

## 3. 详细创建步骤（从零搭一套）

> 目标：从空工程开始，做出 `PopupDialog.prefab` + 4 个内容 Prefab + 皮肤目录，并接入 `PopupManager`。
> 顺序不可颠倒：脚本 → 壳 Prefab → 内容 Prefab → 皮肤 → 接入。

### 步骤 1：确认环境与设计分辨率

1. 用 Cocos Creator **3.8.8** 打开项目（版本不一致时 `panel` 之类节点字段可能有差异）。
2. 项目设置 → 项目数据 → 设计分辨率设为 **720 × 1280**，勾选适配（`Fit Height` / `Fit Width` 按你的项目策略，本工程演示场景为 720×1280 全屏）。
3. 确认场景里有名为 `Canvas` 的节点，且其 `UITransform` 尺寸为 720×1280。

### 步骤 2：建目录并放入脚本

在 `assets/` 下建出 §2 中的目录，把 9 个 `.ts` 按原路径放好（脚本之间用相对路径 import，改路径要同步改 import）：

```
assets/popup_kit/scripts/core/PopupTypes.ts
assets/popup_kit/scripts/core/PopupLayer.ts
assets/popup_kit/scripts/core/PopupContentBase.ts
assets/popup_kit/scripts/core/PopupDialog.ts
assets/popup_kit/scripts/core/PopupManager.ts
assets/popup_kit/scripts/skin/PopupSkin.ts
assets/popup_kit/scripts/widget/PopupButton.ts
assets/popup_kit/scripts/widget/PopupMask.ts
assets/popup_kit/scripts/contents/*.ts
```

放好后等编辑器编译完，控制台不能有报错（`PopupDialog.ts` 依赖 `PopupTypes` / `PopupSkin` / `PopupContentBase` / `PopupButton`，顺序错会连锁报错）。

### 步骤 3：建壳根节点 `PopupDialog`

在 `Canvas` 下新建空节点，命名 **`PopupDialog`**（名字随意，但建议与脚本同名）：

| 项 | 值 |
| --- | --- |
| `UITransform` 尺寸 | 720 × 1280（仅编辑器参考，运行时被 Manager 改成 Canvas 尺寸） |
| 锚点 | (0.5, 0.5) |
| 位置 | (0, 0) |
| 层级 `Layer` | `UI_2D` |
| 组件 | `UITransform` + 自定义脚本 **`PopupDialog`** |

### 步骤 4：建遮罩 `Mask`

`PopupDialog` 下建子节点 **`Mask`**，**必须是 Panel 的兄弟节点且排在 Panel 前面**（同级按子节点顺序渲染，放后面会把面板一起盖黑）。

| 项 | 值 |
| --- | --- |
| 尺寸 / 锚点 / 位置 | 720 × 1280 / (0.5, 0.5) / (0, 0) |
| `Sprite` | `resources/popup_skins/default/panel.png`，`Type = SLICED`，`SizeMode = CUSTOM`，`Color = (0, 0, 0, 165)` |
| `Widget` | 勾 Top / Bottom / Left / Right，四边均为 **0** |
| `BlockInputEvents` | 添加（挡住点击穿透） |
| 自定义脚本 `PopupMask` | 添加 |

> 遮罩用面板图只为在编辑器里可见；运行时 `PopupDialog.applySkin` 会把 Sprite 颜色改成皮肤 `mask.color` + `mask.alpha`（或 `maskAlpha` 覆盖值），图形本身不再重要。

### 步骤 5：建面板 `Panel`

`PopupDialog` 下建子节点 **`Panel`**：

| 项 | 值 |
| --- | --- |
| 尺寸 | 600 × 520（初始参考值，运行时由 `resizeByContent()` 重设高度） |
| 锚点 / 位置 | (0.5, 0.5) / (0, 0) |
| `Sprite` | `default/panel.png`，`Type = SLICED`，`SizeMode = CUSTOM` |
| `Widget` | 只勾 **Horizontal Center + Vertical Center**（不要勾 Top/Bottom，否则高度会被锁死） |
| 自定义脚本 | 无 |

> 面板宽度 600 是版式基准：内容区宽 = 600 − 28×2 = **544**。

### 步骤 6：建标题条 `TitleBar`

`Panel` 下建 **`TitleBar`**。**节点名必须正好是 `TitleBar`**——`PopupDialog.resizeByContent()` 用 `panel.getChildByName('TitleBar')` 找它。

| 项 | 值 |
| --- | --- |
| 尺寸 | 600 × 88 |
| 锚点 | (0.5, 0.5) |
| 位置 | (0, 216)（= H/2 − 44，H=520 时的值；运行时由代码重设） |
| 组件 | 仅 `UITransform`，**不要挂 Widget**（位置由代码贴顶，挂 Widget 会被拉回） |

`TitleBar` 下建两个子节点：

**① `TitleLabel`**

| 项 | 值 |
| --- | --- |
| 尺寸 / 锚点 / 位置 | 420 × 60 / **(0, 0.5)** / (−268, 0)（左边缘留 32 内边距） |
| `Label` | 字号 30，行高 40，颜色白 `(255,255,255)`，`HorizontalAlign = LEFT`，`VerticalAlign = CENTER`，`Overflow = CLAMP` |

**② `BtnClose`**

| 项 | 值 |
| --- | --- |
| 尺寸 / 锚点 / 位置 | 44 × 44 / (0.5, 0.5) / (254, 0)（右边缘留 24 内边距） |
| `Sprite` | `default/btn_close.png`，`Type = SLICED`，`SizeMode = CUSTOM` |
| `Button` | `Transition = SPRITE`，`Zoom Scale = 1.2`，**ClickEvents 留空**，删除 Button 自动带的 Label 子节点 |
| 自定义脚本 `PopupButton` | 添加 |

### 步骤 7：建内容区 `ContentRoot`

`Panel` 下建 **`ContentRoot`**：

| 项 | 值 |
| --- | --- |
| 尺寸 | 544 × 336（占位值，运行时重设） |
| 锚点 / 位置 | (0.5, 0.5) / (0, 4)（运行时重设） |
| `Widget` | 勾四边：**Top = 88、Bottom = 96、Left = 28、Right = 28** |

`ContentRoot` 下建三个**兄弟**节点，四边 `Widget` 全为 0、位置 (0,0)：

| 节点 | 尺寸 | 组件 | 说明 |
| --- | --- | --- | --- |
| `ContentBg` | 544 × 336 | `Sprite`（`default/content_bg.png`，`Type = SLICED`，`SizeMode = CUSTOM`）+ `Widget` 四边 0 | 内容区底板；必须排在 `PlainRoot` / `ScrollRoot` **前面**，否则会挡住内容 |
| `PlainRoot` | 544 × 336 | `UITransform` + `Widget` 四边 0 | 不滚动内容挂这里（无裁剪） |
| `ScrollRoot` | 544 × 336 | `UITransform` + `Widget` 四边 0 | 滚动模式整支启用；不滚动时整节点关闭 |

### 步骤 8：建滚动结构 `ScrollView → view → content`

在 `ScrollRoot` 下，用编辑器菜单 **创建 → UI 组件 → ScrollView** 整块生成，再改名对齐（**不要手工拼 ScrollBar**，容易拼出 `node` 为 null 的游离组件，一打开就崩在 `scroll-bar.ts`）。

生成后整理成：

```
ScrollRoot
└── ScrollView        544×ch / Widget 四边 0 / ScrollView 组件
    └── view          544×ch / Mask(RECT) / Widget 四边 0
        └── content   宽 544 / 高自适应 / 锚点 (0.5, 1) / Layout(Vertical, CONTAINER)
```

| 节点 | 关键设置 |
| --- | --- |
| `ScrollView` | 组件上 **Content 指向 `content`**；勾 `Vertical`、取消 `Horizontal`；`Inertia` / `Elastic` 保持勾选（运行时按参数覆盖）；**滚动条整支删除**，Vertical/Horizontal Scroll Bar 槽位留空 |
| `view` | `Mask` 组件（`Type = RECT`）；`Widget` 四边 0；这是真正的裁剪区，高度 = 内容区高度 |
| `content` | 锚点 **(0.5, 1)**；位置 y 先设 168（= 336/2，运行时重设）；`Layout`：`Type = VERTICAL`、`ResizeMode = CONTAINER`、`SpacingY = 0`、**`PaddingTop = PaddingBottom = 18`** |

`content` 的三个设置缺一不可：锚点决定“从顶边往下长”，`Layout(CONTAINER)` 决定“内容撑高后自身变高、ScrollView 才算得出可滚范围”，上下 18 padding 是正文呼吸位（壳在量高度时会补 `TEXT_PAD_Y × 2 = 36`）。

### 步骤 9：建按钮栏 `ButtonBar`

`Panel` 下建 **`ButtonBar`**，**不要挂 Widget**（位置由代码贴底）。

| 项 | 值 |
| --- | --- |
| 尺寸 | 520 × 68（= 面板宽 600 − 80） |
| 锚点 / 位置 | (0.5, 0.5) / (0, −202)（运行时重设） |
| `Layout` | `Type = HORIZONTAL`、`ResizeMode = CONTAINER`、`SpacingX = 20` |

`ButtonBar` 下建两个按钮，结构完全一致：

| 节点 | 尺寸 | 组件 | 子节点 |
| --- | --- | --- | --- |
| `BtnPrimary` | 220 × 68 | `Sprite`（`default/btn_primary_normal.png`，`Type = SLICED`）+ `Button`（`Transition = SPRITE`，`Zoom Scale = 1.2`，ClickEvents 留空）+ `PopupButton` | `lblPrimary`：220×68，`Label` 字号 28、行高 36、颜色 `(255,238,214)`、居中、`Overflow = CLAMP` |
| `BtnSecondary` | 220 × 68 | `Sprite`（`default/btn_secondary_normal.png`，同上）+ `Button` + `PopupButton` | `lblSecondary`：同上 |

`Layout(CONTAINER)` 会让按钮栏按“实际显示几个按钮”自动收窄并保持居中，所以单按钮弹框不会偏左。

### 步骤 10：绑定 15 个字段

选中 `PopupDialog` 根节点，把下表 15 个槽位逐一拖好（**少一个都会在运行期炸**，如 `scrollView` 为空会在滚动形态报 `reading 'inertia'`）：

| # | 字段 | 拖什么 | 类型 |
| --- | --- | --- | --- |
| 1 | `mask` | `Mask` 节点 | `Node` |
| 2 | `panel` | `Panel` 节点 | `Node` |
| 3 | `contentRoot` | `ContentRoot` 节点 | `Node` |
| 4 | `plainRoot` | `PlainRoot` 节点 | `Node` |
| 5 | `scrollRoot` | `ScrollRoot` 节点 | `Node` |
| 6 | `scrollView` | `ScrollView` 节点上的 **ScrollView 组件** | `ScrollView` |
| 7 | `scrollContent` | `content` 节点 | `Node` |
| 8 | `lblTitle` | `TitleLabel` 的 **Label 组件** | `Label` |
| 9 | `btnClose` | `BtnClose` 节点 | `Node` |
| 10 | `buttonBar` | `ButtonBar` 节点 | `Node` |
| 11 | `btnPrimary` | `BtnPrimary` 的 **Button 组件** | `Button` |
| 12 | `btnSecondary` | `BtnSecondary` 的 **Button 组件** | `Button` |
| 13 | `lblPrimary` | `lblPrimary` 的 **Label 组件** | `Label` |
| 14 | `lblSecondary` | `lblSecondary` 的 **Label 组件** | `Label` |
| 15 | `contentBgSprite` | `ContentBg` 的 **Sprite 组件**（可为空，为空则不套内容底板） | `Sprite` |

### 步骤 11：保存为 Prefab

1. 把 `PopupDialog` 根节点从层级面板拖到 `assets/popup_kit/prefabs/`，命名 `PopupDialog.prefab`。
2. **把场景里的实例删掉**。运行期全靠 `PopupManager` 实例化；场景里留实例会在启动时先闪一个未套皮的原始面板。
3. 双击 Prefab 检查：`Panel` 的 Widget 只有水平/垂直居中，`TitleBar` / `ButtonBar` 无 Widget，`ContentRoot` 的 `top=88 / bottom=96 / left=28 / right=28`。

### 步骤 12：建 4 个内容 Prefab

#### 12.1 `ConfirmContent.prefab`（图标 + 正文）

```
ConfirmContent   460×260 / UITransform + Layout(VERTICAL, CONTAINER, SpacingY=14) + ConfirmContent.ts
├── Icon         96×96 / Sprite / 默认 active=false
└── Text         460×108 / 锚点(0.5,1) / Label(RESIZE_HEIGHT, 左对齐, 顶对齐, 字号 26)
```

1. 根节点建空节点 `ConfirmContent`，加 `UITransform`（460×260）+ `Layout`（Vertical / CONTAINER / SpacingY 14）+ 脚本 `ConfirmContent`。
2. 子节点 `Icon`：96×96，`Sprite`，**默认关闭 active**（无图标时不占位）。
3. 子节点 `Text`：460 宽、锚点 (0.5,1)，`Label`：字号 26、`Overflow = RESIZE_HEIGHT`、水平左对齐、垂直顶对齐。
4. 选中根节点，把 `lbl` 拖 `Text` 的 Label、`icon` 拖 `Icon` 的 Sprite。
5. 存为 `assets/popup_kit/prefabs/ConfirmContent.prefab`。

#### 12.2 `RewardContent.prefab` + `RewardCell.prefab`

```
RewardContent   460×300 / UITransform + Layout(VERTICAL, CONTAINER) + RewardContent.ts
└── Grid        460×300 / 锚点(0.5,1) / Layout(VERTICAL, CONTAINER, SpacingY=6)
```

```
RewardCell      460×56 / UITransform
├── Name        290×56 / 锚点(0,0.5) / x=-214 / Label(字号26, 左对齐, CLAMP)
└── Count       120×56 / 锚点(1,0.5) / x=214  / Label(字号26, 右对齐, CLAMP)
```

1. 先做 `RewardCell`：根 460×56，两个子节点名固定为 **`Name`** / **`Count`**（`RewardContent` 按名字找），存为 `RewardCell.prefab`。
2. 再做 `RewardContent`：根节点 460×300 + `Layout(Vertical, CONTAINER)` + 脚本；子节点 `Grid` 同样挂 `Layout(Vertical, CONTAINER, SpacingY=6)`。
3. 选中根节点，把 `grid` 拖 `Grid` 节点、`cellPrefab` 拖 `RewardCell.prefab`。
4. 存为 `RewardContent.prefab`。

#### 12.3 `TypewriterContent.prefab`（打字机正文）

```
TypewriterContent  504×120 / 锚点(0.5,0.5) / UITransform + TypewriterContent.ts
└── Text           504×120 / 锚点(0.5,1) / 位置(0,60) / Label(RESIZE_HEIGHT, 左对齐, 顶对齐, 字号 24)
```

1. 根节点 504×120，加 `UITransform` + 脚本。
2. 子节点 `Text`，锚点 **(0.5, 1)**，`Label`：字号 24、`Overflow = RESIZE_HEIGHT`、左对齐、顶对齐。
3. 把 `Text` 的 Label 拖进根节点的 `lbl`；`soundEvery` 默认 2（每 2 个字播一次打字音），`typeClip` 可留空。
4. 存为 `TypewriterContent.prefab`。

#### 12.4 `TextContent`（可选）

`TextContent.ts` 只有脚本、工程内没有配套 Prefab。需要“Prefab 方式定制文本样式”时，建一个根节点挂 `TextContent` + 子 `Label`，把 `lbl` 拖好即可；**`openAlert` / `openConfirm` 走的是壳内置动态 Label，不需要它**。

### 步骤 13：准备皮肤资源

在 `assets/resources/popup_skins/` 下建皮肤目录（目录名就是 `skin` 参数值），每个目录至少包含：

```
<skin>/
├── skin_config.json
├── panel.png                     面板底（九宫格）
├── content_bg.png                内容区底（九宫格）
├── btn_close.png                 关闭 X
├── btn_primary_normal.png
├── btn_primary_pressed.png
├── btn_primary_disabled.png
├── btn_secondary_normal.png
├── btn_secondary_pressed.png
├── btn_secondary_disabled.png
├── icon_success.png
├── icon_fail.png
└── icon_warning.png
```

1. **图片导入设置**：默认 `SpriteFrame` 即可（代码加载路径为 `<skin>/<name>/spriteFrame`）。
2. **九宫格切边画在图片 meta 上**，不是写在 json 里：`panel.png` border 60、`content_bg.png` border 32、按钮图 border 24（本工程实测值）。
3. **`skin_config.json` 写字段**：完整字段与含义见 §5.8。最小可用版本复制 `default/skin_config.json` 改名即可。
4. 换肤不需要改 Prefab、不需要改代码：`open({ skin: 'christmas' })` 就整体换一套。

### 步骤 14：注册到弹框管理器（接入）

`PopupManager` 是纯 TS 单例（`PopupManager.instance`），不是组件，**必须在使用前显式初始化一次**。

1. 在启动脚本（演示工程是 `assets/scripts/TestScript.ts` 的 `start()`）里调用 `init`：

```ts
import { Prefab } from 'cc';
import { PopupManager } from '../popup_kit/scripts/core/PopupManager';

async start() {
    await PopupManager.instance.init({
        popupPrefab: this.popupPrefab,     // Inspector 拖 PopupDialog.prefab（推荐）
        defaultSkin: 'default',
        typewriterPrefab: this.storyPrefab, // 可选：登记后 openStory 不用每次传 contentPrefab
    });
}
```

2. 在场景按钮上绑定回调：选中按钮 → `Button` → `ClickEvents` → `+` → 把挂 `TestScript` 的节点拖到 `cc.Node` 槽 → 组件选 `TestScript` → 方法选对应 handler。

演示场景 `assets/scenes/Main.scene` 现有 6 个按钮（`Canvas/popupTest` 下），实际绑定如下：

| 按钮节点 | 位置 y | handler | 弹出内容 |
| --- | --- | --- | --- |
| `helpBtn` | 120 | `openHelp` | 帮助中心：无按钮栏 + 可滚动 + 点遮罩关 |
| `confirmBtn` | 0 | `openConfirmDemo` | 图文确认：warning 图标 + 确定退出 / 继续游戏 |
| `rewardBtn` | −120 | `openRewardDemo` | 奖励列表：14 条数据，超上限自动滚动 |
| `christmasBtn` | −242 | `openChristmasSkin` | 圣诞皮肤 + 奖励列表 |
| `tribeBtn` | −380 | `openTribeDemo` | 部落皮肤 + 纯文本正文 |
| `typewriterBtn` | −514 | `openStoryDemo` | 打字机剧情（`tribe` 皮肤，cps=20） |

3. `TestScript` 上的 4 个 `@property(Prefab)`（`popupPrefab` / `confirmPrefab` / `rewardPrefab` / `storyPrefab`）必须在 Inspector 里拖，代码无法代填；没拖时对应 demo 直接 `return`，`popupPrefab` 未拖会打印 `[TestScript] popupPrefab 未赋值`。

### 步骤 15：自检

- [ ] 预览运行，控制台无 `popupPrefab 未赋值`、无 `Failed to get class 'UITransform'`。
- [ ] 点 `helpBtn`：面板居中、标题贴顶左对齐、X 在右上角、正文在底板内、点遮罩能关。
- [ ] 点 `confirmBtn`：图标 + 正文 + 两按钮并排不重叠。
- [ ] 点 `rewardBtn`：奖励行纵向排列，3 条以内面板自动变矮，超过 640 才滚。
- [ ] 把正文删到只剩一行：面板缩到最小（内容区 120），不显得空。
- [ ] 连点同一按钮只出一个弹框（`key` 生效）。
- [ ] 连续两次 `openAlert`：第二个排队，第一个关掉后才弹。
- [ ] `open({ skin: 'christmas' })` / `open({ skin: 'tribe' })` 能整体换图。

---

## 4. 使用方法

### 4.1 初始化

```ts
init(opts: {
    popupPrefab?: Prefab;
    popupPrefabPath?: string;
    defaultSkin?: string;
    typewriterPrefab?: Prefab;
}): Promise<void>
```

- `popupPrefab` 与 `popupPrefabPath` **二选一**，都不传只打印 `[PopupManager] 需要 popupPrefab 或 popupPrefabPath 之一` 并直接返回（后续 `open` 会因 `dialogPrefab` 为 null 抛错）。
- `popupPrefabPath` 方案要求 Prefab 位于 `assets/resources/` 下且不带扩展名（如 `resources/popup_prefabs/PopupDialog.prefab` → `'popup_prefabs/PopupDialog'`）。本工程 Prefab 在 `assets/popup_kit/prefabs/`，**这条路走不通**，除非先挪到 resources。
- 内部 `initDone` 守卫：重复调用安全，但**只生效一次**——运行中想换默认皮肤 / 换壳 Prefab 只能重启。

### 4.2 打开

**快捷入口（推荐）**

```ts
PopupManager.instance.openAlert(title, text, onOk?, skin?);
PopupManager.instance.openConfirm(title, text, onOk, skin?);
PopupManager.instance.openHelp(title, contentText, opts?);
PopupManager.instance.openStory(title, text, opts?);
PopupManager.instance.openContent(contentPrefab, params?, title?, skin?);
```

**底层入口**：`open(opts: PopupOpenOpts = {}): Promise<PopupDialog>`，所有快捷方法都只是它的预设组合，任何参数都可以覆盖。

### 4.3 关闭与销毁

```ts
const dlg = await PopupManager.instance.openAlert('提示', '背包已满');

await dlg.close();              // 单个关闭，返回 Promise，内部受 canClose() 拦截
PopupManager.instance.closeTop();  // 关栈顶
PopupManager.instance.closeAll();  // 全关
```

- 关闭动画 0.12 s 结束后才 `node.active = false`、清空内容、回调 `onClose(result)`。
- `close()` 不销毁节点，只置 `active = false`，实例留在层级容器里（下次 `open` 是新实例）。要彻底释放：`await dlg.close(); dlg.node.destroy();`（必须先 `close`，否则 Manager 的栈和队列不会回收）。

### 4.4 完整示例

```ts
import { _decorator, Component, Prefab } from 'cc';
import { PopupManager } from '../popup_kit/scripts/core/PopupManager';
import { PopupLayer } from '../popup_kit/scripts/core/PopupLayer';

const { ccclass, property } = _decorator;

@ccclass('ShopPopupDemo')
export class ShopPopupDemo extends Component {
    @property(Prefab) popupPrefab: Prefab = null!;
    @property(Prefab) confirmPrefab: Prefab = null!;

    /** 初始化只做一次，缓存 Promise 防止连点并发重入 */
    private initPromise: Promise<void> | null = null;

    onLoad() {
        this.initPromise = PopupManager.instance.init({
            popupPrefab: this.popupPrefab,
            defaultSkin: 'default',
        });
    }

    async onBuyClick() {
        await this.initPromise;

        const dlg = await PopupManager.instance.open({
            title: '购买确认',
            skin: 'default',
            contentPrefab: this.confirmPrefab,
            params: { text: '花费 500 金币购买「雪夜」皮肤？', icon: 'warning' },
            actions: [
                {
                    text: '购买',
                    style: 'primary',
                    closeOnClick: false,          // 自己控制关闭时机
                    onClick: async () => {
                        const ok = await this.pay();
                        if (ok) await dlg.close(); // 支付成功才关
                    },
                },
                { text: '取消', style: 'secondary' }, // closeOnClick 默认 true
            ],
            clickToClose: false,
            key: 'shop-buy',                      // 防连点开两个
            layer: PopupLayer.Dialog,
            onOpen: () => console.log('[demo] opened'),
            onClose: (result) => console.log('[demo] closed, result =', result),
        });

        // 需要彻底回收时（可选）：
        // await dlg.close();
        // dlg.node.destroy();
    }

    private async pay(): Promise<boolean> {
        await new Promise((r) => setTimeout(r, 300)); // 模拟请求
        return true;
    }
}
```

### 4.5 行为说明

**回调时序**

| 回调 | 触发时机 | 参数 |
| --- | --- | --- |
| `opts.onOpen` | `open()` 末尾（内容已挂好、面板已重排，进场动画刚开始） | 无 |
| `action.onClick` | 按钮点击且防连点解锁后 | 无；可返回 `Promise` |
| `opts.onClose` | 关闭动画（0.12 s）结束、节点 `active=false` 之后 | `result`：内容脚本 `getResult()` 的返回值 |
| `TypewriterOptions.onComplete` | 打字结束或被补全时 | `skipped: boolean` |
| `TypewriterOptions.onAdvance` | 打完（或补全）后再点正文 | 无 |

**动画**

- 打开：`Panel` 缩放 0.6 → 1.05（0.18 s，`backOut`）→ 1.0（0.08 s）；`UIOpacity` 0 → 255（0.18 s）。
- 关闭：`UIOpacity` → 0、缩放 → 0.6，各 0.12 s，结束后隐藏并清内容。
- 动画期间 `_busy = true`，重复 `close()` 直接 resolve，不会重复触发出栈。

**遮罩**

- `Mask` 节点挂 `BlockInputEvents`，挡住点击穿透；Sprite 颜色 = 皮肤 `mask.color`，透明度 = `maskAlpha ?? skin.mask.alpha`（0–255）。
- 是否点遮罩关闭由 `clickToClose` 决定，默认 **false**；`PopupMask` 只监听自己的 `TOUCH_END`，点 `Panel` 不会误关。
- `PopupMask.init()` 只设状态不注册监听，注册交给 `onEnable`/`onDisable` 配对，多次 `open` 不会重复注册。

**层级**

| 层级 | 渲染顺序 | 同层互斥 | 用途 |
| --- | --- | --- | --- |
| `Popup` | 1（最底） | 否，可叠加 | 帮助、剧情 |
| `Dialog` | 2 | **是** | 常规确认框 |
| `Toast` | 3 | 否 | 飘字（暂无快捷方法） |
| `System` | 4（最顶） | **是** | 断线、强更 |

`PopupRoot` 在首次 `init` / `open` 时自动建在 `Canvas` 下，四个层级容器按 `LAYER_ORDER` 顺序添加（后添加的渲染在上），尺寸铺满宿主。

**互斥与排队**

- 同层已有活动弹框（`node.active === true`）时，新的 `open` 不立即执行，而是把闭包压入该层队列并返回挂起的 Promise；前一个关闭动画结束、`node.active = false` 后 `pumpQueue` 取出队头真正打开，此时 Promise 才 resolve。
- 所以 `await open(...)` 在排队场景下拿到的是“真正打开后”的实例，但**等待时间取决于前一个弹框什么时候关**。

**去重与重复打开**

- `key` 相同的弹框未关闭时，再次 `open` 直接返回**已有实例**，新传的 `title` / `content` / 回调全部被忽略。
- `Popup` 层不互斥，帮助类弹框**必须给 `key`**，否则连点会叠出多层。
- 同一个 `key` 的弹框关闭后 `keyMap` 会清理，可以再次打开。

**关闭拦截**

- 所有关闭路径（X、遮罩、按钮、`closeTop`、`closeAll`）都会走 `PopupDialog.close()` → `contentComp.canClose()`。
- 返回 `false` 时关闭被取消，Promise 直接 resolve（不 reject）。
- `TypewriterContent.canClose()` 在打字中返回 `false` 并补全全文，实现“第一次点只跳过、不关闭”。

**内容挂载规则**

- `contentPrefab` 优先于 `contentText`；两者都没有时内容区按最小高度 120 渲染空白。
- 不滚动时内容挂 `PlainRoot`（无裁剪）；滚动时挂 `content`（`ScrollView` 的子节点，被 `view` 的 Mask 裁剪）。
- `scroll: false` 也可能滚：内容自然高度超过上限（默认 640）时，`mountContent` 会把内容挪到 `content`、启用 `ScrollRoot`，**自动升级为滚动**，避免正文漏出底板。

### 4.6 新增一个自定义内容（推荐做法）

```ts
import { _decorator, Label } from 'cc';
import { PopupContentBase } from '../popup_kit/scripts/core/PopupContentBase';

const { ccclass, property } = _decorator;

@ccclass('MyContent')
export class MyContent extends PopupContentBase {
    @property(Label) lbl: Label = null!;

    init(params: { text: string }) {
        this.lbl.string = params.text ?? '';
    }

    canClose() { return true; }          // 可选：返回 false 拦住关闭
    getResult() { return { ok: true }; } // 可选：关闭时回传给 onClose
}
```

调用：`PopupManager.instance.open({ title: '标题', contentPrefab: myPrefab, params: { text: '...' }, actions: 'ok' })`。

---

## 5. 参数解释

> 所有默认值均取自源码实际判断逻辑（不是注释），来源列给出“文件 → 字段”。

### 5.1 `PopupManager.init(opts)`

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源（文件 → 字段） |
| --- | --- | --- | --- | --- | --- | --- |
| `opts.popupPrefab` | `Prefab` | 无 | 与 `popupPrefabPath` 二选一 | 壳 Prefab 引用，Inspector 拖入 | 拖 `assets/popup_kit/prefabs/PopupDialog.prefab`；推荐这种方式 | `PopupManager.ts → init(opts).popupPrefab` |
| `opts.popupPrefabPath` | `string` | 无 | 与 `popupPrefab` 二选一 | 从 `resources` 加载壳 Prefab 的路径 | `'popup_prefabs/PopupDialog'`（不带扩展名，且必须真在 `assets/resources/` 下） | `PopupManager.ts → init(opts).popupPrefabPath` |
| `opts.defaultSkin` | `string` | `'default'` | 否 | 默认皮肤名，`open` 未传 `skin` 时使用 | `'christmas'`；只影响未显式传 `skin` 的调用 | `PopupManager.ts → init(opts).defaultSkin` |
| `opts.typewriterPrefab` | `Prefab` | `null` | 否 | 登记打字机内容 Prefab，`openStory` 未传 `contentPrefab` 时使用 | 不登记则 `openStory` 降级为纯文本并 warn | `PopupManager.ts → init(opts).typewriterPrefab` |

### 5.2 `PopupOpenOpts`（`open()` 的全部参数）

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源（文件 → 字段） |
| --- | --- | --- | --- | --- | --- | --- |
| `skin` | `string` | `'default'` | 否 | 皮肤名，对应 `resources/popup_skins/<skin>/` | `'christmas'` / `'tribe'`；名字错或缺图会在 `loadFrame` 阶段 reject，弹框打不开 | `PopupTypes.ts → PopupOpenOpts.skin`；`PopupDialog.ts → this.skinName = opts.skin ?? 'default'` |
| `layer` | `PopupLayer` | `PopupLayer.Dialog` | 否 | 挂载层级，决定父节点与是否互斥排队 | `PopupLayer.Popup`（可叠加）/ `Dialog` / `System` / `Toast` | `PopupTypes.ts → PopupOpenOpts.layer` |
| `title` | `string` | `''` | 否 | 标题文字 | `'提示'`；空串则标题区留白但标题条仍占 88 高 | `PopupTypes.ts → PopupOpenOpts.title` |
| `showClose` | `boolean` | `true` | 否 | 是否显示右上角关闭 X | `false` 时只能靠按钮/遮罩关，注意别把唯一出口关掉 | `PopupTypes.ts → PopupOpenOpts.showClose`；`PopupDialog.ts → this.btnClose.active = opts.showClose !== false` |
| `contentPrefab` | `Prefab` | 无 | 否（与 `contentText` 二选一） | 自定义内容 Prefab，根节点需挂 `PopupContentBase` 子类 | 与 `contentText` 同时传时 **Prefab 优先** | `PopupTypes.ts → PopupOpenOpts.contentPrefab` |
| `contentText` | `string` | 无 | 否（与 `contentPrefab` 二选一） | 纯文本正文，壳内部动态建 `Label` 渲染 | 支持 `\n`；宽度固定为内容区宽 − 40，高度随文本增长 | `PopupTypes.ts → PopupOpenOpts.contentText`；`PopupDialog.ts → renderText` |
| `params` | `any` | 无 | 否 | 透传给内容脚本 `init(params)` 的业务参数 | `{ items: [...] }` / `{ text, icon: 'warning' }`；结构由内容脚本自定 | `PopupTypes.ts → PopupOpenOpts.params` |
| `scroll` | `boolean \| ScrollOptions` | `false` | 否 | 内容区滚动开关 / 详细配置 | `true` 开启；`{ viewHeight: 360 }` 收紧上限；**即使 `false`，内容超上限也会自动升级为滚动** | `PopupTypes.ts → PopupOpenOpts.scroll`；`PopupDialog.ts → normalizeScroll` |
| `actions` | `PopupAction[] \| 'ok' \| 'ok-cancel' \| 'none'` | `'ok'` | 否 | 底部按钮栏 | `'none'` 无按钮栏；`'ok-cancel'` 确定/取消；数组可 0/1/N 个；未知字符串按 `'ok-cancel'` 处理 | `PopupTypes.ts → PopupOpenOpts.actions`；`normalizeActions` |
| `clickToClose` | `boolean` | `false` | 否 | 点击遮罩是否关闭 | 帮助类弹框常设 `true`；有表单/剧情时建议 `false` | `PopupTypes.ts → PopupOpenOpts.clickToClose` |
| `maskAlpha` | `number` | 皮肤 `mask.alpha` | 否 | 覆盖遮罩透明度 | `0`（全透明）~ `255`（全黑）；只改透明度不改颜色 | `PopupTypes.ts → PopupOpenOpts.maskAlpha`；`PopupDialog.ts → hexColor(..., opts.maskAlpha ?? ...)` |
| `key` | `string` | 无 | 否 | 去重键：同 key 未关闭时重复 `open` 直接返回已有实例 | `'shop-buy'`；`Popup` 层不互斥，帮助框务必加 | `PopupTypes.ts → PopupOpenOpts.key`；`PopupManager.ts → keyMap` |
| `onOpen` | `() => void` | 无 | 否 | 打开完成回调 | 在进场动画**刚开始**时调用，不是动画结束 | `PopupTypes.ts → PopupOpenOpts.onOpen`；`PopupDialog.ts → open()` 末尾 |
| `onClose` | `(result?: any) => void` | 无 | 否 | 关闭完成回调 | `result` 来自内容脚本 `getResult()`，无内容脚本时为 `undefined` | `PopupTypes.ts → PopupOpenOpts.onClose`；`PopupManager.ts → dlg.open(opts, cb)` |

### 5.3 `PopupAction`（按钮配置）

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源（文件 → 字段） |
| --- | --- | --- | --- | --- | --- | --- |
| `text` | `string` | 无 | **是** | 按钮文字 | `'确定退出'`；缺失会写进 Label 变成 `undefined` | `PopupTypes.ts → PopupAction.text` |
| `style` | `'primary' \| 'secondary'` | `'primary'` | 否 | 按钮样式（决定用哪套三态图） | 第一个按钮通常 `primary`，第二个 `secondary` | `PopupTypes.ts → PopupAction.style`；`normalizeActions` |
| `onClick` | `() => void \| Promise<void>` | 无 | 否 | 点击回调 | 返回 Promise 时，壳会等 resolve 再决定是否关闭 | `PopupTypes.ts → PopupAction.onClick` |
| `closeOnClick` | `boolean` | `true` | 否 | 点击后是否自动关闭 | `false` 做“提交成功后才关”，需自己 `dlg.close()` | `PopupTypes.ts → PopupAction.closeOnClick`；`normalizeActions`（`!== false`） |

### 5.4 `ScrollOptions`（`scroll` 传对象时）

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源（文件 → 字段） |
| --- | --- | --- | --- | --- | --- | --- |
| `viewHeight` | `number` | `0`（实际用 640） | 否 | 本次内容区高度上限 | `360`；最终上限 = `max(viewHeight > 0 ? viewHeight : 640, 120)`，比 640 更严格时才生效 | `PopupTypes.ts → ScrollOptions.viewHeight`；`PopupDialog.ts → mountContent` |
| `direction` | `'vertical' \| 'horizontal' \| 'both'` | `'vertical'` | 否 | 滚动方向 | **TODO：当前仅声明，`PopupDialog` 未读取该字段**（Prefab 固定 `vertical`） | `PopupTypes.ts → ScrollOptions.direction` |
| `inertia` | `boolean` | `true` | 否 | 是否开启惯性 | 对应 `ScrollView.inertia`；`false` 时松手即停 | `PopupDialog.ts → this.scrollView.inertia = sc.inertia !== false` |
| `bounce` | `boolean` | `true` | 否 | 是否允许越界回弹 | 3.8 里属性名是 `elastic`，不是 `bounce` | `PopupDialog.ts → this.scrollView.elastic = sc.bounce !== false` |

### 5.5 `PopupManager` 快捷方法

| 方法 | 参数 | 固定预设 | 返回 | 来源 |
| --- | --- | --- | --- | --- |
| `openAlert(title, text, onOk?, skin?)` | `onOk` 可选，传了就作为唯一按钮的 `onClick` | `layer: Dialog`、`actions: 'ok'`、`clickToClose: false` | `Promise<PopupDialog>` | `PopupManager.ts → openAlert` |
| `openConfirm(title, text, onOk, skin?)` | `onOk` 必填 | `layer: Dialog`、`actions: 确定/取消`（取消默认 `closeOnClick`）、`clickToClose: false` | `Promise<PopupDialog>` | `PopupManager.ts → openConfirm` |
| `openHelp(title, contentText, opts?)` | `opts` 为 `Partial<PopupOpenOpts>`，可覆盖任何预设 | `layer: Popup`、`actions: 'none'`、`showClose: true`、`clickToClose: true`、`scroll: true` | `Promise<PopupDialog>` | `PopupManager.ts → openHelp` |
| `openStory(title, text, opts?)` | `opts.params` 透传打字机参数（`cps` / `showCursor` / `onAdvance` …） | `layer: Popup`、`actions: 'none'`、`showClose: true`、`clickToClose: false`、`scroll: true`、`contentPrefab: opts.contentPrefab ?? typewriterPrefab` | `Promise<PopupDialog>` | `PopupManager.ts → openStory` |
| `openContent(contentPrefab, params?, title?, skin?)` | — | `actions: 'ok'`（其余走 `open` 默认：`layer: Dialog`、`clickToClose: false`） | `Promise<PopupDialog>` | `PopupManager.ts → openContent` |
| `closeTop()` | — | 从栈顶 `pop` 后 `close()` | `void` | `PopupManager.ts → closeTop` |
| `closeAll()` | — | 循环 `pop` + `close()` | `void` | `PopupManager.ts → closeAll` |
| `unloadSkin(skinName)` | 皮肤名 | 转发 `PopupSkin.unloadSkin` | `void` | `PopupManager.ts → unloadSkin` |

> `openStory` 的 `params` 采用 `{ text, ...opts.params }` 合并，即 `opts.params.text` 会覆盖第二个入参 `text`。

### 5.6 内容基类与内容脚本参数

**`PopupContentBase` 钩子**

| 成员 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源（文件 → 字段） |
| --- | --- | --- | --- | --- | --- | --- |
| `init(params)` | `(params?: any) => void` | 抽象方法 | **是** | 壳实例化内容后立刻调用，接业务参数 | 内容 Prefab 根节点的脚本必须实现 | `PopupContentBase.ts → init` |
| `canClose()` | `() => boolean` | `true` | 否 | 关闭前校验 | 返回 `false` 拦住关闭（表单未填、剧情未读完） | `PopupContentBase.ts → canClose` |
| `getResult()` | `() => any` | `null` | 否 | 关闭时取值回传 | 通过 `onClose(result)` 拿到 | `PopupContentBase.ts → getResult` |
| `applySkin(skin?)` | `(skin: PopupSkinData) => void` | 未实现 | 否 | 皮肤就绪后的换肤钩子 | 内容自己的图标/字体按皮肤切换 | `PopupContentBase.ts → applySkin?` |
| `getPreferredHeight()` | `() => number` | 读节点 `UITransform` 高度 | 否 | 内容偏好高度，决定面板多高 | 高度由 Layout/代码算出来的内容必须覆写，且先 `updateLayout()` / `updateRenderData(true)` | `PopupContentBase.ts → getPreferredHeight` |

**`ConfirmContent.init(params)`**

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| `params.text` | `string` | — | 是 | 正文 | `'当前进度会自动保存，确定退出？'` | `ConfirmContent.ts → init` |
| `params.icon` | `'success' \| 'fail' \| 'warning'` | `null` | 否 | 显示哪个图标（按皮肤 `icons` 映射） | 不传则 `Icon` 节点关闭、不占位 | `ConfirmContent.ts → init` |
| `params.skin` | `string` | `'default'` | 否 | 加载图标用的皮肤名 | 与 `open({ skin })` 保持一致，否则图标与面板不同皮 | `ConfirmContent.ts → init` |

**`RewardContent.init(params)`**

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| `params.items` | `{ id: number; name: string; count: number }[]` | `[]` | 是 | 奖励列表，逐条生成格子 | `[{ id: 1001, name: '金币', count: 500 }]`；`count` 渲染为 `×500` | `RewardContent.ts → init` |

**`TypewriterContent.init(params)` = `{ text } & TypewriterOptions`**

| 参数 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| `text` | `string` | `''` | 是 | 正文 | 支持 `\n`；按 `Array.from` 拆字，emoji 不会被劈开 | `TypewriterContent.ts → init` |
| `cps` | `number` | `24` | 否 | 每秒显示字数 | `20` 更慢更“讲故事”；`1 / max(1, cps)` 为单字间隔 | `PopupTypes.ts → TypewriterOptions.cps` |
| `punctuationPause` | `boolean` | `true` | 否 | 标点后额外停顿 | `。！？!?…` 停 0.18 s、`，、；：,;:` 停 0.08 s、换行 0.12 s；`false` 关闭 | `PopupTypes.ts → TypewriterOptions.punctuationPause` |
| `skippable` | `boolean` | `true` | 否 | 打字中点正文是否补全 | `false` 时点击无反应，且 `canClose()` 直接放行 | `PopupTypes.ts → TypewriterOptions.skippable` |
| `showCursor` | `boolean` | `true` | 否 | 末尾闪烁光标 | 光标字符为 `▌`，0.5 s 一个周期 | `PopupTypes.ts → TypewriterOptions.showCursor` |
| `autoScroll` | `boolean` | `true` | 否 | 长文滚动时跟随笔尖 | 每 0.25 s 最多触发一次 `scrollToBottom(0.15)` | `PopupTypes.ts → TypewriterOptions.autoScroll` |
| `onAdvance` | `() => void` | 无 | 否 | 打完（或补全）后再点正文的回调 | 常用 `PopupManager.instance.closeTop()`，也可切成“下一段” | `PopupTypes.ts → TypewriterOptions.onAdvance` |
| `onComplete` | `(skipped: boolean) => void` | 无 | 否 | 播放结束回调 | `skipped = true` 表示玩家点出来的补全 | `PopupTypes.ts → TypewriterOptions.onComplete` |

### 5.7 组件公开字段

| 组件 | 字段 | 类型 | 默认值 | 必填 | 作用 | 取值示例 / 注意事项 | 来源 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `PopupButton` | `lockTime` | `number` | `0.5` | 否 | 防连点间隔（秒） | `0.3` 更跟手；改的是每个实例的 Inspector 值 | `widget/PopupButton.ts → lockTime` |
| `PopupButton` | `onSafeClick` | `(() => void) \| null` | `null` | 否（运行时注入） | 业务回调入口 | **不要**再给按钮绑 `ClickEvents`，否则双触发 | `widget/PopupButton.ts → onSafeClick` |
| `PopupButton` | `clickClip` | `AudioClip \| null` | `null` | 否（运行时注入） | 点击音效 | 由 `applySkin` 按皮肤注入 | `widget/PopupButton.ts → clickClip` |
| `PopupMask` | `clickToClose` | `boolean` | `true`（字段初值） | 否 | 点遮罩是否关闭 | 实际被 `init(onClose, clickToClose)` 覆盖为 `opts.clickToClose ?? false` | `widget/PopupMask.ts → clickToClose` |
| `TypewriterContent` | `soundEvery` | `number` | `2` | 否 | 每显示 N 个字播一次打字音 | `0` 关闭；避免每字一声糊成一片 | `contents/TypewriterContent.ts → soundEvery` |
| `TypewriterContent` | `typeClip` | `AudioClip \| null` | `null` | 否 | 打字音 | 留空则静音 | `contents/TypewriterContent.ts → typeClip` |
| `TypewriterContent` | `isPlaying`（只读 getter） | `boolean` | — | — | 是否还在打字 | 可用于显示“点击继续”提示 | `contents/TypewriterContent.ts → isPlaying` |
| `ConfirmContent` | `lbl` / `icon` | `Label` / `Sprite` | `null` | **是** | 正文与图标引用 | Inspector 拖好，否则正文不显示 | `contents/ConfirmContent.ts` |
| `RewardContent` | `grid` / `cellPrefab` | `Node` / `Prefab` | `null` | **是** | 格子容器与格子 Prefab | 不绑则 `init` 直接报错 | `contents/RewardContent.ts` |
| `TypewriterContent` | `lbl` | `Label` | `null` | **是** | 正文 Label | 未绑会 warn 并直接返回 | `contents/TypewriterContent.ts` |

### 5.8 `skin_config.json` 字段

| 字段 | 类型 | 示例 | 必填 | 作用 | 注意事项 | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| `name` | `string` | `"default"` | 是（约定） | 皮肤名 | 代码未读取，仅作标识 | `PopupSkin.ts → PopupSkinData.name` |
| `panel.spriteFrame` | `string` | `"panel"` | 是 | 面板图资源名（不带路径与扩展名） | 加载时自动补 `/spriteFrame` | `PopupSkin.ts → PopupSkinData.panel` |
| `panel.border` | `number[]` | `[60,60,60,60]` | 否 | 九宫格边距 | **读了但没用**，真正的 border 在 png meta 上 | 同上 |
| `contentBg.spriteFrame` | `string` | `"content_bg"` | 是 | 内容区底板图 | 为空则壳不改 `ContentBg` 的图 | `PopupSkin.ts → contentBg` |
| `mask.color` | `string` | `"#000000"` | 是 | 遮罩颜色（HEX） | 用自解析 `hexColor`，兼容 3.x 各版本 | `PopupSkin.ts → mask.color` |
| `mask.alpha` | `number` | `165` | 是 | 遮罩透明度 0–255 | 可被 `opts.maskAlpha` 覆盖 | `PopupSkin.ts → mask.alpha` |
| `title.font` | `string` | `""` | 否 | 标题 TTF 资源名 | 空串 = 系统字体；填了就要在皮肤目录放同名 ttf | `PopupSkin.ts → title.font` |
| `title.color` | `string` | `"#FFFFFF"` | 是 | 标题颜色 | HEX | `PopupSkin.ts → title.color` |
| `title.fontSize` | `number` | `30` | 是 | 标题字号 | 直接写 `Label.fontSize` | `PopupSkin.ts → title.fontSize` |
| `content.textColor` | `string` | `"#F3E7D3"` | 是 | 纯文本正文颜色 | 只影响壳动态建的 Label 与 `TypewriterContent` | `PopupSkin.ts → content.textColor` |
| `content.fontSize` | `number` | `24` | 是 | 纯文本正文字号 | 行高固定 `fontSize × 1.4` | `PopupSkin.ts → content.fontSize` |
| `buttons.primary` | `{normal, pressed, disabled}` | `{"normal":"btn_primary_normal",…}` | 是 | 主按钮三态图 | 运行时 `Button.transition = SPRITE` | `PopupSkin.ts → buttons.primary` |
| `buttons.secondary` | 同上 | — | 是 | 次按钮三态图 | 同上 | `PopupSkin.ts → buttons.secondary` |
| `close.spriteFrame` | `string` | `"btn_close"` | 是 | 关闭 X 图 | — | `PopupSkin.ts → close.spriteFrame` |
| `icons.success` / `fail` / `warning` | `string` | `"icon_success"` 等 | 是 | 内容脚本按 key 取的图标 | `ConfirmContent` 用 `params.icon` 做 key | `PopupSkin.ts → icons` |
| `audio.open` / `close` / `click` | `string` | `"popup_open"` 等 | 否 | 音效资源名 | 加载失败被 `catch` 成 `null`，静默不播 | `PopupSkin.ts → audio` |

### 5.9 版式常量（`PopupDialog` 内 `private static readonly`）

| 常量 | 值 | 含义 | 改它会影响 |
| --- | --- | --- | --- |
| `TITLE_H` | 88 | 标题条高度，也是内容区顶边距 | 面板高度公式、`TitleBar` 位置、`ContentRoot` Widget `top` |
| `CONTENT_SIDE` | 28 | 内容区左右留白 | 内容区宽 = 面板宽 − 56 |
| `CONTENT_MIN_H` | 120 | 内容区最小高度 | 极短文案的最小面板高度 |
| `CONTENT_MAX_H` | 640 | 内容区最大高度 | 超过即裁剪滚动（`viewHeight` 可收紧） |
| `BOTTOM_WITH_BAR` | 96 | 有按钮栏时的底部块 | 68 按钮 + 24 边距 + 4 间隙 |
| `BOTTOM_NO_BAR` | 28 | 无按钮栏时的底部留白 | 帮助类弹框底部留白 |
| `TEXT_PAD_Y` | 18 | 正文上下内边距 | 与 `content` 的 Layout padding 必须一致，否则面板矮 36 |

> 这些是代码常量，Inspector 改不到；改版式要改代码，并同步 `ContentRoot` 的 Widget `top` / `bottom`。

### 5.10 层级枚举

| 枚举值 | 字符串 | 渲染顺序 | 互斥 | 来源 |
| --- | --- | --- | --- | --- |
| `PopupLayer.Popup` | `'Popup'` | 1 | 否 | `PopupLayer.ts → PopupLayer` |
| `PopupLayer.Dialog` | `'Dialog'` | 2 | 是 | 同上 |
| `PopupLayer.Toast` | `'Toast'` | 3 | 否 | 同上 |
| `PopupLayer.System` | `'System'` | 4（最顶） | 是 | 同上 |

---

## 6. 常见问题与注意事项

### 6.1 资源引用

- **皮肤必须在 `assets/resources/` 下**：`PopupSkin` 全部走 `resources.load`，放在 `assets/popup_skins/` 会加载不到。
- **图片加载路径带 `/spriteFrame`**：`loadFrame` 拼的是 `<skin>/<name>/spriteFrame`，所以资源要以 SpriteFrame 导入（默认即可），不要改成 Texture 直出。
- **九宫格切边在 png meta 上**：`skin_config.json` 的 `border` 字段不生效。`panel` 60 / `content_bg` 32 / 按钮 24 是本工程实测值；border 为 0 时 `Sprite.Type.SLICED` 等于拉伸，圆角与描边会被拉歪。
- **`BtnClose` 与按钮的 ClickEvents 必须留空**：`PopupButton` 是节点上唯一的 CLICK 监听者，壳通过 `onSafeClick` 注入。再绑一次会双触发（关两次、回调跑两遍）。
- **壳 Prefab 用 `default` 皮肤图作编辑器预览**：运行时由 `applySkin` 覆盖。`placeholder/` 里的 4 张图当前没有被任何 Prefab 引用，可删可留。
- **`festival` 皮肤缺图缺字体**：只有 `skin_config.json`，`open({ skin: 'festival' })` 会在 `loadFrame` 阶段 reject。要用先补齐（最省事是复制 `default` 整套改名）。

### 6.2 生命周期

- **必须先 `init` 再 `open`**：`dialogPrefab` 为 null 时 `instantiate` 直接抛错。启动时 `init` 一次并缓存 Promise，避免首次点击才加载皮肤导致卡顿。
- **`init` 只生效一次**：`initDone` 守卫，运行中改默认皮肤/换壳 Prefab 只能重启（或在 `open` 时显式传 `skin`）。
- **关闭是异步的**：`close()` 的 Promise 在 0.12 s 动画结束后 resolve，`onClose` 也在那时触发；`close()` 之后立刻读 `node.active` 仍是 `true`。
- **`canClose()` 拦的是所有关闭路径**：X、遮罩、按钮、`closeTop`、`closeAll` 都会被拦；返回 `false` 时 Promise 正常 resolve（不 reject），需要业务自己给用户反馈。
- **`_busy` 防重入**：动画期间重复 `close()` 直接 resolve，不会重复出栈。
- **打字机弹框的关闭语义**：打字中点 X / 遮罩 / 按钮 → 只补全全文、不关闭；补全后再点正文才触发 `onAdvance`。

### 6.3 性能

- **单壳复用、实例不复用**：每次 `open` 都 `instantiate` 一个新壳，`close` 只 `active = false`，节点留在层级容器里。高频弹框建议在 `close` 的 tween 末尾加 `this.node.destroy()` 或接对象池（见 §7）。
- **皮肤资源有缓存但数组会增长**：`PopupSkin` 对 `skin_config` 做了缓存，但 `loadFrame` / `loadFont` / `loadAudio` 每次调用都会 `addRef()` 并 `push` 进 `bundle.frames/fonts/clips`。一次 `open` 约 9 次 `loadFrame`，反复开关会让数组变长、引用计数抬高；`unloadSkin` 会逐项 `decRef`，引用能配平，但数组本身没有去重（见 §7）。
- **打字机用 `update(dt)` 累加器**：不是每个字一个 `scheduleOnce`，几百字也只有一次 `update`；单帧最多补 0.1 s 的量，切后台回来不会一次性吐完。
- **量高度是同步排版**：`updateRenderData(true)` / `updateLayout()` 会有一次性开销，只在打开和内容变化时发生，正常可接受；不要在 `update` 里反复调。

### 6.4 适配

- 设计分辨率 **720×1280**，遮罩与 `PopupRoot` 按 `Canvas` 的 `UITransform` 尺寸铺满（拿不到时退回 `view.getVisibleSize()`）。
- `Panel` 宽度固定 600，靠 `Widget` 水平/垂直居中；窄屏（宽度 < 600）会顶到屏幕边缘，需要改 `CONTENT_SIDE` 或给 `Panel` 加最大宽度约束（当前未做）。
- `CONTENT_MAX_H = 640` 是按 1280 高留出的上下安全区；换成更矮的屏幕要同步调小。
- 刘海屏/安全区未做处理（`Widget` 只对齐 Canvas），需要时给 `PopupRoot` 或 `ContentRoot` 加安全区偏移。

### 6.5 重复打开与层级

- `Popup` 层**不互斥**：帮助、剧情类弹框不加 `key` 会叠出多层，务必给 `key`。
- `Dialog` / `System` 层互斥：同层已有活动弹框时新的会排队，`await open()` 可能等到前一个关闭才返回。
- 同 `key` 重复 `open` 返回**已有实例**，新参数被忽略；想换内容先 `close()` 再 `open`。
- 关闭动画期间 `node.active` 仍为 `true`，此时同层新请求仍会排队，不会“动画没完就叠上去”。

### 6.6 内存释放

```ts
await PopupManager.instance.closeAll();    // 先关，确保栈清空
PopupManager.instance.unloadSkin('festival'); // 再释放不再使用的皮肤
```

- `unloadSkin` 会逐项 `decRef` 并清缓存，之后同名皮肤可重新加载。
- 调用前必须关掉所有用这套皮肤的弹框，否则正在显示的弹框会引用已释放资源。
- 只 `unloadSkin` 不关弹框 = 花屏/白图，不是崩溃，排查时容易误判。

### 6.7 崩溃与现象排查

| 现象 / 报错 | 原因 | 处理 |
| --- | --- | --- |
| `addComponent: Failed to get class 'UITransform'` | `addComponent('UITransform')` 走字符串查类，引擎注册名是 `cc.UITransform` | 必须传类引用 `addComponent(UITransform)`（现版代码已如此，二次开发别写字符串） |
| `Cannot read properties of null (reading 'getComponent')` at `scroll-bar.ts` | 手工拼的 ScrollBar 是游离组件（`node` 为 null），却被 ScrollView 引用 | 用编辑器整块创建 ScrollView，或删掉滚动条、槽位留空 |
| `Cannot read properties of null (reading 'inertia')` | `PopupDialog.scrollView` 没绑 | 见 §3 步骤 10 第 6 项 |
| 点按钮完全没反应 | 没调 `PopupManager.init`，或 `popupPrefab` 没赋值 | 看控制台 `[TestScript] popupPrefab 未赋值`；确认 `start()` 里 `init` 了 |
| `instantiate` 报 CCClass 相关错误 | `dialogPrefab` 为 null（init 未完成/失败） | `await init` 后再 `open`，且 `init` 的 Promise 要缓存复用 |
| 弹框一点看不见 | `PopupRoot` 不在 `Canvas` 下（2D 渲染依赖 Canvas 的 RenderRoot2D）；或节点 layer 不在相机 visibility | 确认场景有名为 `Canvas` 的节点；layer 统一 `Layers.Enum.UI_2D` |
| 弹框出现前闪一下原始面板 | 壳 `open()` 里有 `await` 加载皮肤，节点已可见 | 现版已在 `PopupManager.open` 里先 `active = false` 再挂载；自定义流程别改这个顺序 |
| 面板高度一直是 520 | 内容自然高度量到 0：内容隐藏态下量、或内容根节点挂了四边 0 的 Widget | 量高度必须在 `node.active = true` 之后；内容根节点**不要**挂四边 0 Widget |
| 面板变高但内容区没跟着变 / 底板错位 | `ContentRoot` 的 Widget `top/bottom` 与代码常量不一致，下一帧 Widget 把高度拉回 | 保持 `top=88`、`bottom=96`（无按钮栏时运行时会改成 28） |
| 长文本溢出底板 | ① 内容挂在 `PlainRoot`（无裁剪）；② `view` 的 Mask 裁剪矩形没按最终尺寸重建 | 文本类用 `scroll: true`；现版 `mountContent` 下一帧会 `refreshClip()` |
| 打开瞬间高度跳一下 | 量高度时节点未激活 / 内容 Layout 没排 | 现版已先点亮再量；自定义内容要在 `getPreferredHeight` 里先 `updateLayout()` |
| 反复开关内存一直涨 | `close()` 只置 `active=false`，每次 `open` 新实例 | `await dlg.close(); dlg.node.destroy();` 或上对象池 |
| 连点弹出多个弹框 | `Popup` 层不互斥且没加 `key` | `open({ key: 'xxx' })` |
| 标题压在正文上 / X 在面板中间 | `TitleBar` 不是 600×88 且没贴顶，`TitleLabel` 误用居中锚点 | 按 §3 步骤 6 重建；`TitleBar` 名字必须精确 |
| 两个按钮完全重叠 | `ButtonBar` 没挂 `Layout` | `Layout(HORIZONTAL, CONTAINER, SpacingX=20)` |

---

## 7. 待确认项

以下内容在源码/工程里能直接看到“现状”，但“期望行为”需要项目负责人确认；**本文档不对其做假设**。

**TODO-1 `ScrollOptions.direction` 未生效**
`PopupTypes.ts` 声明了 `direction`（`'vertical' | 'horizontal' | 'both'`），但 `PopupDialog.mountContent` 只使用了 `viewHeight` / `inertia` / `bounce`，从未读写 `scrollView.horizontal/vertical`。当前所有弹框都是纵向滚动（Prefab 里 `horizontal=false`、`vertical=true`）。
待确认：补实现（横向/双向需要同步处理 `content` 锚点与裁剪区），还是从接口与文档中移除该字段。

**TODO-2 皮肤音效资源缺失**
`default` / `christmas` / `tribe` 的 `skin_config.json` 都声明了 `audio.open = "popup_open"`、`audio.close = "popup_close"`、`audio.click = "btn_click"`，但 `assets/resources/popup_skins/*` 下没有任何音频文件（全工程无 `.mp3/.wav/.ogg`）。`loadAudio` 失败被 `.catch(() => null)` 吞掉，表现为**开关与点击全程静音**。
待确认：补三份音效，还是把 `audio` 字段清空。

**TODO-3 `festival` 皮肤不完整**
目录下只有 `skin_config.json`，`panel.png`、`content_bg.png`、按钮图、图标、字体（配置里 `title.font = "font"`）全部缺失。`open({ skin: 'festival' })` 会在 `PopupSkin.loadFrame` 阶段 reject，弹框打不开。
待确认：补齐资源，或删除该目录避免误用。

**TODO-4 `TypewriterContent` 之外的内容 Prefab 覆盖度**
`TextContent.ts` 存在但工程内没有 `TextContent.prefab`；`ConfirmContent` / `RewardContent` / `TypewriterContent` 有配套 Prefab。
待确认：是否需要补 `TextContent.prefab`，还是明确“纯文本一律用 `contentText`”。

**TODO-5 关闭后不销毁、无对象池**
`PopupDialog.close()` 只 `node.active = false` 并清空内容子节点，实例留在层级容器里；每次 `open` 都是新实例。
待确认：是否改为关闭后 `destroy()`，或接对象池（改之前注意 Manager 的 `stack` / `keyMap` 依赖 `onClosed` 回调出栈）。

**TODO-6 `closeTop()` / `closeAll()` 与 `canClose()` 的栈一致性**
两者都是**先从 `stack` pop，再调 `close()`**；若内容脚本 `canClose()` 返回 `false`（如打字机播放中），关闭被取消，但栈里已经没有这个弹框了。后续 `closeTop()` 会关错对象，`hasActiveOn()` 仍为 true 会让该层队列卡住，直到用户从 X/遮罩真正关掉它。
待确认：是否改为“close 成功回调后再出栈”（`PopupDialog.close()` 已返回 Promise，可 `then` 出栈）。

**TODO-7 皮肤加载失败时的回滚**
`PopupManager.open` 在 `await dlg.open(...)` 之前就 `stack.push(dlg)` 并写入 `keyMap`；若 `open()` 因皮肤缺失而 reject（见 TODO-3），实例已挂在层级容器里且 `active = false`，栈与 `keyMap` 会残留一条无效记录（`hasActiveOn` 为 false，队列不会卡死，但数据不干净）。
待确认：是否加 `try/catch` 回滚栈、`keyMap` 并销毁节点。

**TODO-8 无 Canvas 时的退化路径**
`PopupManager.ensureRoot` 用 `scene.getChildByName('Canvas')` 找宿主，找不到就退回场景根节点。3.x 的 2D 渲染依赖 Canvas 的 `RenderRoot2D`，退回场景根会导致**弹框不显示也不报错**。
待确认：是否改为 `getComponentInChildren(Canvas)` 或在缺失时直接 `warn` 并中止。

**TODO-9 版式常量不可配置**
`TITLE_H` / `CONTENT_SIDE` / `CONTENT_MIN_H` / `CONTENT_MAX_H` / `BOTTOM_WITH_BAR` / `BOTTOM_NO_BAR` / `TEXT_PAD_Y` 都是 `private static readonly`，改版式必须改代码，且要同步 Prefab 里 `ContentRoot` 的 Widget 值。
待确认：是否需要暴露到 Inspector 或做成配置。

**TODO-10 多分辨率适配策略**
当前按 720×1280 设计，`Panel` 固定 600 宽，未做窄屏压缩、安全区偏移、横屏适配。
待确认：目标平台与需要覆盖的分辨率范围。

**TODO-11 `openStory` 的 `params` 覆盖顺序**
`merged.params = { text, ...(opts?.params ?? {}) }`，即 `opts.params.text` 会覆盖方法入参 `text`。
待确认：这是有意留的“临时改词”口子，还是应改为 `{ ...opts.params, text }` 保证正文以第二参数为准。

**TODO-12 音效播放组件的位置**
`PopupDialog` 的开关音效在运行时 `this.node.addComponent(AudioSource)`（Prefab 上没挂）；`PopupButton` 与 `TypewriterContent` 也各自在运行时补 `AudioSource`。
待确认：是否统一挂一个 `AudioSource` 或在 Prefab 上预挂，避免运行时 `addComponent`。

### 待补充信息清单

| 编号 | 需要补充/确认的内容 | 影响范围 |
| --- | --- | --- |
| 1 | `ScrollOptions.direction` 是补实现还是删除 | 接口、文档、`PopupDialog.mountContent` |
| 2 | 三份皮肤音效（`popup_open` / `popup_close` / `btn_click`）是否提供 | 皮肤目录、`skin_config.audio` |
| 3 | `festival` 皮肤资源是否补齐 | 皮肤目录、`open({ skin: 'festival' })` |
| 4 | 是否需要 `TextContent.prefab` | 内容 Prefab 目录 |
| 5 | 关闭后是否销毁 / 是否上对象池 | `PopupDialog.close`、内存策略 |
| 6 | `closeTop` / `closeAll` 是否改为关闭成功后出栈 | `PopupManager`、模态队列 |
| 7 | 皮肤加载失败的回滚策略 | `PopupManager.open`、错误处理 |
| 8 | 无 `Canvas` 时是中止还是退化 | `PopupManager.ensureRoot` |
| 9 | 版式常量是否需要可配置 | `PopupDialog`、Prefab Widget |
| 10 | 目标分辨率与适配策略（窄屏、刘海、横屏） | `Panel` 宽度、`CONTENT_MAX_H`、安全区 |
| 11 | `openStory` 的 `params.text` 覆盖语义 | `PopupManager.openStory` |
| 12 | `AudioSource` 是否预挂到 Prefab | 壳、按钮、打字机 |

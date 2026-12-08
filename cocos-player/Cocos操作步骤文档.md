# Cocos 角色序列帧动画与移动控制搭建文档

> 适用环境：Cocos Creator `3.8.8` + TypeScript  
> 示例角色：`player3` 弓箭手（另有 `player1` 剑士、`player2` 刺客，由角色表切换）  
> 目标效果：使用一张横向序列帧图拆出的独立 PNG，制作 idle / walk / attack 动画，并通过键盘控制角色移动、朝向和攻击状态；攻击到指定时间点放箭；顶部 tab 换人。  
> 本文按仓库实际代码校准：`E:\GithubRepo\cocos-learning\cocos-player`

---

## 1. 最终目录结构

当前项目按下面的结构组织资源和脚本：

```text
assets/
├── scenes/
│   └── Main.scene
├── prefabs/
│   ├── Player.prefab                 角色预制体（三个角色共用，靠角色表换剪辑）
│   └── Arrow.prefab                  箭矢预制体（根节点挂 ArrowProjectile）
├── animations/
│   ├── player3/
│   │   ├── archer_idle.anim
│   │   ├── archer_walk.anim
│   │   └── archer_attack.anim
│   ├── player1/
│   │   ├── player1_idle.anim
│   │   ├── player1_walk.anim
│   │   └── player1_attack.anim
│   └── player2/
│       ├── player2_idle.anim
│       ├── player2_walk.anim
│       └── player2_attack.anim
├── resources/
│   ├── backgrounds/
│   │   ├── bg_tribe_day.png          720 × 1280
│   │   └── bg_tribe_dusk.png         720 × 1280
│   └── player/
│       ├── player3/
│       │   ├── archer_idle_side.png          1024 × 128 原始横条（备份，不要直接进轨道）
│       │   ├── archer_idle_side_frames/      archer_idle_side_0 ~ 7.png（每张 128 × 128）
│       │   ├── archer_walk_side.png
│       │   ├── archer_walk_side_frames/      archer_walk_side_0 ~ 7.png
│       │   ├── archer_attack_side.png
│       │   ├── archer_attack_side_frames/    archer_attack_side_0 ~ 7.png
│       │   └── archer_arrow_36x12.png        箭矢贴图 36 × 12
│       ├── player1/
│       │   └── 01.png ~ 14.png               单帧 PNG，250 × 200（10~14 为 300 × 200）
│       └── player2/
│           └── 01.png ~ 14.png               单帧 PNG，250 × 200（10~14 为 300 × 200）
└── scripts/
    ├── character-kit/
    │   ├── CharacterTypes.ts                 状态名、移动模式、输入接口、上下文接口
    │   ├── CharacterProfile.ts               单个角色的数据描述
    │   ├── CharacterRoster.ts                角色表（唯一需要按项目改的文件）
    │   ├── CharacterConfig.ts                角色配置组件
    │   ├── KeyboardCharacterInput.ts         键盘输入
    │   ├── CharacterMotor.ts                 移动、朝向翻转、屏幕边界
    │   ├── CharacterAnimationController.ts   动画播放与结束事件
    │   ├── CharacterAbility.ts               能力基类（攻击三钩子）
    │   ├── CharacterState.ts                 状态基类
    │   ├── CharacterStateMachine.ts          状态机
    │   ├── CharacterController.ts            总控制器
    │   ├── index.ts                          统一导出
    │   ├── README.md                         复用与常见坑说明
    │   ├── states/
    │   │   ├── IdleState.ts
    │   │   ├── WalkState.ts
    │   │   └── AttackState.ts
    │   └── abilities/
    │       ├── ArrowLauncher.ts              弓箭能力（搭箭 + 放箭）
    │       └── ArrowProjectile.ts            飞行箭矢
    └── ui/
        ├── CharacterTabs.ts                  顶部 tab 换人
        └── CombatTuner.ts                    调参面板（调试用，可整份删除）
```

> 原始横排序列图（`archer_*_side.png`）保留作为备份，但不要直接拖进动画轨道。Cocos 默认会把整张横条当成一个 SpriteFrame，播放时会一次显示全部角色。
>
> `assets/scripts/TestTabs.ts` 是空脚手架（无任何逻辑），不影响运行，确认不用可以删掉。

---

## 2. 从零创建或打开项目

### 2.1 新建项目

如果是全新项目：

1. 打开 Cocos Dashboard。
2. 选择 **新建项目**。
3. 选择适合 2D 游戏的模板，例如 **Empty / 2D**。
4. 语言选择 **TypeScript**。
5. 项目名建议使用英文，例如 `cocos-player`。
6. 创建后等待 Cocos 完成资源导入。

当前已有项目可以直接打开：

```text
E:\GithubRepo\cocos-learning\cocos-player
```

### 2.2 创建主场景

1. 在 `assets/scenes/` 下创建场景，例如 `Main.scene`。
2. 双击打开场景。
3. 确认场景中存在 `Canvas` 和 `Camera`。
4. 保存场景。

当前项目的实际设置（用于对照，不必重复设置）：

- 设计分辨率：`720 × 1280`（**项目设置 → 项目数据 → 设计分辨率**），`Canvas` 勾选 `Align Canvas With Screen`；
- `Camera`：正交投影（`Projection = Ortho`），`Ortho Height = 640`；
- 场景层级：`Canvas` 下有 `bg`（背景 Sprite）、`tabs`（三个 tab 按钮）、`Tuner`（调参面板）、`Player`（`assets/prefabs/Player.prefab` 的实例）。

---

## 3. 准备并拆分序列帧

### 3.1 确认图片规格

当前 `player3` 的三张动作图均为：

- 尺寸：`1024 × 128`
- 帧数：8 帧
- 单帧网格：`128 × 128`
- 排列方式：从左到右横向排列

角色实际可见区域大约为 `44 × 52/53`，但拆分时必须保留完整的 `128 × 128` 透明画布。这样所有帧的脚底基线和角色中心才一致，播放时不会抖动。

> `player1`、`player2` 用的是 14 张独立单帧 PNG（`01.png ~ 14.png`，250 × 200 / 300 × 200），不是横条，**不需要**走下面的拆帧脚本。

### 3.2 使用 PowerShell 拆分

如果后续还有相同规格的角色图，可以使用下面的脚本批量拆分。脚本会把每张图按 `128 × 128` 切成 8 张 PNG，并保留透明通道。

```powershell
Add-Type -AssemblyName System.Drawing

$base = 'E:\GithubRepo\cocos-learning\cocos-player\assets\resources\player\player3'

$jobs = @(
    @{ Source = 'archer_idle_side.png';   OutDir = 'archer_idle_side_frames';   Prefix = 'archer_idle_side' },
    @{ Source = 'archer_walk_side.png';   OutDir = 'archer_walk_side_frames';   Prefix = 'archer_walk_side' },
    @{ Source = 'archer_attack_side.png'; OutDir = 'archer_attack_side_frames'; Prefix = 'archer_attack_side' }
)

foreach ($job in $jobs) {
    $src = Join-Path $base $job.Source
    $outDir = Join-Path $base $job.OutDir

    New-Item -ItemType Directory -Force -Path $outDir | Out-Null

    $source = [System.Drawing.Image]::FromFile($src)

    try {
        for ($i = 0; $i -lt 8; $i++) {
            $rect = New-Object System.Drawing.Rectangle(($i * 128), 0, 128, 128)
            $frame = $source.Clone($rect, $source.PixelFormat)
            $path = Join-Path $outDir ("{0}_{1}.png" -f $job.Prefix, $i)
            $frame.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
            $frame.Dispose()
        }
    }
    finally {
        $source.Dispose()
    }
}
```

拆分后的文件命名为：

```text
archer_idle_side_0.png
archer_idle_side_1.png
...
archer_idle_side_7.png
```

---

## 4. 导入图片并配置 SpriteFrame

1. 回到 Cocos Creator，等待资源自动导入。
2. 选中某一组帧图，例如 `archer_idle_side_0.png` 到 `_7.png`。
3. 在属性检查器中设置：
   - **Type**：`sprite-frame`
   - **Trim Type**：`None`（帧图本身就是完整 `128 × 128` 画布，不需要裁剪）
4. 过滤方式：
   - 像素风想要锐利边缘，把 **Min Filter / Mag Filter** 改成 `Point`；
   - 当前项目三组帧图导入的是默认 `linear`（`minfilter/magfilter = linear`），画面偏柔和，是否刻意保留**待确认**；要改就在帧图上统一改一次。
5. 确认每张图都有透明通道，且没有明显黑边。
6. 对 walk、attack 帧重复相同配置。

> Sprite 组件的 **Size Mode** 当前是 `TRIMMED`，`Visual` 的 `UITransform` 固定为 `128 × 128`。因为帧图没被裁剪、画布尺寸一致，所以显示尺寸和 `Raw` 等价，不会出现逐帧跳动。用别的素材时如果帧图被裁过，请改成 `Raw` 或 `Custom`。

---

## 5. 搭建角色节点层级

制作动画前，需要先在场景中创建角色节点和 `Animation` 组件。推荐使用“根节点负责逻辑，子节点负责显示”的结构：

```text
Canvas
├── bg
├── tabs
│   ├── play1 （Button + Label）
│   ├── play2
│   └── play3
├── Tuner （调参面板，可选）
└── Player （assets/prefabs/Player.prefab 的实例）
    └── Visual
```

`Player` 内部：

```text
Player                          逻辑根节点
├── CharacterController         总控制器
├── CharacterConfig             角色配置
├── CharacterMotor              移动 / 朝向 / 边界
├── KeyboardCharacterInput      键盘输入
├── ArrowLauncher               弓箭能力（可选）
└── Visual                      显示子节点
    ├── Sprite                  显示当前序列帧
    ├── Animation               播放 idle / walk / attack
    └── CharacterAnimationController
```

### 5.1 创建 Player 根节点

1. 在场景中创建一个空节点，命名为 `Player`。
2. 将它放在场景合适的初始位置（当前项目是 `x = -98.917, y = -130.007`，父节点为 `Canvas`）。
3. 后续移动、物理、碰撞和角色控制器都挂在这个根节点上。

### 5.2 创建 Visual 子节点

1. 在 `Player` 下创建子节点，命名为 `Visual`。
2. 给 `Visual` 添加 **Sprite** 组件。
3. 给 `Visual` 添加 **Animation** 组件。
4. 给 `Visual` 添加脚本组件 `CharacterAnimationController`。
5. 将 `archer_idle_side_0` 拖入 Sprite 的 SpriteFrame。
6. `Visual` 的 `UITransform` 设为 `128 × 128`、锚点 `(0.5, 0.5)`；位置保持 `(0, 0)`，让角色中心与 `Player` 原点重合。

因为所有帧都保留了相同的 `128 × 128` 画布，只需要整体对齐一次，不需要逐帧调整。

> 概念区分：
> - `Visual` 是一个**节点**，可以理解为角色显示部分的容器；
> - `Sprite` 是渲染图片的**组件**；
> - `Animation` 是播放动画的**组件**，不是节点；
> - `archer_idle.anim` 等 `.anim` 文件是 **AnimationClip 动画剪辑资源**，保存帧序列、时长和循环方式；
> - `Animation` 组件负责引用这些剪辑并执行播放。
>
> 因此 `Visual` 节点本身不需要再新建一个“动画节点”，添加 `Animation` 组件后，在动画编辑器中选择 `Visual` 即可制作动画。

### 5.3 保存预制体

本项目的最终预制体是 `assets/prefabs/Player.prefab`（不是 `player3.prefab`）。三个角色共用一个预制体，换人时由 `CharacterRoster` 决定用哪套剪辑、什么体型和速度。

推荐在第 7 节完成脚本挂载、动画剪辑引用和节点引用后，再保存一次预制体，避免预制体中遗留大量空引用。

---

## 6. 创建动画剪辑

### 6.1 创建动画资源

1. 在 `assets/animations/player3/` 下创建三个 Animation Clip：
   - `archer_idle.anim`
   - `archer_walk.anim`
   - `archer_attack.anim`
2. 当前项目的实际剪辑参数：

| 剪辑 | 采样（sample） | Wrap Mode | 时长 | 关键帧 |
| --- | --- | --- | --- | --- |
| `archer_idle` | 12 | `Loop` | 0.583 s | 0 ~ 0.583 s，8 帧 |
| `archer_walk` | 12 | `Loop` | 0.667 s | 0 ~ 0.667 s，8 帧 |
| `archer_attack` | 12 | `Normal` | 0.667 s | 0 ~ 0.583 s，8 帧 |

> `player1`、`player2` 的剪辑采样率不统一（有 8 / 10 / 12），idle、walk 是 `Loop`，attack 是 `Normal`。需要和弓箭手对齐手感时再单独调。

### 6.2 制作 idle 动画

1. 选中 `Visual` 节点。
2. 打开动画编辑器。
3. 选择 `archer_idle.anim`。
4. 将 Sample 设置为 `12`。
5. 添加属性轨道：`cc.Sprite.spriteFrame`。
6. 按 `0 → 7` 的顺序把 idle 帧拖入轨道。
7. 选中 `archer_idle.anim`，将 **Wrap Mode** 设置为 `Loop`。
8. 保存动画。

### 6.3 制作 walk 动画

1. 选中 `Visual` 节点，打开动画编辑器。
2. 选择 `archer_walk.anim`。
3. 添加 `cc.Sprite.spriteFrame` 轨道。
4. 按顺序放入 8 张 walk 帧。
5. Wrap Mode 设置为 `Loop`。
6. 保存。

### 6.4 制作 attack 动画

1. 选中 `Visual` 节点，打开动画编辑器。
2. 选择 `archer_attack.anim`。
3. 按顺序放入 8 张 attack 帧。
4. Wrap Mode 设置为 `Normal`（Cocos 3.x 的“只播一次”就是这个值，界面上没有 `Once` 选项）。
5. 保存。

> 攻击动画必须是只播一次的 `Normal`。如果设置成 `Loop`，`Animation` 的 `FINISHED` 事件不会按预期触发，攻击状态只能靠 `attackDuration` 兜底退出。

### 6.5 配置 Animation 组件

选中 `Visual` 节点，在 Animation 组件中：

1. 将剪辑加入 **Clips**。当前项目这里放了 9 个（三个角色各 3 个）：`archer_idle / archer_walk / archer_attack`、`player1_idle / player1_walk / player1_attack`、`player2_idle / player2_walk / player2_attack`。
2. 将 **Default Clip** 设置为 `archer_idle`。
3. `Play On Load` 保持关闭（当前项目是关闭的），播放由脚本在进入状态时触发。
4. 确认 Animation 组件处于启用状态。

> `CharacterController` 是按**剪辑名**（`clip.name`）去这个列表里找剪辑的，不是按路径。少放一个剪辑，对应角色切过去就会找不到。

---

## 7. 挂载角色脚本组件

当前脚本采用模块化结构，推荐组件挂载方式如下。

### 7.1 Player 根节点组件

下面列出的都是继承 `Component` 且带有 `@ccclass` 装饰器的自定义脚本组件。可以直接把对应的 `.ts` 脚本文件从资源管理器拖到 `Player` 节点上，也可以选中 `Player` 后点击 **添加组件**，搜索类名添加。

> 注意：`CharacterStateMachine.ts`、`CharacterState.ts`、`CharacterProfile.ts`、`CharacterRoster.ts`、`states/` 目录下的状态类、`abilities/ArrowProjectile.ts`（挂在箭矢预制体上）以及 `index.ts` 都不是角色节点组件，不能直接拖到 `Player` 上。它们由 `CharacterController` 和状态机内部创建、调用。

在 `Player` 上添加：

| 组件 | 作用 |
|---|---|
| `CharacterController` | 总控制器，收集能力、初始化状态机并驱动每帧更新 |
| `CharacterConfig` | 配置动画剪辑、速度、攻击节奏等参数 |
| `CharacterMotor` | 处理移动、朝向翻转、物理速度、屏幕边界 |
| `KeyboardCharacterInput` | 处理键盘输入和攻击缓冲 |
| `ArrowLauncher` | 弓箭能力（可选；纯近战角色身上留着也不会触发） |

### 7.2 Visual 子节点组件

`CharacterAnimationController` 同样是脚本组件，可以直接拖到 `Visual` 节点上；`Sprite` 和 `Animation` 是 Cocos 内置组件。

在 `Visual` 上添加：

| 组件 | 作用 |
|---|---|
| `Sprite` | 显示当前序列帧 |
| `Animation` | 播放 idle、walk、attack 动画 |
| `CharacterAnimationController` | 播放指定动画并监听动画结束事件 |

### 7.3 编辑器引用配置

选中 `Player`，在 `CharacterController` 里拖入（四项都要显式指定）：

- `config` → 同节点的 `CharacterConfig`
- `motor` → 同节点的 `CharacterMotor`
- `animator` → `Visual` 节点上的 `CharacterAnimationController`
- `input` → 同节点的 `KeyboardCharacterInput`
- `characterKey`：留空表示使用角色表第 0 项（当前是 `archer`）

> `config / motor / input` 在 `onLoad` 时会用 `getComponent` 兜底，但 `animator` 在另一个节点上，**无法自动找到，必须手动拖**。不拖会在控制台报 `[CharacterController] 缺少必要组件：CharacterAnimationController`，整个控制器会被禁用。

`CharacterConfig` 的字段：

| 字段 | 当前值 | 说明 |
| --- | --- | --- |
| `idleClip` / `walkClip` / `attackClip` | `archer_idle` / `archer_walk` / `archer_attack` | 对应 `assets/animations/player3/*.anim` |
| `speed` | `240` | 移动速度（节点坐标/秒）。**启动时会被 `CharacterRoster` 覆盖** |
| `attackDuration` | `0.67` | 攻击兜底时长（秒）。**启动时会被角色表覆盖** |
| `attackReleaseTime` | `0.42`（代码默认值，预制体里没序列化） | 攻击“生效瞬间”，放箭就发生在这一刻。**启动时会被角色表覆盖** |
| `attackSpeedScale` | `1` | 攻速倍率，范围 0.2 ~ 5，运行时可改 |
| `attackInputBuffer` | `0.15` | 攻击输入缓冲，会写进 `KeyboardCharacterInput.attackBufferDuration` |
| `lockMovementDuringAttack` | 勾选 | 攻击期间禁止移动 |
| `attackMoveSpeedScale` | `0` | 允许攻击中移动时的速度比例（0 = 不动） |
| `movementMode` | `Transform` | ⚠️ 当前代码**没有读取**这个字段，实际以 `CharacterMotor.movementMode` 为准 |

`CharacterMotor` 的字段：

- `visual` → `Visual` 节点（朝向翻转只改这里的 `scale.x`）
- `body` → 空（只有物理模式才需要 `RigidBody2D`）
- `movementMode` → `Transform`
- `limitToScreen` → 勾选（`true`）：把角色限制在 `Canvas` 可视区内，走不出屏幕
- `screenPadding` → `0`：边缘额外留白（像素），想让人物离边框远一点就调大

`CharacterAnimationController` 的字段：

- `animation` → `Visual` 上的 `Animation` 组件

`KeyboardCharacterInput` 的字段：

- `attackBufferDuration` → `0.15`（运行时会被 `CharacterConfig.attackInputBuffer` 覆盖）

`ArrowLauncher` 的字段（弓箭手用）：

- `arrowPrefab` → `assets/prefabs/Arrow.prefab`
- `nockedArrow` → 空（当前美术帧里已经画了箭，不需要额外待发箭节点）
- `spawnOffsetX` / `spawnOffsetY` → `26` / `12`
- `speed` / `lifetime` → `900` / `1.5`
- `arrowsPerShot` / `spreadAngle` → `1` / `20`
- `projectileParent` → 拖 `Canvas`（场景里已这样覆盖）。留空会用角色的父节点；千万不要指向角色自己，否则箭会跟着角色移动和翻转

> 预制体里可能还残留旧版本字段（`arrowReleaseTime`、`hasRangedAttack`）。引擎会直接忽略它们，重新保存一次预制体即会清掉，不影响运行。

### 7.4 保存最终预制体前检查

完成脚本和引用配置后，建议逐项确认：

- [ ] `Visual` 上的 Sprite 已设置初始 SpriteFrame（`archer_idle_side_0`）；
- [ ] Animation 组件已加入需要的剪辑（弓箭手至少 3 个，本项目共 9 个）；
- [ ] Default Clip 为 `archer_idle`；
- [ ] `CharacterConfig` 的三个动画剪辑均已赋值；
- [ ] `CharacterMotor.visual` 指向 `Visual`；
- [ ] `CharacterAnimationController.animation` 指向 `Visual` 的 Animation 组件；
- [ ] `CharacterController.animator` 指向 `Visual` 上的 `CharacterAnimationController`（跨节点，必须手拖）；
- [ ] `Player` 上的 `CharacterController`、`CharacterConfig`、`CharacterMotor`、`KeyboardCharacterInput` 均已挂载；
- [ ] `Visual` 上的 `CharacterAnimationController` 已挂载；
- [ ] 弓箭手需要 `ArrowLauncher` 且 `arrowPrefab` 有值；
- [ ] 控制台没有脚本编译错误或红色报错；
- [ ] 预览中可以正常移动、播放动画和攻击。

确认无误后保存 `assets/prefabs/Player.prefab`。

---

## 8. 脚本模块说明

脚本位于：

```text
assets/scripts/character-kit/
assets/scripts/ui/
```

| 文件 | 用途 |
|---|---|
| `CharacterTypes.ts` | 定义角色状态 `CharacterStateName`、移动模式 `MovementMode`、输入接口 `ICharacterInput`、上下文接口 `ICharacterContext` |
| `CharacterProfile.ts` | 单个角色的数据描述（剪辑标识、速度、攻击节奏、能力列表、体型） |
| `CharacterRoster.ts` | 角色数据表 `CHARACTER_ROSTER`，顺序即 tab 顺序；换项目基本只改这里 |
| `CharacterConfig.ts` | 保存每个角色的动画、速度、攻击节奏等可配置数据 |
| `KeyboardCharacterInput.ts` | 读取键盘输入，把按键转换成二维移动方向和攻击信号 |
| `CharacterMotor.ts` | 处理角色 X/Y 位移、斜向速度归一化、左右朝向翻转和屏幕边界，支持坐标移动和物理移动 |
| `CharacterAnimationController.ts` | 播放动画、避免重复播放，并监听动画结束事件 |
| `CharacterAbility.ts` | 能力基类，提供 `abilityKey` 和攻击三钩子 |
| `CharacterState.ts` | 所有状态的基类，定义 `enter` / `update` / `exit` |
| `states/IdleState.ts` | 待机状态：播放 idle，等待移动或攻击输入 |
| `states/WalkState.ts` | 行走状态：持续移动，松开方向键回到 idle |
| `states/AttackState.ts` | 攻击状态：播放 attack，按 `attackReleaseTime` 广播能力钩子，结束后回到 idle 或 walk |
| `CharacterStateMachine.ts` | 管理状态切换、状态退出和进入（`factories` 表） |
| `CharacterController.ts` | 总控制器，绑定组件、收集能力、应用角色表、驱动状态机 |
| `abilities/ArrowLauncher.ts` | 弓箭能力：搭箭（`onAttackBegin`）、放箭（`onAttackRelease`）、收箭（`onAttackEnd`） |
| `abilities/ArrowProjectile.ts` | 飞行箭矢，超时自销毁；挂在 `Arrow.prefab` 根节点上 |
| `index.ts` | 统一导出入口，方便其他脚本导入 |
| `ui/CharacterTabs.ts` | 顶部 tab 换人，按钮下标与 `CHARACTER_ROSTER` 一一对应 |
| `ui/CombatTuner.ts` | 调参面板（箭数 / 散射角 / 攻速 / 移速），只做引用不建节点，可整份删除 |

### 8.1 数据流转

```text
键盘输入
   ↓
KeyboardCharacterInput 生成 moveX、moveY 和攻击缓冲
   ↓
CharacterStateMachine 把每帧更新转发给当前状态
   ↓
IdleState / WalkState / AttackState 决定下一步行为
   ↓
CharacterMotor 执行移动、朝向翻转、边界夹取
CharacterAnimationController 播放对应动画
AttackState 在 attackReleaseTime 通知各能力（放箭等）
```

### 8.2 当前状态流转

```text
Idle ──移动输入──> Walk
  ↑                  │
  │松开方向键        │攻击输入
  └──────────────────┘
          │
          └──> Attack ──动画结束 / attackDuration 兜底──> Idle / Walk
```

---

## 9. 运行测试

1. 保存场景和所有资源。
2. 点击 Cocos Creator 上方的 **预览**。
3. 在浏览器中测试：
   - `A` / `D` 或左右方向键：水平移动；
   - `W` / `S` 或上下方向键：垂直移动；
   - 同时按两个方向键：斜向移动，速度不会比单方向更快；
   - 松开全部移动键：回到 idle；
   - `Space` 或 `J`：播放攻击；
   - 攻击期间默认不能移动；
   - 攻击结束后，如果仍按住移动键，则继续 walk，否则回到 idle；
   - 弓箭手攻击到 0.42 秒时射出箭矢（箭在 `Canvas` 下飞行，1.5 秒后销毁）；
   - 走到画面边缘会被挡住（`CharacterMotor.limitToScreen` 生效）；
   - 点击顶部 `play1 / play2 / play3` 切换到剑士 / 刺客 / 弓箭手。

> 当前素材是侧视序列帧，因此上下移动时仍使用同一套 walk 动画；纯上下移动会保持最后一次的左右朝向。如果后续需要“朝上走、朝下走”的专属动画，需要新增方向状态、对应剪辑和动画选择逻辑。

### 验收清单

- [ ] 8 张 idle 帧按顺序播放，没有跳帧或倒序。
- [ ] walk 动画循环正常，移动时角色脚底没有明显抖动。
- [ ] attack 只播放一次，结束后能自动恢复 idle 或 walk。
- [ ] 向左移动时角色朝左，向右移动时角色朝右。
- [ ] 上下移动正常，斜向移动速度没有明显变快。
- [ ] 同时按相反方向键时角色停止。
- [ ] 攻击时按移动键不会穿过攻击状态。
- [ ] 攻击结束后状态不会卡在 attack。
- [ ] 不同帧率设备上移动速度基本一致。
- [ ] 切到剑士、刺客后不再放箭（`abilities` 为空）。
- [ ] tab 高亮文字跟随切换，且在任何背景下都看得清。

---

## 10. 后续复用给另外两个角色

后续新增角色时，不需要复制和修改状态机逻辑，也不需要再复制预制体。

### 10.1 新增一个角色（走角色表，不再复制预制体）

1. 把新角色的 idle / walk / attack 剪辑放进 `assets/animations/`。
2. 把这三个剪辑加进 `Visual` 节点 Animation 组件的 **Clips** 列表（控制器按剪辑名查找）。
3. 在 `CharacterRoster.ts` 里加一项：

```ts
{
    key: 'shaman',
    displayName: '巫医',
    idleClipPath: 'shaman_idle',
    walkClipPath: 'shaman_walk',
    attackClipPath: 'shaman_attack',
    speed: 220,
    attackDuration: 0.9,
    attackReleaseTime: 0.4,
    abilities: [],
    visualScale: 0.5,
},
```

4. 切人后 `CharacterController` 会自动把这套剪辑、速度、攻击节奏、体型和能力开关应用上去。
5. 顶部 tab 上加一个按钮，并把 `CharacterTabs.buttons` 按角色表顺序补齐。

> 如果是纯近战角色，`abilities` 填 `[]` 即可；身上留着 `ArrowLauncher` 也不会射箭（切换时该组件被 `enabled = false`）。

### 10.2 接入触屏输入

如果后续要做虚拟摇杆：

1. 新建 `TouchCharacterInput.ts`。
2. 实现 `ICharacterInput` 的 `moveX` / `moveY` / `consumeAttack()`，并保证每帧刷新方向。
3. 把它挂到 `Player` 上，再让 `CharacterController.input` 指向它。

> 注意：`CharacterController.input` 当前声明类型是 `KeyboardCharacterInput`，`autoBindComponents()` 也只找 `KeyboardCharacterInput`。所以替换输入有两种做法：让 `TouchCharacterInput` 继承 `KeyboardCharacterInput`（最省事），或把 `CharacterController.input` 的类型改成 `ICharacterInput` 并手动在编辑器里赋值。状态机、移动器、动画控制器确实不用改。

### 10.3 新增受伤、死亡或跳跃状态

1. 在 `CharacterStateName` 中增加新状态。
2. 新建对应的 `XxxState.ts`，继承 `CharacterState`。
3. 在 `CharacterStateMachine` 的 `factories` 表中注册。
4. 在需要触发该状态的位置调用（状态内部通过上下文切）：

```ts
context.changeState(CharacterStateName.Hurt);
```

> 组件外部（UI、其他脚本）调用时用 `controller.changeState(CharacterStateName.Hurt)`，这是 `CharacterController` 的公开方法。

---

## 11. 常见问题

| 问题 | 原因 | 处理方式 |
|---|---|---|
| 画面一次显示 8 个角色 | 把原始横排整图拖进了动画轨道 | 使用拆分后的独立帧，或运行时按 `128×128` 矩形切分 |
| 播放时角色上下抖动 | 每帧裁剪区域、锚点或脚底基线不一致 | 保留完整 `128×128` 画布，统一锚点和 `UITransform` 尺寸 |
| 动画不播放 | 剪辑未加入 Animation 组件的 Clips，或 `CharacterConfig` 对应字段为空 | 检查 Clips、Default Clip 和三个剪辑引用 |
| 切人报 `Bundle resources doesn't contain player/player1/player1_attack` | 剪辑在 `assets/animations` 下，`resources` 包只包含 `assets/resources` | 把剪辑加进 `Visual` 的 Animation「剪辑列表」。控制器先按 `clip.name` 在列表里找，找不到才按路径 `resources.load`；报错日志会打印当前列表已有的剪辑名 |
| 换人后动作不换 | 剪辑列表里缺该角色的剪辑，或 `clip.name` 和角色表里写的不一致 | 对照 `CharacterRoster` 的 `*ClipPath` 与剪辑名 |
| 点 tab 没反应，控制台提示 `[CharacterTabs] 未指定 CharacterController` | `tabs` 节点上的 `CharacterTabs.controller` 为空 | 在编辑器里把场景中的 `Player`（`CharacterController`）拖到该字段。当前磁盘上的 `Main.scene` 里这个字段是空的，需要补上 |
| 攻击结束后卡在 attack | attack 剪辑被设成 Loop，或结束事件未触发 | attack 的 Wrap Mode 设为 `Normal`；同时确认 `attackDuration` 兜底时间大于剪辑时长 |
| 移动时动画反复从头播放 | 每帧重复调用 `play()` | 动画控制器已做同状态去重；不要在外部每帧强制播放 |
| 角色朝向错误 | 翻转了 Player 根节点，或 pivot 不一致 | 只翻转 `Visual` 子节点（`CharacterMotor.visual`），并统一 SpriteFrame 锚点 |
| 移动速度改不动 | 启动时 `CharacterRoster` 覆盖了 `speed` / `attackDuration` / `attackReleaseTime` | 改角色表里的值；只想临时试手感就用调参面板的移速（填 0 表示跟随角色表） |
| 攻速调了没反应 | 攻速倍率在进入攻击时锁定，改完从下一发开始生效 | 改 `attackSpeedScale` 后等这次攻击打完；范围 0.2 ~ 5，越界会被夹回 |
| 弓箭手不射箭 | `ArrowLauncher.abilityKey` 与角色表 `abilities` 不一致，或 `arrowPrefab` 为空 | 角色表写 `abilities: ['arrow']`；给 `ArrowLauncher.arrowPrefab` 拖 `Arrow.prefab` |
| 箭矢跟着角色飘 / 不飞 | `projectileParent` 指到了角色自己，或箭预制体根节点缺 `ArrowProjectile` | `projectileParent` 拖 `Canvas`（或留空用角色父节点）；确认 `Arrow.prefab` 根节点挂了 `ArrowProjectile` |
| 角色走出画面 | `CharacterMotor.limitToScreen` 被关掉，或父节点没有 `UITransform` 导致退回屏幕可视尺寸 | 勾上 `limitToScreen`；需要留白就调 `screenPadding` |
| 物理模式下角色不移动 | 未添加 `RigidBody2D`，或 `CharacterMotor.movementMode` 不是 `Physics` | 给 Player 添加 2D 刚体，并把 `CharacterMotor.movementMode` 设为 `Physics`（注意 `CharacterConfig.movementMode` 不生效） |
| 透明边缘有黑边 | 线性过滤与半透明边缘插值导致 | 帧图改用 `Point` 过滤（当前是 `linear`），或开启 Alpha 修复/边缘扩边 |
| 动态加载资源失败 | 路径包含 `assets/resources` 或 `.png` 后缀 | `resources.load` 使用不带后缀的 resources 内相对路径 |

---

## 12. 推荐的后续扩展

- 放箭时机目前由 `attackReleaseTime` 驱动（不是动画事件）：想精确到某一帧，可以把该值对齐剪辑的关键帧时间，或改用 `Animation` 的动画事件回调。
- 增加 `CombatComponent`，统一处理伤害判定、攻击冷却和命中检测。
- 增加跳跃、重力、碰撞和平台移动（配合 `MovementMode.Physics` 与 `RigidBody2D`）。
- 增加受伤、死亡、击退、技能等状态。
- 当角色数量和数值配置变多时，把 `CharacterRoster` 从 TS 常量迁移为 JSON 配置或独立的配置资产（Cocos Creator 没有 ScriptableObject，需用 JSON / 自定义资源类型替代）。
- 接入触屏虚拟摇杆、手柄输入或 UI 按钮。
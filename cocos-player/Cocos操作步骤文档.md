# Cocos 角色序列帧动画与移动控制搭建文档

> 适用环境：Cocos Creator `3.8.8` + TypeScript  
> 示例角色：`player3` 弓箭手  
> 目标效果：使用一张横向序列帧图拆出的独立 PNG，制作 idle / walk / attack 动画，并通过键盘控制角色移动、朝向和攻击状态。

---

## 1. 最终目录结构

当前项目推荐按下面的结构组织资源和脚本：

```text
assets/
├── scenes/
│   └── Main.scene
├── resources/
│   └── player/
│       └── player3/
│           ├── archer_idle_side.png
│           ├── archer_idle_side_frames/
│           │   ├── archer_idle_side_0.png
│           │   ├── ...
│           │   └── archer_idle_side_7.png
│           ├── archer_walk_side.png
│           ├── archer_walk_side_frames/
│           ├── archer_walk_side_0.png
│           └── ...
│           ├── archer_attack_side.png
│           ├── archer_attack_side_frames/
│           ├── archer_attack_side_0.png
│           └── ...
│           └── archer_arrow_36x12.png
├── animations/
│   └── player3/
│       ├── archer_idle.anim
│       ├── archer_walk.anim
│       └── archer_attack.anim
└── scripts/
    └── player/
        ├── CharacterTypes.ts
        ├── CharacterConfig.ts
        ├── KeyboardCharacterInput.ts
        ├── CharacterMotor.ts
        ├── CharacterAnimationController.ts
        ├── CharacterState.ts
        ├── CharacterStateMachine.ts
        ├── CharacterController.ts
        ├── index.ts
        └── states/
            ├── IdleState.ts
            ├── WalkState.ts
            └── AttackState.ts
```

> 原始横排序列图建议保留作为备份，但不要直接拖进动画轨道。Cocos 默认会把整张横条当成一个 SpriteFrame，播放时会一次显示全部角色。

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
D:\Github_Repo\cocos-learning\cocos-player
```

### 2.2 创建主场景

1. 在 `assets/scenes/` 下创建场景，例如 `Main.scene`。
2. 双击打开场景。
3. 确认场景中存在 `Canvas` 和 `Camera`。
4. 保存场景。

---

## 3. 准备并拆分序列帧

### 3.1 确认图片规格

当前 `player3` 的三张动作图均为：

- 尺寸：`1024 × 128`
- 帧数：8 帧
- 单帧网格：`128 × 128`
- 排列方式：从左到右横向排列

角色实际可见区域大约为 `44 × 52/53`，但拆分时必须保留完整的 `128 × 128` 透明画布。这样所有帧的脚底基线和角色中心才一致，播放时不会抖动。

### 3.2 使用 PowerShell 拆分

如果后续还有相同规格的角色图，可以使用下面的脚本批量拆分。脚本会把每张图按 `128 × 128` 切成 8 张 PNG，并保留透明通道。

```powershell
Add-Type -AssemblyName System.Drawing

$base = 'D:\Github_Repo\cocos-learning\cocos-player\assets\resources\player\player3'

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
   - **Min Filter**：`Point`
   - **Mag Filter**：`Point`
4. 裁剪方式建议二选一：
   - `Trim Type = None`：直接使用完整 `128 × 128` 画布，最适合固定网格序列帧；
   - 或保持 `Auto`，但 Sprite 组件的 **Size Mode** 设为 `Raw`，保留原始尺寸和偏移。
5. 确认每张图都有透明通道，且没有明显黑边。
6. 对 walk、attack 帧重复相同配置。

> 像素风资源使用 `Point` 可以避免放大后模糊；如果美术本身是柔和手绘风，则可以使用 `Bilinear`。

---

## 5. 搭建角色节点层级

制作动画前，需要先在场景中创建角色节点和 `Animation` 组件。推荐使用“根节点负责逻辑，子节点负责显示”的结构：

```text
Player
└── Visual
    ├── Sprite
    └── Animation
```

### 5.1 创建 Player 根节点

1. 在场景中创建一个空节点，命名为 `Player`。
2. 将它放在场景合适的初始位置。
3. 后续移动、物理、碰撞和角色控制器都挂在这个根节点上。

### 5.2 创建 Visual 子节点

1. 在 `Player` 下创建子节点，命名为 `Visual`。
2. 给 `Visual` 添加 **Sprite** 组件。
3. 给 `Visual` 添加 **Animation** 组件。
4. 将 `archer_idle_side_0` 拖入 Sprite 的 SpriteFrame。
5. 调整 `Visual` 的位置，使角色脚底与 `Player` 根节点原点重合。

因为所有帧都保留了相同的 `128 × 128` 画布，只需要整体对齐一次，不需要逐帧调整。

> 概念区分：
> - `Visual` 是一个**节点**，可以理解为角色显示部分的容器；
> - `Sprite` 是渲染图片的**组件**；
> - `Animation` 是播放动画的**组件**，不是节点；
> - `archer_idle.anim` 等 `.anim` 文件是 **AnimationClip 动画剪辑资源**，保存帧序列、时长和循环方式；
> - `Animation` 组件负责引用这些剪辑并执行播放。
>
> 因此 `Visual` 节点本身不需要再新建一个“动画节点”，添加 `Animation` 组件后，在动画编辑器中选择 `Visual` 即可制作动画。

### 5.3 保存临时预制体

此时可以先把 `Player` 拖入 `assets/prefabs/`，保存为 `player3.prefab`，方便后续继续配置。

但这只是临时版本。推荐在第 7 节完成脚本挂载、动画剪辑引用和节点引用后，再保存一次最终预制体，避免预制体中遗留大量空引用。

---

## 6. 创建动画剪辑

### 6.1 创建动画资源

1. 在 `assets/animations/player3/` 下创建三个 Animation Clip：
   - `archer_idle.anim`
   - `archer_walk.anim`
   - `archer_attack.anim`
2. 推荐帧率：
   - idle：`10～12 FPS`
   - walk：`10～12 FPS`
   - attack：`12～15 FPS`
3. 8 帧、12 FPS 时，动画时长约为 `0.67s`。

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
4. Wrap Mode 设置为 `Once`。
5. 保存。

> 攻击动画必须是 `Once`。如果设置成 `Loop`，动画结束事件可能不会按预期触发，攻击状态也可能无法自动退出。

### 6.5 配置 Animation 组件

选中 `Visual` 节点，在 Animation 组件中：

1. 将三个动画剪辑加入 **Clips**：
   - `archer_idle`
   - `archer_walk`
   - `archer_attack`
2. 将 **Default Clip** 设置为 `archer_idle`。
3. 确认 Animation 组件处于启用状态。

---

## 7. 挂载角色脚本组件

当前脚本采用模块化结构，推荐组件挂载方式如下。

### 7.1 Player 根节点组件

下面列出的都是继承 `Component` 且带有 `@ccclass` 装饰器的自定义脚本组件。可以直接把对应的 `.ts` 脚本文件从资源管理器拖到 `Player` 节点上，也可以选中 `Player` 后点击 **添加组件**，搜索类名添加。

> 注意：`CharacterStateMachine.ts`、`CharacterState.ts`、`states/` 目录下的状态类以及 `index.ts` 不是节点组件，不能直接拖到节点上。它们由 `CharacterController` 和状态机内部创建、调用。

在 `Player` 上添加：

| 组件 | 作用 |
|---|---|
| `CharacterController` | 总控制器，初始化状态机并驱动每帧更新 |
| `CharacterConfig` | 配置动画剪辑、速度、攻击时长等参数 |
| `CharacterMotor` | 处理移动、朝向翻转和物理速度 |
| `KeyboardCharacterInput` | 处理键盘输入和攻击缓冲 |

### 7.2 Visual 子节点组件

`CharacterAnimationController` 同样是脚本组件，可以直接拖到 `Visual` 节点上；`Sprite` 和 `Animation` 是 Cocos 内置组件。

在 `Visual` 上添加：

| 组件 | 作用 |
|---|---|
| `Sprite` | 显示当前序列帧 |
| `Animation` | 播放 idle、walk、attack 动画 |
| `CharacterAnimationController` | 播放指定动画并监听动画结束事件 |

### 7.3 编辑器引用配置

选中 `Player`，在 `CharacterConfig` 中拖入：

- `idleClip`：`archer_idle.anim`
- `walkClip`：`archer_walk.anim`
- `attackClip`：`archer_attack.anim`
- `speed`：建议先填 `240`
- `movementMode`：`Transform`
- `attackDuration`：`0.67`
- `attackInputBuffer`：`0.15`
- `lockMovementDuringAttack`：勾选
- `attackMoveSpeedScale`：`0`

在 `CharacterMotor` 中：

- `visual` 指向 `Visual` 节点。

在 `CharacterAnimationController` 中：

- `animation` 指向 `Visual` 上的 Animation 组件。

`CharacterController` 会自动查找同节点上的组件，但仍建议在编辑器中显式拖入，方便检查和排错。

### 7.4 保存最终预制体前检查

完成脚本和引用配置后，建议逐项确认：

- [ ] `Visual` 上的 Sprite 已设置初始 SpriteFrame；
- [ ] Animation 组件已加入 idle、walk、attack 三个剪辑；
- [ ] Default Clip 为 `archer_idle`；
- [ ] `CharacterConfig` 的三个动画剪辑均已赋值；
- [ ] `CharacterMotor.visual` 指向 `Visual`；
- [ ] `CharacterAnimationController.animation` 指向 `Visual` 的 Animation 组件；
- [ ] `Player` 上的 `CharacterController`、`CharacterConfig`、`CharacterMotor`、`KeyboardCharacterInput` 均已挂载；
- [ ] `Visual` 上的 `CharacterAnimationController` 已挂载；
- [ ] 控制台没有脚本编译错误或红色报错；
- [ ] 预览中可以正常移动、播放动画和攻击。

确认无误后，再把 `Player` 拖入 `assets/prefabs/` 保存为最终预制体。后续复制该预制体并替换动画资源，即可快速制作另外两个角色。

---

## 8. 脚本模块说明

脚本位于：

```text
assets/scripts/player/
```

| 文件 | 用途 |
|---|---|
| `CharacterTypes.ts` | 定义角色状态、移动模式、输入接口和状态机上下文 |
| `CharacterConfig.ts` | 保存每个角色的动画、速度、攻击节奏等可配置数据 |
| `KeyboardCharacterInput.ts` | 读取键盘输入，把按键转换成二维移动方向和攻击信号 |
| `CharacterMotor.ts` | 处理角色 X/Y 位移、斜向速度归一化和左右朝向翻转，支持坐标移动和物理移动 |
| `CharacterAnimationController.ts` | 播放动画、避免重复播放，并监听攻击动画结束 |
| `CharacterState.ts` | 所有状态的基类，定义进入、更新、退出接口 |
| `states/IdleState.ts` | 待机状态：播放 idle，等待移动或攻击输入 |
| `states/WalkState.ts` | 行走状态：持续移动，松开方向键回到 idle |
| `states/AttackState.ts` | 攻击状态：播放 attack，结束后回到 idle 或 walk |
| `CharacterStateMachine.ts` | 管理状态切换、状态退出和进入 |
| `CharacterController.ts` | 总控制器，绑定组件、初始化状态机并驱动更新 |
| `index.ts` | 统一导出入口，方便其他脚本导入 |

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
CharacterMotor 执行移动和朝向翻转
CharacterAnimationController 播放对应动画
```

### 8.2 当前状态流转

```text
Idle ──移动输入──> Walk
  ↑                  │
  │松开方向键        │攻击输入
  └──────────────────┘
          │
          └──> Attack ──动画结束──> Idle / Walk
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
   - 攻击结束后，如果仍按住移动键，则继续 walk，否则回到 idle。

> 当前素材是侧视序列帧，因此上下移动时仍使用同一套 walk 动画；纯上下移动会保持最后一次的左右朝向。如果后续需要“朝上走、朝下走”的专属动画，需要新增方向状态、对应剪辑和动画选择逻辑。

### 验收清单

- [ ] 8 张 idle 帧按顺序播放，没有跳帧或倒序。
- [ ] walk 动画循环正常，移动时角色脚底没有明显抖动。
- [ ] attack 只播放一次，结束后能自动恢复 idle 或 walk。
- [ ] 向左移动时角色朝左，向右移动时朝右。
- [ ] 上下移动正常，斜向移动速度没有明显变快。
- [ ] 同时按相反方向键时角色停止。
- [ ] 攻击时按移动键不会穿过攻击状态。
- [ ] 攻击结束后状态不会卡在 attack。
- [ ] 不同帧率设备上移动速度基本一致。

---

## 10. 后续复用给另外两个角色

后续新增角色时，不需要复制和修改状态机逻辑。

### 10.1 复制预制体

1. 复制 `player3.prefab`。
2. 重命名为对应角色，例如 `player4.prefab`。
3. 替换 `Visual` 上的 SpriteFrame 和 Animation 剪辑。
4. 在 `CharacterConfig` 中替换：
   - idle / walk / attack 动画；
   - 移动速度；
   - 攻击时长；
   - 攻击缓冲和移动限制。
5. 调整角色脚底对齐和初始位置。

### 10.2 接入触屏输入

如果后续要做虚拟摇杆：

1. 新建 `TouchCharacterInput.ts`。
2. 实现 `ICharacterInput` 接口。
3. 在 `Player` 上用新输入组件替换 `KeyboardCharacterInput`。
4. 状态机、移动器和动画控制器不需要修改。

### 10.3 新增受伤、死亡或跳跃状态

1. 在 `CharacterStateName` 中增加新状态。
2. 新建对应的 `XxxState.ts`。
3. 在 `CharacterStateMachine` 的工厂表中注册。
4. 在需要触发该状态的位置调用：

```ts
this.changeState(CharacterStateName.Hurt);
```

---

## 11. 常见问题

| 问题 | 原因 | 处理方式 |
|---|---|---|
| 画面一次显示 8 个角色 | 把原始横排整图拖进了动画轨道 | 使用拆分后的独立帧，或运行时按 `128×128` 矩形切分 |
| 播放时角色上下抖动 | 每帧裁剪区域、锚点或脚底基线不一致 | 保留完整 `128×128` 画布，使用 Raw Size，统一对齐脚底 |
| 动画不播放 | 剪辑未加入 Animation.clips，或配置为空 | 检查 Animation 组件的 Clips、Default Clip 和 CharacterConfig 引用 |
| 移动时动画反复从头播放 | 每帧重复调用 `play()` | 动画控制器已做同状态去重；不要在外部每帧强制播放 |
| 攻击结束后卡在 attack | attack 被设置成 Loop，或结束事件未触发 | attack 设为 Once；检查 `attackDuration` 兜底时间 |
| 角色朝向错误 | 翻转了 Player 根节点，或 pivot 不一致 | 只翻转 `Visual` 子节点，并统一 SpriteFrame 锚点 |
| 移动速度随帧率变化 | 移动时没有乘 `dt` | 位移计算使用 `speed * dt` |
| 物理模式下角色不移动 | 未添加 RigidBody2D，或刚体类型不匹配 | 给 Player 添加 2D 刚体，并确认 CharacterMotor 已绑定 |
| 透明边缘有黑边 | 线性过滤与半透明边缘插值导致 | 像素风使用 Point，或开启 Alpha 修复/边缘扩边 |
| 动态加载资源失败 | 路径包含 `assets/resources` 或 `.png` 后缀 | `resources.load` 使用不带后缀的 resources 内相对路径 |

---

## 12. 推荐的后续扩展

- 为攻击添加动画事件，在松弦或命中帧生成箭矢、播放音效。
- 增加 `CombatComponent`，统一处理伤害判定、攻击冷却和命中检测。
- 增加跳跃、重力、碰撞和平台移动。
- 增加受伤、死亡、击退、技能等状态。
- 当角色数量和数值配置变多时，把 `CharacterConfig` 从组件迁移为 ScriptableObject 配置资产。
- 接入触屏虚拟摇杆、手柄输入或 UI 按钮。

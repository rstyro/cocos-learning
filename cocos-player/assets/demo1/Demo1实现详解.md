# Demo1 角色移动与攻击 · 实现详解

这份文档解释 `assets/demo1/scripts/Demo1.ts` 是怎么把一个"能走能砍的角色"拼出来的。重点不是"每行代码什么意思"，而是**为什么这样组织：输入从哪来、方向怎么算、坐标谁改、动画谁决定、攻击怎么结束**。

---

## 0. 一句话总览

控制器在每个 `update` 里按固定顺序做三件事：

```
收集输入（事件驱动）→ 推进坐标（方向 × 速度 × dt）→ 切换表现（剪辑名）
```

三层职责严格分开，任何一层出问题都能单独定位：

| 层 | 负责什么 | 对应代码 | 出错时的症状 |
| --- | --- | --- | --- |
| 输入层 | 记下"现在按住了哪些键" | `pressedKeys` / `onKeyDown` / `onKeyUp` | 按键没反应、松手还在走 |
| 位移层 | 把按键翻译成方向并移动节点 | `readAxis` / `move` / `clampToCanvas` | 角色不动、走出屏幕、斜走偏快 |
| 表现层 | 根据状态播哪个剪辑、朝哪边 | `setFacing` / `playClip` / `tryAttack` | 动画不播、播完定格、朝向不对 |

弓箭不在这三层里：它是"攻击状态"的一个附带产物，涉及预制体、独立组件和一次实例化，单独放在第 15 章。

---

## 1. 节点与组件的分工

```
Canvas (720 × 1280, 锚点 0.5/0.5)
└── Player1                      ← Demo1 脚本挂在这里，坐标的唯一负责人
    └── Visual (128 × 128)       ← UITransform + Sprite + Animation
```

- **Player 是"逻辑根节点"**：它的 `position` 表示"角色在屏幕上的位置"，所有位移都写在这里。将来加 `BoxCollider2D`、判定框、箭矢出生点，也都在这个坐标系里算。
- **Visual 是"显示子节点"**：只负责长什么样、朝哪边看。翻转通过 `Visual.scale.x = ±1` 实现，根节点的 `scale` 永远是 1。

为什么不能把 Sprite 和 Animation 直接挂在 Player 上？两个具体原因：

1. 翻转要写 `scale.x = -1`，如果和根节点共用一个 scale，将来做"不同角色体型缩放"时，翻转会把缩放覆盖掉；
2. 动画剪辑里如果以后加了位置抖动轨道，会和 `move()` 每帧写的 `position` 抢同一个字段，画面会抖。

一个节点管位置，一个节点管形象，互不干涉。

---

## 2. 数据流总图

```
键盘事件 KEY_DOWN / KEY_UP
        │
        ▼
pressedKeys: Set<KeyCode>                 ← 只记录，不做判断
        │
        ▼ (每帧 update)
readAxis() → directionX, directionY       ← -1 / 0 / 1
        │
        ├──────────► setFacing(directionX)      → Visual.scale.x = ±1
        │
        ▼
move(): 归一化 → × speed × dt → +坐标
        │
        ▼
clampToCanvas(): 夹在 ±296 / ±576
        │
        ▼
node.setPosition()
        │
        ▼
playClip(移动中 ? walk : idle)             ← 剪辑名去重后 play
```

攻击是另一条支线：按下 J → `tryAttack()` → 播攻击剪辑 → 收到 FINISHED → 解锁 → 回到上面的循环。

---

## 3. 第一步：输入为什么用"事件 + 集合"，而不是每帧问键盘

```ts
onKeyDown(event: EventKeyboard) {
    this.pressedKeys.add(event.keyCode);
    if (event.keyCode === KeyCode.KEY_J || event.keyCode === KeyCode.SPACE) {
        this.tryAttack();
    }
}

onKeyUp(event: EventKeyboard) {
    this.pressedKeys.delete(event.keyCode);
}
```

Cocos 没有"这个键现在是不是按着"的同步查询接口。它只会**在按键状态变化时**派发事件，所以正确做法是：收到 `KEY_DOWN` 就把键码塞进集合，收到 `KEY_UP` 就删掉。之后 `update` 里随时查集合，等于随时知道"现在按着哪些键"。

用 `Set` 而不是几个 `boolean`，好处有两个：

- 天然支持同时按住多个键（W + D 就是两个元素）；
- 加新键只要往数组里加一项，不用新增字段。

**监听注册在 `onEnable` / `onDisable`，不是 `onLoad` / `onDestroy`。** 因为组件被禁用（`enabled = false`）时游戏逻辑已经停了，如果监听还挂着，按键照样会改变集合，只是没人消费——一旦重新启用，角色会突然按"刚才按过的键"动一下。成对注册与注销可以避免这种幽灵输入。

`onDisable` 里还多做了一件事：

```ts
this.pressedKeys.clear();
```

**不清理就会卡键**：按住 D 的时候把组件禁用，此时收不到 `KEY_UP`，集合里永远留着 D，重新启用后角色会一直往右走。

---

## 4. 第二步：按键 → 方向

```ts
private static readonly LEFT_KEYS = [KeyCode.KEY_A, KeyCode.ARROW_LEFT];
private static readonly RIGHT_KEYS = [KeyCode.KEY_D, KeyCode.ARROW_RIGHT];

private readAxis(negativeKeys, positiveKeys): number {
    let value = 0;
    for (const key of negativeKeys) if (this.pressedKeys.has(key)) value -= 1;
    for (const key of positiveKeys) if (this.pressedKeys.has(key)) value += 1;
    return value;
}
```

三个设计点：

1. **一个方向配两个键**（A 和 ←），所以键用数组表示，遍历判断。想加小键盘就再往数组里塞一个，逻辑不用改。
2. **左右同时按住会互相抵消成 0**：按 A 得 -1，按 D 得 +1，加起来是 0。这样不用写"哪个键优先"的规则，行为也符合直觉。
3. **数组声明成 `static readonly`**：它是四个常量表，不属于某个角色实例，放类上还能避免每帧新建数组产生垃圾。

`readAxis` 返回的一定是 `-1 / 0 / 1` 三选一，不可能是别的值，这是后面所有计算的前提。

---

## 5. 第三步：方向 → 位移（核心公式）

```ts
const length = Math.hypot(directionX, directionY);
const stepX = (directionX / length) * this.speed * deltaTime;
const stepY = (directionY / length) * this.speed * deltaTime;

this.node.getPosition(this.tempPosition);
this.tempPosition.x += stepX;
this.tempPosition.y += stepY;

this.clampToCanvas(this.tempPosition);
this.node.setPosition(this.tempPosition);
```

### 5.1 为什么必须除以 length

同时按 W 和 D 时方向是 `(1, 1)`，它的长度是 `√2 ≈ 1.414`。如果直接乘速度，斜着走每秒位移是 `1.414 × speed`，**比直着走快 41%**。玩起来就是"斜向逃跑特别快"。

除以 length 之后方向变成单位向量 `(0.707, 0.707)`，长度恒为 1，八个方向的移动速度完全一致。

### 5.2 为什么必须乘 deltaTime

`speed = 220` 的单位是**像素/秒**，不是"像素/帧"。每帧只应该走"这一帧占了多少秒"的那部分：

| 帧率 | deltaTime | 每帧位移 | 1 秒总位移 |
| --- | --- | --- | --- |
| 60 fps | 0.0167 s | 3.67 px | 220 px |
| 30 fps | 0.0333 s | 7.33 px | 220 px |
| 15 fps（卡顿） | 0.0667 s | 14.7 px | 220 px |

不乘 `dt` 写成 `x += 5` 的话，帧率越高角色跑得越快，同一份代码在不同机器上速度不一样——这就是"帧率相关"的典型错误。乘上 `dt` 之后，逻辑按"每秒"运行，和帧率解绑。

### 5.3 为什么先 getPosition 再 setPosition

`node.position` 拿到的是一个**只读快照**，直接改它不会同步回节点。正确写法是"取出来 → 改临时向量 → 写回去"：

```ts
this.node.getPosition(this.tempPosition);   // 拷贝一份当前坐标
this.tempPosition.x += stepX;               // 在副本上累加
this.node.setPosition(this.tempPosition);   // 整体写回
```

`tempPosition` 声明成类字段复用，是为了**避免每帧 new 一个 Vec3**。60 帧一秒就是 60 个临时对象，虽然 JS 有 GC 能回收，但高频分配会造成周期性卡顿。这是游戏代码里常见的"对象池"思路的简化版。

### 5.4 为什么"先加、再夹、最后写"

顺序很重要：先把这一帧该走的距离加上，再夹进可行范围。这样角色会**贴着边界停住**，最多只有一帧（约 3.7 像素）的超界被修正，肉眼看不出来。如果反过来先夹再走，角色就永远到不了边上，会提前一帧停住。

---

## 6. 第四步：边界 clampToCanvas

这个方法解决的问题是：**节点的 position 指的是锚点（角色中心），不是边缘。**

```
Canvas 720 × 1280 → 中心到边缘：x 360、y 640
Visual 128 × 128 → 半身：64

中心能到的最远处 = 360 - 64 = 296      (x)
                   640 - 64 = 576      (y)
```

如果让中心走到 360，角色右半边就露到屏幕外 64 像素了。所以必须扣掉半个身位。

```ts
const limitX = Math.max(0, halfCanvasWidth - this.halfBodyWidth);
position.x = Math.min(limitX, Math.max(-limitX, position.x));
```

嵌套的 `Math.min/max` 从里往外读：

| 原值 | `Math.max(-296, x)` | `Math.min(296, ...)` | 结果 |
| --- | --- | --- | --- |
| -400 | -296（拉回） | -296 | -296 |
| -100 | -100（不动） | -100 | -100 |
| 400 | 400（不动） | 296（压回） | 296 |

- 内层 `max` 保证不小于下限，治"太靠左"；
- 外层 `min` 保证不大于上限，治"太靠右"。

外面的 `Math.max(0, ...)` 是保险：万一角色比屏幕还大，`360 - 400` 会算出负数，上下限颠倒，坐标会被设成怪值；钳到 0 就退化成"钉在屏幕中心"。

`halfBodyWidth` 在 `measureBody()` 里算一次，用 `Math.abs(scale.x)`：**翻转后 scale.x 是 -1，但宽度不变**，不取绝对值就会算成负数。

两个隐含前提，改场景时要注意：

1. 它假设 **Canvas 锚点是 (0.5, 0.5)**，所以 Canvas 局部坐标原点就是屏幕中心。锚点改成 (0, 0) 后公式就错了。
2. 它假设 **Visual 的位置是 (0, 0)**，即角色中心与根节点原点重合。如果美术锚点不对、把 Visual 挪了位置，左右留白就会不对称。

---

## 7. 第五步：朝向翻转

```ts
private setFacing(directionX: number): void {
    if (directionX === 0) return;                 // ① 松手不翻转

    const nextFacing = directionX > 0 ? 1 : -1;
    if (nextFacing === this.facing) return;       // ② 方向没变就不写

    this.facing = nextFacing;
    this.visual?.setScale(this.facing, 1, 1);     // ③ 只改 Visual
}
```

三个判断各自防一个坑：

1. **`directionX === 0` 直接返回**。这是本节最重要的一行。新手最常见的写法是 `visual.setScale(moveX, 1, 1)`，松手时 `moveX = 0`，`scale.x = 0` 会把整张图在横向上压成 0 像素——人物直接消失，而且不报任何错。
2. **方向没变不重复写**。`setScale` 会标记节点变换脏，每帧都写等于每帧都触发一次无意义的矩阵重算。
3. **只改 Visual**。父节点缩放是 1，子节点是 -1，相乘的结果才是最终朝向；根节点的坐标系不受影响，将来算"攻击判定在角色左侧还是右侧"时只需要读 `facing`，不用处理负缩放。

`facing` 用 `1 / -1` 两个值而不是 `boolean`，是因为它可以直接当乘法因子用：后续生成箭矢时 `offsetX = 40 * facing` 就是"往朝向前方 40 像素"。

---

## 8. 第六步：动画跟着状态走

```ts
const isMoving = directionX !== 0 || directionY !== 0;
this.playClip(isMoving ? this.walkClip : this.idleClip);

private playClip(clipName: string): void {
    if (!this.animation || this.currentClip === clipName) return;
    this.currentClip = clipName;
    this.animation.play(clipName);
}
```

关键在 `currentClip` 这个去重字段。`Animation.play()` 每次调用都会**从头开始播**，如果在 `update` 里无脑调用，走路动画会永远卡在第 0 帧（每帧都被重置）。所以规则是：**只有目标剪辑和当前剪辑不同时才 play**。

`currentClip` 用剪辑名（字符串）而不是 `AnimationState` 对象，是因为名字稳定、好比较、日志也好打；`AnimationState` 会被内部复用和销毁，不适合长期持有。

剪辑名从 `@property` 里来（`demo1_idle / demo1_walk / demo1_attack`），而不是写死在 `play()` 里，好处是换素材时在编辑器里改字符串即可，不用动代码。名字必须和 `Animation` 组件 `Clips` 列表里的资源名**完全一致**——`validateClips()` 在开局会检查一遍，配错时打印现有剪辑名，方便对照。

另外，**`Animation` 的 `Play On Load` 要关掉**。否则开局面板会自动播一遍 default clip，和脚本的第一次 `play` 撞车，表现为"开局动画闪一下"。

---

## 9. 第七步：攻击

### 9.1 触发

```ts
if (event.keyCode === KeyCode.KEY_J || event.keyCode === KeyCode.SPACE) {
    this.tryAttack();
}
```

放在 `onKeyDown` 里而不是 `update` 里轮询，是因为攻击是**离散动作**，只关心"按下的那一瞬间"。按住不放时操作系统会持续发 `KEY_DOWN`，靠 `isAttacking` 挡掉重复触发。

### 9.2 防重入

```ts
private tryAttack(): void {
    if (!this.animation || this.isAttacking) return;

    this.isAttacking = true;
    this.currentClip = this.attackClip;
    this.animation.play(this.attackClip);
}
```

`isAttacking` 一个字段同时承担两件事：阻止攻击中再次攻击，以及让 `update` 知道"现在归攻击管，别切 walk/idle"。

### 9.3 锁移动

```ts
if (this.isAttacking && this.lockMoveWhenAttacking) {
    return;   // 这一帧完全跳过：不读输入、不移动、不切动画
}
```

默认 `lockMoveWhenAttacking = false`，即"边走边砍"；想做成"攻击必须站定"就在编辑器里勾上。注意后面还有第二道闸：

```ts
if (this.isAttacking) return;   // 移动可以继续，但动画不许被 walk 顶掉
```

### 9.4 结束：靠事件，不靠计时器

攻击剪辑的 `Wrap Mode` 必须是 `Normal`（只播一次），播完才会派发 `FINISHED`：

```ts
private onAnimationFinished(...args: unknown[]): void {
    const state = args.find((arg): arg is AnimationState => arg instanceof AnimationState);
    if (!state || state.name !== this.attackClip) return;

    this.isAttacking = false;
    this.currentClip = '';       // 清空去重标记
}
```

两个细节：

- **必须判断 `state.name`**。所有非循环剪辑播完都会触发这个事件，不判断的话将来加了死亡、受伤动画，攻击状态会被错误解锁。
- **必须清空 `currentClip`**。否则战斗结束想切回 idle 时，`playClip` 发现"当前剪辑还是 attack"之外的判断会失效——准确地说，播放 attack 期间 `currentClip` 是 `demo1_attack`，清空后下一帧才能正常播 idle；不清空的话某些情况下会跳过重播，人物定格在攻击最后一帧。
- `args.find(...)` 是兼容写法：不同 Cocos 版本的 `FINISHED` 回调参数个数不同（有的是 `(state)`，有的是 `(type, state)`），按类型找比按位置取更稳。

### 9.5 完整时间轴

```
按下 J
  → isAttacking = true
  → Animation.play('demo1_attack')    0.0s
  → 0.45s 生成一支箭（第 15 章）
  → (锁移动时) update 每帧直接 return
  → 剪辑播完，触发 FINISHED            ~1.0s（8 帧 / Sample 8）
  → isAttacking = false, currentClip = ''
  → 下一帧 update 正常跑 → 播 idle 或 walk
```

---

## 10. 一帧里到底发生了什么

以"按住 D 走路"为例，按编号顺序：

1. 键盘事件（可能在帧前任何时刻）→ `pressedKeys.add(KEY_D)`
2. `update(dt)` 被调用
3. `isAttacking` 为 false，继续
4. `readAxis` → `directionX = 1`
5. `setFacing(1)` → 朝向没变，什么都不做
6. `move(1, 0, dt)` → 归一化后 `x += 220 × dt`
7. `clampToCanvas` → 没到边界，坐标不变
8. `setPosition` → 节点坐标更新
9. `isMoving = true` → `playClip('demo1_walk')`，如果已在播就不重复
10. 渲染前，`Animation` 按自己的时间推进，改 `Sprite.spriteFrame`

第 10 步是引擎做的，脚本只负责"告诉它播哪个"。

---

## 11. 生命周期分工

| 回调 | 本 demo 里做什么 | 为什么放这里 |
| --- | --- | --- |
| `onLoad` | 找 `visual` / `animation`，缓存 `parentTransform`，量半身，校验剪辑名，监听 FINISHED | 只做一次性初始化，此时同节点组件都已就绪 |
| `onEnable` | 注册 `KEY_DOWN` / `KEY_UP` | 与启用状态绑定，禁用时应停止响应 |
| `start` | 不使用 | 没有需要"首帧之前"做的事 |
| `update` | 读输入 → 移动 → 切动画 | 每帧逻辑，必须乘 `deltaTime` |
| `onDisable` | 注销监听、清空 `pressedKeys` | 防止禁用期间的输入残留成卡键 |
| `onDestroy` | 注销 FINISHED 监听 | 防止回调访问已销毁的对象 |

`onLoad` 里没有直接 `getComponent` 强制取引用，而是"没有就自动找"，是为了让预制体在忘记拖引用时也能跑起来；但**推荐仍然在编辑器里显式拖入**，这样引用关系在面板上一目了然。

---

## 12. 可调参数

| 属性 | 默认值 | 含义 | 调大了会怎样 |
| --- | --- | --- | --- |
| `speed` | 220 | 移动速度（像素/秒） | 走得更快，边界逻辑不受影响 |
| `idleClip` | `demo1_idle` | 待机剪辑名 | 名字写错 → 开局静止不动（控制台有警告） |
| `walkClip` | `demo1_walk` | 行走剪辑名 | 移动时没有走路动画 |
| `attackClip` | `demo1_attack` | 攻击剪辑名 | 按 J 无反应，且永远收不到攻击结束事件 |
| `lockMoveWhenAttacking` | `false` | 攻击时是否禁止移动 | 勾上 → 攻击必须站定，手感更"重" |
| `arrowPrefab` | 空 | 箭矢预制体 | 不配 → 按 J 没有箭 |
| `arrowOffsetX` | 32 | 出箭点水平偏移 | 太大 → 箭从身体外凭空出现 |
| `arrowOffsetY` | 6 | 出箭点垂直偏移 | 调高到 20 左右 → 箭从头顶飞出 |
| `arrowReleaseTime` | 0.45 | 攻击后多少秒出箭 | 太大 → 收招时才飞出去 |

---

## 13. 编辑器配置清单

跑不起来时，按这个顺序检查一遍：

1. `Player1` 节点上挂 `Demo1` 组件。
2. 组件面板里把 `Visual` 拖到 `visual`，把 `Visual` 上的 `Animation` 拖到 `animation`（不拖也能自动找，但建议拖）。
3. `Visual` 的 `Sprite` 组件里 `SpriteFrame` 不能为空——现在是空的，画面什么都没有。
4. `Visual` 的 `UITransform` 是 `128 × 128`，锚点 `(0.5, 0.5)`，位置 `(0, 0)`。
5. `Animation` 组件的 `Clips` 里要有三个剪辑，`Play On Load` 关闭，`Default Clip` 可留空。
6. 剪辑设置：`demo1_idle`、`demo1_walk` → `Wrap Mode = Loop`；`demo1_attack` → `Normal`。
7. 三个剪辑的 `Sample` 目前是 idle / walk = 12、attack = 8，对应每帧间隔 1/12 ≈ 0.083 秒、1/8 = 0.125 秒。`Sample` 越大动作越快，觉得太慢就调小（详见第 14 章）。
8. `Demo1` 的 `arrowPrefab` 拖入 `assets/demo1/prefabs/Arrow.prefab`，否则攻击只播动画、不出箭（详见第 15 章）。

---

## 14. 动画剪辑是怎么做出来的

隔一段时间回来看，最容易忘的就是"这些 `.anim` 到底是怎么来的"。这一节从帧图开始，把 `demo1_idle` 完整做一遍，照着做就能复现。

### 14.1 先搞清楚一个 .anim 里存了什么

`demo1_idle.anim` 不是一段视频，也不是一个 GIF，它只是一个"属性随时间变化"的数据文件。拆开看只有四样东西：

| 内容 | demo1_idle 的实际值 | 含义 |
| --- | --- | --- |
| 轨道（Track） | 1 条：`cc.Sprite.spriteFrame` | 要改**哪个组件**的**哪个属性** |
| 关键帧（Keyframe） | 8 个，时间 0 → 0.583 秒，间隔 1/12 | 每个时间点属性该等于什么 |
| 采样率（Sample） | 12 | 每秒 12 帧，即每帧 1/12 ≈ 0.083 秒 |
| 循环方式（Wrap Mode） | `Loop` | 播完从头再来 |

时长不是单独填的，而是算出来的：**最后一帧时间 + 一帧的间隔**。所以 idle 是 `0.583 + 0.083 = 0.667` 秒。

三个剪辑的现状（直接从文件里读出来的）：

| 剪辑 | 帧数 | Sample | 帧间隔 | 时长 | Wrap Mode |
| --- | --- | --- | --- | --- | --- |
| `demo1_idle` | 8 | 12 | 0.0833 s | 0.667 s | `Loop` |
| `demo1_walk` | 8 | 12 | 0.0833 s | 0.667 s | `Loop` |
| `demo1_attack` | 8 | 8 | 0.125 s | 1.0 s | `Normal` |

所以"做动画"这件事，翻译成人话就是：**建一个剪辑 → 告诉它改 Sprite 的 spriteFrame → 在每个时间点塞一张图 → 设好速度和循环 → 存盘**。

### 14.2 准备帧图

一个动作 = 一组尺寸完全相同的序列帧。demo1 用的是弓箭手的三组帧，每组 8 张，都是 `128 × 128`：

```text
assets/resources/player/player3/
├── archer_idle_side_frames/    archer_idle_side_0.png  ~ _7.png
├── archer_walk_side_frames/    archer_walk_side_0.png  ~ _7.png
└── archer_attack_side_frames/  archer_attack_side_0.png ~ _7.png
```

如果你手上是一张横向拼接的长图（`archer_idle_side.png`，宽 1024 = 8 × 128），用下面这段 PowerShell 按 128 像素等分切开（在项目根目录打开终端执行）：

```powershell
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
    } finally {
        $source.Dispose()
    }
}
```

**导入设置**（选中帧图，在属性检查器里一次性改，多选可以批量改）：

- `Type` = `sprite-frame`
- `Trim Type` = `None` —— 所有帧保留同样的 128×128 画布，切换时角色不会抖
- 像素风想要锐利边缘就把 `Min Filter` / `Mag Filter` 设成 `Point`；demo1 用的是默认 `linear`，画面偏柔和但没问题

### 14.3 第 1 步：确认 Visual 上有 Sprite 和 Animation

选中 `Visual` 节点，属性检查器里必须有：

- `Sprite`：`SpriteFrame` 先随便拖一张（比如 `archer_idle_side_0`），不然后面加轨道时找不到组件
- `Animation`：`Play On Load` 取消勾选，播放交给脚本

`Visual` 的 `UITransform` 设 `128 × 128`、锚点 `(0.5, 0.5)`、位置 `(0, 0)`。

### 14.4 第 2 步：新建 AnimationClip

两种入口，效果一样：

**方式 A（推荐）**：选中 `Visual` → 打开底部的**动画**面板（菜单"面板 → 动画"也能打开）→ 点面板左上角的 **"新建 AnimationClip"**（一个 `+` 图标）→ 弹出保存对话框，选到 `assets/demo1/animations/`，命名 `demo1_idle` 保存。

**方式 B**：在资源管理器里右键 `assets/demo1/animations` → 创建 → 动画 → 动画剪辑，命名 `demo1_idle`；然后把它拖进 `Visual` 上 `Animation` 组件的 `Clips` 列表，再选中 `Visual` 点"进入动画编辑模式"。

保存后，`Animation` 组件的 `Clips` 里会自动多出这一条。

### 14.5 第 3 步：添加 spriteFrame 轨道

在动画编辑器左侧的**属性列表**区点 **`+`（添加属性）**，会弹出当前节点的组件树：

```text
Visual
├── cc.UITransform
└── cc.Sprite
    ├── spriteFrame      ← 勾这个
    ├── color
    └── ...
```

只勾 `cc.Sprite → spriteFrame`。时间轴上会出现一条轨道，名字显示为 `cc.Sprite.spriteFrame`。

**为什么只勾这一个属性**：序列帧动画本质就是"换图"。勾 `color`、勾 `position` 会额外写轨道，前者用来做闪白/受击，后者会和脚本的移动逻辑抢位置（见第 7 章）。

### 14.6 第 4 步：把 8 张帧图排进轨道

先把 `Sample` 设成 **12**（见下一节），再排帧，顺序很重要。

两种排法：

**排法一：自动记录关键帧（新手最稳）**

1. 打开动画编辑器工具栏上的 **"自动记录关键帧"**（红色圆点按钮）；
2. 把时间指针拖到 **0** 的位置；
3. 选中 `spriteFrame` 轨道，在右侧**属性检查器**里把 Sprite 的 `SpriteFrame` 设成 `archer_idle_side_0` —— 编辑器会自动在 0 秒插入一个关键帧；
4. 时间指针移到**下一格**（1/12 秒 ≈ 0.083 秒处），把 `SpriteFrame` 换成 `_1`，自动插入第二个关键帧；
5. 重复到 `_7`，一共 8 个关键帧；
6. 关掉自动记录。

**排法二：直接拖**

从资源管理器里把 `archer_idle_side_0 ~ 7` 依次拖到轨道上对应的时间位置。拖到哪一秒就插在那一秒，需要自己对齐。

两种都要保证：**第 0 帧有图**。这一点 demo1_idle 目前有坑，见 14.9。

### 14.7 第 5 步：设置 Sample（决定快慢）

`Sample` 是"每秒播几帧"，直接决定动作快慢：

| Sample | 8 帧动画时长 | 观感 |
| --- | --- | --- |
| 8 | 1.0 s | 慢、顿，适合重攻击 |
| 12 | 0.667 s | 正常走路 / 待机 |
| 24 | 0.333 s | 偏快 |
| 60 | 0.133 s | 快到看不清，几乎像静止 |

**设置位置**：选中 `.anim` 资源文件，属性检查器最上方有 `Sample` 输入框。

**先设 Sample 再排帧**。因为关键帧存的是"秒"，不是"帧号"。已经排好之后改 Sample 只会改变时间轴的刻度，不会把已有的关键帧重新拉开或压缩——可能出现关键帧落在 0.2 帧、0.4 帧这种小数位置上。如果已经排乱了，最省事的做法是**把轨道上的关键帧全删掉，用新 Sample 重排一遍**。

三个剪辑的建议值：

- `demo1_idle`：12（8 帧 0.667 秒，呼吸感）
- `demo1_walk`：12（和待机同速，切换不突兀）
- `demo1_attack`：8（8 帧 1.0 秒，出招收招更有分量）

### 14.8 第 6 步：设置 Wrap Mode（循环还是只播一次）

选中 `.anim` 资源 → 属性检查器 → `Wrap Mode` 下拉框：

| 值 | 含义 | 用在哪 |
| --- | --- | --- |
| `Normal` | 播一次就停在最后一帧 | `demo1_attack` |
| `Loop` | 播完从头再来 | `demo1_idle`、`demo1_walk` |
| `Default` | 跟随播放器设置，不要用 | —— |

这里有个关键联动：**只有 `Normal` 的剪辑播完才会派发 `FINISHED` 事件**。脚本里攻击结束、解除 `isAttacking` 全靠这个事件（第 9.4 节）。如果把 attack 错设成 `Loop`，攻击状态永远不会结束，角色会一直卡在"正在攻击"，攻击键也按不出第二下。

反过来，idle / walk 如果设成 `Normal`，动画播一遍就定格在最后一帧，看起来像木头人。

### 14.9 第 7 步：挂进 Animation 组件的 Clips 列表

选中 `Visual` → `Animation` 组件：

1. `Clips` 列表里要有三条：`demo1_idle`、`demo1_walk`、`demo1_attack`（用 `+` 加，或者直接从资源管理器拖进去）；
2. `Play On Load` **取消勾选** —— 否则开局会自动播一遍 default clip，和脚本的第一次 `play()` 撞车；
3. `Default Clip` 可以留空，也可以用 idle 兜底。

**为什么必须挂进列表**：脚本是按**剪辑名**去这个列表里找的（`this.animation.play('demo1_walk')`），不是按文件路径去磁盘上找。列表里没有的剪辑，`play()` 会直接失败。`validateClips()` 在开局会检查并打印警告，日志里会列出当前已有的剪辑名，对不上时一眼就能看出来。

### 14.10 第 8 步：验收清单

做完一个剪辑，按这几条确认：

- [ ] 选中 `.anim`，`Duration` 是预期值（idle/walk 0.667，attack 1.0）
- [ ] 轨道只有一条 `cc.Sprite.spriteFrame`，没有多余的 position / color 轨道
- [ ] 轨道路径指向**动画节点自身**（时间轴轨道名前没有子节点路径）
- [ ] 关键帧数量 = 8，第一帧时间 = 0
- [ ] `Wrap Mode` 正确（idle/walk 是 Loop，attack 是 Normal）
- [ ] `Animation` 组件的 `Clips` 里有这一条，`Play On Load` 未勾选
- [ ] 点动画编辑器的播放按钮，能在场景里看到逐帧播放

### 14.11 现有剪辑的一个已知问题：idle 首帧是空的

`demo1_idle` 的 8 个关键帧里，**时间 0 那一帧的 SpriteFrame 是空值（null）**，`_0` 那张图没有排进去。后果是每次切回待机，角色会先消失约 0.083 秒再出现，看起来像"闪了一下"。

修法：选中 `Visual` → 进入动画编辑模式 → 选中 `demo1_idle` → 把时间指针移到 0 → 把 `archer_idle_side_0` 拖到轨道第 0 帧（或选中该关键帧，在属性检查器里把 `SpriteFrame` 改成 `_0`）→ 保存。

`demo1_walk` 和 `demo1_attack` 的 8 帧都是完整的，没有这个问题。

### 14.12 三个剪辑的节奏关系

三套动画最好"看起来是同一个人"：

- **帧数一致**（都是 8 帧），切换时不会有明显的节奏断裂；
- **待机和行走同 Sample**（12），从站着到走路不会有速度突变；
- **攻击单独用 8 fps**，让出招更"重"。如果觉得挥砍太拖沓，把 attack 的 Sample 提到 12，时长会变成 0.667 秒，同时要重新确认脚本的锁定时间依然合适（脚本是靠 FINISHED 事件解锁的，不用改秒数）。

---

## 15. 弓箭：预制体、飞行脚本与接线

能走能砍之后，下一步是"射得出去"。这一章从一张 36×12 的小图开始，把箭的预制体做出来，讲清楚 `Demo1_Arrow` 为什么这么设计，最后接回到 `Demo1` 的攻击流程里。

### 15.1 为什么拆成三块

| 角色 | 文件 | 只负责 |
| --- | --- | --- |
| Demo1（发射方） | `scripts/Demo1.ts` | 什么时候射、从哪射、往哪射 |
| Arrow（预制体） | `prefabs/Arrow.prefab` | 长什么样、多大、在哪个渲染层 |
| Demo1_Arrow（箭） | `scripts/Demo1_Arrow.ts` | 自己怎么飞、什么时候销毁 |

判断一个字段该写在哪，看它描述的是"一次射击"还是"箭这个物件本身"：

- 出箭点偏移、松手时间 → 属于角色的攻击节奏 → 放在 `Demo1`
- 飞行速度、存活时间、贴图 → 属于箭 → 放在预制体上的 `Demo1_Arrow`

好处很实际：以后要做"火箭""毒箭"，复制一份预制体改参数就行，`Demo1` 一行都不用动。

### 15.2 素材

`assets/resources/player/player3/archer_arrow_36x12.png`

- 原始尺寸 36×12；
- 图片上下各有 1 像素透明边，导入时按 `Trim Type` 裁掉，实际内容 **36×10**；
- 所以 Sprite 在 `TRIMMED` 模式下，`UITransform` 是 36×10 而不是 36×12。

这就是预制体里那个 36×10 的来历。

### 15.3 制作 Arrow 预制体

1. 在场景的 `Canvas` 下新建一个空节点，命名 `Arrow`。
2. 添加 **Sprite** 组件，把 `archer_arrow_36x12` 这个 **SpriteFrame**（展开 png 后的子资源，不是 png 本身）拖进 `SpriteFrame` 槽。
3. `Size Mode` 设 `TRIMMED`，`UITransform` 会自动变成 `36 × 10`；如果没变，手动把 `Content Size` 填成 36 / 10。
4. 添加组件 **Demo1_Arrow**（添加组件 → 自定义脚本 → Demo1_Arrow）。
5. 确认节点 **Layer 是 `UI_2D`**。从 3D 节点复制来的节点会是 `DEFAULT`，UI 相机不渲染，箭"存在但看不见"。
6. 把节点从层级面板拖到 `assets/demo1/prefabs/` 生成预制体，然后**把场景里那个实例删掉**，否则场景里会多一支躺在原点的箭。

验收：双击 `Arrow.prefab` 进入预制体编辑模式，能看到一支箭头朝右的箭，位置 `(0,0)`，尺寸 36×10，`Demo1_Arrow` 的 `speed` = 900、`lifetime` = 1.5。

> 预制体里不要放"父节点""目标"之类的引用。箭被谁生成、往哪飞，都由生成方运行时决定，预制体保持无依赖，才能被任何角色复用。

### 15.4 Demo1_Arrow 的设计

对外只暴露一个入口：

```ts
public launch(directionX: number, directionY = 0, customSpeed?: number): void
```

调用方只回答"往哪飞、多快"，不用管存活时间、镜像、贴图旋转。内部四步：

```ts
// 1. 校验速度：只接受有限正数，想反着飞请把 directionX 传成 -1
if (customSpeed !== undefined) {
    if (Number.isFinite(customSpeed) && customSpeed > 0) this.speed = customSpeed;
    else console.warn(`[Demo1_Arrow] 速度必须是正数，收到 ${customSpeed}，已忽略。`);
}

// 2. 归一化：斜射 (1,1) 长度是 1.414，不处理会比水平射快 41%
const length = Math.hypot(directionX, directionY);
this.direction.set(directionX / length, directionY / length);   // length 为 0 时单独兜底成向右

// 3. 摆正姿态：位移方向 ≠ 贴图朝向
this.updateAim();

// 4. 开始计时
this.remainingLife = this.lifetime;
```

第 3 步单独看：

```ts
private updateAim(): void {
    // θ = 速度矢量的角度，也就是"箭该指哪"
    const theta = Math.atan2(this.direction.y, this.direction.x) * RAD_TO_DEG;

    const mirrored = this.direction.x < 0;
    this.node.setScale(mirrored ? -1 : 1, 1, 1);
    this.node.angle = mirrored ? theta - 180 : theta;
}
```

**先弄清一个误会：轨迹一直是直线。** `direction` 在发射时算好就再没变过，`update` 里每帧只是沿它线性加分，既没有加速度也没有重力，所以箭的位置永远落在"出箭点 + t × 方向"这条直线上。补角度**不会**让它在空间里拐弯，补角度只是让箭身躺到这条直线上。

不补角度时看到的现象叫"斜着平移"：位置斜着走，但图片永远朝右，箭像是被人横着搬过去。补了角度之后，箭尾、箭头和位移方向三点共线，也就是你要的"从箭尾经箭头延长出去"。

**为什么镜像要减 180°。** 引擎的变换顺序是"先缩放、再旋转"，世界方向 = \(R(\theta_{\text{node}}) \cdot S \cdot (1, 0)\)：

- 不镜像，\(S = (1, 1)\)：世界方向就是 \(\theta_{\text{node}}\)，直接取 \(\theta\)；
- 镜像后 \(S = (-1, 1)\)：本地朝右的向量被翻成朝左，整体多转了 180°，所以要把这 180° 减回去。

| `direction` | `scale.x` | `angle` | 视觉朝向 |
| --- | --- | --- | --- |
| `(1, 0)` 右 | 1 | 0° | 0°，朝右 |
| `(-1, 0)` 左 | -1 | 0° | 180°，朝左 |
| `(0.707, 0.707)` 右上 | 1 | 45° | 45°，朝右上 |
| `(-0.707, 0.707)` 左上 | -1 | −45° | 135°，朝左上 |
| `(-0.707, -0.707)` 左下 | -1 | −315° | 225°，朝左下（−315° 与 45° 是同一朝向，引擎不要求落在 ±180° 内） |

`Math.atan2` 返回**弧度**，`node.angle` 要的是**度**，所以必须乘 `180 / Math.PI`，少这一步箭只会被转 0.785°，肉眼看不出来。

> 如果不在乎箭头上下翻转（36×10 的细箭几乎看不出），可以把镜像整段删掉，只留一行 `this.node.angle = theta;`，逻辑最简单，代价是水平朝左射时箭的羽毛会上下颠倒。

每帧只做"推进 + 倒计时"：

```ts
protected update(deltaTime: number): void {
    if (this.remainingLife <= 0) return;        // 还没发射，什么都不做

    this.remainingLife -= deltaTime;
    if (this.remainingLife <= 0) {              // 到点自毁
        this.node.destroy();
        return;
    }

    this.node.getPosition(this.tempPosition);
    this.tempPosition.x += this.direction.x * this.speed * deltaTime;
    this.tempPosition.y += this.direction.y * this.speed * deltaTime;
    this.node.setPosition(this.tempPosition);
}
```

六个刻意的设计：

| 决定 | 为什么 |
| --- | --- |
| `remainingLife` 初始为 0，未发射直接 `return` | 在编辑器里预览预制体时箭不会乱飞；被当静态装饰摆放也不会跑 |
| 方向归一化 | 否则斜射比水平快，和角色移动是同一个坑 |
| 姿态与轨迹分开算 | 位置对了但图不转，斜射看起来像"横着飘" |
| 速度只收有限正数，非法值告警但不中断发射 | `range` 只约束属性检查器，管不住代码；`NaN` 混进坐标后极难排查 |
| 用节点 `scale` 镜像，不依赖 Sprite | 换成飞刀、火球照样能用，也不会和 Sprite 的 `sizeMode` 互相影响 |
| 到点 `destroy()`，暂不做对象池 | 现在数量少，简单优先；箭一多再改成池化，对外接口不变 |

> `speed`、`lifetime` 放在预制体上，运行时改这两项就换了手感，不需要碰代码。第三个参数 `customSpeed` 是可选的覆盖值，传了就临时改这一支箭的速度，不传就沿用预制体配置。

### 15.5 接回 Demo1

`Demo1` 只多了 4 个属性和 1 个方法。

| 属性 | 默认 | 含义 |
| --- | --- | --- |
| `arrowPrefab` | 空 | `Arrow.prefab`，必须拖 |
| `arrowOffsetX` | 32 | 出箭点相对角色中心的水平偏移，按朝向自动镜像 |
| `arrowOffsetY` | 6 | 出箭点相对角色中心的垂直偏移 |
| `arrowReleaseTime` | 0.45 | 攻击开始后第几秒出箭 |

触发点仍挂在攻击里，只是从"立刻"改成"到点"：

```ts
this.animation.play(this.attackClip);

// 不立刻出箭：等动画播到松手那一帧再生成，看起来才是"射出去"的
this.scheduleOnce(this.spawnArrow, this.arrowReleaseTime);
```

生成：

```ts
private spawnArrow(): void {
    if (!this.arrowPrefab) {
        console.warn('[Demo1] 没有配置 arrowPrefab，跳过射箭。');
        return;
    }

    // 箭挂在 Canvas 下，不能挂在 Player 下，否则会跟着角色走、跟着翻转
    const parent = this.node.parent;
    if (!parent) return;

    const arrowNode = instantiate(this.arrowPrefab);
    arrowNode.setParent(parent);

    // 角色和箭是同一个父节点，坐标系相同，可以直接相加
    this.node.getPosition(this.tempPosition);
    arrowNode.setPosition(
        this.tempPosition.x + this.arrowOffsetX * this.facing,
        this.tempPosition.y + this.arrowOffsetY,
        0,
    );

    const arrow = arrowNode.getComponent(Demo1_Arrow);
    if (!arrow) {
        console.error('[Demo1] 箭矢预制体根节点缺少 Demo1_Arrow 组件。');
        arrowNode.destroy();
        return;
    }

    arrow.launch(this.facing, 0);
}
```

清理：

```ts
protected onDisable(): void {
    // ...
    this.unscheduleAllCallbacks();   // 取消还没到点的放箭
}
```

为什么用 `scheduleOnce` 而不是 `setTimeout`：前者归 Cocos 调度器管，组件禁用、节点销毁后不会回调到已销毁的对象；后者是浏览器定时器，切场景后仍可能触发。

完整时序：

```text
按 J
  → tryAttack()：播 demo1_attack，注册 0.45 秒后的 spawnArrow
  → 0.45s：实例化 Arrow → 挂到 Canvas → 摆在身前 → launch(facing, 0)
  → 之后每帧：Arrow 自己推进，1.5 秒后 destroy
  → 1.0s：攻击动画 FINISHED，解锁并回到 idle / walk
```

### 15.6 调手感

| 想解决的问题 | 调哪个 | 方向 |
| --- | --- | --- |
| 箭从身体里冒出来 | `arrowOffsetX` | 32 → 40 |
| 箭太高 / 太低 | `arrowOffsetY` | 6 → 0 或 12 |
| 箭出得太早（弓还没拉开） | `arrowReleaseTime` | 0.45 → 0.5 / 0.625 |
| 箭出得太晚（已经在收招） | `arrowReleaseTime` | 0.45 → 0.375 / 0.25 |
| 箭飞得慢、看起来像在飘 | 预制体 `Demo1_Arrow.speed` | 900 → 1400 |
| 箭飞太远、屏幕外还在算 | 预制体 `Demo1_Arrow.lifetime` | 1.5 → 0.9 |

想让箭斜着射（比如打天上的鸟），不需要改组件，调用时把第二个参数传上去就行：

```ts
arrow.launch(this.facing, 0.6, 1200);   // 向右上 31° 左右，速度 1200
```

`launch` 内部会归一化，所以 `(1, 0.6)` 和 `(0.86, 0.5)` 飞出来是一回事；角度和速度互不干扰，不用为了"斜着飞"去调速度。

`arrowReleaseTime` 按攻击剪辑的帧率微调最自然：`demo1_attack` 是 8 fps，每帧 0.125 秒，所以 0.375 / 0.5 / 0.625 正好对应"第 3 / 4 / 5 帧"。

### 15.7 弓箭专项排错

| 症状 | 原因 | 处理 |
| --- | --- | --- |
| 按 J 只有动画，没有箭 | `arrowPrefab` 没拖 | 拖 `Arrow.prefab`，注意控制台警告 |
| 箭存在但完全看不见 | 节点 layer 不是 `UI_2D` | 改预制体根节点的 layer |
| 箭从身体中间冒出来 | `arrowOffsetX` 太小 | 加大到 40 左右 |
| 箭黏在角色身上一起走 | 生成时父节点是 Player | 必须 `setParent(this.node.parent)` |
| 箭朝反方向飞 | 传入的方向符号不对 | 确认传的是 `this.facing`（±1） |
| 斜着飞，但箭身还是横的 | 没设 `node.angle` | 调 `updateAim()`，见 15.4 |
| 箭头朝前、身体倒着飘 | 速度传了负数 | 速度只能是正数，反向请改 `directionX` |
| 箭永远不消失 | `lifetime` 太大，或组件被禁用 | 检查预制体与组件状态 |
| 箭生成在屏幕中心 | 没调 `getPosition` 就用了 `tempPosition` | 见第 5.3 节 |
| 连按 J 出了两支 | `isAttacking` 被提前清空 | 检查 FINISHED 回调 |
| 禁用角色后凭空射出一支 | 没取消定时器 | 在 `onDisable` 里 `unscheduleAllCallbacks()` |

### 15.8 还能往上加

1. **命中判定**：给箭加 `BoxCollider2D` 并设为触发器，或在 `Demo1_Arrow.update` 里和敌人做距离检测，命中后 `this.node.destroy()`。
2. **多发扇形**：`spawnArrow` 里循环 3 次，方向改成 `(facing * cosθ, sinθ)`，θ 取 -10° / 0° / +10°。
3. **抛物线**：给 `Demo1_Arrow` 加一个 `gravity`，每帧 `this.direction.y -= gravity * deltaTime` 再乘速度；同时把 `updateAim()` 挪到 `update` 里每帧调用，否则箭会斜着飞却一直朝同一个方向指。
4. **对象池**：箭多到影响性能时，把 `destroy()` 换成"回收 + 重置 `remainingLife`"，`launch()` 时从池里取。

---

## 16. 排错对照表

| 症状 | 最可能的原因 | 处理 |
| --- | --- | --- |
| 完全不动，控制台有 TS 报错 | 组件没挂上或脚本编译失败 | 看编辑器下方"控制台"，先解决红色报错 |
| 完全不动，没报错 | 没拖 `visual`，且节点不叫 `Visual` | 手动拖引用 |
| 一按方向键就消失 | 翻转时把 `scale.x` 写成了 0 | 只在方向非 0 时翻转 |
| 能移动但画面空白 | `Sprite.spriteFrame` 是 `null` | 拖一张 `archer_idle_side_0` 进去 |
| 移动时画面停在第一帧 | 每帧重复 `play()` 导致重置 | 用 `currentClip` 去重 |
| 动画播一次就定格 | `Wrap Mode` 是 `Normal` | idle / walk 改成 `Loop` |
| 松开键还在走 | `KEY_UP` 没收到或集合没清理 | 检查 `onDisable` 里的 `clear()` |
| 角色能走出屏幕 | 父节点不是 Canvas / 锚点不是 0.5 | 检查层级与 Canvas 锚点 |
| 斜着走明显更快 | 忘了归一化 | `Math.hypot` 那行不能省 |
| 按 J 没反应 | 剪辑名和 `Clips` 里的名字不一致 | 看控制台 `validateClips` 的警告 |
| 攻击后角色卡住不动 | 攻击剪辑是 `Loop`，收不到 FINISHED | 改回 `Normal` |
| 按 J 只有动作没有箭 | `arrowPrefab` 为空 | 拖 `Arrow.prefab`，见 15.5 |
| 切回待机时人物闪一下消失 | `demo1_idle` 第 0 帧的 spriteFrame 是空的 | 见 14.11，把 `_0` 补到第 0 帧 |
| 动画在编辑器里能播，运行时不动 | 剪辑没挂进 `Animation.clips` | 拖进 Clips 列表 |

---

## 17. 可以继续加什么

按难度从低到高：

1. **攻击生效帧**：在攻击动画的第 N 帧生成一个判定节点，命中范围内的敌人。做法是在 `tryAttack()` 里开一个 `setTimeout` 或自己记时间。
2. **输入缓冲**：攻击动画还没结束就按 J，把这次按键存起来，结束后立刻接上，手感会明显变顺。
3. **受击反馈**：`Sprite.color` 闪红一帧，或者播放 `demo1_hit` 剪辑。
4. **物理模式**：把 `setPosition` 换成 `RigidBody2D.linearVelocity`，让引擎负责碰撞，移动边界改到 `lateUpdate` 里夹。
5. **多角色**：把剪辑名、速度、体型抽成一张数据表，`switchCharacter()` 时统一套用（`assets/scripts/character-kit` 就是这么做的）。

---

## 附：核心公式速查

```
方向 = readAxis(负向键, 正向键)                    // -1 / 0 / 1
单位方向 = 方向 / |方向|                           // |(1,1)| = 1.414
位移 = 单位方向 × speed × deltaTime                // 像素/秒 × 秒 = 像素
中心可达范围 = 半画布 − 半身                        // 360−64=296, 640−64=576
朝向 = 方向 > 0 ? 1 : -1                           // 0 时保持不变
```
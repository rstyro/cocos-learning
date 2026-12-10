# Demo2 实现详解：弓箭、攻速与数量

Demo2 不是 Demo1 的“多写一点”，而是把攻击这套逻辑的**驱动方式换掉了**。这篇文档只讲清楚四件事：为什么要换、换成了什么、数字怎么算、怎么验收。

---

## 一、文件清单

| 文件 | 作用 |
| --- | --- |
| `scripts/Demo2.ts` | 主角控制器：移动、冷却射击、齐射、HUD、调试键 |
| `scripts/Demo2_Arrow.ts` | 单支箭：直线飞行、旋转、命中判定、交还对象池 |
| `scripts/Demo2_Target.ts` | 靶子：按预制体子节点画靶面、扣血、击倒、自动复活 |
| `prefabs/Player2.prefab` | 弓箭手预制体，挂 `Demo2`，引用 `Arrow2.prefab` |
| `prefabs/Arrow2.prefab` | 箭矢预制体，挂 `Demo2_Arrow`，贴图用 `archer_arrow_36x12` |
| `prefabs/Target.prefab` | 靶子预制体，五层圆环结构全在编辑器里配 |
| `Demo2_Scene.scene` | 场景，Canvas 下摆了一个 Player2 和三个 Target 实例 |

动画剪辑复用 `assets/animations/player3/` 里的 `archer_idle`、`archer_walk`、`archer_attack`（12fps，attack 时长 0.667 秒）。靶子是普通预制体，直接摆在场景里，编辑器里所见即所得。

---

## 二、为什么必须换掉“动画驱动”

Demo1 里能不能再射，是由动画说了算的：

```ts
// Demo1
private tryAttack(): void {
    if (!this.animation || this.isAttacking) return;   // isAttacking 挡住了第二次
    this.isAttacking = true;
    this.animation.play(this.attackClip);
    this.scheduleOnce(this.spawnArrow, this.arrowReleaseTime);
}

private onAnimationFinished(): void {
    this.isAttacking = false;                          // 只有动画播完才解锁
}
```

`isAttacking` 唯一的解锁点是 Animation 的 `FINISHED` 事件，也就是**攻速上限 = 1 / 动画时长**。攻击剪辑 0.667 秒，那么最快也就 1.5 发/秒。

想更快会怎样？把间隔压到 0.3 秒，第二次按键时 `isAttacking` 还是 `true`，直接被挡回；等 FINISHED 来了，那一次按键早就过去了。表现出来就是**按了没反应**，运气差一点（连续按）还会让人以为角色卡死。

Demo2 的分工改成这样：

| 职责 | Demo1 | Demo2 |
| --- | --- | --- |
| 能不能再射 | `isAttacking`（动画事件） | `attackCooldown`（自己数秒） |
| 动画的作用 | 决定节奏 | 纯表现，跟着射击走 |
| FINISHED 事件 | 解锁攻击 | 只把 `isAttacking` 复位，让停手后回到 idle |

关键代码只有三行：

```ts
this.attackCooldown -= deltaTime;
if (this.attackCooldown > 0) return;
this.beginShotCycle();
```

动画不再有否决权，攻速就变成了一个可以随便调的纯数字。

---

## 三、动画怎么跟上快攻速

每一轮射击都把攻击剪辑**从头播一次**，同时按间隔缩放播放速度：

```ts
const clipLength = state?.length ?? 0.6;
state.speed = Math.min(4, Math.max(0.4, clipLength / interval));
```

- 间隔 0.6 秒、剪辑 0.667 秒 → 倍速 1.11，播一遍正好一发；
- 间隔 0.15 秒 → 倍速 4.4，被夹到 4 倍，动作快到几乎只剩拉弓放手；
- 间隔比剪辑长（比如 2 秒）→ 倍速 0.33，动作放慢，一个循环仍然对着一发。

夹在 0.4 ~ 4 之间是有意的：再快人眼也看不清，只会变成抽搐；再慢就成慢动作了。

放箭点也要跟着换算，否则快放时箭会比“松手帧”早出来半拍：

```ts
const release = Math.min(this.arrowReleaseTime / speedScale, interval * 0.9);
```

`/ speedScale` 把“剪辑里的第 0.28 秒”换成真实时间；`× 0.9` 是保险，避免间隔太短时这一发的箭还没出去，下一轮就开始了。

---

## 四、一次齐射的几何

`Demo2_Arrow.launch()` 收的是**方向向量**而不是“左/右”，所以散射只是算角度：

```ts
const baseAngle = this.facing > 0 ? 0 : Math.PI;
const stepRad = (this.spreadAngle * Math.PI) / 180;

for (let i = 0; i < count; i += 1) {
    const offset = (i - (count - 1) / 2) * stepRad;
    const angle = baseAngle + offset;
    this.spawnArrow(Math.cos(angle), Math.sin(angle));
}
```

`(i - (count-1)/2)` 让这批箭关于基准方向**对称**：`count = 1` 时偏移是 0，逻辑自动退化成 Demo1 的水平直射；`count = 3` 时偏移是 `-1, 0, +1` 个步长。不需要为单发写任何分支。

朝向左边时基准角是 π，`cos(π + θ) = -cos θ`、`sin(π + θ) = -sin θ`，扇形会整体翻到左侧，上下仍然对称。

### 默认参数是怎么配出来的

出箭点在角色身前 42 像素，靶子摆在 x = 250，所以水平飞行距离约 208 像素：

\[
\tan(18^\circ) \times 208 \approx 67.6
\]

再加上出箭点本身比靶心高 8 像素，三支箭落到靶面上时分别是 y ≈ 8、+75.6、-59.6，正好对上 y = 0、±80 的三个靶子（靶半径 38，判定还额外放宽 6）。

也就是说：**单发打中间，三发打一排**。这就是“加数量”在画面上的验收标准。

---

## 五、对象池

10 发/秒 × 5 支 = 每秒 50 个节点。`instantiate` + `destroy` 在这个量级上产生的 GC 抖动，在手机上会直接变成可见的卡顿。

Demo2 的做法是池化 + 自动回收：

```ts
private readonly arrowPool = new NodePool();
private readonly arrowRecycler = (node: Node): void => {
    if (this.arrowPool.size() < 80) { this.arrowPool.put(node); return; }
    node.destroy();
};
```

箭的三种死法都会走同一个出口：

1. 命中靶子 → `recycle()`；
2. 飞出可视矩形（外扩 60 像素）→ `recycle()`；
3. 存活时间到（默认 1.4 秒）→ `recycle()`。

第 2 条比第 3 条重要：如果只靠 `lifetime`，高攻速时屏幕外会堆着一大片“还活着”的箭，既浪费又看不出问题。判断依据是父节点（Canvas）的 `UITransform` 尺寸，发射时缓存一次。

回收后节点被摘下挂在池上（`parent = null`），不再参与渲染和 `update`；下次 `get()` 出来重新 `setParent` 并复位方向、角度、缩放。`onDestroy` 里要 `arrowPool.clear()`，否则池里的节点不属于 Canvas，场景销毁时管不到它们。

---

## 六、靶子与命中

靶子是一个普通预制体 `Target.prefab`：结构、尺寸、颜色全在编辑器里配，代码不生成任何节点。

| 节点 | UITransform | Graphics 配置 | 渲染方式 |
| --- | --- | --- | --- |
| `Target`（根） | 76×76 | — | 挂 `Demo2_Target`，判定半径 = min(宽, 高) / 2 |
| `RingWhite` | 76×76 | 填充 米白 | `fill()` |
| `RingRed` | 54×54 | 填充 红 | `fill()` |
| `RingWhiteInner` | 34×34 | 填充 米白 | `fill()` |
| `RingBullseye` | 17×17 | 填充 红 | `fill()` |
| `RingEdge` | 76×76 | `lineWidth` 3 + 描边 深灰 | `stroke()` |
| `HpBar` | 64×12 | — | 纯容器，位置 (0, -56)，不画东西 |
| `HpBar/HpFrame` | 64×12 | `lineWidth` 2 + 描边 深灰 | `stroke()` |
| `HpBar/HpBg` | 60×8 | 填充 深灰 | `fill()` |
| `HpBar/HpFill` | 60×8 | 填充 绿/橙/红 | `fill()`，宽度按血量比例 |

`Demo2_Target.drawRings()` 只做一件很薄的事：遍历子节点，把每个 `UITransform` 的尺寸画成一个圆，颜色直接用子节点 `Graphics` 上已经配好的值——`lineWidth > 0` 的走 `stroke()`，其余走 `fill()`。除此之外它不关心靶子长什么样。

为什么要这么"绕"：`cc.Graphics` 的路径（`circle` / `moveTo`）**不参与序列化**，预制体里能存的只有 `lineWidth`、`strokeColor`、`fillColor` 这些样式字段。所以"那一笔圆"必须由代码补上，而结构、尺寸、颜色、层数全部留在编辑器。好处是改大小只拉 `UITransform`，改配色只改 `Graphics`，都不用回头动脚本；判定半径也是从 `UITransform` 量出来的，尺寸只有一个来源，不会和判定脱节。

也正因为路径存不住，组件加了 `@executeInEditMode`：编辑器加载场景或预制体时同样会执行 `drawRings()`，所以**场景视图里能直接看到靶子**，改尺寸、改颜色当场生效；扣血、击倒、复活这些运行时逻辑在编辑器里不会被触发，因为没有箭去撞它。

想再加一层环：在预制体里复制一个 `RingRed`，改宽高和颜色就行，脚本会自动把它画出来。

场景里摆了三个实例：`Target1` (250, 80)、`Target2` (250, 0)、`Target3` (250, -80)，都是在 Canvas 下拖进去的，换位置就是改 `_lpos`。

两个实现上的坑，值得单独记一笔。

### 1. 每层圆环必须是独立节点

`Graphics.fill()` 不会清空已有路径。在同一个 Graphics 上连续 `circle() + fill()`，后一次的填充会把前面画的圆一起重新涂成新颜色，结果就是一坨纯色圆饼。每层圆环各用一个子节点、各有一个 Graphics，路径互相独立，顺序和颜色才可控。

### 2. 击倒不能靠 `active = false`

`scheduleOnce` 挂在组件上，而组件调度器在节点失活时会**暂停**。如果击倒时把节点 `active = false`，复活计时永远不会走，靶子就永久消失了。

所以击倒是把缩放 tween 到 0、保留节点激活状态、用 `down` 标记跳过命中判定，复活计时照常运行：

```ts
tween(this.node).to(0.16, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' }).start();
this.scheduleOnce(this.respawn, this.respawnDelay);
```

### 3. 血条跟着血量走

血条是 `HpBar` 这一组三个薄矩形，位置在靶子下方 56 像素：`HpFrame` 描个框、`HpBg` 铺一条深灰槽、`HpFill` 按比例画彩色填充。框和槽跟血量无关，`onLoad` 里画一次；掉血只重画 `HpFill` 一根。

```ts
const ratio = this.maxHp > 0 ? Math.max(0, Math.min(1, this.hp / this.maxHp)) : 0;
this.hpFill.fillColor = ratio > 0.6 ? 绿 : ratio > 0.3 ? 橙 : 红;
this.paintRect(this.hpFill, ratio);   // rect(-30, -4, 60 * ratio, 8)
```

宽度从左边固定、往右缩，是因为矩形起点固定在 `-30`，只改宽度——锚点居中也不会出现"两头一起缩"的怪相。描边层往里缩了半个线宽，线条不会溢出节点边界。

`maxHp` 是 3 的时候血条只有三格，橙档基本一闪而过就被击倒；把 `maxHp` 调到 5～10，绿→橙→红的过渡才看得完整。

### 命中判定

箭不问“谁在我前面”，而是让**箭尖**去撞所有活靶子：

```ts
const tipX = position.x + this.direction.x * this.tipLength;
const tipY = position.y + this.direction.y * this.tipLength;
```

用箭尖而不是节点中心，是因为箭的贴图是横向的，中心比箭头靠后，用中心判定会明显“打偏了才算中”。

判定本身是最便宜的圆与点：`dx² + dy² <= (r + padding)²`，开方都不做。靶子注册在一个静态数组 `Demo2_Target.all` 里，箭每帧遍历它——靶子只有几个，这比引入物理系统划算得多。

---

## 七、HUD 与调试键

左上角那行字是运行时用 `Label` 拼出来的，不依赖任何预制体：

```
攻速  1.7 发/秒（间隔 0.60s）
每发  3 支    散布  18°
命中  27
[1] 攻速+   [2] 箭数+   [3] 重置
```

| 按键 | 行为 |
| --- | --- |
| `J` / `空格` | 按住连射，松开停 |
| `1` | 射击间隔 × 0.85（夹在 0.08 秒下限之上） |
| `2` | 箭数 +1（上限 9） |
| `3` | 回到开局参数，命中数清零 |

按 `1` 是按乘数降低间隔，所以手感和“攻速提升 15%”是同一个意思；按几次之后间隔会逼近 0.08 秒，那时倍速夹在 4 倍，动画基本只剩抽动的弓弦——这是有意保留的上限，不然连“拉弓”这个动作都没了。

---

## 八、可调参数

`Player2` 节点上 `Demo2` 组件的面板里：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `attackInterval` | 0.6 | 射击间隔，越小越快 |
| `minAttackInterval` | 0.08 | 间隔下限，防止按到出不来箭 |
| `attackSpeedStep` | 0.85 | 按 1 时的乘数 |
| `arrowCount` | 1 | 每发箭数 |
| `maxArrowCount` | 9 | 箭数上限 |
| `spreadAngle` | 18 | 相邻箭夹角（度） |
| `arrowSpeed` | 900 | 箭速，会覆盖预制体上的默认值 |
| `arrowReleaseTime` | 0.28 | 剪辑里的“松手帧” |
| `lockMoveWhenAttacking` | false | 打开就是站桩射 |

`Arrow2` 预制体上还能单独调 `tipLength`（命中点前伸长度）、`hitPadding`（判定宽容度）、`boundaryPadding`（出界回收余量）。

`Target` 预制体上可调 `maxHp`（命中几次击倒）、`respawnDelay`（击倒后多久立起）。靶子的位置、层数、尺寸、配色都在编辑器里改，不用动代码。

---

## 九、验收步骤

1. 打开 `assets/demo2/Demo2_Scene.scene`，Canvas 下应当有 `Player2` 和 `Target1`/`Target2`/`Target3` 三个靶子，右侧一竖排，打开就能看见。
2. 双击 `prefabs/Target.prefab` 进预制体编辑，五个圆环子节点和 `HpBar`（含 `HpFrame`/`HpBg`/`HpFill`）都在，改尺寸或颜色会立刻反映到场景里的三个实例上。
3. 运行：默认 1.7 发/秒、单发，按住 `J`，中间那个靶子被连续命中，**血条一格一格往左缩**，HUD 的“命中”递增。
4. 把 `Target.prefab` 上的 `maxHp` 改成 6 再看：血条从绿掉到橙、再到红，空了才击倒，1.2 秒后满血弹回来。
5. 按两下 `2`（箭数变成 3）：一次齐射三支箭，上下两个靶子也开始掉血；连按三次命中后靶子缩没，1.2 秒后弹回来。
6. 连按 `1` 五六次：攻速肉眼可见地变快，动画也跟着加速；此时再按住 `J`，应当**始终能射出箭**，不会出现按键无反应——这就是和 Demo1 最本质的区别。
7. 按 `3` 回到初始参数，命中数清零。

---

## 十、已知取舍

- **没有伤害数值**：血条反映的是“还能挨几次命中”，不是真实的血量伤害浮动。要做数值成长（攻击力、暴击）应该另开一层，不要塞进 `Demo2.ts`，`takeHit()` 加个 `damage` 参数即可。
- **箭不会插在靶子上**：命中即回收，没有残留。要“钉住”的效果得单独做一个装饰节点，且要注意它不能参与命中判定。
- **散射是均匀的**：`spreadAngle` 固定，没有随机抖动。想要更自然的手感，可以在 `fireVolley()` 里给每个 `offset` 加一点 `Math.random()`，但注意随机值不要影响 `count = 1` 的退化路径。
- **靶面是圆形描边**：没有贴图，也没有序列帧。图形靠 Graphics 现画，好处是零美术资源、改配色改尺寸都很快，坏处是没法做质感（木纹、纸靶、磨损）。真要换成贴图靶，把 `RingWhite` 换成 `Sprite` 即可，`hitTest` / `takeHit` 那套接口原样不动。

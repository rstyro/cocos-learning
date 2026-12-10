# Demo3 实现详解：会寻敌的 AI 弓箭手 BOSS

Demo3 在 Demo2 的基础上，把"站着挨打的靶子"换成了"会走位、会拉弓、会还手"的 AI 弓箭手。玩家从"想打多快打多快"变成"边躲边打"，量血、掉血、倒地复活这套循环也第一次跑通。

代码全部沿用 Demo2 的冷却驱动架构，新增的只是三件事：**阵营名册**、**BOSS 的大脑**、**可复用的血条组件**。

## 一、文件清单

| 文件 | 作用 |
| --- | --- |
| `scripts/Demo3_Combat.ts` | 纯模块（不挂组件）：`Faction`、`Hurtable` 接口、`CombatRegistry` 静态名册 |
| `scripts/Demo3.ts` | 玩家控制器：移动、射程内自动锁敌射击、受伤、倒地复活、HUD |
| `scripts/Demo3_Boss.ts` | BOSS AI：寻敌、走位、拉弓、齐射、二阶段狂暴、复活 |
| `scripts/Demo3_Arrow.ts` | 阵营化箭矢，玩家和 BOSS 共用一份预制体 |
| `scripts/Demo3_HealthBar.ts` | 血条组件，挂在 `HpBar` 容器上，玩家和 BOSS 共用 |
| `scripts/Demo3_RangeRing.ts` | 射程空心圆，挂在 `RangeRing` 节点上，靠 `Graphics` 运行时补画 |
| `prefabs/Arrow3.prefab` | 箭矢（9 个对象） |
| `prefabs/Player3.prefab` | 玩家（47 个对象，含 `RangeRing` 与 `HpBar` 子树） |
| `prefabs/Boss3.prefab` | BOSS（47 个对象，含放大版 `RangeRing` / `HpBar`） |
| `Demo3_Scene.scene` | 场景：Canvas 下挂玩家与 BOSS 两个预制体实例 |

## 二、为什么多一个 `Demo3_Combat` 中间层

如果让箭去 `import` BOSS、让 BOSS 去 `import` 玩家、让玩家再去 `import` 箭，三个文件转一圈就成了循环依赖，Cocos 的模块加载会给你一个 `undefined` 类。

所以把"谁打谁"这件事抽出来，做成一个不认识任何具体类的名册：

```ts
export interface Hurtable {
    node: Node;
    hitTestRadius(): number;
    isTargetable(): boolean;
    takeHit(damage: number): void;
}
```

`Demo3.ts` 和 `Demo3_Boss.ts` 各自在 `onEnable` 里 `CombatRegistry.register('player' | 'enemy', this)`，在 `onDisable` 里注销。箭只问一句"对面阵营现在有谁"，完全不认识类名：

```ts
const victim = CombatRegistry.hitAt(this.faction === 'player' ? 'enemy' : 'player', tipX, tipY, this.hitPadding);
```

好处是加第三个阵营、加友军、加召唤物都不用改箭，也不用改任何一个已有脚本——只要它会 `register` 就行。

> 顺带一个坑：这个项目的 `lib` 是 ES2015，`Array.prototype.includes` 不存在，名册里查重必须用 `indexOf(...) >= 0`。

## 三、一根箭，两个阵营

Demo2 的箭只服务玩家，`launch(dx, dy)` 就够。Demo3 里 BOSS 也要放箭，于是把差异全部收进一个参数对象：

```ts
export interface ArrowLaunchOptions {
    speed?: number;
    faction?: Faction;   // 谁放的
    damage?: number;
    onHit?: (victim: Hurtable) => void;
}
```

同一个 `Arrow3.prefab`，玩家调用时 `faction: 'player'`、速度 950，BOSS 调用时 `faction: 'enemy'`、速度 560。箭自己不知道也不关心是谁放的，它只做三件事：飞、判定、回收。

回收有四个出口，缺一个就会漏对象池：**命中**（打到了才回收，打空继续飞）、**飞满射程**（`traveled >= range`，到射程尽头还没中人就消失）、**出界**（超出 `boundaryPadding` 的屏幕外圈）、**超时**（`lifetime` 到期）。四个出口都走 `setRecycler` 注入的回调，回到同一个 `NodePool`。

### 射程：箭飞多远由发射方决定

箭自己不知道谁是射手，只知道"该飞多远"，所以射程是 `launch()` 的参数：

```ts
arrow.launch(dx, dy, { range: this.attackRange, ... });
```

- 玩家：`attackRange = 700`
- BOSS：`attackRange = 640`，而且这个数**同时**是它"能不能开火"的门槛——不在射程内它根本不放箭。两个地方共用同一个值，规则才不会自相矛盾（否则会出现"站在射程边缘放一支飞得更远的箭"）。

判定顺序是先命中、再判射程：正好卡在射程尽头上打中的箭，算它中。射程到了就直接回收节点（不做淡出），因为箭是池化复用的，异步淡出容易在节点被取走重用时露出残影。

命中判定用的是**箭尖**而不是箭心：`tipLength` 沿飞行方向偏移后取点，再叠一个 `hitPadding` 容差，这样贴脸射也不会"箭穿过去了却没掉血"。

## 四、BOSS 的脑子

`update` 的顺序是有讲究的，改之前先看懂这三行：

```ts
this.tickAttack(deltaTime);   // 冷却永远先走
if (this.isAttacking) return; // 拉弓期间不位移、不换动画
```

**冷却不能因为"正在拉弓"就停**。否则 BOSS 一边拉弓一边把冷却冻住，实际射速会比配置慢一大截，而且会出现"刚放下弓立刻又抬手"的节奏断层。冷却先走、位移后走，节奏才跟参数表对得上。

### 1. 距离分三档

BOSS 不是直冲脸，它有自己的舒适区（`keepDistance` ± `distanceSlack`）：

- **太远**（> 370）：朝玩家直线逼近
- **太近**（< 230）：倒退拉开
- **刚好**（230 ~ 370）：侧向绕圈

绕圈那一段是 `sin(strafePhase * 0.7)` 决定方向的正负，所以它会缓慢地、来回地转着圈找角度，而不是像电风扇一样匀速转。横移速度只给 0.45 倍，看着像"试探"而不是"贴脸乱窜"。

位置最后会被 `node.parent` 的 `UITransform` 夹在场地内（留 `ARENA_MARGIN` 边距），不然它会一边追一边走出屏幕。

**这条带子会被射程夹住**，这是踩过的坑：把 `attackRange` 从 640 调到 300 后，BOSS 会一直打不到人。原因是舒适区上限仍然是 370，比射程大；而侧向绕圈只有切向分量、没有径向修正，半径一旦停在 350，距离就永远是 350——它认为"在带内不用靠近"，同时"超出射程不开火"，于是绕着玩家转圈不动手。

现在的算法是让舒适区跟着射程缩：

```ts
const desired = Math.min(this.keepDistance, this.attackRange * 0.75);
const slack = Math.min(this.distanceSlack, desired * 0.3);
```

取 0.75 而不是 1.0，是给拉弓那 0.3 秒留余量——松手时玩家可能已经又退开一截，贴着射程边缘开火大概率落空。改完后的对照：

| `attackRange` | 舒适区 | 是否在射程内 |
| --- | --- | --- |
| 300 | 157 ~ 293 | 是 |
| 400 | 230 ~ 370 | 是 |
| 640（默认） | 230 ~ 370 | 是 |

也就是说：射程 ≥ 400 时行为与原来完全一致，只有把射程压到 400 以下，BOSS 才会自动改打贴身战。

### 2. 朝向靠镜像，靠不靠得住看 `facing`

`facing` 只取 ±1，靠 `visual.setScale(facing, 1, 1)` 翻转贴图。翻的是 `Visual` 子节点而不是根节点——根节点缩放到 0 会被判定为"倒地"，两者不能混用。

朝向有四个同步点，缺一个都会出现「箭往左飞、人朝右」：

0. **开局**（`onLoad`）：预制体里 `Visual` 的缩放是 `(1,1,1)`，而 `facing` 初值是 `-1`。两者天然不一致，所以要主动写一次，否则贴图会一直朝右，直到玩家第一次绕到它右边再回来——那时才"突然镜像"，看起来像修好了又像没好。
1. **走位时**（`updateMovement`）：按玩家相对位置翻。
2. **拉弓期间**（`update` 的 `isAttacking` 分支）：不位移，但仍然翻——抬手到松手有近 1 秒，玩家足够绕到另一侧。
3. **松手那一帧**（`fireVolley`）：用归一化后的 `aimX` 再对一次，这才是箭真正飞出去的方向，是权威值。

另外 `applyFacing` 是**每帧都写 `setScale`**，而不是"值变了才写"。写同值不会触发重排，但能保证 `facing` 这个数和贴图实际朝向永远等价——一旦允许两者不同步，就总会有一个窗口露馅（开局、复活、被登录状态覆盖都算）。

注意第 2 点是"看着像在瞄"，第 3 点是"确实打向那边"，两者都要有：只有第 3 点，抬手一秒里身体是僵的；只有第 2 点，松手瞬间玩家刚好换边就又会错一帧。

### 3. 松手那一帧才取朝向

这是让玩家"能躲"的关键。拉弓的瞬间只锁动画，真正算方向是在 `fireVolley()` 里重新取玩家位置：

```ts
aimX = playerPosition.x - position.x;
aimY = playerPosition.y - position.y;
```

也就是说，从抬手到放箭有 `arrowReleaseTime` 这段窗口（0.3 秒起步），玩家横移就能把这轮齐射甩空。如果没有这个延迟、抬手瞬间就把方向定死，BOSS 的箭就是必中的，躲无可躲。

### 4. 二阶段狂暴

血量掉到 `maxHp * enrageThreshold`（默认 50%）以下时进狂暴：箭数从 1 变 3，间隔乘 0.72。只有一次，不会反复进出。判定在 `takeHit` 里做，掉血那一刻就翻脸，比下一帧再查更跟手。

## 五、玩家侧的变化

Demo2 的玩家"朝向决定出箭方向"，Demo3 改成**射程内自动锁敌**：BOSS 进了 `attackRange` 就取指向它的向量当出箭方向，出了射程（或没有 BOSS、BOSS 已倒地）就退回朝向水平直射。扇形几何原封不动——`baseAngle` 换成瞄准角，`(i - (count - 1) / 2) * step` 那段照样对称展开。

为什么锁敌要挂在射程上：射程外的箭本来就飞不到，还硬拐向 BOSS，画面上就是"人朝左、箭莫名往右上方飘出去然后半路消失"。把锁敌的开关和圈画的那个半径绑成同一个数，玩家看到圈就知道"站进来才会自动瞄"。

`updateAim` 里还有一处顺序讲究：**先更新 `facing`，再算瞄准**。射程外要用"这一帧"的朝向当出箭方向，如果先算瞄准再翻转朝向，转身的那一帧箭会按上一帧的方向飞出去。

受伤做了两道保险：

- `invulnerableTime = 0.45`：一次受击后短暂无敌。狂暴态的 BOSS 一轮三连齐射，如果三支都能结算，玩家会被一发带走，这个 0.45 秒刚好让它只吃到一支。
- 倒地后 `reviveDelay = 1.6` 秒原地满血复活，复活瞬间再给一小段护体（`REVIVE_GUARD`），避免刚站起来就被贴脸补刀。

倒地用的是**缩放归零 + 补间**，不是 `active = false`。这一点和 Demo2 的靶子同源：节点失活会连调度器一起暂停，`scheduleOnce(revive)` 就永远等不到，角色会永久躺平。

## 六、血条：一份组件，两个使用者

`Demo3_HealthBar` 挂在 `HpBar` 容器节点上，按名字找三层子节点：

```
HpBar     ← 本组件
├─ HpFrame  描边外框（Graphics，lineWidth 2，填充透明）
├─ HpBg     深色底槽
└─ HpFill   血量填充（按比例改宽度）
```

- 尺寸读 `UITransform`，颜色读子节点 `Graphics`，所以玩家血条 64×12、BOSS 血条 110×14 用同一份代码。
- 三档配色：> 55% 绿、25% ~ 55% 橙、< 25% 红。看着血条变色就知道还剩多少，不用读数字。
- 脚本里带 `@executeInEditMode` 和 `previewRatio`，在编辑器里拖数值就能看到血条长短，不用跑起来。
- `Demo3.ts` / `Demo3_Boss.ts` 都写了兜底：`healthBar` 没拖就 `getChildByName('HpBar')` 找一次。所以场景里不需要为它写引用重映射，换预制体也不容易拖挂。

BOSS 死了以后血条跟着缩到 0（因为整个根节点在缩放），复活时 `syncBar()` 拉回满格。

## 七、预制体与场景

`Player3` / `Boss3` 都以 `Player2` 为模板派生，结构一致，差别只在参数和血条尺寸：

```
Player3 / Boss3
├─ RangeRing    射程圈（cc.Graphics + Demo3_RangeRing）
├─ Visual       贴图 + cc.Animation（idle / walk / attack 三段）
└─ HpBar        血条容器（Demo3_HealthBar）
   ├─ HpFrame
   ├─ HpBg
   └─ HpFill
```

`RangeRing` 被插在 children 的第 0 位，是为了让它先绘制、压在角色背后；放到 `Visual` 后面会盖住脚，看着像站在一个圈上。

`Boss3` 的根 `UITransform` 放大到 130×130（玩家是 100×100），这样 `hitTestRadius()` 天然更大，箭更容易糊上去——BOSS 本来就是个更大的靶子。

场景 `Demo3_Scene` 里 Canvas 下挂了三个孩子：`Camera`、`Player3` 实例（-240, -60）、`Boss3` 实例（220, 100）。两个都是**预制体实例**，改预制体会直接反映到场景，位置靠 `CCPropertyOverrideInfo` 覆盖。

> 编辑器里改参数最省事的路径：双击 `Player3.prefab` 直接改组件面板，或者在场景里选中实例、在属性检查器里改（会写成 override）。改完记得保存，否则下次重载会回到预制体的值。

### 射程圈为什么非得脚本补画

组件面板里只能给 `cc.Graphics` 设颜色和线宽，**画了什么并不进预制体**——路径是运行时数据，`lineWidth` / `strokeColor` 这些属性序列化，但 `moveTo` / `lineTo` 的轨迹不会。所以只在编辑器里拖一个 Graphics 出来，运行起来是空白的。

`Demo3_RangeRing` 干的活就是补这段：`onLoad` / `onEnable` 各画一次，96 段折线拼成一个圆，`setRadius()` 改半径时重画。这和 demo2 靶子那套是同一个约束下的同一个解法。

为什么不画实心圆：实心圆会把地面和箭都糊住，空心环只走一圈描边，压在最底层只画个边界，既能读距离又不挡视线。半径直接用 `attackRange`，不单独开一个 `radius` 字段对外——否则改射程忘了同步圈，圈就成了骗人的。

### 开关：`showRangeRing`

两个角色各有一个布尔属性 `showRangeRing`（默认 `true`），在预制体的脚本组件面板里勾选，`onLoad` 时调用 `setRingVisible()` 切换节点显隐。关掉以后箭照样在射程尽头消失，只是不再有视觉提示。

想快速比对"有圈 / 无圈"的手感，不用改代码：运行中在属性检查器里改这个勾选值不会生效（`onLoad` 只跑一次），要运行时改得走脚本——直接 `this.rangeRing.setRingVisible(false)` 即可，`setRadius` 同理，随时可用。

| 参数 | 玩家 | BOSS | 说明 |
| --- | --- | --- | --- |
| `showRangeRing` | `true` | `true` | 是否显示射程圈 |
| 圈半径 | 700 | 640 | 由 `attackRange` 自动带入，不单独配 |
| 圈颜色 | (122,214,255,70) | (255,110,110,70) | 低透明度的青 / 红，区分敌我 |

## 八、可调参数

**玩家（Player3）**

| 参数 | 值 | 说明 |
| --- | --- | --- |
| `maxHp` | 100 | 血量 |
| `speed` | 260 | 移动速度 |
| `attackInterval` | 0.6 | 基础射击间隔（秒） |
| `minAttackInterval` | 0.08 | 连按 `1` 能压到的下限 |
| `attackSpeedStep` | 0.85 | 每按一次 `1` 的乘数 |
| `arrowCount` / `maxArrowCount` | 1 / 9 | 每轮箭数与其上限 |
| `spreadAngle` | 14 | 扇形总散布（度） |
| `arrowSpeed` / `arrowDamage` | 950 / 12 | 单箭速度与伤害 |
| `attackRange` | 700 | 射程：箭飞到这个距离还没中人就消失 |
| `showRangeRing` | true | 是否显示脚边的射程空心圆 |
| `invulnerableTime` | 0.45 | 受击后的无敌时间 |
| `reviveDelay` | 1.6 | 倒地到复活的秒数 |

**BOSS（Boss3）**

| 参数 | 值 | 说明 |
| --- | --- | --- |
| `maxHp` | 300 | 血量（约 25 箭） |
| `moveSpeed` | 150 | 走位速度 |
| `keepDistance` / `distanceSlack` | 300 / 70 | 舒适区中心与容差；两者都会被 `attackRange × 0.75` 夹住 |
| `attackRange` | 640 | 开火门槛，同时就是它箭的射程 |
| `attackInterval` | 1.5 | 射击间隔 |
| `arrowCount` / `enragedArrowCount` | 1 / 3 | 常态与狂暴箭数 |
| `spreadAngle` | 10 | 狂暴三连的散布 |
| `arrowSpeed` / `arrowDamage` | 560 / 10 | 慢箭、伤害可躲 |
| `enrageThreshold` | 0.5 | 狂暴触发血量比例 |
| `respawnDelay` | 3 | 被击败后重生的秒数 |
| `showRangeRing` | true | 是否显示脚边的射程空心圆 |

**箭（Arrow3）**

| 参数 | 值 | 说明 |
| --- | --- | --- |
| `speed` | 950 | 默认速度，实际由发射方覆盖 |
| `lifetime` | 1.6 | 超时回收 |
| `tipLength` | 14 | 命中判定取箭尖的偏移 |
| `hitPadding` | 6 | 判定容差 |
| `boundaryPadding` | 60 | 出界回收的外圈距离 |
| `maxDistance` | 0 | 默认射程，0 表示不限；实际由发射方的 `attackRange` 覆盖 |

## 九、验收步骤

1. 编辑器里右键 `assets/demo3` 文件夹 → **重新导入**（手写资源需要一次主动导入）。
2. 确认 `prefabs` 下三个预制体图标正常、双击 `Player3` 能看到 `Visual` 与 `HpBar` 两个子节点。
3. 双击 `Demo3_Scene.scene` 打开，Canvas 下应看到 `Camera`、`Player3`、`Boss3`。
4. 运行：
   - BOSS 应该会主动靠近到 300 左右的距离，然后缓慢绕圈；
   - 抬手 0.3 秒后放箭，你横向移动能甩掉；
   - BOSS 走进你的射程圈后按 `J`，箭会自动拐向它（哪怕你朝反方向走）；
   - 站在射程圈外朝 BOSS 方向按 `J`，箭笔直朝你面朝的方向飞、不追人；
   - 双方血条都会掉，BOSS 掉到一半变红并开始三连齐射；
   - 你被打死会在原地满血复活，BOSS 被打死 3 秒后回到出生点；
   - 拉开距离朝空地射一发：箭飞到约 700 像素处就消失，不会一直飘到屏幕外（玩家射程改小到 300 更容易看清）。
5. 手感调试：按 `1` 提攻速、`2` 加箭数、`3` 全部重置。
6. 射程圈：两个角色脚边各一圈空心环（玩家青、BOSS 红）。把 `attackRange` 改小重进，圈会跟着缩；把 `showRangeRing` 勾掉重进，圈消失但箭仍在射程尽头消失。

## 十、已知取舍

- **箭的命中是箭尖采样**，不是连续碰撞体。速度拉到 1500 以上时，极端情况会从两个判定圆之间的缝里"跳"过去。真要做精确就得上线段与圆的相交检测。
- **射程到点直接回收节点、不做淡出**：箭是池化复用，异步淡出会在节点被重新取走时露残影。
- **射程圈不是反走样圆**，96 段折线在半径 700 时肉眼看不出来，但把半径拉到 2000 以上会看到多边形边。段数在 `segments` 里，按需加。
- **BOSS 的走位没有避障**，只有一个外框夹取。场地里如果加掩体，得另写一层寻路。
- **只有双方各一个**。名册虽然是"多对多"设计，但 `Demo3_Boss.current` 是静态单例，HUD 也只读它。要加小怪得把 HUD 改成遍历名册。
- **狂暴只进不出**，不可逆。如果想让 BOSS 有"回血脱战"的行为，得加回血和状态回退。

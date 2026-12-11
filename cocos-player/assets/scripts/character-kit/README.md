# 自动战斗角色框架（三层）

面向「两队自动战斗」的结构：**表现层只管动，战斗层只管生死，职业脚本管决策**。

```
assets/scripts/
├── character-kit/     表现层：走、放动画、切状态。不认识阵营与 HP
├── combat-kit/        战斗层：阵营、血量、索敌、判定胜负
├── characters/        职业：每个职业一份脚本 + 攻击方式
└── battle/            演示：阵容模板、单位工厂、占位美术、结算
```

依赖方向是单向的：

```
characters  ──►  character-kit
     └────────►  combat-kit

combat-kit  ──►  character-kit（只调用 die / notifyDamaged）
character-kit ──►  谁都不依赖
```

`character-kit` 单独拷到任何项目都能跑；`combat-kit` 可以单独给塔防、回合制用。

---

## 一、一个单位由什么组成

| 组件 | 层 | 作用 |
| --- | --- | --- |
| `CombatUnit` | 战斗 | 阵营、HP、攻击力、攻速、射程、死亡 |
| `CharacterConfig` | 表现 | 播什么剪辑、攻击生效帧在哪 |
| `CharacterMotor` | 表现 | 位移、朝向翻转、边界 |
| `CharacterAnimationController` | 表现 | 播动画、广播「播完了」 |
| `CharacterBehavior` 子类 | 职业 | 索敌、走位、出手（**每职业一份**） |
| `CharacterController` | 表现 | 总装，每帧驱动状态机与职业脚本 |

组件添加顺序：`CombatUnit` → 表现三件套 → 职业脚本 → `CharacterController`。
控制器 `onLoad` 时就要绑定行为和单位，所以它必须最后加。

---

## 二、加一个职业

三步，不动框架任何代码。

**1. 写脚本**（放在 `characters/`）

```ts
@ccclass('MageBehavior')
export class MageBehavior extends CombatBehaviorBase {
    protected onSetup(): void {
        this.strategy = 'farthest';   // 专打后排
    }

    protected onAttackHit(target: CombatUnit, phaseIndex: number): void {
        target.takeDamage(this.unit.attack, this.unit);
        // 想放范围法术就用 this.unit.battle.getEnemies(this.unit)
    }
}
```

`CombatBehaviorBase` 已经给了：冷却计时、索敌、追到射程内、停步、出手、生效帧结算。
子类只需要回答「打谁」和「打中之后发生什么」。

想改**走位**（比如远程挨近了要后撤），重写 `updatePosition(target, distance, dt)` 就够了。
它只决定这一帧往哪挪，伤害判定仍然由基类统一处理——弓箭手的风筝就是这么加的，
`onAttackHit()` 一行没动。

**2. 配数值**：在预制体（或演示里的职业表）填 `maxHp / attack / attackInterval / range / moveSpeed`。

**3. 想加独特机制**（冲刺、吟唱、二阶段）就在脚本里 `this.controller.registerState('cast', () => new CastState())`，
状态名自己定，框架不认识它也没关系。

---

## 三、三种攻击方式怎么写

| 职业 | 做法 | 为什么这样写 |
| --- | --- | --- |
| 剑士 | 生效帧直接 `takeDamage`，扫射程内所有敌人 | 近战命中判定就是「现在、范围内」 |
| 弓箭手 | 生效帧 `ArrowProjectile.spawn(...)`，命中时才结算；冷却中敌人贴近就后撤 | 箭在飞是玩法：目标可能中途死掉；后撤只改走位，不改结算 |
| 刺客 | 只打最近的，靠移速贴身；`dashRange` 填 0 就是纯走位 | 跨排补刀会让开场变成“秒对面后排”，节奏直接崩 |

差别全在 `onAttackHit()` 里，公共流程一行都不用改。

---

## 四、事件

表现层：`controller.events`

| 事件 | 时机 |
| --- | --- |
| `StateChanged` | 状态切换（`from` 首次为 null） |
| `AttackBegin` | 进入攻击动作 |
| `AttackRelease` | 生效帧，多段攻击按段触发，带 `phaseIndex` |
| `AttackEnd` | 攻击收招或被中断 |

战斗层：`unit.events` / `battle.events`

| 事件 | 时机 |
| --- | --- |
| `Damaged` | 受伤，带 `amount / remain / source` |
| `Died` | 死亡 |
| `BattleEnd` | 一方全灭，带 `winner`（平局为 null） |

接血条、飘字、音效都挂在这两个通道上，不要去改职业脚本。

---

## 五、跑起来

1. 新建 2D 场景（自带 Canvas + Camera）。
2. 在 Canvas 下建一个空节点，挂 `BattleDemo`。
3. 运行：两队各 3 个职业互相追杀，一方全灭后在控制台打印结算。

`BattleDemo` 用代码建单位，是为了把「一个单位需要哪些组件」写在明处；
接口稳定后把 `spawnUnit()` 换成 `instantiate(prefab)` 即可，三层代码都不用改。

打起来之后能看到三层各自的东西：

| 现象 | 来自哪里 | 怎么调 |
| --- | --- | --- |
| 身体闪白 0.08 秒 | `UnitView.flash()` | 改 `FLASH_DURATION` |
| 被打退 12 像素 | `CharacterMotor.applyRecoil()` | 改 `HitFeedback.knockbackDistance` |
| 冒 `-16` 伤害数字 | `DamagePop.spawn()` | 改颜色/字号，或关掉 `showDamageNumber` |
| 一方全灭弹「X 队胜 · 点击重开」 | `BattleDemo.showResult()` | 改 `autoRestartDelay` 可自动重开 |

击退写在 `CharacterMotor` 里而不是写进职业脚本，是因为它属于「位置」这件事：
AI 只管走向目标，被推一下不该打断追击逻辑，两者叠加执行。
伤害数字挂在战场节点而不是单位节点上，否则会跟着单位一起漂移。

### 从占位方块换成真角色

单位结构已经收进 `UnitFactory`，换成美术只有两步：

1. 做一个单位预制体，组件顺序照这个来（**顺序不能换**，控制器要在最后）：
   `CombatUnit → CharacterConfig → CharacterMotor → CharacterAnimationController → 职业脚本 → CharacterController`。
2. 把预制体拖进 `UnitEntry.prefab`，并把同一条的 `placeholderArt` 关掉（否则方块会盖住 Sprite）。

`UnitEntry` 就是阵容表：一条一个职业，数值和预制体写在同一条里。`BattleDemo.entries` 留空时用 `BUILTIN_ENTRIES`。

预制体如果已有 `CharacterController`，工厂只检查不缺组件、不做二次绑定——因为重新绑定会让职业脚本重复订阅攻击事件，伤害翻倍。

---

## 六、设计上刻意不做的事

- **不做「换角色」**：自动战斗只有生成与死亡，没有换人。旧的角色表与切换逻辑已删除。
- **不做网格/寻路**：横版一对一追击，`moveToward` 就够了；上战棋再引入寻路。
- **不做对象池**：箭矢目前即时销毁，量大时在战斗层接管（`ArrowProjectile.spawn` 是唯一入口）。
- **不做技能系统**：现在「技能」就是职业脚本里的一个分支；等有三个以上职业共用同一套技能数据再抽象。
- **不做存档**：单位是纯运行时对象，序列化交给项目。

---

## 七、下一步建议（按性价比排序）

1. **把三个职业做成预制体资产**：结构路径已经打通（`UnitEntry.prefab` + `UnitFactory`），只差在编辑器里拖出三个 Prefab。
2. **出生与死亡动画**：`DeadState` 已接 `deathClip`，配好剪辑即可；出生可以加一个 0.3 秒的落地缩放进场。
3. **数值表外置**：`BUILTIN_ENTRIES` 里的数值可以搬到 JSON / 表格，方便策划反复调。
4. **对象池**：箭矢目前即时销毁，量大时在 `ArrowProjectile.spawn` 这个唯一入口接池子。
5. **战斗加速与暂停**：给 `CharacterController` 和箭矢加一个全局 `timeScale`，方便调参时快进。

---

## 八、已知限制

- 旧单机 demo 的 `Player.prefab`、`Main.scene`、`ui/` 面板已随架构移除，场景里可能留下「脚本缺失」占位，删掉即可。
- 边界算法假定视觉节点锚点居中；非居中锚点会差半个身位。
- 没有动画剪辑时逻辑照跑，只在控制台提示一次（占位单位可以完全没有美术）。
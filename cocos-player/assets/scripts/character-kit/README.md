# character-kit —— 可直接复用的 2D 角色控制模块

一套自己写的 2D 角色控制：状态机 + 键盘输入 + 移动/翻转 + 序列帧动画 + 可插拔能力（放箭、挥剑判定等）+ 多角色切换与换人接口。

特点：**核心代码里没有任何"弓箭""剑"之类的具体战斗字眼**，战斗表现全部走能力插槽，所以整个 `character-kit` 目录可以原样复制到别的项目，只改 `CharacterRoster.ts` 一张表就能跑。

---

## 1. 目录结构

```
character-kit/
├── CharacterTypes.ts               状态名、移动模式、输入接口、上下文接口
├── CharacterConfig.ts              挂在角色上的配置组件（剪辑、速度、攻击节奏）
├── CharacterProfile.ts             单个角色的数据描述（interface）
├── CharacterRoster.ts              ★ 角色数据表：唯一需要按项目改的文件
├── KeyboardCharacterInput.ts       键盘输入 → moveX / moveY / 攻击信号
├── CharacterMotor.ts               移动、朝向翻转、物理/Transform 两种模式
├── CharacterAnimationController.ts 动画播放、剪辑切换、结束回调
├── CharacterAbility.ts             能力基类：三个攻击钩子
├── CharacterState.ts               状态基类
├── CharacterStateMachine.ts        状态机
├── CharacterController.ts          总控制器：装配组件、应用角色数据、驱动状态机
├── states/
│   ├── IdleState.ts
│   ├── WalkState.ts
│   └── AttackState.ts
└── abilities/
    ├── ArrowLauncher.ts            弓箭能力（可删）
    └── ArrowProjectile.ts          飞行箭矢（可删）
```

---

## 2. 核心设计：能力插槽

这是整套模块能做到"弓箭手射箭、剑士不射箭"而不写一个 `if` 的关键。

状态机在攻击动作的三个固定时间点广播钩子，谁在听谁就动：

| 钩子 | 触发时机 | 弓箭手的用法 |
| --- | --- | --- |
| `onAttackBegin` | 进入攻击状态 | 把箭搭到弓上（显示待发箭节点） |
| `onAttackRelease` | 攻击进行到 `attackReleaseTime` 秒 | 生成箭矢，按朝向飞出 |
| `onAttackEnd` | 攻击结束或被中断 | 收起待发箭（幂等） |

一个能力在某角色身上是否生效，由数据表决定：

```ts
// CharacterRoster.ts
{ key: 'archer', abilities: ['arrow'], ... }   // 弓箭手：启用
{ key: 'knight', abilities: [],       ... }   // 剑士：全部关闭
```

切换角色时 `CharacterController` 会遍历节点上所有 `CharacterAbility`，`abilityKey` 命中就 `enabled = true`，否则 `enabled = false`。被 disable 的组件不参与任何生命周期，自然不会误放箭。

> 为什么用字符串 `abilityKey` 而不是类名？因为构建压缩后类名会被改，字符串不会。

---

## 3. 复用到新项目的步骤

1. **复制目录**：把 `assets/scripts/character-kit/` 整个（含所有 `.ts.meta`）拷到新项目的 `assets/scripts/` 下。带 `.meta` 一起拷，uuid 就不会变。
2. **准备动画剪辑**：给角色的 `Visual` 节点加 `cc.Animation`，把 idle / walk / attack 剪辑拖进它的「剪辑列表」。`CharacterController` 是按**剪辑名**去这个列表里找的。
3. **搭预制体**：在角色根节点上挂这几个组件——
   - `CharacterConfig`（填三个剪辑，或留空让控制器按角色表填）
   - `CharacterMotor`（拖入 `Visual` 作为翻转目标；自带屏幕边界限制）
   - `CharacterAnimationController`（拖入同一个 `Animation`）
   - `KeyboardCharacterInput`
   - `CharacterController`（把上面几个拖进去）
   - 需要放箭的角色再加 `ArrowLauncher`
4. **改角色表**：编辑 `CharacterRoster.ts`，每个角色填 `key / displayName / 剪辑名 / speed / attackDuration / attackReleaseTime / abilities / visualScale`。
5. **接换人 UI**（可选）：场景里任意脚本调 `controller.switchCharacter(profile)` 即可，加载失败会 reject。本项目的 `assets/scripts/ui/CharacterTabs.ts` 是一个参考实现（tab 顺序 = 角色表顺序）。

只用近战角色时，把 `abilities/` 目录和 `index.ts` 里最后两行导出删掉即可，其它文件不用动。

---

## 4. 新增一个角色

只改 `CharacterRoster.ts`，往数组里加一项：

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

再把三个剪辑加进 `Visual` 的动画剪辑列表，换个 tab 按钮就完事。状态机、输入、移动、动画代码一行都不用改。

> `idleClipPath` 填 `'shaman_idle'` 或 `'player/sharman/shaman_idle'` 都行：控制器只取最后一段作为剪辑名去剪辑列表里找，找不到才会把它当 `assets/resources` 下的路径去 `resources.load`。

---

## 5. 新增一种能力（以剑士挥剑判定为例）

```ts
import { _decorator } from 'cc';
import { CharacterAbility } from '../CharacterAbility';
import type { ICharacterContext } from '../CharacterTypes';

const { ccclass } = _decorator;

@ccclass('MeleeSlash')
export class MeleeSlash extends CharacterAbility {
    /** 必须和角色表 abilities 里的字符串一致 */
    public readonly abilityKey = 'melee';

    /** 攻击生效瞬间：开一个判定框，命中范围内的敌人 */
    public onAttackRelease(context: ICharacterContext): void {
        // 例如： PhysicsSystem2D 查询一个圆，或用触发器节点开关
        console.log('挥剑判定，朝向', context.motor.currentFacing);
    }
}
```

然后把剑士的 `abilities` 改成 `['melee']`。状态机不需要认识 `MeleeSlash`，`AttackState` 也不用改。

---

## 6. 角色表字段说明

| 字段 | 说明 |
| --- | --- |
| `key` | 唯一标识，切换、存档用它 |
| `displayName` | 显示名，可同步到 tab 文字 |
| `idleClipPath / walkClipPath / attackClipPath` | 剪辑标识；`null` 表示沿用预制体上已配好的剪辑 |
| `speed` | 移动速度，单位是节点坐标/秒 |
| `attackDuration` | 攻击兜底时长（秒）。正常情况下以动画 FINISHED 事件为准，这里只防卡死 |
| `attackReleaseTime` | 攻击"生效瞬间"（秒），从攻击动画开头算；远程填松手帧，近战填砍到位帧 |
| `abilities` | 启用的能力 `abilityKey` 列表，空数组 = 纯近战 |
| `visualScale` | 根节点缩放，用来对齐不同尺寸贴图的视觉身高 |

---

## 7. 攻速与箭数（可实时调）

两个参数是运行时可改的，改完下一发攻击就生效：

| 参数 | 位置 | 含义 |
| --- | --- | --- |
| `attackSpeedScale` | `CharacterConfig` | 攻速倍率。1 = 原速，2 = 动作、放箭时机、收招全部快一倍（攻击动画播放速度同步加速） |
| `arrowsPerShot` | `ArrowLauncher` | 每次攻击射几支箭，1 = 单发 |
| `spreadAngle` | `ArrowLauncher` | 多发时的总散射角度，3 发 + 20 度 = -10 / 0 / +10 度 |

`attackDuration`、`attackReleaseTime` 这两个时间**始终按剪辑内时间理解**：`AttackState` 会把真实经过时间乘上攻速再和它们比较，所以调攻速不需要改这两个秒数。

想集中在一处调，可以用 `assets/scripts/ui/CombatTuner.ts`（调试面板，可整个删除）。它自己**不创建任何节点**，面板在编辑器里搭普通 UI，然后把四个 EditBox 拖进组件的 `arrowsInput / spreadInput / speedInput / moveInput` 即可：箭数 / 散射角 / 攻速 / 移速，边输入边生效，失焦会把越界值纠正回合法范围。移速填 0 表示跟随角色表（换人时用该角色自己的速度），填大于 0 就固定成这个值。

---

## 8. 走不出屏幕（移动边界）

`CharacterMotor` 自带边界限制，默认开启，不用写代码：

| 属性 | 含义 |
| --- | --- |
| `limitToScreen` | 是否把角色限制在父节点（`Canvas`）的可视矩形内，默认 `true` |
| `screenPadding` | 边缘额外留白（像素），想让人物离边框远一点就调大 |

实现方式：`onLoad` 用父节点的 `UITransform` 算出可视矩形（720×1280 就是 x ∈ [-360, 360]、y ∈ [-640, 640]），再扣掉 `Visual` 自己占的半个身位，得到角色**中心点**能到的范围；`Transform` 模式在移动时夹住坐标，`Physics` 模式在 `lateUpdate` 里夹一次并清零水平速度。`Canvas` 尺寸变化（不同分辨率）会自动重算，想手动刷就调 `refreshBounds()`。

要限制成非屏幕区域（比如只能在地面那条带里走），改 `computeBounds()` 里的那四个上下限即可，别在状态机里判。

---

## 9. 常见坑

- **剪辑找不到**：`resources` 包只包含 `assets/resources` 下的资源。剪辑放在 `assets/animations` 时必须登记进 `Visual` 的 `Animation` 剪辑列表，否则运行时报 `Bundle resources doesn't contain ...`。报错日志里会打印当前列表已有的剪辑名，可直接对照。
- **攻击动画不结束**：attack 剪辑的 `Wrap Mode` 必须是 `Once`，`Loop` 会永远收不到 FINISHED，只能靠 `attackDuration` 兜底。
- **序列帧播放速度**：在动画编辑器里调 `Sample`（每秒帧数），例如 8 帧 / 0.625 秒 = `Sample = 12.8`，或用 `Sample = 8` 得 1 秒。
- **不要给 `Visual` 加 position 轨道**：位置由 `CharacterMotor` 管，动画也改位置会互相打架。
- **换人后体型突变**：给每个角色配不同的 `visualScale`。
- **预制体里残留旧字段**：从旧版本升级上来的 `Player.prefab` 可能还存着 `arrows`、`hasRangedAttack`、`arrowReleaseTime` 这些已删除的序列化字段。Cocos 会直接忽略它们，不影响运行，重新保存一次预制体即会清掉。
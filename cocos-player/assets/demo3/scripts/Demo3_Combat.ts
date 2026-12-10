import { Node } from 'cc';

/**
 * Demo3_Combat
 * ------------------------------------------------------------
 * 战斗的"公共契约"。这个文件不挂组件，只放类型和一张登记表。
 *
 * 为什么要单独拆一个文件
 * ------------------------------------------------------------
 * Demo2 里箭只需要认识靶子，`Demo2_Arrow` 直接 import `Demo2_Target` 就够了。
 * Demo3 不行：玩家的箭要打 BOSS，BOSS 的箭要打玩家，BOSS 还要知道玩家在哪。
 * 如果让 `Demo3_Arrow` 同时 import 玩家和 BOSS，就是循环依赖
 * （玩家 import 箭，箭 import 玩家），编译能过但运行时容易拿到 undefined。
 *
 * 所以中间加一层登记表：双方各自登记自己的阵营，箭只认识"对面阵营里有谁"，
 * 谁也不认识谁的具体类。
 */

/** 阵营。箭矢靠它决定该去撞哪一边。 */
export type Faction = 'player' | 'enemy';

/**
 * 能挨打、能被瞄准的东西。玩家和 BOSS 都实现这套接口。
 *
 * 只暴露箭矢真正需要的三件事，别的一概不暴露——
 * 这样箭矢永远不会在乎对面是 BOSS 还是个木桩。
 */
export interface Hurtable {
    /** 挂在哪个节点上。取坐标、算半径都靠它。 */
    readonly node: Node;

    /** 判定半径（像素）。用圆做碰撞，比矩形手感好也便宜。 */
    hitTestRadius(): number;

    /** 当前能不能被打中。阵亡、复活动画期间返回 false。 */
    isTargetable(): boolean;

    /** 挨一下伤害。 */
    takeHit(damage: number): void;
}

/**
 * 阵营登记表。
 *
 * 静态数组由组件在 `onEnable` / `onDisable` 里维护，箭头每次命中只查对面那一栏。
 * 场上目标很少（一个玩家、一个 BOSS），线性遍历比引入物理系统划算得多。
 */
export class CombatRegistry {
    /** 两条阵营名册，key 是阵营。 */
    private static readonly tables: Record<Faction, Hurtable[]> = {
        player: [],
        enemy: [],
    };

    /** 登记一个目标。重复登记会被忽略。 */
    public static register(faction: Faction, target: Hurtable): void {
        const list = CombatRegistry.tables[faction];

        // 项目的 lib 是 ES2015，没有 Array.prototype.includes，用 indexOf。
        if (list.indexOf(target) < 0) {
            list.push(target);
        }
    }

    /** 注销一个目标。场景切换、节点销毁时都要走这里，否则会留下野指针。 */
    public static unregister(faction: Faction, target: Hurtable): void {
        const list = CombatRegistry.tables[faction];
        const index = list.indexOf(target);

        if (index >= 0) {
            list.splice(index, 1);
        }
    }

    /** 取某阵营的第一个可命中目标，找不到返回 null。BOSS 靠它找玩家。 */
    public static first(faction: Faction): Hurtable | null {
        const list = CombatRegistry.tables[faction];

        for (let i = 0; i < list.length; i += 1) {
            if (list[i].isTargetable()) {
                return list[i];
            }
        }

        return null;
    }

    /**
     * 圆与点的命中查询。
     *
     * 坐标必须是和箭矢同一坐标系（这里都是 Canvas 下的局部坐标），
     * 因为这些目标都直接挂在 Canvas 上做平移，没有嵌套缩放。
     * @param faction 查哪一边的名册。
     * @param x 判定点横坐标。
     * @param y 判定点纵坐标。
     * @param padding 额外放宽的像素。
     * @returns 命中的目标；没打中返回 null。
     */
    public static hitAt(faction: Faction, x: number, y: number, padding: number): Hurtable | null {
        const list = CombatRegistry.tables[faction];

        for (let i = 0; i < list.length; i += 1) {
            const target = list[i];

            if (!target.isTargetable()) {
                continue;
            }

            const position = target.node.position;
            const deltaX = x - position.x;
            const deltaY = y - position.y;
            const limit = target.hitTestRadius() + padding;

            if (deltaX * deltaX + deltaY * deltaY <= limit * limit) {
                return target;
            }
        }

        return null;
    }

    /** 清空两张名册。场景重开时用，避免上一局的残留对象继续被判定。 */
    public static clear(): void {
        CombatRegistry.tables.player.length = 0;
        CombatRegistry.tables.enemy.length = 0;
    }
}

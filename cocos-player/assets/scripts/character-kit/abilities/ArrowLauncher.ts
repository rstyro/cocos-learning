/**
 * ArrowLauncher.ts
 * ------------------------------------------------------------
 * 弓箭能力（CharacterAbility 的一个实现）。
 *
 * 负责“搭箭 → 放箭”这两步视觉与生成：
 * 1. onAttackBegin：把待发箭节点（nockedArrow）显示出来，看起来像搭在弓上；
 * 2. onAttackRelease：隐藏待发箭，实例化箭矢预制体并按朝向飞出；
 * 3. onAttackEnd：兜底收箭，保证被打断时不会留一支悬空箭。
 *
 * 为什么做成独立能力组件：
 * 状态机只负责在固定时间点广播钩子，不关心箭从哪生成、速度多少、层级挂哪。
 * 其他角色（剑士、刺客）的 abilityKey 列表里没有 'arrow'，
 * 切换角色时本组件会被 disable，于是永远不会搭箭放箭——
 * 这就是“射箭能力不污染其他角色”的实现方式。
 */

import { _decorator, instantiate, Node, Prefab, Vec2, Vec3 } from 'cc';
import { CharacterAbility } from '../CharacterAbility';
import type { ICharacterContext } from '../CharacterTypes';
import { ArrowProjectile } from './ArrowProjectile';

const { ccclass, property } = _decorator;

@ccclass('ArrowLauncher')
export class ArrowLauncher extends CharacterAbility {
    /**
     * 能力标识，必须和 CharacterRoster 里 abilities 数组的字符串一致。
     * 用字符串而不是类名，是因为构建压缩后类名会变。
     */
    public readonly abilityKey = 'arrow';

    /** 箭矢预制体；其根节点必须挂 ArrowProjectile 组件。 */
    @property({
        type: Prefab,
        tooltip: '箭矢预制体；根节点需挂 ArrowProjectile 组件',
    })
    public arrowPrefab: Prefab | null = null;

    /**
     * 搭在弓上的待发箭节点（可选）。
     * 通常是角色预制体里的一个子节点，压在最上层，默认隐藏。
     * 如果美术帧里已经画了箭，这里留空即可。
     */
    @property({
        type: Node,
        tooltip: '待发箭节点；没有可留空，留空时不会显示搭箭动作',
    })
    public nockedArrow: Node | null = null;

    /** 箭矢生成点相对角色根节点的水平偏移，会按朝向自动镜像。 */
    @property({
        tooltip: '箭矢生成点相对角色根节点的水平偏移，按朝向自动镜像',
    })
    public spawnOffsetX = 26;

    /** 箭矢生成点相对角色根节点的垂直偏移。 */
    @property({
        tooltip: '箭矢生成点相对角色根节点的垂直偏移',
    })
    public spawnOffsetY = 12;

    /** 飞行箭矢的速度，会覆盖预制体上的默认值。 */
    @property({
        tooltip: '飞行箭矢速度，会覆盖预制体上的默认值',
    })
    public speed = 900;

    /** 飞行箭矢的最长存活时间，单位秒。 */
    @property({
        tooltip: '飞行箭矢最长存活时间（秒）',
    })
    public lifetime = 1.5;

    /**
     * 每次攻击射出的箭矢数量。
     *
     * 1 = 单发；3 = 三连发扇形；运行时可实时修改。
     * 数量越多每次 onAttackRelease 生成的节点越多，注意别配到几十发。
     */
    @property({
        tooltip: '每次攻击射出的箭矢数量：1 = 单发，3 = 三连发；运行时可改',
        range: [1, 9, 1],
    })
    public arrowsPerShot = 1;

    /**
     * 多发时的散射总角度（度）。
     *
     * 只在这一发箭数大于 1 时生效：箭矢会在 ±spreadAngle/2 之间均匀铺开。
     * 例如 3 发 + 20 度 = -10 / 0 / +10 度。
     * 建议不要超过 90 度，否则斜向箭的贴图朝向会明显不自然。
     */
    @property({
        tooltip: '多发时的散射总角度（度），例如 20 表示 ±10 度；建议 ≤ 90',
        range: [0, 120, 1],
    })
    public spreadAngle = 20;

    /**
     * 箭矢挂载的父节点。
     *
     * 必须挂在角色之外（一般是 Canvas 或场景根节点），
     * 否则箭矢会跟着角色一起移动、一起翻转。
     * 留空时自动使用角色的父节点。
     */
    @property({
        type: Node,
        tooltip: '箭矢挂载的父节点；留空时使用角色的父节点',
    })
    public projectileParent: Node | null = null;

    /** 复用临时向量，避免每次放箭 new Vec3。 */
    private readonly tempWorldPosition = new Vec3();

    /** 初始化时先隐藏待发箭，避免进入游戏就看见一支悬空的箭。 */
    protected onLoad(): void {
        this.setNockedVisible(false);
    }

    /** 能力被启用/禁用时也收一次箭，避免切人后留下悬空箭。 */
    protected onEnable(): void {
        this.setNockedVisible(false);
    }

    /** 攻击开始：把箭搭到弓上。 */
    public onAttackBegin(): void {
        this.setNockedVisible(true);
    }

    /**
     * 攻击生效：按角色当前朝向放出一支箭。
     * @param context 角色上下文，用于读取朝向。
     */
    public onAttackRelease(context: ICharacterContext): void {
        this.release(context.motor.currentFacing);
    }

    /** 攻击结束：兜底收箭，幂等。 */
    public onAttackEnd(): void {
        this.setNockedVisible(false);
    }

    /**
     * 放箭：隐藏待发箭，并按朝向生成一发（或多发扇形）飞行的箭矢。
     * @param facing 角色朝向，1 向右，-1 向左。
     */
    public release(facing: number): void {
        this.setNockedVisible(false);

        if (!this.arrowPrefab) {
            console.warn('[ArrowLauncher] 未配置 arrowPrefab，无法发射箭矢。');
            return;
        }

        const parent = this.projectileParent ?? this.node.parent;

        if (!parent) {
            console.warn('[ArrowLauncher] 找不到挂载箭矢的父节点。');
            return;
        }

        // 用世界坐标定位一次，多发共用同一个出箭点。
        this.node.getWorldPosition(this.tempWorldPosition);

        const count = Math.max(1, Math.floor(this.arrowsPerShot));
        const spread = count > 1 ? Math.max(0, this.spreadAngle) : 0;

        // 多发时在 ±spread/2 之间均匀铺开；单发角度为 0。
        const step = count > 1 ? spread / (count - 1) : 0;
        const startAngle = count > 1 ? -spread * 0.5 : 0;

        for (let i = 0; i < count; i++) {
            const angle = startAngle + step * i;

            this.spawnArrow(this.arrowPrefab, parent, facing, angle);
        }
    }

    /**
     * 生成单支箭并发射。
     * @param prefab 箭矢预制体。
     * @param parent 挂载父节点。
     * @param facing 水平朝向，1 向右，-1 向左。
     * @param angleDeg 相对水平方向的偏转角，单位度，向上为正。
     */
    private spawnArrow(
        prefab: Prefab,
        parent: Node,
        facing: number,
        angleDeg: number,
    ): void {
        const arrowNode = instantiate(prefab);
        arrowNode.setParent(parent);

        arrowNode.setWorldPosition(
            this.tempWorldPosition.x + this.spawnOffsetX * facing,
            this.tempWorldPosition.y + this.spawnOffsetY,
            this.tempWorldPosition.z,
        );

        const projectile = arrowNode.getComponent(ArrowProjectile);

        if (!projectile) {
            console.error(
                '[ArrowLauncher] 箭矢预制体根节点缺少 ArrowProjectile 组件。',
            );
            arrowNode.destroy();
            return;
        }

        // 由发射器统一覆盖弹道参数，方便一处调手感。
        projectile.speed = this.speed;
        projectile.lifetime = this.lifetime;

        // 偏转角换算成方向向量；launch 内部会归一化，斜射不会变快。
        const radians = (angleDeg * Math.PI) / 180;

        projectile.launch(
            new Vec2(facing * Math.cos(radians), Math.sin(radians)),
        );
    }

    /**
     * 设置待发箭的显隐。
     * @param visible 是否显示。
     */
    private setNockedVisible(visible: boolean): void {
        if (this.nockedArrow) {
            this.nockedArrow.active = visible;
        }
    }
}
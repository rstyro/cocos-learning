/**
 * BattleDemo.ts
 * ------------------------------------------------------------
 * 自动战斗演示：两队对撞，打到一方全灭，点击重开。
 *
 * 本文件只做三件事：摆场地、发阵容、处理结算。
 * 「一个单位由哪些组件组成」已经搬进 UnitFactory，
 * 「数值是多少」在 UnitEntry，所以这里再怎么改都不涉及单位结构。
 *
 * 用法：Canvas 下建空节点 → 挂本组件 → 运行。
 * 换关卡：把战场预制体拖进 arenaPrefab，预制体里放背景/装饰/边界框都行。
 */

import { _decorator, Color, Component, Input, input, instantiate, Label, Node, Prefab, UITransform } from 'cc';
import { CharacterController } from '../../scripts/character-kit/CharacterController';
import { CharacterStateName } from '../../scripts/character-kit/CharacterTypes';
import { BattleManager } from '../../scripts/combat-kit/BattleManager';
import type { CombatBattleEndPayload } from '../../scripts/combat-kit/CombatTypes';
import { CombatEvent, TeamId } from '../../scripts/combat-kit/CombatTypes';
import { BUILTIN_ENTRIES, UnitEntry } from './UnitEntry';
import { UnitFactory } from './UnitFactory';

const { ccclass, property } = _decorator;

/** 出生点离战场边缘的留白（像素），避免一开局就被移动边界推回来。 */
const EDGE_MARGIN = 24;

/**
 * 把坐标夹进 ±limit。
 * @param value 待夹的坐标。
 * @param limit 单侧上限。
 */
function clamp(value: number, limit: number): number {
    return Math.max(-limit, Math.min(limit, value));
}

@ccclass('BattleDemo')
export class BattleDemo extends Component {
    /** 两队共用的阵容表；留空则用 UnitEntry 里的内置阵容。 */
    @property({
        type: [UnitEntry],
        tooltip: '两队共用的阵容表；留空使用内置阵容',
    })
    public entries: UnitEntry[] = [];

    /** A 队阵容；留空则用 entries。 */
    @property({
        type: [UnitEntry],
        tooltip: 'A 队阵容；留空用 entries（再空则用内置）',
    })
    public entriesA: UnitEntry[] = [];

    /** B 队阵容；留空则用 entries。 */
    @property({
        type: [UnitEntry],
        tooltip: 'B 队阵容；留空用 entries（再空则用内置）',
    })
    public entriesB: UnitEntry[] = [];

    /** 战场宽度（像素）；仅在没有战场预制体、或预制体没设尺寸时使用。 */
    @property({ tooltip: '战场宽度（像素）；战场预制体自带尺寸时以预制体为准' })
    public arenaWidth = 720;

    /** 战场高度（像素）；同上。默认等于设计分辨率高度，战场才会铺满整屏。 */
    @property({ tooltip: '战场高度（像素）；同上，默认铺满整屏' })
    public arenaHeight = 1280;

    /** 每队人数上限。 */
    @property({ tooltip: '每队人数上限，取该队阵容前 N 个' })
    public unitsPerTeam = 3;

    /** 结算后自动重开延迟（秒）；0 表示等玩家点击。 */
    @property({ tooltip: '结算后自动重开延迟（秒）；0 表示等点击' })
    public autoRestartDelay = 0;

    /**
     * 队列离中线的距离：以战场中心为 0，占战场高度的比例。
     * 0.5 = 贴边：A 队顶到画面上沿、B 队压到画面下沿，两队中间留出整块空场对冲。
     * 实际位置还会扣掉“最高单位的半高 + 边缘留白”，避免一出生就被移动边界往回推。
     */
    @property({
        tooltip: '队列离中线的距离占战场高度的比例（0.5 = 贴边）',
        range: [0.1, 0.5, 0.01],
    })
    public lineRatio = 0.5;

    /**
     * 同队相邻两人的横向间距：占战场宽度的比例。
     * 填 0 表示自动均分（间距 = 1/(人数+1) 个战场宽度），人数变化时会自适应。
     */
    @property({
        tooltip: '同队相邻一人的横向间距占战场宽度的比例；0 = 自动均分',
        range: [0, 0.5, 0.01],
    })
    public spacingRatio = 0;

    /**
     * 对方整排的横向错位量：占间距的比例。
     * 0 = 两队正面对撞（看起来像三场单挑）；
     * 0.5 = 错开半格，最近的敌人变成斜对面的那个，自然会打成多人混战。
     */
    @property({
        tooltip: '对方整排横移错位占间距的比例；0 = 正面对撞，0.5 = 斜对角交错',
        range: [0, 1, 0.1],
    })
    public lineStagger = 0.5;

    /**
     * 战场预制体；留空则用代码建一个空战场。
     * 拖进来后，战场尺寸、背景、装饰都以预制体为准。
     */
    @property({ type: Prefab, tooltip: '战场预制体；留空用代码建空战场' })
    public arenaPrefab: Prefab | null = null;

    /** A 队占位色。 */
    private readonly teamAColor = new Color(96, 160, 240, 255);

    /** B 队占位色。 */
    private readonly teamBColor = new Color(226, 98, 98, 255);

    /** 当前战场节点，重开时整棵销毁。 */
    private arena: Node | null = null;

    /** 战场管理器。 */
    private manager: BattleManager | null = null;

    /** 结算文字节点。 */
    private resultNode: Node | null = null;

    /** 是否已经打完（防止战斗中误点重开）。 */
    private settled = false;

    /** 本局实际使用的战场尺寸（可能来自预制体）。 */
    private arenaSize = { width: 0, height: 0 };

    protected start(): void {
        input.on(Input.EventType.TOUCH_END, this.handleTouchEnd, this);

        this.buildBattle();
    }

    protected onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.handleTouchEnd, this);
    }

    /** 搭场地、按阵容生成两队、监听结算。 */
    private buildBattle(): void {
        const arena = this.createArena();
        const transform = arena.getComponent(UITransform);

        // 战场尺寸以预制体为准：预制体里摆好的框多大，单位就走多大范围。
        const width = transform && transform.contentSize.width > 1 ? transform.contentSize.width : this.arenaWidth;
        const height =
            transform && transform.contentSize.height > 1 ? transform.contentSize.height : this.arenaHeight;

        this.arena = arena;
        this.arenaSize = { width, height };
        this.manager = arena.getComponentInChildren(BattleManager);

        const manager = this.manager;

        if (!manager) {
            console.error('[BattleDemo] 战场管理器创建失败。');

            return;
        }

        const lineupA = this.pickLineup(this.entriesA);
        const lineupB = this.pickLineup(this.entriesB);
        const count = Math.min(this.unitsPerTeam, Math.max(lineupA.length, lineupB.length));

        if (count <= 0) {
            console.error('[BattleDemo] 阵容为空且每队人数上限为 0，没有任何单位可生成。');

            return;
        }

        const factory = new UnitFactory(arena, manager, this.teamAColor, this.teamBColor);

        // 两队各一条横排：A 贴顶、B 贴底，沿 x 轴一字排开，互相往下/往上冲。
        // 站位上限要扣掉最高单位的半高：否则 unit 的 onLoad 会按边界把人往中间推，
        // 排头看起来就不贴边了（这也是之前“明明在顶部却像站在中间”的原因）。
        const tallest = Math.max(
            ...lineupA.map((entry) => entry.height),
            ...lineupB.map((entry) => entry.height),
            0,
        );
        const lineLimit = Math.max(0, height / 2 - EDGE_MARGIN - tallest / 2);
        const lineOffset = Math.min(height * this.lineRatio, lineLimit);
        // spacingRatio 填 0 时按人数均分，换阵容后不会挤成一团。
        const spacing = width * (this.spacingRatio > 0 ? this.spacingRatio : 1 / (count + 1));
        // 整排以中轴为原点向左右展开，第一人和最后一人各占一半间距的余量。
        const startX = -((count - 1) * spacing) / 2;
        // 对方整排错开半格：最近的敌人变成斜对面那个，才会打成混战。
        const staggerX = spacing * this.lineStagger;
        const edgeX = width / 2 - EDGE_MARGIN;

        for (let index = 0; index < count; index += 1) {
            const x = clamp(startX + spacing * index, edgeX);

            if (index < lineupA.length) {
                factory.create(lineupA[index], TeamId.A, x, lineOffset);
            }

            if (index < lineupB.length) {
                // 错位后可能顶到边缘，夹一下，免得出生就被移动边界推回来。
                factory.create(lineupB[index], TeamId.B, clamp(x + staggerX, edgeX), -lineOffset);
            }
        }

        manager.events.on(CombatEvent.BattleEnd, this.handleBattleEnd, this);

        // 2 秒后自检一次：逻辑若因环境原因完全没跑起来，这里能直接指出来。
        this.scheduleOnce(() => this.probeCombat(), 2);
    }

    /**
     * 取某队实际使用的阵容，逐级兜底。
     * @param team 该队自己的阵容表。
     * @returns 非空阵容。
     */
    private pickLineup(team: UnitEntry[]): readonly UnitEntry[] {
        if (team.length > 0) {
            return team;
        }

        return this.entries.length > 0 ? this.entries : BUILTIN_ENTRIES;
    }

    /**
     * 开战后 2 秒自检。
     *
     * 正常情况下这 2 秒里至少有人处于 walk 或 attack；如果一个都没有，
     * 说明不是数值问题，而是逻辑根本没驱动——把可查的方向直接打出来。
     */
    private probeCombat(): void {
        const manager = this.manager;

        if (!manager || this.settled) {
            return;
        }

        const busy = manager.all.filter((unit) => {
            const controller = unit.getComponent(CharacterController);
            const state = controller ? controller.currentState : null;

            return state === CharacterStateName.Walk || state === CharacterStateName.Attack;
        });

        if (busy.length > 0) {
            return;
        }

        // 逐单位打印内部状态：能一眼看出是「没脚本」「没登记战场」还是「索敌失败」。
        const lines = manager.all.map((unit) => {
            const controller = unit.getComponent(CharacterController);

            if (!controller) {
                return `${unit.node.name}：缺少 CharacterController`;
            }

            const behavior = controller.behavior;
            const target = unit.findTarget('nearest');

            return (
                `${unit.node.name} 队=${unit.team} 状态=${controller.currentState} hp=${unit.hp} ` +
                `x=${unit.node.position.x.toFixed(0)} ` +
                `脚本=${behavior ? behavior.constructor.name : '无'} ` +
                `战场=${unit.battle ? '已登记' : '未登记'} ` +
                `目标=${target ? target.node.name : '无'}`
            );
        });

        console.warn(
            `[BattleDemo] 开局 2 秒仍无单位进入 walk/attack（场上 ${manager.all.length} 个）：\n` +
                lines.join('\n'),
        );
    }

    /**
     * 建战场根节点：优先实例化预制体，没有就建空节点。
     * 带 UITransform 才能给移动算边界，所以两种情况都保证有。
     * @returns 战场节点。
     */
    private createArena(): Node {
        const arena = this.arenaPrefab ? instantiate(this.arenaPrefab) : new Node('Arena');

        arena.parent = this.node;
        arena.layer = this.node.layer;

        const existing = arena.getComponent(UITransform);

        // 预制体自带尺寸就听预制体的；这里新建出来的 UITransform 默认是 100×100，
        // 那个数字没有意义，必须用配置值覆盖，否则战场会被压成一个小方块。
        let transform = existing;

        if (existing && existing.contentSize.width > 1 && existing.contentSize.height > 1) {
            transform = existing;
        } else {
            transform = existing || arena.addComponent(UITransform);
            transform.setContentSize(this.arenaWidth, this.arenaHeight);
        }

        // 预制体里已经有战场管理器就不再重复加，否则战斗会双份结算。
        if (!arena.getComponentInChildren(BattleManager)) {
            const managerNode = new Node('BattleManager');

            managerNode.parent = arena;
            managerNode.layer = arena.layer;
            managerNode.addComponent(BattleManager);
            managerNode.addComponent(UITransform).setContentSize(1, 1);
        }

        return arena;
    }

    /**
     * 结算：显示结果，等点击或按配置自动重开。
     * @param payload 结算数据。
     */
    private handleBattleEnd(payload: CombatBattleEndPayload): void {
        if (this.settled) {
            return;
        }

        this.settled = true;
        this.showResult(payload);

        if (this.autoRestartDelay > 0) {
            this.scheduleOnce(() => this.restart(), this.autoRestartDelay);
        }
    }

    /**
     * 显示结算文字。
     * @param payload 结算数据。
     */
    private showResult(payload: CombatBattleEndPayload): void {
        const node = new Node('BattleResult');

        node.parent = this.node;
        node.layer = this.node.layer;
        node.setPosition(0, 0, 0);
        node.addComponent(UITransform).setContentSize(this.arenaSize.width || this.arenaWidth, 90);

        const label = node.addComponent(Label);

        if (payload.winner === null) {
            label.string = '平局 · 点击重开';
        } else {
            label.string = `${payload.winner === TeamId.A ? 'A' : 'B'} 队胜 · 点击重开`;
        }

        label.fontSize = 48;
        label.lineHeight = 56;
        label.isBold = true;
        label.color = new Color(255, 240, 210, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;

        this.resultNode = node;
    }

    /** 点击重开；没打完时忽略。 */
    private handleTouchEnd(): void {
        if (!this.settled) {
            return;
        }

        this.restart();
    }

    /** 清掉上一局并重新生成两队。 */
    private restart(): void {
        if (this.resultNode) {
            this.resultNode.destroy();
            this.resultNode = null;
        }

        if (this.arena) {
            this.arena.destroy();
            this.arena = null;
        }

        this.manager = null;
        this.settled = false;

        this.buildBattle();
    }
}
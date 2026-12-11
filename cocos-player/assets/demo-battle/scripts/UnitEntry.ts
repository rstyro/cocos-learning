/**
 * UnitEntry.ts
 * ------------------------------------------------------------
 * 一个职业的出场模板：数值 + 可选预制体。
 *
 * 这张表就是“阵容配置”。改平衡改这里；
 * 有美术之后把 Prefab 拖进来，同一份数据立刻从代码占位图变成真角色，
 * 职业脚本、战斗逻辑一行都不用改。
 *
 * 放在 Inspector 里就是可编辑的数据资产，写在代码里就是内置默认表——
 * 两种用法共用同一个类，不存在“接口一份、实现一份”的重复。
 */

import { _decorator, CCFloat, Prefab } from 'cc';
import type { CombatStats } from '../../scripts/combat-kit/CombatTypes';

const { ccclass, property } = _decorator;

/** 职业种类；用来决定挂哪份 Behavior 脚本。 */
export type UnitKind = 'knight' | 'archer' | 'assassin';

/**
 * 一套序列帧配置：从哪个文件夹、取第几帧到第几帧。
 *
 * 用「文件夹 + 序号区间」而不是列一串路径，是因为 resources 里的帧文件
 * 天然按名字排序（01、02…），区间比路径短得多，改起来也不容易错位。
 */
@ccclass('FrameSet')
export class FrameSet {
    /** resources 下的文件夹，例如 player/player1。 */
    @property({ tooltip: 'resources 下的文件夹，例如 player/player1' })
    public folder = '';

    /** 起始帧序号（含），按文件名排序后从 0 开始。 */
    @property({ tooltip: '起始帧序号（含），按文件名排序后从 0 开始' })
    public from = 0;

    /** 结束帧序号（含）。 */
    @property({ tooltip: '结束帧序号（含）' })
    public to = 0;

    /** 每秒播放帧数。 */
    @property({ tooltip: '每秒播放帧数' })
    public fps = 8;

    /** 是否循环；攻击、死亡应关掉。 */
    @property({ tooltip: '是否循环播放' })
    public loop = true;
}

/** 一个角色的三套动作帧；留空的项会退回待机帧。 */
@ccclass('UnitArt')
export class UnitArt {
    /** 待机帧，必须有。 */
    @property({ type: FrameSet, tooltip: '待机帧（必须有）' })
    public idle: FrameSet | null = null;

    /** 行走帧。 */
    @property({ type: FrameSet, tooltip: '行走帧；留空则用待机帧' })
    public walk: FrameSet | null = null;

    /** 攻击帧。 */
    @property({ type: FrameSet, tooltip: '攻击帧；留空则用待机帧' })
    public attack: FrameSet | null = null;
}

@ccclass('UnitEntry')
export class UnitEntry {
    /** 唯一标识，用于阵容表与日志。 */
    @property({ tooltip: '唯一标识' })
    public key = '';

    /** 显示名。 */
    @property({ tooltip: '显示名' })
    public displayName = '';

    /** 职业种类：决定挂哪份职业脚本，写错会回退成剑士并告警。 */
    @property({ tooltip: 'knight / archer / assassin' })
    public kind: UnitKind = 'knight';

    /**
     * 单位预制体；留空则用代码搭一个占位单位。
     *
     * 预制体里最好已经带齐：CombatUnit、CharacterConfig、CharacterMotor、
     * CharacterAnimationController、职业脚本、CharacterController。
     * 工厂会检查并提示缺了哪个，不会重复绑定。
     */
    @property({ type: Prefab, tooltip: '单位预制体；留空用代码占位单位' })
    public prefab: Prefab | null = null;

    /** 最大生命值。 */
    @property({ tooltip: '最大生命值' })
    public maxHp = 100;

    /** 单次攻击伤害。 */
    @property({ tooltip: '单次攻击伤害' })
    public attack = 10;

    /** 攻击间隔（秒）。 */
    @property({ tooltip: '攻击间隔（秒）' })
    public attackInterval = 1.2;

    /** 出手距离（像素）。 */
    @property({ tooltip: '出手距离（像素）' })
    public range = 80;

    /** 移动速度。 */
    @property({ tooltip: '移动速度' })
    public moveSpeed = 160;

    /** 占位身体宽（像素），仅占位模式生效。 */
    @property({ tooltip: '占位身体宽；有预制体时忽略' })
    public width = 44;

    /** 占位身体高（像素），仅占位模式生效。 */
    @property({ tooltip: '占位身体高；有预制体时忽略' })
    public height = 62;

    /**
     * 是否用代码画占位方块。
     * 配了 art 之后本字段失效；两者都没有时会是一根光秃秃的血条。
     */
    @property({ tooltip: '用代码画占位方块；配了 art 或预制体时请关掉' })
    public placeholderArt = true;

    /** 序列帧美术；留空则用占位方块。 */
    @property({ type: UnitArt, tooltip: '序列帧美术；留空用占位方块' })
    public art: UnitArt | null = null;

    /** 数值视图。 */
    public toStats(): CombatStats {
        return {
            maxHp: this.maxHp,
            attack: this.attack,
            attackInterval: this.attackInterval,
            range: this.range,
            moveSpeed: this.moveSpeed,
        };
    }
}

/**
 * 建一条内置模板。
 * @param key 标识。
 * @param displayName 显示名。
 * @param kind 职业种类。
 * @param stats 数值。
 * @param width 占位宽。
 * @param height 占位高。
 */
function createEntry(
    key: string,
    displayName: string,
    kind: UnitKind,
    stats: CombatStats,
    width: number,
    height: number,
    art: UnitArt | null = null,
): UnitEntry {
    const entry = new UnitEntry();

    entry.key = key;
    entry.displayName = displayName;
    entry.kind = kind;
    entry.maxHp = stats.maxHp;
    entry.attack = stats.attack;
    entry.attackInterval = stats.attackInterval;
    entry.range = stats.range;
    entry.moveSpeed = stats.moveSpeed;
    entry.width = width;
    entry.height = height;
    entry.art = art;
    entry.placeholderArt = !art;

    return entry;
}

/**
 * 建一套帧配置。
 * @param folder resources 下的文件夹。
 * @param from 起始帧（含）。
 * @param to 结束帧（含）。
 * @param fps 每秒帧数。
 * @param loop 是否循环。
 */
function frames(folder: string, from: number, to: number, fps: number, loop: boolean): FrameSet {
    const set = new FrameSet();

    set.folder = folder;
    set.from = from;
    set.to = to;
    set.fps = fps;
    set.loop = loop;

    return set;
}

/**
 * 三套动作帧。
 * @param idle 待机。
 * @param walk 行走。
 * @param attack 攻击。
 */
function art(idle: FrameSet, walk: FrameSet, attack: FrameSet): UnitArt {
    const result = new UnitArt();

    result.idle = idle;
    result.walk = walk;
    result.attack = attack;

    return result;
}

/**
 * 内置阵容：三个职业做出明显差异。
 *
 * 剑士能抗能扫、弓箭手射程远但脆、刺客全场最快但必须自己走到人跟前。
 */
export const BUILTIN_ENTRIES: readonly UnitEntry[] = [
    createEntry(
        'knight',
        '剑士',
        'knight',
        { maxHp: 180, attack: 16, attackInterval: 1.3, range: 80, moveSpeed: 120 },
        104,
        120,
        // player1：14 张帧，01-04 待机、06-09 行走、10-14 攻击（05 未使用）
        art(
            frames('player/player1', 0, 3, 8, true),
            frames('player/player1', 5, 8, 10, true),
            frames('player/player1', 9, 13, 8, false),
        ),
    ),
    createEntry(
        'archer',
        '弓箭手',
        'archer',
        { maxHp: 90, attack: 9, attackInterval: 1.6, range: 300, moveSpeed: 100 },
        84,
        104,
        // player3：像素风弓箭手，三个动作各自一个文件夹，各 8 帧
        art(
            frames('player/player3/archer_idle_side_frames', 0, 7, 8, true),
            frames('player/player3/archer_walk_side_frames', 0, 7, 10, true),
            frames('player/player3/archer_attack_side_frames', 0, 7, 13, false),
        ),
    ),
    createEntry(
        'assassin',
        '刺客',
        'assassin',
        { maxHp: 110, attack: 20, attackInterval: 0.9, range: 70, moveSpeed: 190 },
        96,
        110,
        // player2：与 player1 同为 14 张帧的同一套切分
        art(
            frames('player/player2', 0, 3, 8, true),
            frames('player/player2', 5, 8, 10, true),
            frames('player/player2', 9, 13, 9, false),
        ),
    ),
];
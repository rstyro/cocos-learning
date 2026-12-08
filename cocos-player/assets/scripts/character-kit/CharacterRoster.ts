/**
 * CharacterRoster.ts
 * ------------------------------------------------------------
 * 角色数据表 —— 整套模块里唯一需要按项目改的文件。
 *
 * 复用到新项目时的标准动作：
 * 1. 把 character-kit 目录整体复制过去；
 * 2. 把新项目的动画剪辑加进角色节点 Animation 组件的「剪辑列表」，
 *    或者放到 assets/resources 下；
 * 3. 照着下面的结构改这张表：填剪辑名、速度、攻击节奏、要开的能力。
 * 状态机、移动、输入、能力代码一行都不用改。
 */

import type { CharacterProfile } from './CharacterProfile';

/** 全部可切换角色，顺序即 tab / 切换下标。 */
export const CHARACTER_ROSTER: CharacterProfile[] = [
    {
        key: 'archer',
        displayName: '弓箭手',
        // 三个都为 null：直接沿用 Player 预制体上已经配好的剪辑，
        // 启动角色不需要走任何资源加载。
        idleClipPath: null,
        walkClipPath: null,
        attackClipPath: null,
        speed: 240,
        attackDuration: 0.67,
        attackReleaseTime: 0.42,
        // 启用弓箭能力：攻击到 0.42 秒时射出箭矢。
        abilities: ['arrow'],
        visualScale: 1,
    },
    {
        key: 'knight',
        displayName: '剑士',
        idleClipPath: 'player1_idle',
        walkClipPath: 'player1_walk',
        attackClipPath: 'player1_attack',
        speed: 260,
        attackDuration: 1,
        attackReleaseTime: 0.5,
        // 纯近战：不启用任何能力，所以身上挂着弓箭组件也不会射箭。
        abilities: [],
        visualScale: 0.42,
    },
    {
        key: 'rogue',
        displayName: '刺客',
        idleClipPath: 'player2_idle',
        walkClipPath: 'player2_walk',
        attackClipPath: 'player2_attack',
        speed: 300,
        attackDuration: 1,
        attackReleaseTime: 0.45,
        abilities: [],
        visualScale: 0.48,
    },
];

/**
 * 按 key 查找角色在表中的下标。
 * @param key 角色标识。
 * @returns 找到返回下标，找不到返回 -1。
 */
export function findProfileIndex(key: string): number {
    return CHARACTER_ROSTER.findIndex((profile) => profile.key === key);
}
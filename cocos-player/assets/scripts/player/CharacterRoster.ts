/**
 * CharacterRoster.ts
 * ------------------------------------------------------------
 * 可切换角色数据表。
 *
 * 加一个新角色只需要两步：
 * 1. 把它的动画剪辑放到 assets/resources 下，路径填进这张表；
 * 2. 往数组里加一项。
 * 顶部按钮、状态机、攻击逻辑都不用改。
 *
 * 为什么用资源路径而不是在编辑器里一个个拖剪辑：
 * 角色数量一多，拖拽配置会散落在预制体里，改起来很难对账；
 * 写成表之后整套角色就是一个文件，加角色只改一处。
 */

import type { CharacterProfile } from './CharacterProfile';

/** 全部可切换角色，顺序即切换按钮的点击顺序。 */
export const CHARACTER_ROSTER: CharacterProfile[] = [
    {
        key: 'archer',
        displayName: '弓箭手',
        // 三个路径都为 null：直接沿用 Player 预制体上已配置的弓箭手剪辑。
        idleClipPath: null,
        walkClipPath: null,
        attackClipPath: null,
        speed: 240,
        attackDuration: 0.67,
        arrowReleaseTime: 0.42,
        hasRangedAttack: true,
        visualScale: 1,
    },
    {
        key: 'knight',
        displayName: '剑士',
        idleClipPath: 'player/player1/player1_idle',
        walkClipPath: 'player/player1/player1_walk',
        attackClipPath: 'player/player1/player1_attack',
        speed: 260,
        attackDuration: 1,
        arrowReleaseTime: 0,
        hasRangedAttack: false,
        visualScale: 0.42,
    },
    {
        key: 'rogue',
        displayName: '刺客',
        idleClipPath: 'player/player2/player2_idle',
        walkClipPath: 'player/player2/player2_walk',
        attackClipPath: 'player/player2/player2_attack',
        speed: 300,
        attackDuration: 1,
        arrowReleaseTime: 0,
        hasRangedAttack: false,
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
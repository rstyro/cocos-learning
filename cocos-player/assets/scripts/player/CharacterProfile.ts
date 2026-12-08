/**
 * CharacterProfile.ts
 * ------------------------------------------------------------
 * 一个“可切换角色”的数据描述。
 *
 * 这里只放静态数据：用哪几张动画、跑多快、打多快、要不要射箭，
 * 不包含任何运行时状态（当前血量、当前朝向都不在这里）。
 * 具体数据表见 CharacterRoster.ts。
 */

export interface CharacterProfile {
    /** 角色唯一标识，仅用于调试和查找。 */
    readonly key: string;

    /** 显示名，可显示在切换按钮或 HUD 上。 */
    readonly displayName: string;

    /**
     * 待机动画剪辑的资源路径（相对于 assets/resources，不带扩展名）。
     * 为 null 表示“沿用 Player 预制体上已经配好的剪辑”。
     * 弓箭手就是这样：它的剪辑直接挂在 CharacterConfig 上。
     */
    readonly idleClipPath: string | null;

    /** 行走动画剪辑的资源路径；null 同 idleClipPath。 */
    readonly walkClipPath: string | null;

    /** 攻击动画剪辑的资源路径；null 同 idleClipPath。 */
    readonly attackClipPath: string | null;

    /** 移动速度，单位与节点坐标一致。 */
    readonly speed: number;

    /** 攻击动作兜底时长，单位秒，建议接近攻击剪辑实际时长。 */
    readonly attackDuration: number;

    /** 放箭时间点，单位秒。近战角色填 0。 */
    readonly arrowReleaseTime: number;

    /** 是否远程攻击（会不会射箭）。近战角色为 false，攻击时不生成箭矢。 */
    readonly hasRangedAttack: boolean;

    /**
     * 角色根节点的缩放。
     *
     * 三套贴图的画布尺寸不同（弓箭手帧 128×128、剑士 96×158），
     * 不调整的话换人时体型会突然变大变小，所以在这里对齐视觉高度。
     */
    readonly visualScale: number;
}
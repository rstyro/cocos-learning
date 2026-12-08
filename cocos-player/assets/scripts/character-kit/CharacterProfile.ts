/**
 * CharacterProfile.ts
 * ------------------------------------------------------------
 * 一个“可切换角色”的数据描述。
 *
 * 这里只放静态数据：用哪几张动画、跑多快、打多快、开哪些能力，
 * 不包含任何运行时状态（当前血量、当前朝向都不在这里）。
 * 具体数据表见 CharacterRoster.ts。
 *
 * 复用到一个新项目时，通常只需要改 CharacterRoster.ts，不用碰本文件。
 */

export interface CharacterProfile {
    /** 角色唯一标识，仅用于调试和查找。 */
    readonly key: string;

    /** 显示名，可显示在切换按钮或 HUD 上。 */
    readonly displayName: string;

    /**
     * 待机动画剪辑的标识，形如 player/player1/player1_idle。
     *
     * 加载时只取最后一段（player1_idle）作为剪辑名：
     * 先在 Visual 节点 Animation 组件的「剪辑列表」里按名字找，
     * 找不到才把它当成 assets/resources 下的路径去加载。
     * 为 null 表示“沿用 Player 预制体上已经配好的剪辑”，启动角色一般这样配。
     */
    readonly idleClipPath: string | null;

    /** 行走动画剪辑的标识；null 同 idleClipPath。 */
    readonly walkClipPath: string | null;

    /** 攻击动画剪辑的标识；null 同 idleClipPath。 */
    readonly attackClipPath: string | null;

    /** 移动速度，单位与节点坐标一致。 */
    readonly speed: number;

    /** 攻击动作兜底时长，单位秒，建议接近攻击剪辑实际时长。 */
    readonly attackDuration: number;

    /**
     * 攻击生效瞬间，单位秒，从攻击动画开始算。
     *
     * 远程角色填“松手放箭”的那一帧，近战角色填“刀砍到位”的那一帧。
     */
    readonly attackReleaseTime: number;

    /**
     * 本角色要启用的能力标识列表。
     *
     * 对应角色节点上各 CharacterAbility 子类的 abilityKey。
     * 例如弓箭手填 ['arrow']，纯近战角色填空数组 []。
     * 切换角色时控制器会用它 enable/disable 对应组件，
     * 所以近战角色身上可以挂着弓箭组件，但永远不会触发。
     */
    readonly abilities: readonly string[];

    /**
     * 角色根节点的缩放。
     *
     * 不同角色贴图的画布尺寸往往不同（例如帧 128×128 与 96×158），
     * 不调整的话换人时体型会突然变大变小，所以在这里对齐视觉高度。
     */
    readonly visualScale: number;
}
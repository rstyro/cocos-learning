/**
 * CharacterTypes.ts
 * ------------------------------------------------------------
 * 本文件只存放“公共类型定义”，不写具体游戏逻辑。
 *
 * 新手可以把它理解成角色模块之间的“合同”：
 * - 状态机只认识 CharacterStateName；
 * - 输入模块必须实现 ICharacterInput；
 * - 各个状态通过 ICharacterContext 访问移动、动画、配置和输入。
 *
 * 这样做的好处是：以后新增触屏输入、手柄输入，或者新增受伤/死亡状态时，
 * 不需要把所有脚本都改一遍。
 */

import type { ArrowLauncher } from '../combat/ArrowLauncher';
import type { CharacterAnimationController } from './CharacterAnimationController';
import type { CharacterConfig } from './CharacterConfig';
import type { CharacterMotor } from './CharacterMotor';

/**
 * 角色当前所处的逻辑状态。
 *
 * 注意：这里的状态是“游戏逻辑状态”，不一定和动画剪辑一一对应。
 * 例如攻击状态可能播放 attack 动画，也可能在攻击中叠加移动、伤害判定等逻辑。
 */
export enum CharacterStateName {
    /** 待机：没有移动输入时播放 idle 动画。 */
    Idle = 'idle',

    /** 行走：有任意方向移动输入时播放 walk 动画。 */
    Walk = 'walk',

    /** 攻击：播放 attack 动画，默认锁定移动。 */
    Attack = 'attack',
}

/**
 * 移动实现方式。
 *
 * - Transform：直接修改节点坐标。适合没有物理碰撞、重力的简单角色。
 * - Physics：使用 RigidBody2D 的速度控制。适合需要碰撞、跳跃、重力的角色。
 */
export enum MovementMode {
    /** 直接修改 Node.position。 */
    Transform = 0,

    /** 通过 RigidBody2D.linearVelocity 控制移动。 */
    Physics = 1,
}

/**
 * 输入源接口。
 *
 * 键盘、虚拟摇杆、手柄都可以实现这个接口。
 * 状态机只依赖 moveX 和 consumeAttack()，不关心输入来自哪里。
 */
export interface ICharacterInput {
    /**
     * 当前水平输入方向。
     * - -1：向左
     * - 0：没有水平输入
     * - 1：向右
     */
    readonly moveX: number;

    /**
     * 当前垂直输入方向。
     * - -1：向下
     * - 0：没有垂直输入
     * - 1：向上
     */
    readonly moveY: number;

    /*
     * 说明：输入缓冲的倒计时由实现类在自己的 update(dt) 里处理。
     * 那个方法是 Cocos 生命周期、在 Component 上是 protected，
     * 无法满足接口的 public 约束，所以不写进接口；
     * 状态机实际需要的只有 moveX / moveY / consumeAttack()。
     */

    /**
     * 消费一次攻击输入。
     *
     * “消费”的意思是：读取后立即清空攻击缓冲，避免同一个按键被重复触发。
     * @returns 本次调用是否存在有效的攻击输入。
     */
    consumeAttack(): boolean;
}

/**
 * 状态机运行上下文。
 *
 * 每个状态在 enter/update/exit 时都会收到这个对象，
 * 然后通过它访问角色的配置、移动器、动画器和输入。
 */
export interface ICharacterContext {
    /** 当前角色的动画、速度、攻击节奏等配置。 */
    readonly config: CharacterConfig;

    /** 移动与朝向模块。 */
    readonly motor: CharacterMotor;

    /** 动画播放模块。 */
    readonly animator: CharacterAnimationController;

    /** 弓箭发射模块：搭箭、放箭。 */
    readonly arrows: ArrowLauncher;

    /** 输入模块。 */
    readonly input: ICharacterInput;

    /**
     * 请求切换角色状态。
     * @param state 目标状态名称。
     */
    changeState(state: CharacterStateName): void;
}

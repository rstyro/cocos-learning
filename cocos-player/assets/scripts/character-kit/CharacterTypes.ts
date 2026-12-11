/**
 * CharacterTypes.ts
 * ------------------------------------------------------------
 * character-kit（表现层）的全部公共契约。
 *
 * 这一层只回答三个问题：现在在做什么动作、往哪走、朝哪边看。
 * 它不知道 HP、不知道阵营、不知道敌人是谁——那些属于 combat-kit。
 */

import type { EventTarget } from 'cc';
import type { CharacterAnimationController } from './CharacterAnimationController';
import type { CharacterConfig } from './CharacterConfig';
import type { CharacterMotor } from './CharacterMotor';

/** 状态标识。用 string 是为了让职业脚本注册自己的状态时不必改本模块。 */
export type CharacterStateId = string;

/** 内置状态名。 */
export const CharacterStateName = {
    /** 待机。 */
    Idle: 'idle',

    /** 行走。 */
    Walk: 'walk',

    /** 攻击动作进行中。 */
    Attack: 'attack',

    /** 已死亡，不再接受任何动作。 */
    Dead: 'dead',
} as const;

/** 移动实现方式。只为 Inspector 下拉框存在，配置只认 CharacterMotor 上这一份。 */
export enum MovementMode {
    /** 直接改节点坐标。 */
    Transform = 0,

    /** 给 RigidBody2D 设速度。 */
    Physics = 1,
}

/**
 * 状态机运行上下文。
 *
 * 刻意不含输入、能力、战斗单位：状态只关心“播什么动画、能不能走”，
 * 决策由 CharacterBehavior 负责，战斗由 combat-kit 负责。
 */
export interface ICharacterContext {
    /** 表现参数组件。 */
    readonly config: CharacterConfig;

    /** 移动组件。 */
    readonly motor: CharacterMotor;

    /** 动画组件。 */
    readonly animator: CharacterAnimationController;

    /** 对外事件通道。 */
    readonly events: EventTarget;

    /**
     * 请求切换状态。
     * @param state 目标状态名。
     * @param force 跳过同状态去重。
     */
    changeState(state: CharacterStateId, force?: boolean): void;
}

/** 对外事件名。 */
export const CharacterEvent = {
    /** 状态切换完成。payload: CharacterStateChangedPayload */
    StateChanged: 'character:state-changed',

    /** 进入攻击状态。payload: CharacterAttackPayload */
    AttackBegin: 'character:attack-begin',

    /** 攻击生效帧；多段攻击按段各触发一次。payload: CharacterAttackPayload */
    AttackRelease: 'character:attack-release',

    /** 攻击动作结束或被中断。payload: CharacterAttackPayload */
    AttackEnd: 'character:attack-end',
} as const;

/** 动画层事件名，挂在 controller.animator.events 上。 */
export const CharacterAnimationEvent = {
    /** 非循环动画播放完毕。payload: CharacterAnimationFinishedPayload */
    Finished: 'character-animation:finished',
} as const;

/** 状态切换事件数据。 */
export interface CharacterStateChangedPayload {
    readonly from: CharacterStateId | null;
    readonly to: CharacterStateId;
}

/** 攻击事件数据。 */
export interface CharacterAttackPayload {
    /** 触发事件的状态名。 */
    readonly state: CharacterStateId;

    /** 段序号，从 0 开始；单段攻击固定为 0。 */
    readonly phaseIndex: number;
}

/** 动画播放结束事件数据。 */
export interface CharacterAnimationFinishedPayload {
    readonly state: CharacterStateId;
    readonly clipName: string;
}
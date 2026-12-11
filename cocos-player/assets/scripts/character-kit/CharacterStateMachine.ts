/**
 * CharacterStateMachine.ts
 * ------------------------------------------------------------
 * 状态基类 + 状态机 + 四个内置状态（idle / walk / attack / dead）。
 *
 * 状态只负责“这一刻播什么动画、能不能动”，**不做决策**：
 * 什么时候走、什么时候打，由 CharacterBehavior 说了算。
 * 这条边界是自动战斗的关键——同一个 idle 状态既能被玩家操控的逻辑驱动，
 * 也能被 AI 驱动，状态本身不需要知道。
 *
 * 职业私有状态（冲刺、吟唱、二阶段）用 registerState 注册，名字自己定。
 */

import type {
    CharacterAnimationFinishedPayload,
    CharacterAttackPayload,
    CharacterStateId,
    ICharacterContext,
} from './CharacterTypes';
import { CharacterAnimationEvent, CharacterEvent, CharacterStateName } from './CharacterTypes';

/** 状态基类。实例由状态机缓存复用，内部数据必须在 enter() 里重置。 */
export abstract class CharacterState {
    /** 状态名称。 */
    public abstract readonly name: CharacterStateId;

    /**
     * 进入状态。
     * @param context 表现层上下文。
     */
    public enter(_context: ICharacterContext): void {
        // 子类按需重写。
    }

    /**
     * 每帧更新。
     * @param context 表现层上下文。
     * @param dt 帧间隔，单位秒。
     */
    public update(_context: ICharacterContext, _dt: number): void {
        // 子类按需重写。
    }

    /**
     * 离开状态。
     * @param context 表现层上下文。
     */
    public exit(_context: ICharacterContext): void {
        // 子类按需重写。
    }
}

/** 状态工厂，只在注册时调用一次。 */
export type CharacterStateFactory = () => CharacterState;

/**
 * 转移守则：返回 false 拒绝切换。
 * @param from 当前状态名；首次为 null。
 * @param to 目标状态名。
 */
export type CharacterStateGuard = (from: CharacterStateId | null, to: CharacterStateId) => boolean;

export class CharacterStateMachine {
    /** 已注册状态。 */
    private readonly states = new Map<CharacterStateId, CharacterState>();

    /** 当前状态。 */
    private currentState: CharacterState | null = null;

    /** 可选转移守则。 */
    private guard: CharacterStateGuard | null = null;

    /** 切换后的回调，通常由 Controller 转成对外事件。 */
    public onChange: ((from: CharacterStateId | null, to: CharacterStateId) => void) | null = null;

    constructor() {
        this.register(CharacterStateName.Idle, () => new IdleState());
        this.register(CharacterStateName.Walk, () => new WalkState());
        this.register(CharacterStateName.Attack, () => new AttackState());
        this.register(CharacterStateName.Dead, () => new DeadState());
    }

    /**
     * 注册状态；同名覆盖。
     * @param name 状态名。
     * @param factory 状态工厂。
     */
    public register(name: CharacterStateId, factory: CharacterStateFactory): this {
        if (!name) {
            console.warn('[CharacterStateMachine] 状态名不能为空。');
            return this;
        }

        this.states.set(name, factory());

        return this;
    }

    /**
     * 是否已注册。
     * @param name 状态名。
     */
    public has(name: CharacterStateId): boolean {
        return this.states.has(name);
    }

    /**
     * 设置转移守则；传 null 取消。
     * @param guard 守则函数。
     */
    public setGuard(guard: CharacterStateGuard | null): void {
        this.guard = guard;
    }

    /**
     * 切换状态。
     * @param name 目标状态名。
     * @param context 表现层上下文。
     * @param force 跳过同状态去重与守则。
     */
    public change(name: CharacterStateId, context: ICharacterContext, force = false): void {
        if (!force && this.currentState?.name === name) {
            return;
        }

        const next = this.states.get(name);

        if (!next) {
            console.warn(
                `[CharacterStateMachine] 未注册状态：${name}。` +
                    `请先调用 controller.registerState('${name}', factory)。`,
            );
            return;
        }

        const from = this.currentState?.name ?? null;

        if (!force && from !== null && this.guard && !this.guard(from, name)) {
            return;
        }

        this.currentState?.exit(context);

        this.currentState = next;
        next.enter(context);

        this.onChange?.(from, name);
    }

    /**
     * 每帧更新当前状态。
     * @param context 表现层上下文。
     * @param dt 帧间隔，单位秒。
     */
    public update(context: ICharacterContext, dt: number): void {
        this.currentState?.update(context, dt);
    }

    /** 当前状态名。 */
    public get currentName(): CharacterStateId | null {
        return this.currentState?.name ?? null;
    }
}

/** 待机：只负责站着的表现。 */
export class IdleState extends CharacterState {
    public readonly name = CharacterStateName.Idle;

    public enter(context: ICharacterContext): void {
        context.motor.stopHorizontal();
        context.animator.play(this.name, context.config.idleClip);
    }
}

/** 行走：只负责走的表现，位移由 Behavior 每帧调用 controller.move() 完成。 */
export class WalkState extends CharacterState {
    public readonly name = CharacterStateName.Walk;

    public enter(context: ICharacterContext): void {
        context.animator.play(this.name, context.config.walkClip);
    }
}

/**
 * 攻击：按配置的时间点广播生效帧（AttackRelease），动画结束或超时后回待机。
 *
 * 伤害不在这里算——composite 的职业脚本监听 AttackRelease 自己去结算，
 * 所以同一套状态能服务近战、远程、范围攻击。
 */
export class AttackState extends CharacterState {
    public readonly name = CharacterStateName.Attack;

    /** 已经过的时间。 */
    private elapsed = 0;

    /** 动画是否正常播完。 */
    private animationFinished = false;

    /** 下一个待触发的段序号。 */
    private nextPhase = 0;

    /** 本次生效时间点，升序。 */
    private phases: number[] = [];

    /** 动画结束监听。 */
    private readonly onFinished = (payload: CharacterAnimationFinishedPayload): void => {
        if (payload.state === this.name) {
            this.animationFinished = true;
        }
    };

    public enter(context: ICharacterContext): void {
        this.elapsed = 0;
        this.animationFinished = false;
        this.nextPhase = 0;
        this.phases = AttackState.normalizePhases(
            context.config.attackPhases,
            context.config.attackReleaseTime,
        );

        context.motor.stopHorizontal();
        this.emit(context, CharacterEvent.AttackBegin, 0);

        // 先挂监听再播，避免极短剪辑在挂之前就播完。
        context.animator.events.on(CharacterAnimationEvent.Finished, this.onFinished, this);
        context.animator.play(this.name, context.config.attackClip);
    }

    public update(context: ICharacterContext, dt: number): void {
        this.elapsed += dt;

        while (this.nextPhase < this.phases.length && this.elapsed >= this.phases[this.nextPhase]) {
            const phaseIndex = this.nextPhase;
            this.nextPhase += 1;
            this.emit(context, CharacterEvent.AttackRelease, phaseIndex);
        }

        if (!this.animationFinished && this.elapsed < context.config.attackDuration) {
            return;
        }

        // 切回待机；Behavior 下一帧会按战场情况重新决定走还是打。
        this.emit(context, CharacterEvent.AttackEnd, Math.max(0, this.nextPhase - 1));
        context.changeState(CharacterStateName.Idle);
    }

    public exit(context: ICharacterContext): void {
        context.animator.events.off(CharacterAnimationEvent.Finished, this.onFinished, this);
    }

    /**
     * 整理生效时间点：留空用兜底值，去掉非法值并升序。
     * @param phases 配置值。
     * @param fallback 兜底值。
     */
    private static normalizePhases(phases: readonly number[], fallback: number): number[] {
        const source = phases.length > 0 ? phases : [fallback];
        const result: number[] = [];

        for (const value of source) {
            if (Number.isFinite(value)) {
                result.push(Math.max(0, value));
            }
        }

        if (result.length === 0) {
            result.push(0);
        }

        result.sort((a, b) => a - b);

        return result;
    }

    /**
     * 广播攻击事件。
     * @param context 表现层上下文。
     * @param type 事件名。
     * @param phaseIndex 段序号。
     */
    private emit(context: ICharacterContext, type: string, phaseIndex: number): void {
        const payload: CharacterAttackPayload = { state: this.name, phaseIndex };

        context.events.emit(type, payload);
    }
}

/** 死亡：播放死亡剪辑后停住，不再接受动作。 */
export class DeadState extends CharacterState {
    public readonly name = CharacterStateName.Dead;

    public enter(context: ICharacterContext): void {
        context.motor.stopHorizontal();
        context.animator.play(this.name, context.config.deathClip);
    }
}
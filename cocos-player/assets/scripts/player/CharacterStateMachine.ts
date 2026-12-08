/**
 * CharacterStateMachine.ts
 * ------------------------------------------------------------
 * 角色有限状态机。
 *
 * 它负责：
 * 1. 保存当前状态；
 * 2. 切换状态时调用旧状态的 exit() 和新状态的 enter()；
 * 3. 每帧把 update() 转发给当前状态。
 *
 * 状态实例在每次切换时重新创建，因此每个角色的攻击计时、
 * 动画结束标记等运行时数据不会被其他角色共享。
 */

import { CharacterState } from './CharacterState';
import { CharacterStateName } from './CharacterTypes';
import type { ICharacterContext } from './CharacterTypes';
import { AttackState } from './states/AttackState';
import { IdleState } from './states/IdleState';
import { WalkState } from './states/WalkState';

export class CharacterStateMachine {
    /** 当前正在运行的状态实例。 */
    private currentState: CharacterState | null = null;

    /**
     * 状态工厂表。
     * 使用 Map 而不是大量 if/else，新增状态时只需注册一项。
     */
    private readonly factories = new Map<
        CharacterStateName,
        () => CharacterState
    >([
        [CharacterStateName.Idle, () => new IdleState()],
        [CharacterStateName.Walk, () => new WalkState()],
        [CharacterStateName.Attack, () => new AttackState()],
    ]);

    /**
     * 切换状态。
     * @param name 目标状态名称。
     * @param context 角色上下文，用于把配置、移动器、动画器传给状态。
     * @param force 为 true 时，即使目标状态与当前状态相同也重新进入；
     *              换角色后需要重建动作，所以要传 true。
     */
    public change(
        name: CharacterStateName,
        context: ICharacterContext,
        force = false,
    ): void {
        // 相同状态不重复进入，避免动画重新播放或计时器被重置。
        if (!force && this.currentState?.name === name) {
            return;
        }

        // 先退出旧状态，清理事件和临时数据。
        this.currentState?.exit(context);

        const factory = this.factories.get(name);
        if (!factory) {
            throw new Error(`[CharacterStateMachine] 未注册角色状态：${name}`);
        }

        // 创建新状态并进入。
        this.currentState = factory();
        this.currentState.enter(context);
    }

    /**
     * 每帧更新当前状态。
     * @param context 角色上下文。
     * @param dt 帧间隔，单位秒。
     */
    public update(context: ICharacterContext, dt: number): void {
        this.currentState?.update(context, dt);
    }

    /** 获取当前状态名称，方便调试或 UI 显示。 */
    public get currentName(): CharacterStateName | null {
        return this.currentState?.name ?? null;
    }
}

/**
 * CharacterState.ts
 * ------------------------------------------------------------
 * 所有角色状态的基类。
 *
 * 状态模式的核心是：把“进入状态、每帧更新、离开状态”的逻辑
 * 分别放到 IdleState、WalkState、AttackState 等类中。
 *
 * 这样比在一个 update() 里写大量 if/else 更容易维护，
 * 也方便后续新增跳跃、受伤、死亡、技能等状态。
 */

import type { ICharacterContext } from './CharacterTypes';
import { CharacterStateName } from './CharacterTypes';

export abstract class CharacterState {
    /** 状态名称，用于状态机去重、日志和调试。 */
    public abstract readonly name: CharacterStateName;

    /**
     * 进入状态时调用一次。
     * 通常在这里播放动画、初始化计时器、注册事件。
     * @param context 角色运行上下文。
     */
    public enter(_context: ICharacterContext): void {
        // 子类按需重写。
    }

    /**
     * 状态持续期间每帧调用。
     * 通常在这里读取输入、移动角色、判断是否切换状态。
     * @param context 角色运行上下文。
     * @param dt 帧间隔，单位秒。
     */
    public update(_context: ICharacterContext, _dt: number): void {
        // 子类按需重写。
    }

    /**
     * 离开状态时调用一次。
     * 通常在这里清理事件监听、计时器、临时回调。
     * @param context 角色运行上下文。
     */
    public exit(_context: ICharacterContext): void {
        // 子类按需重写。
    }
}

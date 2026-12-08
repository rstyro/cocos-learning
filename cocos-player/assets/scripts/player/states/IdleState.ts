/**
 * IdleState.ts
 * ------------------------------------------------------------
 * 待机状态。
 *
 * 进入时播放 idle 动画并停止移动速度。
 * 每帧检查：
 * - 是否有攻击输入；有则进入 Attack；
 * - 是否有移动输入；有则移动并进入 Walk。
 */

import { CharacterState } from '../CharacterState';
import { CharacterStateName } from '../CharacterTypes';
import type { ICharacterContext } from '../CharacterTypes';

export class IdleState extends CharacterState {
    public readonly name = CharacterStateName.Idle;

    /** 进入待机：播放待机动画，停止移动。 */
    public enter(context: ICharacterContext): void {
        context.animator.play(this.name, context.config.idleClip);
        context.motor.stopHorizontal();
    }

    /**
     * 待机中的每帧逻辑。
     * @param context 角色上下文。
     * @param dt 帧间隔。
     */
    public update(context: ICharacterContext, dt: number): void {
        // 攻击输入优先于移动输入。
        if (context.input.consumeAttack()) {
            context.changeState(CharacterStateName.Attack);
            return;
        }

        const moveX = context.input.moveX;
        const moveY = context.input.moveY;
        const hasMovement = moveX !== 0 || moveY !== 0;

        if (hasMovement) {
            // 先移动一帧，再切换到 Walk；这样进入 Walk 时角色已经有位移。
            context.motor.move(moveX, moveY, dt, context.config.speed);
            context.changeState(CharacterStateName.Walk);
        }
    }
}

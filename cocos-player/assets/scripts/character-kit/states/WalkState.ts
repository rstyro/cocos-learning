/**
 * WalkState.ts
 * ------------------------------------------------------------
 * 行走状态。
 *
 * 进入时播放 walk 动画。
 * 每帧根据输入移动：
 * - 松开方向键：回到 Idle；
 * - 按下攻击键：进入 Attack；
 * - 持续按住方向键：继续移动。
 */

import { CharacterState } from '../CharacterState';
import { CharacterStateName } from '../CharacterTypes';
import type { ICharacterContext } from '../CharacterTypes';

export class WalkState extends CharacterState {
    public readonly name = CharacterStateName.Walk;

    /** 进入行走状态，播放行走动画。 */
    public enter(context: ICharacterContext): void {
        context.animator.play(this.name, context.config.walkClip);
    }

    /**
     * 行走中的每帧逻辑。
     * @param context 角色上下文。
     * @param dt 帧间隔。
     */
    public update(context: ICharacterContext, dt: number): void {
        // 攻击优先级最高，移动中按攻击会立刻进入攻击状态。
        if (context.input.consumeAttack()) {
            context.changeState(CharacterStateName.Attack);
            return;
        }

        const moveX = context.input.moveX;
        const moveY = context.input.moveY;
        const hasMovement = moveX !== 0 || moveY !== 0;

        // 没有任何方向输入时回到待机。
        if (!hasMovement) {
            context.changeState(CharacterStateName.Idle);
            return;
        }

        context.motor.move(moveX, moveY, dt, context.config.speed);
    }
}

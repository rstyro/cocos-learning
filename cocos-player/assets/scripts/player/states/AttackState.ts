/**
 * AttackState.ts
 * ------------------------------------------------------------
 * 攻击状态。
 *
 * 进入时播放 attack 动画，并监听动画结束事件。
 * 默认攻击期间锁定移动；如果配置允许攻击中移动，则按比例移动。
 *
 * 退出条件有两个：
 * 1. 攻击动画正常播放结束，收到 FINISHED 事件；
 * 2. 动画事件因配置或平台问题没有触发，超过 attackDuration 兜底时间。
 *
 * 攻击结束后，如果玩家仍按住方向键，则回到 Walk，否则回到 Idle。
 */

import { CharacterState } from '../CharacterState';
import { CharacterStateName } from '../CharacterTypes';
import type { ICharacterContext } from '../CharacterTypes';

export class AttackState extends CharacterState {
    public readonly name = CharacterStateName.Attack;

    /** 已经过的攻击时间，用于兜底退出。 */
    private elapsed = 0;

    /** 动画是否已经正常结束。 */
    private animationFinished = false;

    /** 本次攻击是否已经放箭，保证一次攻击只射出一支箭。 */
    private arrowReleased = false;

    /** 进入攻击：重置计时、搭箭、注册结束回调并播放攻击动画。 */
    public enter(context: ICharacterContext): void {
        this.elapsed = 0;
        this.animationFinished = false;
        this.arrowReleased = false;

        // 远程角色才需要搭箭；近战角色只播动作。
        if (context.config.hasRangedAttack) {
            context.arrows.beginDraw();
        }

        // 动画结束时，AnimationController 会调用这个回调。
        context.animator.onAnimationFinished = (finishedState) => {
            if (finishedState === this.name) {
                this.animationFinished = true;
            }
        };

        context.animator.play(this.name, context.config.attackClip);
    }

    /**
     * 攻击中的每帧逻辑。
     * @param context 角色上下文。
     * @param dt 帧间隔。
     */
    public update(context: ICharacterContext, dt: number): void {
        this.elapsed += dt;

        // 到达放箭时间点就射出一支箭，只射一次；近战角色跳过。
        if (
            context.config.hasRangedAttack &&
            !this.arrowReleased &&
            this.elapsed >= context.config.arrowReleaseTime
        ) {
            this.arrowReleased = true;
            context.arrows.release(context.motor.currentFacing);
        }

        // 如果允许攻击中移动，则使用攻击移动速度比例。
        const moveX = context.input.moveX;
        const moveY = context.input.moveY;
        const hasMovement = moveX !== 0 || moveY !== 0;

        if (
            !context.config.lockMovementDuringAttack &&
            hasMovement
        ) {
            context.motor.move(
                moveX,
                moveY,
                dt,
                context.config.speed * context.config.attackMoveSpeedScale,
            );
        }

        const timeout = this.elapsed >= context.config.attackDuration;

        // 动画未结束且兜底时间未到，继续停留在攻击状态。
        if (!this.animationFinished && !timeout) {
            return;
        }

        // 攻击结束后根据当前输入决定回到行走还是待机。
        context.changeState(
            hasMovement
                ? CharacterStateName.Walk
                : CharacterStateName.Idle,
        );
    }

    /** 离开攻击状态时清空动画结束回调，并收起没射出去的箭。 */
    public exit(context: ICharacterContext): void {
        if (context.animator.onAnimationFinished) {
            context.animator.onAnimationFinished = null;
        }

        // 幂等操作：已经放箭时这里只是再隐藏一次待发箭。
        context.arrows.cancel();
    }
}

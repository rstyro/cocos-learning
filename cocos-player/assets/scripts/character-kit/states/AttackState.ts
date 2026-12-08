/**
 * AttackState.ts
 * ------------------------------------------------------------
 * 攻击状态。
 *
 * 进入时播放 attack 动画，并监听动画结束事件；同时把“攻击开始”
 * 通知给当前启用的所有能力（CharacterAbility.onAttackBegin）。
 *
 * 动画走到 attackReleaseTime 的那一刻再通知一次“生效”
 * （onAttackRelease）——远程角色在这里放箭，近战角色以后可以在这里开判定框。
 * 状态机自己不知道任何具体战斗逻辑，所以这套代码换个游戏也能直接用。
 *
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

    /** 已经过的攻击时间，用于生效判定和兜底退出。 */
    private elapsed = 0;

    /** 动画是否已经正常结束。 */
    private animationFinished = false;

    /** 本次攻击是否已经通知过 onAttackRelease，保证一次攻击只触发一次。 */
    private released = false;

    /** 本次攻击使用的攻速倍率，进入攻击时锁定。 */
    private speedScale = 1;

    /**
     * 把攻速倍率限制在合理范围，避免 0 或负数让动画和计时失效。
     * @param value 配置里的攻速倍率。
     */
    private static clampSpeed(value: number): number {
        if (!Number.isFinite(value) || value <= 0) {
            return 1;
        }

        return Math.min(5, Math.max(0.2, value));
    }

    /** 进入攻击：重置计时、通知能力、注册结束回调并播放攻击动画。 */
    public enter(context: ICharacterContext): void {
        this.elapsed = 0;
        this.animationFinished = false;
        this.released = false;

        // 通知能力“攻击开始了”，例如弓箭手在这里把箭搭到弓上。
        for (const ability of context.abilities) {
            ability.onAttackBegin(context);
        }

        // 动画结束时，AnimationController 会调用这个回调。
        context.animator.onAnimationFinished = (finishedState) => {
            if (finishedState === this.name) {
                this.animationFinished = true;
            }
        };

        // 攻速倍率在进入攻击时锁定一次，避免攻击中途改数值导致节奏跳变。
        this.speedScale = AttackState.clampSpeed(context.config.attackSpeedScale);

        context.animator.play(
            this.name,
            context.config.attackClip,
            this.speedScale,
        );
    }

    /**
     * 攻击中的每帧逻辑。
     * @param context 角色上下文。
     * @param dt 帧间隔。
     */
    public update(context: ICharacterContext, dt: number): void {
        this.elapsed += dt;

        // 把真实时间换算成“剪辑内时间”：攻速 2 倍时，走 0.2 秒相当于剪辑走了 0.4 秒。
        const progress = this.elapsed * this.speedScale;

        // 到达生效瞬间，通知所有能力；每段攻击只通知一次。
        if (!this.released && progress >= context.config.attackReleaseTime) {
            this.released = true;

            for (const ability of context.abilities) {
                ability.onAttackRelease(context);
            }
        }

        // 如果允许攻击中移动，则使用攻击移动速度比例。
        const moveX = context.input.moveX;
        const moveY = context.input.moveY;
        const hasMovement = moveX !== 0 || moveY !== 0;

        if (!context.config.lockMovementDuringAttack && hasMovement) {
            context.motor.move(
                moveX,
                moveY,
                dt,
                context.config.speed * context.config.attackMoveSpeedScale,
            );
        }

        // attackDuration 是剪辑自身的时长，也按剪辑内时间比较。
        const timeout = progress >= context.config.attackDuration;

        // 动画未结束且兜底时间未到，继续停留在攻击状态。
        if (!this.animationFinished && !timeout) {
            return;
        }

        // 攻击结束后根据当前输入决定回到行走还是待机。
        context.changeState(
            hasMovement ? CharacterStateName.Walk : CharacterStateName.Idle,
        );
    }

    /** 离开攻击状态时清空动画回调，并通知能力收尾。 */
    public exit(context: ICharacterContext): void {
        if (context.animator.onAnimationFinished) {
            context.animator.onAnimationFinished = null;
        }

        // 通知能力“攻击结束了”。实现方要保证幂等：
        // 已经放出去的箭不需要回收，这里只是把待发状态复位。
        for (const ability of context.abilities) {
            ability.onAttackEnd(context);
        }
    }
}
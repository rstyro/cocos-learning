/**
 * character-kit 导出入口（表现层）。
 *
 * 这一层不认识任何具体职业，也不认阵营与 HP。
 * 职业脚本请继承 CharacterBehavior，写在项目侧的 characters/ 目录。
 *
 * 阅读顺序：
 * 1. CharacterTypes.ts               状态名、事件、上下文；
 * 2. CharacterConfig.ts              播什么剪辑、攻击什么节奏；
 * 3. CharacterMotor.ts               怎么移动、怎么翻转、边界怎么算；
 * 4. CharacterAnimationController.ts 怎么播动画、怎么广播“播完了”；
 * 5. CharacterStateMachine.ts        状态基类 + 状态机 + 四个内置状态；
 * 6. CharacterBehavior.ts            职业脚本父类（决策入口）；
 * 7. CharacterController.ts          总装：把上面几件事接起来并驱动行为。
 */

export type {
    CharacterStateId,
    ICharacterContext,
    CharacterStateChangedPayload,
    CharacterAttackPayload,
    CharacterAnimationFinishedPayload,
} from './CharacterTypes';
export { CharacterAnimationEvent, CharacterEvent, CharacterStateName, MovementMode } from './CharacterTypes';

export { CharacterAnimationController } from './CharacterAnimationController';
export { CharacterBehavior } from './CharacterBehavior';
export { CharacterConfig } from './CharacterConfig';
export { CharacterController } from './CharacterController';
export { CharacterMotor } from './CharacterMotor';
export type { CharacterStateFactory, CharacterStateGuard } from './CharacterStateMachine';
export {
    AttackState,
    CharacterState,
    CharacterStateMachine,
    DeadState,
    IdleState,
    WalkState,
} from './CharacterStateMachine';
/**
 * character-kit 统一导出入口。
 *
 * 其他脚本可以这样导入：
 * import { CharacterController, CharacterStateName } from '../character-kit';
 *
 * 复用到新项目时，只需要改 CharacterRoster.ts（以及本文件里你没用到的能力导出）。
 *
 * 新手阅读顺序建议：
 * 1. CharacterTypes.ts        先理解状态、输入和上下文接口；
 * 2. CharacterConfig.ts       看每个角色需要配置什么；
 * 3. KeyboardCharacterInput.ts 看输入如何变成方向和攻击信号；
 * 4. CharacterMotor.ts         看角色如何移动和翻转；
 * 5. CharacterAnimationController.ts 看动画如何播放；
 * 6. states/IdleState.ts、WalkState.ts、AttackState.ts；
 * 7. CharacterStateMachine.ts  看状态如何切换；
 * 8. CharacterAbility.ts       看“能力”如何挂钩子；
 * 9. CharacterController.ts    最后看组件如何组装和驱动。
 */

export * from './CharacterTypes';
export * from './CharacterProfile';
export * from './CharacterRoster';
export * from './CharacterConfig';
export * from './KeyboardCharacterInput';
export * from './CharacterMotor';
export * from './CharacterAnimationController';
export * from './CharacterAbility';
export * from './CharacterState';
export * from './CharacterStateMachine';
export * from './CharacterController';
export * from './states/IdleState';
export * from './states/WalkState';
export * from './states/AttackState';

// 内置能力：不需要弓箭时，把这两行和 abilities/ 目录一起删掉即可。
export * from './abilities/ArrowLauncher';
export * from './abilities/ArrowProjectile';
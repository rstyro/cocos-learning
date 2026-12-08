/**
 * CharacterAbility.ts
 * ------------------------------------------------------------
 * 能力基类：挂载在角色节点上的“可开关技能组件”。
 *
 * 这是整套模块能做到“弓箭手射箭、剑士不射箭”而不写 if 分支的关键：
 * 状态机不认识任何具体能力，只在攻击动作的三个时间点挨个通知它们。
 * 弓箭只是其中一个实现，以后加火球、加挥剑判定、加音效，都是同一种写法。
 *
 * 一个能力要不要在某角色身上生效，由 CharacterRoster 里该角色的
 * abilities 数组决定（填 abilityKey），切换角色时控制器会自动 enable/disable。
 */

import { _decorator, Component } from 'cc';
import type { ICharacterContext } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('CharacterAbility')
export abstract class CharacterAbility extends Component {
    /**
     * 能力标识。
     *
     * 角色表里用这个字符串来启用能力，例如弓箭手填 abilities: ['arrow']。
     * 用字符串而不是类名，是因为构建后类名会被压缩，字符串不会被改。
     */
    @property({
        tooltip: '能力标识；在 CharacterRoster 的 abilities 里填它来启用本能力',
    })
    public abilityKey = '';

    /**
     * 攻击动作开始时调用一次。
     * 适合放“起手动作”：搭箭、拔刀、亮特效。
     * @param context 角色上下文。
     */
    public onAttackBegin(_context: ICharacterContext): void {
        // 子类按需重写。
    }

    /**
     * 攻击动作到达生效瞬间时调用一次（由 CharacterConfig.attackReleaseTime 决定）。
     * 适合放“真正造成影响”的逻辑：射出箭矢、开伤害判定框、播放打击音效。
     * @param context 角色上下文。
     */
    public onAttackRelease(_context: ICharacterContext): void {
        // 子类按需重写。
    }

    /**
     * 攻击动作结束或被中断时调用。
     * 适合复位状态：收起没放出去的箭、关掉判定框。
     * @param context 角色上下文。
     */
    public onAttackEnd(_context: ICharacterContext): void {
        // 子类按需重写。
    }
}
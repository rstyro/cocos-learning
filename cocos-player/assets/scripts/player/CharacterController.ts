/**
 * CharacterController.ts
 * ------------------------------------------------------------
 * 角色总控制器，也是状态机的驱动入口。
 *
 * 它负责：
 * 1. 自动查找同一节点上的配置、移动器、动画器和输入组件；
 * 2. 检查必要组件是否缺失；
 * 3. 把配置中的攻击缓冲时间同步给输入模块；
 * 4. 在 onLoad 中进入初始 Idle 状态；
 * 5. 在 update 中把每帧时间传给状态机。
 *
 * 新手通常只需要把这个组件挂到 Player 根节点，
 * 并在编辑器中拖入对应组件和动画剪辑。
 */

import { _decorator, Component } from 'cc';
import { CharacterAnimationController } from './CharacterAnimationController';
import { CharacterConfig } from './CharacterConfig';
import { CharacterMotor } from './CharacterMotor';
import { CharacterStateMachine } from './CharacterStateMachine';
import { CharacterStateName } from './CharacterTypes';
import type { ICharacterContext } from './CharacterTypes';
import { KeyboardCharacterInput } from './KeyboardCharacterInput';

const { ccclass, property } = _decorator;

@ccclass('CharacterController')
export class CharacterController extends Component implements ICharacterContext {
    /** 角色配置：动画剪辑、速度、攻击时长等。 */
    @property({
        type: CharacterConfig,
        tooltip: '角色动画、速度和攻击节奏配置',
    })
    public config!: CharacterConfig;

    /** 移动与朝向模块。 */
    @property({
        type: CharacterMotor,
        tooltip: '移动与朝向模块',
    })
    public motor!: CharacterMotor;

    /** 动画播放模块。 */
    @property({
        type: CharacterAnimationController,
        tooltip: '动画播放模块',
    })
    public animator!: CharacterAnimationController;

    /** 键盘输入模块。 */
    @property({
        type: KeyboardCharacterInput,
        tooltip: '键盘输入模块；接入触屏时可替换为其他 ICharacterInput 实现',
    })
    public input!: KeyboardCharacterInput;

    /** 状态机实例。 */
    private readonly stateMachine = new CharacterStateMachine();

    /** 依赖是否准备完成；未完成时不驱动状态机，避免空引用报错。 */
    private ready = false;

    protected onLoad(): void {
        this.autoBindComponents();

        if (!this.validateDependencies()) {
            // 组件缺失时禁用当前控制器，避免每帧刷空引用错误。
            this.enabled = false;
            return;
        }

        // 配置中的缓冲时间优先，保证策划调整时不需要改输入脚本。
        this.input.attackBufferDuration = this.config.attackInputBuffer;

        this.ready = true;

        // 游戏开始时进入待机状态。
        this.stateMachine.change(CharacterStateName.Idle, this);
    }

    /**
     * 每帧驱动状态机。
     * @param dt 帧间隔，单位秒。
     */
    protected update(dt: number): void {
        if (!this.ready) {
            return;
        }

        this.stateMachine.update(this, dt);
    }

    /**
     * 对外暴露的状态切换方法。
     * @param state 目标状态名称。
     */
    public changeState(state: CharacterStateName): void {
        if (!this.ready) {
            return;
        }

        this.stateMachine.change(state, this);
    }

    /**
     * 自动绑定未在编辑器中手动拖入的组件。
     * 推荐仍在编辑器中显式拖入，自动查找只是兜底。
     */
    private autoBindComponents(): void {
        if (!this.config) {
            this.config = this.getComponent(CharacterConfig);
        }

        if (!this.motor) {
            this.motor = this.getComponent(CharacterMotor);
        }

        if (!this.animator) {
            this.animator = this.getComponent(CharacterAnimationController);
        }

        if (!this.input) {
            this.input = this.getComponent(KeyboardCharacterInput);
        }
    }

    /**
     * 检查所有必要组件是否存在。
     * @returns 依赖完整返回 true，否则返回 false。
     */
    private validateDependencies(): boolean {
        const missing: string[] = [];

        if (!this.config) missing.push('CharacterConfig');
        if (!this.motor) missing.push('CharacterMotor');
        if (!this.animator) missing.push('CharacterAnimationController');
        if (!this.input) missing.push('KeyboardCharacterInput');

        if (missing.length > 0) {
            console.error(
                `[CharacterController] 缺少必要组件：${missing.join(', ')}。`,
            );
            return false;
        }

        return true;
    }
}

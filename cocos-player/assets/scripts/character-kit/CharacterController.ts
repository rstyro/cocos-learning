/**
 * CharacterController.ts
 * ------------------------------------------------------------
 * 表现层总装：把配置、移动、动画、状态机接起来，并每帧驱动职业脚本。
 *
 * 它不管战斗：不认阵营、不知道敌人在哪、不结算伤害。
 * 它提供的是一套“动作 API”，职业脚本（CharacterBehavior 子类）调用它就能动起来。
 *
 * 一句话：CombatUnit 决定“该不该打”，Behavior 决定“怎么打”，Controller 负责“打出来”。
 */

import { _decorator, Component, EventTarget, Node } from 'cc';
import { CharacterAnimationController } from './CharacterAnimationController';
import { CharacterBehavior } from './CharacterBehavior';
import { CharacterConfig } from './CharacterConfig';
import { CharacterMotor } from './CharacterMotor';
import { CharacterEvent, CharacterStateName } from './CharacterTypes';
import type {
    CharacterStateChangedPayload,
    CharacterStateId,
    ICharacterContext,
} from './CharacterTypes';
import type { CharacterStateFactory, CharacterStateGuard } from './CharacterStateMachine';
import { CharacterStateMachine } from './CharacterStateMachine';

const { ccclass, property } = _decorator;

@ccclass('CharacterController')
export class CharacterController extends Component {
    /** 表现参数组件。 */
    @property({
        type: CharacterConfig,
        tooltip: '表现参数组件；留空自动获取',
    })
    public config: CharacterConfig | null = null;

    /** 移动组件。 */
    @property({
        type: CharacterMotor,
        tooltip: '移动组件；留空自动获取',
    })
    public motor: CharacterMotor | null = null;

    /** 动画组件。 */
    @property({
        type: CharacterAnimationController,
        tooltip: '动画组件；留空自动获取',
    })
    public animator: CharacterAnimationController | null = null;

    /** 职业脚本；留空自动获取同节点上的 CharacterBehavior 子类。 */
    @property({
        type: CharacterBehavior,
        tooltip: '职业脚本；留空自动获取同节点的 CharacterBehavior 子类',
    })
    public behavior: CharacterBehavior | null = null;

    /** 对外事件通道。 */
    public readonly events = new EventTarget();

    /** 状态机。 */
    public readonly stateMachine = new CharacterStateMachine();

    /** 运行上下文。 */
    private context: ICharacterContext | null = null;

    /** 是否还活着；死亡后控制器不再驱动行为。 */
    private alive = true;

    /** 职业脚本是否已绑定；防止重复 bind 导致事件重复订阅。 */
    private bound = false;

    /** 是否已提醒过“没有职业脚本”。 */
    private warnedNoBehavior = false;

    protected onLoad(): void {
        this.autoBind();

        if (!this.config || !this.motor || !this.animator) {
            console.error(
                '[CharacterController] 缺少必要组件（CharacterConfig / CharacterMotor / ' +
                    'CharacterAnimationController），表现层无法启动。',
            );
            return;
        }

        this.buildContext();

        this.stateMachine.onChange = (from, to) => {
            const payload: CharacterStateChangedPayload = { from, to };

            this.events.emit(CharacterEvent.StateChanged, payload);
        };

        // 先进入待机，保证第一帧就有状态；职业脚本推迟到 start() 再绑，
        // 因为 onLoad 阶段同节点上后加的组件还不一定齐（运行时动态挂载时尤其如此）。
        this.changeState(CharacterStateName.Idle, true);
    }

    protected start(): void {
        this.bindBehavior();
    }

    /**
     * 绑定职业脚本。
     *
     * 幂等：重复调用只生效一次。工厂在挂完组件后会显式调用一次，
     * 这样即使 getComponent 按抽象基类找不到子类，也不至于整场不动。
     */
    public bindBehavior(): void {
        const behavior = this.behavior;

        if (!behavior || this.bound || !this.context) {
            return;
        }

        this.bound = true;

        if (this.stateMachine.currentName === null) {
            this.changeState(CharacterStateName.Idle, true);
        }

        behavior.bind(this);
    }

    protected update(dt: number): void {
        if (!this.context) {
            return;
        }

        this.stateMachine.update(this.context, dt);

        if (!this.alive) {
            return;
        }

        // 没有职业脚本就等于没有大脑：单位会一直站着。这种情况必须报出来，
        // 否则表现层看起来“一切正常”，但场上什么都不发生。
        if (!this.behavior) {
            if (!this.warnedNoBehavior) {
                this.warnedNoBehavior = true;
                console.error(
                    '[CharacterController] 没有绑定职业脚本（CharacterBehavior 子类），' +
                        '单位不会做任何决策。请检查组件挂载顺序或显式赋值 controller.behavior。',
                );
            }

            return;
        }

        this.behavior.think(dt);
    }

    protected onDestroy(): void {
        this.events.removeAll(CharacterEvent.StateChanged);
        this.events.removeAll(CharacterEvent.AttackBegin);
        this.events.removeAll(CharacterEvent.AttackRelease);
        this.events.removeAll(CharacterEvent.AttackEnd);
    }

    /** 当前状态名。 */
    public get currentState(): CharacterStateId | null {
        return this.stateMachine.currentName;
    }

    /** 是否存活。 */
    public get isAlive(): boolean {
        return this.alive;
    }

    /** 自身节点。 */
    public get nodeRef(): Node {
        return this.node;
    }

    /**
     * 切换状态。
     * @param name 目标状态名。
     * @param force 跳过同状态去重。
     */
    public changeState(name: CharacterStateId, force = false): void {
        if (!this.context) {
            return;
        }

        this.stateMachine.change(name, this.context, force);
    }

    /**
     * 注册职业私有状态。
     * @param name 状态名。
     * @param factory 状态工厂。
     */
    public registerState(name: CharacterStateId, factory: CharacterStateFactory): void {
        this.stateMachine.register(name, factory);
    }

    /**
     * 设置状态转移守则。
     * @param guard 守则；传 null 取消。
     */
    public setStateGuard(guard: CharacterStateGuard | null): void {
        this.stateMachine.setGuard(guard);
    }

    /**
     * 按方向移动一帧。
     * @param dirX 水平方向：-1 / 0 / 1。
     * @param dirY 垂直方向：-1 / 0 / 1。
     * @param dt 帧间隔，单位秒。
     * @param speed 移动速度。
     */
    public move(dirX: number, dirY: number, dt: number, speed: number): void {
        if (!this.alive) {
            return;
        }

        this.motor?.move(dirX, dirY, dt, speed);
    }

    /**
     * 朝某个横坐标走一帧，并自动转向；用于横版自动战斗的追击。
     * @param targetX 目标的世界横坐标。
     * @param dt 帧间隔，单位秒。
     * @param speed 移动速度。
     * @returns 与目标的水平剩余距离（正数）。
     */
    public moveToward(targetX: number, dt: number, speed: number): number {
        const dx = targetX - this.node.worldPosition.x;
        const distance = Math.abs(dx);

        if (!this.alive || distance <= 1) {
            this.motor?.stopHorizontal();
            return distance;
        }

        this.move(dx > 0 ? 1 : -1, 0, dt, speed);

        return distance;
    }

    /**
     * 朝某个坐标走一帧（二维），用于自由场地的追击；只有水平分量才改朝向。
     * @param targetX 目标的世界横坐标。
     * @param targetY 目标的世界纵坐标。
     * @param dt 帧间隔，单位秒。
     * @param speed 移动速度。
     * @returns 与目标的剩余直线距离（正数）。
     */
    public moveTowardPoint(targetX: number, targetY: number, dt: number, speed: number): number {
        const position = this.node.worldPosition;
        const dx = targetX - position.x;
        const dy = targetY - position.y;
        const distance = Math.hypot(dx, dy);

        if (!this.alive || distance <= 1) {
            this.motor?.stopHorizontal();
            return distance;
        }

        // 差值归一化成 -1/0/1：Motor 内部会再做斜向归一化，这里只给方向。
        this.move(dx > 1 ? 1 : dx < -1 ? -1 : 0, dy > 1 ? 1 : dy < -1 ? -1 : 0, dt, speed);

        return distance;
    }

    /**
     * 转向。
     * @param direction 水平方向；只取符号。
     */
    public face(direction: number): void {
        this.motor?.setFacing(direction);
    }

    /**
     * 请求播放一次攻击动作。
     * @returns 成功进入攻击状态返回 true；已死亡或正在攻击返回 false。
     */
    public playAttack(): boolean {
        if (!this.alive || this.stateMachine.currentName === CharacterStateName.Attack) {
            return false;
        }

        this.changeState(CharacterStateName.Attack, true);

        return true;
    }

    /** 立刻停下（速度归零、回到待机表现）。 */
    public stop(): void {
        this.motor?.stopHorizontal();
        this.changeState(CharacterStateName.Idle);
    }

    /**
     * 进入死亡状态；重复调用无副作用。
     * 由战斗层（CombatUnit）在 HP 归零时调用。
     */
    public die(): void {
        if (!this.alive) {
            return;
        }

        this.alive = false;
        this.changeState(CharacterStateName.Dead, true);

        // 清掉事件通道上的攻击监听，避免残留回调操作已经结束的战斗单位。
        this.behavior?.notifyDeath();
    }

    /**
     * 受伤通知，由战斗层转发给职业脚本。
     * @param amount 本次伤害。
     * @param remain 剩余生命值。
     */
    public notifyDamaged(amount: number, remain: number): void {
        this.behavior?.notifyDamaged(amount, remain);
    }

    /** 补齐未在编辑器里指定的引用。 */
    private autoBind(): void {
        if (!this.config) {
            this.config = this.getComponent(CharacterConfig);
        }

        if (!this.motor) {
            this.motor = this.getComponent(CharacterMotor);
        }

        if (!this.animator) {
            this.animator = this.getComponent(CharacterAnimationController);
        }

        if (!this.behavior) {
            this.behavior = this.getComponent(CharacterBehavior);
        }
    }

    /** 组装上下文；用 getter 保证组件替换后读到的是新值。 */
    private buildContext(): void {
        const self = this;

        this.context = {
            get config(): CharacterConfig {
                return self.config!;
            },
            get motor(): CharacterMotor {
                return self.motor!;
            },
            get animator(): CharacterAnimationController {
                return self.animator!;
            },
            get events(): EventTarget {
                return self.events;
            },
            changeState(state: CharacterStateId, force = false): void {
                self.changeState(state, force);
            },
        };
    }
}
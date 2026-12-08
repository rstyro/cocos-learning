/**
 * KeyboardCharacterInput.ts
 * ------------------------------------------------------------
 * 键盘输入模块。
 *
 * 它只负责两件事：
 * 1. 把 WASD、方向键转换成 X/Y 二维移动方向；
 * 2. 把 Space/J 的攻击按下事件缓存成一次“攻击输入”。
 *
 * 它不负责移动、播放动画或切换状态。这样以后做触屏摇杆时，
 * 只需新增一个 TouchCharacterInput，状态机代码不用改。
 */

import { _decorator, Component, EventKeyboard, Input, KeyCode, input } from 'cc';
import type { ICharacterInput } from './CharacterTypes';

const { ccclass, property } = _decorator;

@ccclass('KeyboardCharacterInput')
export class KeyboardCharacterInput extends Component implements ICharacterInput {
    /**
     * 攻击输入缓冲时间。
     * 通常会在 CharacterController.onLoad() 中被 CharacterConfig 的值覆盖。
     */
    @property({
        tooltip: '攻击输入缓冲时间（秒），通常由 CharacterConfig 自动覆盖',
    })
    public attackBufferDuration = 0.15;

    /** 当前水平输入：-1 左、0 无输入、1 右。 */
    public moveX = 0;

    /** 当前垂直输入：-1 下、0 无输入、1 上。 */
    public moveY = 0;

    /**
     * 当前按住的按键集合。
     * 使用 Set 而不是单个布尔值，是为了同时按下多个键时也能正确处理。
     */
    private readonly pressedKeys = new Set<KeyCode>();

    /** 攻击输入剩余缓冲时间；大于 0 表示仍有一次待消费的攻击输入。 */
    private attackBufferTimer = 0;

    /**
     * 组件加载时注册全局键盘事件。
     * Cocos 生命周期：onLoad 早于 start 和 update。
     */
    protected onLoad(): void {
        input.on(Input.EventType.KEY_DOWN, this.handleKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.handleKeyUp, this);
    }

    /** 组件销毁时移除监听，避免节点销毁后仍收到事件导致报错。 */
    protected onDestroy(): void {
        input.off(Input.EventType.KEY_DOWN, this.handleKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.handleKeyUp, this);
    }

    /**
     * 每帧根据当前按住的按键重新计算方向。
     * @param dt 帧间隔，单位秒。
     */
    protected update(dt: number): void {
        let directionX = 0;
        let directionY = 0;

        // A 或左方向键：向左。
        if (
            this.pressedKeys.has(KeyCode.KEY_A) ||
            this.pressedKeys.has(KeyCode.ARROW_LEFT)
        ) {
            directionX -= 1;
        }

        // D 或右方向键：向右。
        if (
            this.pressedKeys.has(KeyCode.KEY_D) ||
            this.pressedKeys.has(KeyCode.ARROW_RIGHT)
        ) {
            directionX += 1;
        }

        // W 或上方向键：向上。Cocos 坐标系中 Y 轴向上为正。
        if (
            this.pressedKeys.has(KeyCode.KEY_W) ||
            this.pressedKeys.has(KeyCode.ARROW_UP)
        ) {
            directionY += 1;
        }

        // S 或下方向键：向下。
        if (
            this.pressedKeys.has(KeyCode.KEY_S) ||
            this.pressedKeys.has(KeyCode.ARROW_DOWN)
        ) {
            directionY -= 1;
        }

        // 同时按相反方向时，两个方向相加为 0，角色停止。
        this.moveX = directionX;
        this.moveY = directionY;

        // 攻击缓冲随时间递减。
        if (this.attackBufferTimer > 0) {
            this.attackBufferTimer = Math.max(0, this.attackBufferTimer - dt);
        }
    }

    /** 缓存一次攻击输入。 */
    public queueAttack(): void {
        this.attackBufferTimer = this.attackBufferDuration;
    }

    /**
     * 消费攻击输入。
     * 状态机每帧调用一次；如果缓冲有效，就返回 true 并清空缓冲。
     * @returns 是否存在未过期的攻击输入。
     */
    public consumeAttack(): boolean {
        if (this.attackBufferTimer <= 0) {
            return false;
        }

        this.attackBufferTimer = 0;
        return true;
    }

    /**
     * 键盘按下回调。
     * @param event 键盘事件，包含具体按键编码。
     */
    private handleKeyDown(event: EventKeyboard): void {
        // 长按时浏览器会持续发送 KEY_DOWN。
        // 用“按下前是否已经在集合里”判断重复，避免一次按住产生多次攻击缓存。
        const alreadyPressed = this.pressedKeys.has(event.keyCode);
        this.pressedKeys.add(event.keyCode);

        if (
            !alreadyPressed &&
            (event.keyCode === KeyCode.SPACE || event.keyCode === KeyCode.KEY_J)
        ) {
            this.queueAttack();
        }
    }

    /**
     * 键盘抬起回调。
     * @param event 键盘事件。
     */
    private handleKeyUp(event: EventKeyboard): void {
        this.pressedKeys.delete(event.keyCode);
    }
}

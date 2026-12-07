import { _decorator, Component, Button, AudioSource, AudioClip } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 弹框按钮组件：防连点 + 点击音效。
 *
 * 【重要设计约束】本组件是按钮节点上"唯一"的 CLICK 事件监听者。
 * v1 的 bug：PopupDialog 里写 btn.off(CLICK) 想清掉旧监听，却把本组件注册的
 * 防连点监听一起删了，导致防连点失效。
 * 本版改为：业务回调通过 onSafeClick 注入，外部一律不要再 on/off(CLICK)。
 */
@ccclass('PopupButton')
export class PopupButton extends Component {
    @property({ tooltip: '防连点间隔（秒）' }) lockTime = 0.5;

    /** 业务回调，由 PopupDialog 注入；只有防连点解锁后的点击才会触发。 */
    onSafeClick: (() => void) | null = null;

    /** 点击音效，由 PopupDialog.applySkin 按皮肤注入。 */
    clickClip: AudioClip | null = null;

    private _locked = false;
    private _audio: AudioSource | null = null;
    private _bound = false;

    onLoad() {
        // 复用节点上已有的 AudioSource，没有才加，避免重复组件
        this._audio = this.getComponent(AudioSource) ?? this.addComponent(AudioSource);
    }

    onEnable() {
        // 用 _bound 标记保证幂等：节点反复 active 切换不会重复注册
        if (!this._bound) {
            this.node.on(Button.EventType.CLICK, this._onClick, this);
            this._bound = true;
        }
    }

    onDisable() {
        if (this._bound) {
            // off 必须传同一个回调和同一个 this，否则匹配不上
            this.node.off(Button.EventType.CLICK, this._onClick, this);
            this._bound = false;
        }
        // 取消未完成的解锁定时器，并重置锁状态，防止"用过一次就脏"
        this.unscheduleAllCallbacks();
        this._locked = false;
    }

    private _onClick() {
        if (this._locked) return;
        this._locked = true;
        if (this.clickClip && this._audio) this._audio.playOneShot(this.clickClip);
        this.onSafeClick?.();
        // 用 scheduleOnce 而非 setTimeout：节点销毁时定时器自动取消，
        // 且回调在组件上下文里执行，不会在对象销毁后触发（v1 用 setTimeout 的隐患）。
        this.scheduleOnce(() => { this._locked = false; }, this.lockTime);
    }
}

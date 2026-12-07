import { _decorator, Component, Node, EventTouch } from 'cc';
const { ccclass } = _decorator;

/**
 * 遮罩点击关闭组件。挂在 Mask 节点上。
 *
 * 设计要点（针对 v1 的重复注册 bug）：
 * - init() 只设置状态，不注册监听；注册交给 onEnable/onDisable 配对完成。
 * - 这样即使 PopupDialog 每次 open 都调 init，也不会重复注册 TOUCH_END。
 */
@ccclass('PopupMask')
export class PopupMask extends Component {
    /** 点击遮罩是否触发关闭，由 PopupDialog 按 clickToClose 参数注入 */
    clickToClose = true;

    private _onClose: (() => void) | null = null;
    private _bound = false;

    /** 由 PopupDialog.open 调用，设置关闭回调与开关（可被多次调用，幂等）。 */
    init(onClose: () => void, clickToClose: boolean) {
        this._onClose = onClose;
        this.clickToClose = clickToClose;
    }

    onEnable() {
        if (!this._bound) {
            // 只监听 Mask 自己：Mask 与 Panel 是兄弟节点，
            // 点击 Panel 不会命中 Mask，因此不会误触发关闭。
            this.node.on(Node.EventType.TOUCH_END, this._onTouch, this);
            this._bound = true;
        }
    }

    onDisable() {
        if (this._bound) {
            this.node.off(Node.EventType.TOUCH_END, this._onTouch, this);
            this._bound = false;
        }
    }

    private _onTouch(_e: EventTouch) {
        if (this.clickToClose) this._onClose?.();
    }
}

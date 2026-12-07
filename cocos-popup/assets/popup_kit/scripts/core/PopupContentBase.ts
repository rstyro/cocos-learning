import { _decorator, Component, Layout, UITransform } from 'cc';
const { ccclass } = _decorator;

/**
 * 所有弹框内容 Prefab 根节点的基类。
 *
 * 使用方式：自定义内容脚本继承本类，实现 init(params)，把根节点挂到内容 Prefab 上。
 * 壳（PopupDialog）只认这个基类，不关心具体是什么内容——这是"壳与内容解耦"的关键。
 */
@ccclass('PopupContentBase')
export abstract class PopupContentBase extends Component {
    /** 弹框打开时调用，传入业务的 params。壳负责在实例化后调用。 */
    abstract init(params?: any): void;

    /**
     * 关闭前校验：返回 false 会阻止关闭。
     * 典型用法：表单有未保存内容时提示用户，return false 拦住关闭。
     */
    canClose(): boolean { return true; }

    /**
     * 关闭时取值回传给调用方（PopupOpenOpts.onClose 的 result 参数）。
     * 典型用法：选择器弹框把用户选中的项返回出去。
     */
    getResult(): any { return null; }

    /**
     * 皮肤钩子（可选覆写）。壳在皮肤加载完成后调用。
     * 用于内容自己的图标/字体等需要按皮肤切换的资源。
     */
    applySkin?(skin: any): void;

    /**
     * 内容偏好的高度（像素），壳拿它来决定面板多高。
     *
     * 默认实现读节点自身的 `UITransform` 高度；读之前先强制 `Layout` 排一遍，
     * 这样"刚生成完 N 个格子、本帧还没渲染"的内容也能量到真实高度。
     * 内容高度是算出来的（不是 Layout 撑出来的）时，覆写本方法直接返回计算值更稳，
     * 参见 `RewardContent` 与 `ConfirmContent`。
     */
    getPreferredHeight(): number {
        this.node.getComponent(Layout)?.updateLayout();
        return this.node.getComponent(UITransform)?.contentSize.height ?? 0;
    }
}
import { _decorator, Component } from 'cc';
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
}

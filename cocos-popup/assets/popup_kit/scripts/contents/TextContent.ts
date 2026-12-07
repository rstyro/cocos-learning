import { _decorator, Component, Label } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
const { ccclass, property } = _decorator;

/**
 * 纯文本内容组件。挂到 TextContent.prefab 根节点。
 *
 * 注意：PopupManager.openAlert/openConfirm 走的是壳内置的"动态建 Label"路径，
 * 并不需要这个 Prefab。本组件用于你想用 Prefab 方式定制文本样式（如富文本、边距）时。
 */
@ccclass('TextContent')
export class TextContent extends PopupContentBase {
    /** 正文 Label，Inspector 拖引用 */
    @property(Label) lbl: Label = null!;

    /** 壳实例化后调用，params.text 来自 open({ params: { text } }) */
    init(params: { text: string }) {
        if (params?.text) this.lbl.string = params.text;
    }
}

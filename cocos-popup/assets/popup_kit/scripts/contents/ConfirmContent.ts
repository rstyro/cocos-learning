import { _decorator, Component, Label, Sprite } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
import { PopupSkin, PopupSkinData } from '../skin/PopupSkin';
const { ccclass, property } = _decorator;

/**
 * 图文确认内容组件。挂到 ConfirmContent.prefab 根节点。
 * 复用壳的 ButtonBar，自己只放正文 + 可选图标。
 *
 * 图标按皮肤加载：这是 v1 承诺了却没实现的"换肤钩子"，本版在 applySkin 里真正兑现。
 */
@ccclass('ConfirmContent')
export class ConfirmContent extends PopupContentBase {
    @property(Label) lbl: Label = null!;
    @property(Sprite) icon: Sprite = null!;

    private _iconKey: 'success' | 'fail' | 'warning' | null = null;
    private _skinName = 'default';

    /** 壳实例化后调用：设置正文，并按 params.icon 决定是否显示图标。 */
    init(params: { text: string; icon?: 'success' | 'fail' | 'warning'; skin?: string }) {
        this.lbl.string = params.text ?? '';
        this._iconKey = params.icon ?? null;
        this._skinName = params.skin ?? 'default';
        if (this.icon) this.icon.node.active = !!this._iconKey;
    }

    /**
     * 皮肤就绪后由壳调用：按 skin.icons 映射加载对应图标。
     * 用 isValid 判断防止异步回调时节点/组件已销毁。
     */
    applySkin(skin: PopupSkinData) {
        if (!this._iconKey || !this.icon) return;
        PopupSkin.loadFrame(this._skinName, skin.icons[this._iconKey])
            .then((sf) => { if (this.icon?.isValid) this.icon.spriteFrame = sf; })
            .catch(() => { /* 图标缺失不致命，忽略 */ });
    }

    /**
     * 正文是 `RESIZE_HEIGHT` 的 Label，高度要等它排完版才知道。
     * 这里先强制它同步排版，再让基类按 Layout 结果算根节点高度。
     */
    getPreferredHeight(): number {
        this.lbl?.updateRenderData(true);
        return super.getPreferredHeight();
    }
}

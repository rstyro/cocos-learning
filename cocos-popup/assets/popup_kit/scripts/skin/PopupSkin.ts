import { resources, JsonAsset, SpriteFrame, Font, AudioClip, warn } from 'cc';

/** 一组按钮三态资源的名字（不含路径与扩展名） */
export interface ButtonSkinSet { normal: string; pressed: string; disabled: string; }

/** skin_config.json 对应的数据结构。换肤只需换同名资源文件，不动代码。 */
export interface PopupSkinData {
    name: string;
    panel: { spriteFrame: string; border: number[] };
    contentBg: { spriteFrame: string; border: number[] };
    mask: { color: string; alpha: number };
    title: { font: string; color: string; fontSize: number };
    content: { textColor: string; fontSize: number };
    buttons: { primary: ButtonSkinSet; secondary: ButtonSkinSet };
    close: { spriteFrame: string };
    icons: { success: string; fail: string; warning: string };
    audio: { open: string; close: string; click: string };
}

/** 一套皮肤已加载资源的集合，便于 unloadSkin 时统一释放。 */
interface SkinBundle {
    data: PopupSkinData;
    frames: SpriteFrame[];
    fonts: Font[];
    clips: AudioClip[];
}

/**
 * 皮肤加载器。
 *
 * 设计要点（针对 v1 的资源泄漏）：
 * - 一套皮肤只加载一次、addRef 一次，结果缓存常驻内存；
 * - 弹框实例只读引用，不在开关时反复 addRef；
 * - 真正不需要某套皮肤时，调用 unloadSkin 统一 decRef。
 * 这样避免了 v1"每次开关弹框都 addRef 却从不 decRef"的泄漏。
 */
export class PopupSkin {
    /** resources 下的皮肤根目录 */
    static readonly BASE = 'popup_skins';

    /** 已加载完成的皮肤包 */
    private static bundles = new Map<string, SkinBundle>();
    /** 正在加载中的 Promise，防止并发调用 load 同一皮肤时重复发起请求 */
    private static pending = new Map<string, Promise<PopupSkinData>>();

    /** 加载 skin_config.json，结果缓存；并发调用共用同一个 Promise。 */
    static load(skinName: string): Promise<PopupSkinData> {
        const b = this.bundles.get(skinName);
        if (b) return Promise.resolve(b.data);
        const p = this.pending.get(skinName);
        if (p) return p;

        const task = new Promise<PopupSkinData>((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/skin_config`, JsonAsset, (err, cfg) => {
                if (err || !cfg) {
                    this.pending.delete(skinName); // 失败要清掉，否则下次永远拿到失败的 Promise
                    return reject(err);
                }
                const bundle: SkinBundle = {
                    data: cfg.json as PopupSkinData, frames: [], fonts: [], clips: [],
                };
                this.bundles.set(skinName, bundle);
                this.pending.delete(skinName);
                resolve(bundle.data);
            });
        });
        this.pending.set(skinName, task);
        return task;
    }

    /**
     * 加载 SpriteFrame。
     * 注意：图片资源的路径必须带 /spriteFrame 子资源名，否则加载不到。
     * 加载后 addRef 并记入 bundle，由 unloadSkin 统一释放。
     */
    static loadFrame(skinName: string, frameName: string): Promise<SpriteFrame> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${frameName}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (err || !sf) return reject(err);
                sf.addRef();
                bundle?.frames.push(sf);
                resolve(sf);
            });
        });
    }

    /** 加载字体 TTF，同样 addRef 并记录。 */
    static loadFont(skinName: string, fontName: string): Promise<Font> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${fontName}`, Font, (err, f) => {
                if (err || !f) return reject(err);
                f.addRef();
                bundle?.fonts.push(f);
                resolve(f);
            });
        });
    }

    /** 加载音效，同样 addRef 并记录。 */
    static loadAudio(skinName: string, clipName: string): Promise<AudioClip> {
        const bundle = this.bundles.get(skinName);
        return new Promise((resolve, reject) => {
            resources.load(`${this.BASE}/${skinName}/${clipName}`, AudioClip, (err, c) => {
                if (err || !c) return reject(err);
                c.addRef();
                bundle?.clips.push(c);
                resolve(c);
            });
        });
    }

    /**
     * 卸载一套皮肤：逐个 decRef 并清缓存，之后可重新加载。
     * 调用时机：退出游戏、或大版本切换皮肤且确认不再需要旧皮肤时。
     * 注意：调用后如果有弹框还在用旧皮肤资源，需先关闭它们。
     */
    static unloadSkin(skinName: string) {
        const b = this.bundles.get(skinName);
        if (!b) return;
        // isValid 判断：资源可能已被引擎释放，避免对无效资源 decRef
        b.frames.forEach((r) => r.isValid && r.decRef());
        b.fonts.forEach((r) => r.isValid && r.decRef());
        b.clips.forEach((r) => r.isValid && r.decRef());
        this.bundles.delete(skinName);
        warn(`[PopupSkin] unloaded ${skinName}`);
    }
}

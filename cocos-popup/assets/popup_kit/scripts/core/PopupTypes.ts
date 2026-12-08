import { Color, Prefab } from 'cc';
import { PopupLayer } from './PopupLayer';

/**
 * 弹框的形态参数契约。
 *
 * 设计目标：确认弹框与帮助/纯展示弹框共用同一个 PopupDialog 壳，
 * 差异全部由这里的开关表达，而不是做两套 Prefab / 两套脚本。
 */

/** 底部单个按钮的配置。传数组即可实现 0/1/2/任意个按钮。 */
export interface PopupAction {
    /** 按钮文字 */
    text: string;
    /** 样式：primary 主按钮 / secondary 次按钮，默认 primary */
    style?: 'primary' | 'secondary';
    /** 点击回调，可返回 Promise（异步完成后才关闭） */
    onClick?: () => void | Promise<void>;
    /** 点击后是否自动关闭，默认 true；设 false 可做"提交成功后才关" */
    closeOnClick?: boolean;
}

/** 内容区滚动配置。仅当 open() 的 scroll 参数非 false 时生效。 */
export interface ScrollOptions {
    /** 视窗高度（像素），如 360；不填则沿用 ContentRoot 原高度 */
    viewHeight?: number;
    /** 滚动方向，默认 vertical */
    direction?: 'vertical' | 'horizontal' | 'both';
    /** 是否开启惯性，默认 true（对应 ScrollView.inertia） */
    inertia?: boolean;
    /** 是否允许越过边界回弹，默认 true（对应 ScrollView.elastic，3.8 里属性名不是 bounce） */
    bounce?: boolean;
}

/**
 * 打字机正文的播放参数（由 openStory 透传给 TypewriterContent.init）。
 *
 * 这里只放"怎么播"，"播什么"由 openStory 的 text 参数给——
 * 和 PopupOpenOpts 分开放，是因为它们属于内容脚本的私事，壳不该知道。
 */
export interface TypewriterOptions {
    /** 每秒显示字数，默认 24（约 42ms 一个字，接近正常阅读节奏） */
    cps?: number;
    /** 标点后额外停顿：句末 0.18 秒 / 句中 0.08 秒；设 false 关闭 */
    punctuationPause?: boolean;
    /** 打字中点正文是否直接补全，默认 true */
    skippable?: boolean;
    /** 是否显示末尾闪烁光标，默认 true */
    showCursor?: boolean;
    /** 长文滚动时是否跟随笔尖滚动，默认 true */
    autoScroll?: boolean;
    /** 打完（或补全）后再点正文的回调，AVG 的"继续"；不传则点击无反应 */
    onAdvance?: () => void;
    /** 播放结束回调，skipped 表示是否是玩家点出来的补全 */
    onComplete?: (skipped: boolean) => void;
}

/** 打开弹框的完整参数。四类形态开关是 actions / showClose / clickToClose / scroll。 */
export interface PopupOpenOpts {
    /** 皮肤名，对应 resources/popup_skins/<skin>/，默认 'default' */
    skin?: string;
    /** 挂载层级，默认 Dialog */
    layer?: PopupLayer;
    /** 标题文字 */
    title?: string;
    /** 是否显示右上角关闭 X，默认 true */
    showClose?: boolean;
    /** 自定义内容 Prefab（根节点需挂 PopupContentBase），与 contentText 二选一，Prefab 优先 */
    contentPrefab?: Prefab;
    /** 纯文本内容，与 contentPrefab 二选一；走内部 Label 渲染 */
    contentText?: string;
    /** 透传给内容脚本 init(params) 的业务参数 */
    params?: any;
    /** 内容区滚动：false=不滚动；true=滚动；对象=详细配置 */
    scroll?: boolean | ScrollOptions;
    /** 按钮栏：'ok' 单按钮 / 'ok-cancel' 双按钮 / 'none' 无栏 / 自定义数组，默认 'ok' */
    actions?: PopupAction[] | 'ok' | 'ok-cancel' | 'none';
    /** 点击遮罩是否关闭，默认 false */
    clickToClose?: boolean;
    /** 覆盖皮肤配置里的遮罩透明度（0-255） */
    maskAlpha?: number;
    /** 去重键：同 key 的弹框未关闭时，重复 open 直接返回已有实例（防连点开两个） */
    key?: string;
    /** 打开完成后回调 */
    onOpen?: () => void;
    /** 关闭完成后回调，result 来自内容脚本的 getResult() */
    onClose?: (result?: any) => void;
}

/** 归一化后的按钮配置：style / closeOnClick 一定有值，调用方不必再判空。 */
export type NormalizedAction = Required<Pick<PopupAction, 'text' | 'style' | 'closeOnClick'>> & {
    onClick?: PopupAction['onClick'];
};

/**
 * 把预设字符串或按钮数组统一成数组。
 * 这样 PopupDialog 只需处理一种形态，不用到处 if-else 判断是预设还是数组。
 */
export function normalizeActions(input: PopupOpenOpts['actions']): NormalizedAction[] {
    const preset = (tag: string): PopupAction[] => {
        if (tag === 'none') return [];
        if (tag === 'ok') return [{ text: '确定', style: 'primary' }];
        // 'ok-cancel' 及未知值都按双按钮处理
        return [
            { text: '确定', style: 'primary' },
            { text: '取消', style: 'secondary', closeOnClick: true },
        ];
    };
    const list = Array.isArray(input) ? input : preset(input ?? 'ok');
    return list.map((a) => ({
        text: a.text,
        style: a.style ?? 'primary',
        closeOnClick: a.closeOnClick !== false,
        onClick: a.onClick,
    }));
}

/** 把 boolean / undefined / 对象统一成 { enabled, ... }，简化壳里的判断。 */
export function normalizeScroll(input: PopupOpenOpts['scroll']): ScrollOptions & { enabled: boolean } {
    if (!input) return { enabled: false, viewHeight: 0 };
    if (input === true) return { enabled: true, viewHeight: 0, direction: 'vertical' };
    return { enabled: true, direction: 'vertical', viewHeight: 0, ...input };
}

/**
 * 自行解析 HEX 颜色字符串为 Cocos Color。
 *
 * 为什么不用 Color.fromHEX：该方法在 3.x 各小版本的签名不一致（有的返回 Color，
 * 有的是 out 参数式），自己解析可避免版本兼容问题。
 */
export function hexColor(hex: string, alpha = 255): Color {
    const h = hex.replace('#', '');
    return new Color(
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        alpha,
    );
}

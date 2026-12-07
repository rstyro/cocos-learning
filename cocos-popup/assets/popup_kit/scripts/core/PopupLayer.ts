/**
 * 弹框层级枚举。
 *
 * 层级决定两件事：
 * 1. 挂载的父节点（PopupManager 为每一层建一个兄弟节点）；
 * 2. 互斥行为——Dialog / System 属"模态层"，同层同一时刻只显示一个，后来的排队。
 */
export enum PopupLayer {
    /** 普通弹窗，可叠加 */
    Popup = 'Popup',
    /** 模态弹窗，同层互斥排队 */
    Dialog = 'Dialog',
    /** 系统级（断线、更新），盖住一切 */
    System = 'System',
    /** 飘字提示，不挡操作 */
    Toast = 'Toast',
}

/**
 * 层级节点的创建顺序 = 渲染优先级（Cocos 中后添加的兄弟节点渲染在上）。
 *
 * 为什么把 System 放最后：v1 曾直接按枚举定义顺序添加，导致 Toast 在 System 之上，
 * "系统级盖住一切"的语义被破坏。这里显式排序，避免依赖枚举书写顺序。
 */
export const LAYER_ORDER: PopupLayer[] = [
    PopupLayer.Popup,
    PopupLayer.Dialog,
    PopupLayer.Toast,
    PopupLayer.System, // 必须最后添加，才能盖住其它层
];

/** 需要互斥排队的层：新弹框打开时若同层已有活动弹框，则入队等待。 */
export const EXCLUSIVE_LAYERS = new Set<PopupLayer>([
    PopupLayer.Dialog,
    PopupLayer.System,
]);

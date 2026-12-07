import { _decorator, Component, Node, Prefab, instantiate, Label, Layout } from 'cc';
import { PopupContentBase } from '../core/PopupContentBase';
const { ccclass, property } = _decorator;

/** 单条奖励数据 */
interface Reward { id: number; name: string; count: number; }

/**
 * 奖励格子内容组件。挂到 RewardContent.prefab 根节点。
 * 演示"动态内容"的做法：按传入数据实例化 N 个格子。
 *
 * 若此 Prefab 用于滚动弹框，grid 节点建议挂 Layout(Vertical, ResizeMode=CONTAINER)，
 * 让高度随格子数自动撑开，ScrollView 才能正确滚动。
 */
@ccclass('RewardContent')
export class RewardContent extends PopupContentBase {
    /** 格子容器，Inspector 拖引用 */
    @property(Node) grid: Node = null!;
    /** 单个格子的 Prefab（RewardCell.prefab） */
    @property(Prefab) cellPrefab: Prefab = null!;

    /** 壳实例化后调用：按 params.items 生成格子。 */
    init(params: { items: Reward[] }) {
        this.grid.removeAllChildren();
        (params.items ?? []).forEach((r) => {
            const n = instantiate(this.cellPrefab);
            n.parent = this.grid;

            // 格子结构约定：Name 左对齐放名称，Count 右对齐放数量。
            // 找不到这两个子节点时退回"任意一个 Label 拼成一串"，兼容旧格子 Prefab。
            const lbName = n.getChildByName('Name')?.getComponent(Label) ?? null;
            const lbCount = n.getChildByName('Count')?.getComponent(Label) ?? null;
            if (lbName) lbName.string = r.name;
            if (lbCount) lbCount.string = `×${r.count}`;
            if (!lbName && !lbCount) {
                const lb = n.getComponentInChildren(Label);
                if (lb) lb.string = `${r.name}×${r.count}`;
            }
        });
        // 格子是这一帧新加的，先让 grid 的 Layout 排一遍，父级才量得到真实高度
        this.grid.getComponent(Layout)?.updateLayout();
        this.node.getComponent(Layout)?.updateLayout();
    }

    /** 高度由格子行数决定：先排 grid，再交给基类读根节点高度。 */
    getPreferredHeight(): number {
        this.grid?.getComponent(Layout)?.updateLayout();
        return super.getPreferredHeight();
    }
}

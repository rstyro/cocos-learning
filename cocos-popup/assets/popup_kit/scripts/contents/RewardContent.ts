import { _decorator, Component, Node, Prefab, instantiate, Label } from 'cc';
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
            const lb = n.getComponentInChildren(Label);
            if (lb) lb.string = `${r.name}×${r.count}`;
        });
    }
}

/**
 * CharacterTabs.ts
 * ------------------------------------------------------------
 * 顶部 tab 换人：点哪个就切哪个。
 *
 * buttons 数组的下标直接对应 CHARACTER_ROSTER 的下标，0 = 弓箭手、1 = 剑士、2 = 刺客。
 *
 * 为什么 tab 顺序必须和角色表顺序一致：
 * 这样新增角色时只需要往数据表里加一项、再往 buttons 里拖一个按钮，
 * 不需要另外维护“按钮 → 角色”的映射，少一处能填错的地方。
 *
 * 选中态只做了一件事：改 tab 上 Label 的颜色。
 * 想换成底图切换、放大、加光效，改 refreshHighlight() 一处即可。
 */

import { _decorator, Button, Color, Component, Label } from 'cc';
import { CharacterController } from '../character-kit/CharacterController';
import { CHARACTER_ROSTER } from '../character-kit/CharacterRoster';

const { ccclass, property } = _decorator;

@ccclass('CharacterTabs')
export class CharacterTabs extends Component {
    /** 要切换的角色控制器，通常是场景里的 Player。 */
    @property({
        type: CharacterController,
        tooltip: '要切换的角色控制器，拖入场景中的 Player',
    })
    public controller: CharacterController | null = null;

    /**
     * tab 按钮，顺序必须和 CHARACTER_ROSTER 一致。
     * 按下标 0、1、2 依次拖入 play1、play2、play3。
     */
    @property({
        type: [Button],
        tooltip: '按角色表顺序排列的 tab 按钮；下标即角色下标',
    })
    public buttons: Button[] = [];

    /**
     * 选中 tab 的文字颜色。
     *
     * 用的是深朱橙：游戏背景是明亮的天空和阳光，浅色字会被背景吃掉，
     * 深色字在任何亮背景上都立得住，选中态靠这个饱和度高的橙色做强调。
     */
    @property({
        tooltip: '选中 tab 的文字颜色',
    })
    public selectedColor: Color = new Color(226, 83, 31, 255);

    /** 未选中 tab 的文字颜色：深棕，比选中态低调但仍清晰。 */
    @property({
        tooltip: '未选中 tab 的文字颜色',
    })
    public normalColor: Color = new Color(62, 46, 34, 255);

    /**
     * 文字描边颜色。
     *
     * 描边是保证任何背景下都能看清的关键：深色字配一圈米白描边，
     * 落在高光天空上也不会糊。不想要描边就把 outlineWidth 设为 0。
     */
    @property({
        tooltip: '文字描边颜色；深色字配浅描边，任何背景都清晰',
    })
    public outlineColor: Color = new Color(255, 246, 228, 255);

    /** 描边宽度（像素）；0 表示关闭描边。仅对系统字体/TTF 生效，位图字体无效。 */
    @property({
        tooltip: '描边宽度（像素）；0 表示不描边',
    })
    public outlineWidth = 2;

    /** 是否用角色表的 displayName 覆盖 tab 上的文字，保证两处不会写岔。 */
    @property({
        tooltip: '用角色表的 displayName 覆盖 tab 文字，避免两处维护',
    })
    public syncLabelText = true;

    /** 默认选中的 tab 下标；如果 controller 上已经有角色标识，以它为准。 */
    @property({
        tooltip: '默认选中的 tab 下标；controller 已有角色时以它为准',
    })
    public startIndex = 0;

    /** 当前选中的下标。 */
    private currentIndex = 0;

    /** 是否正在切换；加载是异步的，防止连点导致重复加载。 */
    private switching = false;

    /** 每个 tab 的点击回调，销毁时要用同一个引用去 off。 */
    private readonly handlers: Array<(() => void) | null> = [];

    protected onLoad(): void {
        if (!this.controller) {
            console.error('[CharacterTabs] 未指定 CharacterController。');
            return;
        }

        this.currentIndex = this.resolveStartIndex();
        this.controller.characterKey = CHARACTER_ROSTER[this.currentIndex].key;

        this.buttons.forEach((button, index) => {
            if (!button) {
                this.handlers[index] = null;
                return;
            }

            const handler = () => this.select(index);
            this.handlers[index] = handler;
            button.node.on(Button.EventType.CLICK, handler, this);
        });

        this.refreshHighlight();
    }

    protected onDestroy(): void {
        this.buttons.forEach((button, index) => {
            const handler = this.handlers[index];

            if (button && handler) {
                button.node.off(Button.EventType.CLICK, handler, this);
            }
        });

        this.handlers.length = 0;
    }

    /**
     * 切到指定下标的角色。
     * @param index CHARACTER_ROSTER 中的下标。
     */
    public select(index: number): void {
        if (!this.controller) {
            return;
        }

        if (index < 0 || index >= CHARACTER_ROSTER.length) {
            console.warn(`[CharacterTabs] 角色下标越界：${index}`);
            return;
        }

        // 点已经选中的 tab 不重复加载资源。
        if (index === this.currentIndex) {
            return;
        }

        // 上一次切换还没加载完，忽略这次点击。
        if (this.switching) {
            return;
        }

        const previous = this.currentIndex;

        // 先亮起选中态，给玩家即时反馈，不必等资源加载完。
        this.currentIndex = index;
        this.refreshHighlight();

        this.switching = true;

        // 不用 Promise.finally：项目编译目标是 ES2015，没有 finally 的类型声明。
        this.controller.switchCharacter(CHARACTER_ROSTER[index]).then(
            () => {
                this.switching = false;
            },
            (error: unknown) => {
                // 失败时回滚选中态，避免界面显示的和大街上站着的不一致。
                this.switching = false;
                this.currentIndex = previous;
                this.refreshHighlight();
                console.error('[CharacterTabs] 切换角色失败。', error);
            },
        );
    }

    /**
     * 计算初始选中下标。
     * 优先跟随 controller 上已有的角色标识，便于以后从存档恢复。
     */
    private resolveStartIndex(): number {
        const key = this.controller?.characterKey ?? '';
        const found = CHARACTER_ROSTER.findIndex((profile) => profile.key === key);

        if (found >= 0) {
            return found;
        }

        if (this.startIndex >= 0 && this.startIndex < CHARACTER_ROSTER.length) {
            return this.startIndex;
        }

        return 0;
    }

    /** 刷新选中态：文字颜色、描边，以及可选的文字内容。 */
    private refreshHighlight(): void {
        this.buttons.forEach((button, index) => {
            if (!button) {
                return;
            }

            const label = button.node.getComponentInChildren(Label);

            if (!label) {
                return;
            }

            label.color =
                index === this.currentIndex ? this.selectedColor : this.normalColor;

            this.applyTextOutline(label);

            if (this.syncLabelText && CHARACTER_ROSTER[index]) {
                label.string = CHARACTER_ROSTER[index].displayName;
            }
        });
    }

    /**
     * 给 Label 加描边。
     *
     * 3.8.2 起引擎推荐直接用 Label 上的 enableOutline / outlineColor / outlineWidth，
     * 不再新增 LabelOutline 组件，所以这里走 Label 自己的一套。
     * @param label 目标文字组件。
     */
    private applyTextOutline(label: Label): void {
        const width = Math.max(0, this.outlineWidth);

        label.enableOutline = width > 0;

        if (width > 0) {
            label.outlineColor = this.outlineColor;
            label.outlineWidth = width;
        }
    }
}
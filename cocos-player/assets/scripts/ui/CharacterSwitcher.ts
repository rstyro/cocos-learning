/**
 * CharacterSwitcher.ts
 * ------------------------------------------------------------
 * 顶部的“更换角色”按钮。
 *
 * 它只做三件事：
 * 1. 监听按钮点击；
 * 2. 在 CharacterRoster 里循环取下一个角色；
 * 3. 把角色交给 CharacterController 去加载和切换。
 *
 * 切换逻辑本身不写在这里，所以以后换成滑动列表、角色卡片、
 * 或者长按弹出角色选择面板，都可以复用同一个 controller.switchCharacter()。
 */

import { _decorator, Button, Component, Label } from 'cc';
import { CharacterController } from '../player/CharacterController';
import { CHARACTER_ROSTER } from '../player/CharacterRoster';
import type { CharacterProfile } from '../player/CharacterProfile';

const { ccclass, property } = _decorator;

@ccclass('CharacterSwitcher')
export class CharacterSwitcher extends Component {
    /** 要切换的角色控制器，通常是场景里的 Player。 */
    @property({
        type: CharacterController,
        tooltip: '要切换的角色控制器，拖入场景中的 Player',
    })
    public controller: CharacterController | null = null;

    /** 触发切换的按钮；留空时自动使用本节点上的 Button。 */
    @property({
        type: Button,
        tooltip: '触发切换的按钮；留空时使用本节点上的 Button',
    })
    public button: Button | null = null;

    /** 显示当前角色名的文本，可选。 */
    @property({
        type: Label,
        tooltip: '显示当前角色名的文本，可留空',
    })
    public nameLabel: Label | null = null;

    /** 启动时使用角色表中的第几个角色，需和 Player 预制体上配的动画一致。 */
    @property({
        tooltip: '启动时使用的角色在数据表中的下标，默认 0 = 弓箭手',
    })
    public startIndex = 0;

    /** 角色表，默认就是 CHARACTER_ROSTER。 */
    private profiles: readonly CharacterProfile[] = CHARACTER_ROSTER;

    /** 当前角色下标。 */
    private index = 0;

    /** 是否正在切换；加载是异步的，防止连点导致重复加载。 */
    private switching = false;

    protected onLoad(): void {
        if (!this.controller) {
            console.error('[CharacterSwitcher] 未指定 CharacterController。');
            return;
        }

        if (!this.button) {
            this.button = this.getComponent(Button);
        }

        // 下标越界时回落到 0，避免手滑填了非法值。
        this.index =
            this.startIndex >= 0 && this.startIndex < this.profiles.length
                ? this.startIndex
                : 0;
        this.controller.characterKey = this.profiles[this.index].key;

        this.button?.node.on(Button.EventType.CLICK, this.handleClick, this);
        this.refreshLabel();
    }

    protected onDestroy(): void {
        this.button?.node.off(Button.EventType.CLICK, this.handleClick, this);
    }

    /** 点击后切到下一个角色，到表尾后回到第一个。 */
    private handleClick(): void {
        if (this.switching || !this.controller) {
            return;
        }

        this.index = (this.index + 1) % this.profiles.length;
        const profile = this.profiles[this.index];

        this.switching = true;

        // 不用 Promise.finally：项目编译目标是 ES2015，没有 finally 的类型声明。
        this.controller.switchCharacter(profile).then(
            () => {
                this.switching = false;
                this.refreshLabel();
            },
            (error: unknown) => {
                this.switching = false;
                console.error('[CharacterSwitcher] 切换角色失败。', error);
            },
        );
    }

    /** 刷新按钮上的角色名。 */
    private refreshLabel(): void {
        if (this.nameLabel) {
            this.nameLabel.string = this.profiles[this.index].displayName;
        }
    }
}
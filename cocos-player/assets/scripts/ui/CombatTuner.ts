/**
 * CombatTuner.ts
 * ------------------------------------------------------------
 * 战斗参数调参组件（调试用，整份删掉不影响游戏逻辑）。
 *
 * 这个组件**不创建任何节点或组件**，面板完全由你在编辑器里搭。
 * 它只做两件事：
 * 1. 把面板上的四个输入框接到角色参数上（边输入边生效）；
 * 2. 把参数下发到 CharacterConfig / ArrowLauncher。
 *
 * 四个输入框的含义：
 * - 箭数：每次攻击射出几支箭        → ArrowLauncher.arrowsPerShot
 * - 散射：多发时的总散射角度（度）  → ArrowLauncher.spreadAngle
 * - 攻速：攻击速度倍率              → CharacterConfig.attackSpeedScale
 * - 移速：移动速度；0 = 跟随角色表  → CharacterConfig.speed
 *
 * 编辑器里的接线方式见类末尾注释，或直接照属性面板上的 tooltip 拖。
 */

import { _decorator, Component, director, EditBox, Label } from 'cc';
import { CharacterController } from '../character-kit/CharacterController';
import { ArrowLauncher } from '../character-kit/abilities/ArrowLauncher';

const { ccclass, property } = _decorator;

@ccclass('CombatTuner')
export class CombatTuner extends Component {
    /** 目标角色控制器；留空时自动在场景里找。 */
    @property({
        type: CharacterController,
        tooltip: '目标角色控制器；留空时自动在场景里找',
    })
    public controller: CharacterController | null = null;

    /** 弓箭能力组件；留空时自动从角色节点上找。 */
    @property({
        type: ArrowLauncher,
        tooltip: '弓箭能力组件；留空时自动从角色节点上找',
    })
    public launcher: ArrowLauncher | null = null;

    /** 箭数输入框（面板上的 EditBox）。 */
    @property({
        type: EditBox,
        tooltip: '箭数输入框：拖面板上的 EditBox 进来',
    })
    public arrowsInput: EditBox | null = null;

    /** 散射角输入框。 */
    @property({
        type: EditBox,
        tooltip: '散射角输入框：拖面板上的 EditBox 进来',
    })
    public spreadInput: EditBox | null = null;

    /** 攻速输入框。 */
    @property({
        type: EditBox,
        tooltip: '攻速输入框：拖面板上的 EditBox 进来',
    })
    public speedInput: EditBox | null = null;

    /** 移速输入框。 */
    @property({
        type: EditBox,
        tooltip: '移速输入框：拖面板上的 EditBox 进来',
    })
    public moveInput: EditBox | null = null;

    /** 每次攻击射出的箭矢数量。 */
    @property({
        tooltip: '每次攻击射出的箭矢数量',
        range: [1, 9, 1],
    })
    public arrowsPerShot = 1;

    /** 多发时的散射总角度（度）。 */
    @property({
        tooltip: '多发时的总散射角度（度），例如 20 表示 ±10 度',
        range: [0, 120, 1],
    })
    public spreadAngle = 20;

    /** 攻击速度倍率。 */
    @property({
        tooltip: '攻击速度倍率：1 = 原速，2 = 快一倍',
        range: [0.2, 5, 0.1],
    })
    public attackSpeedScale = 1;

    /**
     * 移动速度覆盖值。
     *
     * 填 0（默认）表示跟随角色表：每个角色用自己 CharacterRoster 里的 speed，
     * 换人时速度也跟着换。填大于 0 的数就把它固定成这个值，换人也不变。
     */
    @property({
        tooltip: '移动速度覆盖值；0 = 跟随角色表（换人时用该角色自己的速度）',
        range: [0, 2000, 10],
    })
    public moveSpeed = 0;

    /** 可选的数值回显 Label（面板本身已有输入框，可不填）。 */
    @property({
        type: Label,
        tooltip: '可选：额外把当前参数显示到这个 Label 上',
    })
    public readout: Label | null = null;

    /** 上一次已写入的数值，用来判断是否需要重新下发。 */
    private appliedArrows = -1;

    private appliedSpread = -1;

    private appliedSpeed = -1;

    private appliedMove = -1;

    protected onLoad(): void {
        this.resolveTargets();
        this.bindInputs();

        // 先把面板上的文字和组件里的数值对齐，再下发一次。
        this.syncInputs();
        this.apply();
    }

    protected onDestroy(): void {
        this.unbindInputs();
    }

    protected update(): void {
        // 角色可能还没初始化完成，这里持续兜底绑定一次。
        if (!this.controller || !this.launcher) {
            this.resolveTargets();
        }

        // 在 Inspector 里改数字时也要同步到角色和输入框上。
        if (this.isDirty()) {
            this.apply();
            this.syncInputs();
        }
    }

    // ------------------------------------------------------------
    // 参数下发
    // ------------------------------------------------------------

    /**
     * 把当前参数下发到角色组件。
     * 参数会被夹到合法范围，避免 0 支箭或 0 倍速这类无效值。
     */
    public apply(): void {
        const arrows = Math.min(9, Math.max(1, Math.floor(this.arrowsPerShot)));
        const spread = Math.min(120, Math.max(0, this.spreadAngle));
        const speed = Math.min(5, Math.max(0.2, this.attackSpeedScale));
        const move = this.resolveMoveSpeed();

        if (this.launcher) {
            this.launcher.arrowsPerShot = arrows;
            this.launcher.spreadAngle = spread;
        }

        const config = this.controller ? this.controller.config : null;

        if (config) {
            config.attackSpeedScale = speed;

            // 只有明确给了覆盖值才改移速；0 表示跟随角色表，不去动它。
            if (this.moveSpeed > 0) {
                config.speed = move;
            }
        }

        this.appliedArrows = this.arrowsPerShot;
        this.appliedSpread = this.spreadAngle;
        this.appliedSpeed = this.attackSpeedScale;
        this.appliedMove = this.moveSpeed;

        if (this.readout) {
            this.readout.string =
                `箭数 ${arrows} | 散射 ${spread}° | 攻速 ${speed}x | 移速 ${move}`;
        }
    }

    /**
     * 当前实际生效的移速。
     *
     * 覆盖值大于 0 就用覆盖值，否则读角色当前配置（也就是角色表里的 speed）。
     * @returns 移速数值。
     */
    private resolveMoveSpeed(): number {
        if (this.moveSpeed > 0) {
            return Math.min(2000, Math.max(20, this.moveSpeed));
        }

        const config = this.controller ? this.controller.config : null;

        return config ? config.speed : 0;
    }

    /** 参数是否和上一次下发的不一致。 */
    private isDirty(): boolean {
        return (
            this.appliedArrows !== this.arrowsPerShot ||
            this.appliedSpread !== this.spreadAngle ||
            this.appliedSpeed !== this.attackSpeedScale ||
            this.appliedMove !== this.moveSpeed
        );
    }

    // ------------------------------------------------------------
    // 输入框接线
    // ------------------------------------------------------------

    /** 给四个输入框挂事件。 */
    private bindInputs(): void {
        this.bindBox(this.arrowsInput, (value) => {
            this.arrowsPerShot = value;
            this.apply();
        });

        this.bindBox(this.spreadInput, (value) => {
            this.spreadAngle = value;
            this.apply();
        });

        this.bindBox(this.speedInput, (value) => {
            this.attackSpeedScale = value;
            this.apply();
        });

        this.bindBox(this.moveInput, (value) => {
            this.moveSpeed = value;
            this.apply();
        });
    }

    /** 取消四个输入框的事件，销毁时避免回调打到已销毁的组件上。 */
    private unbindInputs(): void {
        for (const box of [
            this.arrowsInput,
            this.spreadInput,
            this.speedInput,
            this.moveInput,
        ]) {
            box?.node.targetOff(this);
        }
    }

    /**
     * 给单个输入框挂“边输入边生效 + 失焦纠正”的回调。
     * @param box 输入框，允许为空（没拖就不绑）。
     * @param onInput 输入变化时的回调。
     */
    private bindBox(box: EditBox | null, onInput: (value: number) => void): void {
        if (!box) {
            return;
        }

        box.node.on(
            EditBox.EventType.TEXT_CHANGED,
            () => {
                this.readNumber(box, onInput);
            },
            this,
        );

        box.node.on(
            EditBox.EventType.EDITING_DID_ENDED,
            () => {
                this.readNumber(box, onInput);
                this.syncInputs();
            },
            this,
        );
    }

    /**
     * 从输入框读数字并回传。
     * @param box 输入框。
     * @param onInput 回调。
     */
    private readNumber(box: EditBox, onInput: (value: number) => void): void {
        const value = Number.parseFloat(box.string);

        // 输入到一半（比如只敲了一个 "-" 或空）时不动参数，避免跳到 0。
        if (!Number.isFinite(value)) {
            return;
        }

        onInput(value);
    }

    /** 把当前参数写回四个输入框，保证界面和实际生效值一致。 */
    private syncInputs(): void {
        if (this.arrowsInput) {
            this.arrowsInput.string = String(Math.min(9, Math.max(1, Math.floor(this.arrowsPerShot))));
        }

        if (this.spreadInput) {
            this.spreadInput.string = String(Math.min(120, Math.max(0, this.spreadAngle)));
        }

        if (this.speedInput) {
            this.speedInput.string = String(
                Math.min(5, Math.max(0.2, this.attackSpeedScale)),
            );
        }

        if (this.moveInput) {
            this.moveInput.string = String(this.resolveMoveSpeed());
        }
    }

    /** 自动查找场景里的角色控制器和弓箭组件。 */
    private resolveTargets(): void {
        if (!this.controller) {
            const scene = director.getScene();
            this.controller = scene ? scene.getComponentInChildren(CharacterController) : null;
        }

        if (!this.launcher && this.controller) {
            this.launcher = this.controller.getComponent(ArrowLauncher);
        }
    }
}
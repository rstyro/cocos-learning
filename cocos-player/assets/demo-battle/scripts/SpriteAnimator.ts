/**
 * SpriteAnimator.ts
 * ------------------------------------------------------------
 * 用 resources 里的序列帧当角色美术，按状态机切换 idle / walk / attack。
 *
 * 为什么不用 Animation 组件 + .anim 剪辑：
 * 剪辑放在 assets/animations 这类非 resources 目录，运行时 load 不到；
 * 而序列帧都在 resources 下，一个 loadDir 就能拿全，接职业也更省事。
 * 想换成图集/骨骼动画，只要实现同名的 setup()，其余层不用动。
 *
 * 分工：状态机决定“现在是 idle 还是 attack”，这里只负责“这个状态画第几帧”。
 */

import { _decorator, Color, Component, Node, resources, Sprite, SpriteFrame, UITransform } from 'cc';
import type { CharacterController } from '../../scripts/character-kit/CharacterController';
import type { CharacterMotor } from '../../scripts/character-kit/CharacterMotor';
import type { CharacterStateChangedPayload } from '../../scripts/character-kit/CharacterTypes';
import { CharacterEvent, CharacterStateName } from '../../scripts/character-kit/CharacterTypes';
import type { FrameSet, UnitEntry } from './UnitEntry';

const { ccclass } = _decorator;

/** 死亡时的染色。 */
const DEAD_TINT = new Color(90, 90, 100, 255);

@ccclass('SpriteAnimator')
export class SpriteAnimator extends Component {
    /** 按文件夹缓存已加载的序列帧，多个单位共用一份。 */
    private static readonly folderCache = new Map<string, SpriteFrame[]>();

    /** 正在加载的文件夹及等待回调。 */
    private static readonly pending = new Map<string, Array<() => void>>();

    /** 承载美术的视觉节点；朝向翻转作用在它上面。 */
    private visual: Node | null = null;

    /** 美术组件。 */
    private sprite: Sprite | null = null;

    /** 当前状态的帧序列。 */
    private frames: SpriteFrame[] = [];

    /** 当前帧序号。 */
    private frameIndex = 0;

    /** 帧计时器。 */
    private frameTimer = 0;

    /** 当前每秒帧数。 */
    private fps = 8;

    /** 当前是否循环。 */
    private loop = true;

    /** 当前状态名。 */
    private currentState = CharacterStateName.Idle as string;

    /** 控制器，用于监听状态变化。 */
    private controller: CharacterController | null = null;

    /** 阵容模板，取帧配置与目标高度。 */
    private entry: UnitEntry | null = null;

    /** 移动组件，载入完成后要按真实体型重算边界。 */
    private motor: CharacterMotor | null = null;

    /** 三套帧配置是否都已就绪。 */
    private ready = false;

    /** 美术缩放；只算一次，之后所有动作共用，避免换状态时忽大忽小。 */
    private artScale = 0;

    /**
     * 队伍染色，与帧图相乘。
     *
     * 两队共用同一套序列帧时，这是分开“自己人 / 敌人”最省事的办法，
     * 不需要给每个职业再画一套图。
     */
    private tint = new Color(255, 255, 255, 255);

    /**
     * 绑定单位并开始加载美术。
     * @param controller 表现层控制器，用它的状态变化驱动帧切换。
     * @param entry 阵容模板。
     * @param motor 移动组件；传 null 则不重算边界。
     * @param tint 队伍染色；留空表示原色。
     */
    public setup(
        controller: CharacterController,
        entry: UnitEntry,
        motor: CharacterMotor | null,
        tint: Color | null = null,
    ): void {
        if (tint) {
            this.tint = tint;
        }
        this.controller = controller;
        this.entry = entry;
        this.motor = motor;

        this.ensureVisual();
        controller.events.on(CharacterEvent.StateChanged, this.handleStateChanged, this);

        // 朝向翻转从此只作用在美术节点上：先把单位节点可能残留的镜像还原，
        // 再把 visual 指给 Motor，否则整棵子树（连血条）都会被镜像。
        if (motor && this.visual) {
            this.node.setScale(1, 1, 1);
            motor.visual = this.visual;
            motor.applyFacingNow();
        }

        const state = controller.currentState;

        this.currentState = (state as string) || CharacterStateName.Idle;

        this.loadAll();
    }

    protected onDestroy(): void {
        this.controller?.events.off(CharacterEvent.StateChanged, this.handleStateChanged, this);
    }

    protected update(dt: number): void {
        if (!this.ready || this.frames.length === 0) {
            return;
        }

        this.frameTimer += dt;

        const step = 1 / Math.max(1, this.fps);

        if (this.frameTimer < step) {
            return;
        }

        // 掉帧时一次可能跨多帧，用 while 追平，别让动画变慢。
        while (this.frameTimer >= step) {
            this.frameTimer -= step;

            if (this.frameIndex + 1 < this.frames.length) {
                this.frameIndex += 1;
            } else if (this.loop) {
                this.frameIndex = 0;
            }
        }

        this.applyFrame();
    }

    /**
     * 状态变化：换序列并从第一帧开始。
     * @param payload 状态变化数据。
     */
    private handleStateChanged(payload: CharacterStateChangedPayload): void {
        this.currentState = payload.to as string;

        if (!this.ready) {
            return;
        }

        this.playState(this.currentState);
    }

    /** 创建视觉节点（一次）。 */
    private ensureVisual(): void {
        if (this.visual && this.visual.isValid) {
            return;
        }

        const visual = new Node('Visual');

        visual.parent = this.node;
        visual.layer = this.node.layer;

        // 血条是另一个子节点，美术必须排在它下面，否则会盖住血条。
        visual.setSiblingIndex(0);

        visual.addComponent(UITransform);

        this.visual = visual;
        this.sprite = visual.addComponent(Sprite);

        // 用 TRIMMED：节点尺寸交给 Sprite 按帧的 originalSize 自动管理，
        // 我们只控制缩放。CUSTOM 需要自己算尺寸，换动作时容易和裁剪量打架。
        this.sprite.sizeMode = Sprite.SizeMode.TRIMMED;
        this.sprite.type = Sprite.Type.SIMPLE;
    }

    /** 加载三套帧配置涉及的文件夹。 */
    private loadAll(): void {
        const entry = this.entry;

        if (!entry) {
            return;
        }

        const sets = [entry.art?.idle, entry.art?.walk, entry.art?.attack].filter(
            (set): set is FrameSet => !!set && !!set.folder,
        );

        if (sets.length === 0) {
            // 没配帧序列就不画美术，让占位方块照常显示。
            console.warn(`[SpriteAnimator] ${entry.key} 没有配置帧序列，跳过美术加载。`);

            return;
        }

        let remaining = sets.length;

        const done = (): void => {
            remaining -= 1;

            if (remaining > 0) {
                return;
            }

            this.ready = true;
            this.playState(this.currentState);
        };

        for (const set of sets) {
            SpriteAnimator.loadFolder(set.folder, () => done());
        }
    }

    /**
     * 从缓存或 resources 载入某个文件夹下的全部序列帧（按文件名排序）。
     * @param folder resources 下的文件夹。
     * @param onDone 载入完成回调。
     */
    private static loadFolder(folder: string, onDone: () => void): void {
        if (SpriteAnimator.folderCache.has(folder)) {
            onDone();

            return;
        }

        const waiting = SpriteAnimator.pending.get(folder);

        if (waiting) {
            waiting.push(onDone);

            return;
        }

        SpriteAnimator.pending.set(folder, [onDone]);

        resources.loadDir(folder, SpriteFrame, (error, assets) => {
            const frames = assets ? assets.slice() : [];

            frames.sort((left, right) => left.name.localeCompare(right.name));

            if (error) {
                console.warn(`[SpriteAnimator] 载入序列帧失败：${folder}`, error);
            }

            SpriteAnimator.folderCache.set(folder, frames);

            const callbacks = SpriteAnimator.pending.get(folder) ?? [];

            SpriteAnimator.pending.delete(folder);

            for (const callback of callbacks) {
                callback();
            }
        });
    }

    /**
     * 切到某个状态的帧序列。
     * @param state 状态名。
     */
    private playState(state: string): void {
        const entry = this.entry;

        if (!entry) {
            return;
        }

        const set =
            state === CharacterStateName.Walk
                ? entry.art?.walk
                : state === CharacterStateName.Attack
                  ? entry.art?.attack
                  : entry.art?.idle;

        // 没配对应状态就退回待机帧，保证角色不会凭空消失。
        const fallback = set ?? entry.art?.idle;

        if (!fallback) {
            return;
        }

        const all = SpriteAnimator.folderCache.get(fallback.folder) ?? [];
        const from = Math.max(0, fallback.from);
        const to = Math.min(all.length - 1, fallback.to);

        this.frames = to >= from ? all.slice(from, to + 1) : [];
        this.fps = fallback.fps > 0 ? fallback.fps : 8;
        this.loop = fallback.loop;
        this.frameIndex = 0;
        this.frameTimer = 0;

        // 死亡：停在最后一帧并染色。
        if (state === CharacterStateName.Dead) {
            this.frames = this.frames.slice(-1);
        }

        this.syncSize(all[0]);

        this.applyFrame();
    }

    /**
     * 按第一帧的尺寸把视觉节点缩放到目标高度。
     *
     * 两个坑都在这里：
     * 1. 要用 originalSize 而不是 rect——Cocos 的 Sprite 在 TRIMMED 模式下
     *    是把整张原图（含透明留白）铺到节点尺寸里，用裁剪后的 rect 算缩放会放大好几倍；
     * 2. 缩放只算一次并缓存——不同动作的帧裁剪量不同，每次换状态重算就会忽大忽小。
     * @param reference 参考帧。
     */
    private syncSize(reference: SpriteFrame | undefined): void {
        const entry = this.entry;
        const visual = this.visual;

        if (!entry || !visual) {
            return;
        }

        if (this.artScale <= 0) {
            if (!reference) {
                return;
            }

            const source = reference.originalSize;

            this.artScale = entry.height > 0 ? entry.height / Math.max(1, source.height) : 1;
        }

        visual.setScale(this.artScale, this.artScale, 1);

        // 体型变了，移动边界要跟着重算；再把朝向的镜像重新贴回去。
        // 少了 applyFacingNow()，加载期间已经翻过身的那一队会被这次正数缩放抹掉朝向。
        if (this.motor) {
            this.motor.applyFacingNow();
            this.motor.refreshBounds();
        }
    }

    /** 把当前帧写到 Sprite 上。 */
    private applyFrame(): void {
        const sprite = this.sprite;

        if (!sprite) {
            return;
        }

        const frame = this.frames[this.frameIndex];

        if (!frame) {
            return;
        }

        sprite.spriteFrame = frame;
        sprite.color = this.currentState === CharacterStateName.Dead ? DEAD_TINT : this.tint;
    }
}
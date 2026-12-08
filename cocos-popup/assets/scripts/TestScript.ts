import {_decorator, Component, Prefab} from 'cc';

const {ccclass, property} = _decorator;
import {PopupManager} from '../popup_kit/scripts/core/PopupManager';

/** 帮助中心的演示文案。真实项目里换成配置表 / 语言包读取即可。 */
const HELP_TEXT = `· 移动：WASD 或方向键
· 攻击：空格
· 技能1：J
· 技能2：K
· 技能3：L
· 背包：B 键，点击道具查看详情
· 存档：每通过一关自动保存，异常退出回到最近存档点

如果还有问题，可以在设置页联系客服，把错误截图一并发给我们，方便定位。`;

/** 剧情正文演示：特意带上逗号、句号和换行，方便看打字机的停顿节奏 */
const STORY_TEXT = `火把烧到第三根的时候，族老终于跪了下去。

“老祖宗在上，今夜的雪比往年都大，猎物全躲进了山坳。”
他顿了顿，声音发抖，“孩子们……已经两天没吃东西了。”

你低头看着自己这具瘦弱的身体，忽然想起上一世加班到凌晨三点的那碗泡面。
——原来，饿肚子是这种感觉。

（点击正文可跳过打字，再点一次继续。）`;

/** 奖励演示数据 */
const REWARD_ITEMS = [
    {id: 1001, name: '金币', count: 500},
    {id: 1001, name: '砖石', count: 500},
    {id: 1001, name: '金币', count: 50},
    {id: 1001, name: '金币', count: 100},
    {id: 1001, name: '金币', count: 50},
    {id: 1001, name: '金币', count: 500},
    {id: 1001, name: '金币', count: 50},
    {id: 1001, name: '金币', count: 50},
    {id: 1002, name: '强化石', count: 12},
    {id: 1002, name: '强化石', count: 12},
    {id: 1003, name: '体力药剂', count: 3},
    {id: 1003, name: '体力药剂', count: 3},
    {id: 1004, name: '限定皮肤「雪夜」', count: 1},
    {id: 1004, name: '限定皮肤「雪夜」', count: 1},
];


/**
 * 测试按钮示例的脚本
 */
@ccclass('TestScript')
export class TestScript extends Component {
    /** 弹框壳 Prefab：assets/popup_kit/prefabs/PopupDialog.prefab */
    @property(Prefab)
    popupPrefab: Prefab = null!;

    /** 图文确认内容 Prefab：assets/popup_kit/prefabs/ConfirmContent.prefab */
    @property(Prefab)
    confirmPrefab: Prefab = null!;

    /** 奖励格子内容 Prefab：assets/popup_kit/prefabs/RewardContent.prefab */
    @property(Prefab)
    rewardPrefab: Prefab = null!;

    /** 打字机剧情内容 Prefab：assets/popup_kit/prefabs/TypewriterContent.prefab */
    @property(Prefab)
    storyPrefab: Prefab = null!;

    /** 初始化只做一次，缓存 Promise 防止连点时并发重入 */
    private initPromise: Promise<void> | null = null;

    start() {
        // 启动就把弹框系统准备好，避免第一次点按钮时才首次加载皮肤
        this.initPromise = this.doInit();
    }

    /**
     * helpBtn 的点击入口（Button.ClickEvents 已指向 popupTest → openHelp）。
     * 之所以是 async：必须先确保 PopupManager 初始化完成，否则 dialogPrefab 还是 null。
     */
    async openHelp() {
        await this.ensureInit();
        await PopupManager.instance.openHelp('帮助中心', HELP_TEXT, {
            // 正文保持原字号，一屏放不下时靠 ScrollView 上下拖动查看
            scroll: true,
            // 去重键：连点按钮时不会再叠一层（Popup 层不互斥，没有 key 会开出多个）
            key: 'help-center',
        });
    }

    /** 图文确认：contentPrefab + params，按钮走壳的 ButtonBar */
    async openConfirmDemo() {
        await this.ensureInit();
        if (!this.confirmPrefab) return;

        await PopupManager.instance.open({
            title: '退出关卡',
            contentPrefab: this.confirmPrefab,
            params: {text: '当前进度会自动保存，确定要退出本关吗？', icon: 'warning'},
            actions: [
                {text: '确定退出', style: 'primary', onClick: () => console.log('[Demo] 确认退出')},
                {text: '继续游戏', style: 'secondary'},
            ],
            clickToClose: false,
            key: 'confirm-demo',
        });
    }

    /** 奖励格子：内容自己按数据生成 N 个格子，条目多时自动滚动 */
    async openRewardDemo() {
        await this.ensureInit();
        if (!this.rewardPrefab) return;

        await PopupManager.instance.open({
            title: '获得奖励',
            contentPrefab: this.rewardPrefab,
            params: {items: REWARD_ITEMS},
            actions: 'ok',
            scroll: true,
            clickToClose: false,
            key: 'reward-demo',
        });
    }

    /** 打字机剧情：逐字显示正文，打完点正文关闭 */
    async openStoryDemo() {
        await this.ensureInit();
        if (!this.storyPrefab) {
            console.warn('[TestScript] storyPrefab 未赋值，请在 Inspector 里把 TypewriterContent.prefab 拖进来');
            return;
        }

        await PopupManager.instance.openStory('第一夜 · 火种', STORY_TEXT, {
            skin: 'tribe',
            contentPrefab: this.storyPrefab,
            params: {
                cps: 20,                 // 每秒 20 字，比默认慢一点，更"讲故事"
                onAdvance: () => {
                    // 打完之后再点正文：这里选择关闭，也可以换成"下一段"
                    PopupManager.instance.closeTop();
                },
            },
            key: 'story-demo',
        });
    }

    /** 奖励格子：内容自己按数据生成 N 个格子，条目多时自动滚动 */
    async openChristmasSkin() {
        await this.ensureInit();
        if (!this.rewardPrefab) return;

        await PopupManager.instance.open({
            title: '测试切换皮肤',
            contentPrefab: this.rewardPrefab,
            params: {
                items: [
                    { id: 1, name: '圣诞袜',   count: 20 },
                    { id: 2, name: '圣诞帽',   count: 50 },
                    { id: 3, name: '圣诞树',   count: 10 },
                    { id: 4, name: '拐杖糖',   count: 200 },
                    { id: 5, name: '姜饼人',   count: 120 },
                    { id: 6, name: '平安果',   count: 88 },
                    { id: 7, name: '铃铛',     count: 66 },
                    { id: 8, name: '礼物盒',   count: 30 }]
            },
            // 换肤示例：圣诞皮肤与 default 结构完全一致，只换 skin 名即可
            skin: 'christmas',
            actions: [
                {text: '确定认领', style: 'primary', onClick: () => console.log('[Demo] 确认退出')},
                {text: '取消', style: 'secondary'},
            ],
            scroll: true,
            clickToClose: false,
            key: 'christmas-demo',
        });
    }

    // 原始部落皮肤
    async openTribeDemo() {
        await this.ensureInit();
        if (!this.rewardPrefab) return;

        await PopupManager.instance.open({
            title: '玩法介绍',
            skin:'tribe',
            contentText: HELP_TEXT,
            actions: [
                {text: '确定', style: 'primary', onClick: () => console.log('[Demo] 确认退出')},
                {text: '了解更多', style: 'secondary'},
            ],
            scroll: true,
            clickToClose: true,
            key: 'tribe-demo',
        });
    }

    private doInit(): Promise<void> {
        if (!this.popupPrefab) {
            console.error('[TestScript] popupPrefab 未赋值，请在 Inspector 里把 PopupDialog.prefab 拖进来');
            return Promise.resolve();
        }
        return PopupManager.instance.init({
            popupPrefab: this.popupPrefab,
            defaultSkin: 'default',
            // 登记打字机正文 Prefab，之后 openStory 不用每次传 contentPrefab
            typewriterPrefab: this.storyPrefab,
        });
    }

    private ensureInit(): Promise<void> {
        if (!this.initPromise) this.initPromise = this.doInit();
        return this.initPromise;
    }
}
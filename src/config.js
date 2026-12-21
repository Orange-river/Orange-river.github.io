/**
 * 全局常量与配色、数值平衡配置（三国小小兵风格：三路收兵 + 持续群殴武将）。
 * 布局以屏幕宽高比例表示，实际像素在运行时按设备尺寸换算，保证不同机型一致。
 */
(function (global) {
  var CR = (global.CR = global.CR || {})

  CR.CONFIG = {
    // 跑道两侧留白（占屏宽比例）
    trackMarginRatio: 0.07,
    // 2.5D 透视：地平线高度、玩家脚下位置（均占屏高比例）
    horizonRatio: 0.07,
    playerLineRatio: 0.86,
    // 透视收敛系数：越大越平缓（纵深拉伸），越小远处收得越快
    perspectiveK: 620,
    // 阵型纵深间距（占屏宽比例），让队伍在前后铺开成有厚度的盘
    formationDepthGapRatio: 0.030,
    // 最大可见纵深：只看到前方一段，远处交给雾，避免整关被压扁
    viewFar: 1700,
    // 前进基础速度（逻辑像素/秒），刻意放慢让玩家看清兵牌与敌军
    baseSpeed: 185,
    speedGrowthPerLevel: 7,
    maxSpeed: 290,

    // 兵牌（左右两路可收编的小兵石碑）
    pickupSpacing: 150,       // 同侧相邻兵牌的纵深间隔
    pickupFirstZ: 520,        // 第一块兵牌的纵深
    pickupCollectDz: 150,     // 兵牌进入玩家线前后多少纵深内可被收集
    pickupSideRatio: 0.40,    // 队伍中心越过该横向比例即算作贴到对应侧边
    gateSideRatio: 0.40,      // 倍率/兵种门必须明确选边，居中不会自动生效
    // 两路兵牌每一排成对出现、数值互有高低：蓝牌稳定中小，金牌波动大（可能是小钱也可能是大钱）
    leftValues: [4, 5, 6, 8],          // 左侧蓝色兵牌：稳定收益
    rightValues: [2, 3, 12, 20, 30],   // 右侧黄色兵牌：高风险高收益

    // 战斗：我方远程射击与敌方近战伤害独立计算
    engageRange: 380,         // 敌军进入玩家线前多少纵深即驻足交战
    fireRatePerUnit: 0.6,     // 每个我方小兵每秒发射的子弹数（远程阶段无损杀伤）
    enemyChargeSpeed: 240,    // 敌兵向玩家阵线冲锋的速度（逻辑像素/秒）
    enemyMeleeRatePerUnit: 0.8, // 每个实际接敌敌兵每秒造成的伤害，受双方接敌对数限制
    bulletSpeed: 1000,        // 子弹飞行速度（屏幕像素/秒，纯视觉）
    boneFxPerKill: 0.9,       // 每点射击伤害生成多少碎骨特效（节流控性能）

    // 局间成长：每关通关后免费二选一，并立即带入下一关
    attackDamagePerUpgrade: 0.25, // 每级攻击 +25% 单发子弹伤害
    hpPerVitalityUpgrade: 1,      // 每级体质让每名小兵 +1 生命

    // 扩展战斗：循环克制、武将技能与Boss三阶段（设计初值）
    counterAdvantage: 1.35,
    counterDisadvantage: 0.8,
    generalSkillInterval: 7,
    generalSkillHpRatio: 0.08,
    bossPhaseSkillRatio: 0.06,
    bossPhaseRate: [1, 1.25, 1.5],
    // 20261221b：武将与 Boss 的近战挥砍动作节拍（举刀蓄力 → 落刀劈砍 → 收刀回正）。
    // 只驱动动作、特效、震屏、音效与落刀事件，是表现层时序；近战伤害仍按原逐帧连续口径结算，平均 DPS 不变
    generalAttackInterval: 1.5,   // 普通武将每隔多少秒劈一刀
    generalAttackWindup: 0.45,    // 普通武将举刀蓄力前摇（秒）
    bossAttackInterval: 1.8,      // Boss 每隔多少秒重劈一次
    bossAttackWindup: 0.6,        // Boss 举刀蓄力前摇（秒），脚下红圈预警

    // 关卡模式与单机金币经济
    modeTimeLimit: 120,       // 限时关的硬上限（秒）
    // 限时关的实际时限按仿真通关时间 × 倍率生成，让限时关真有压力又不至于卡死慢手玩家
    timedLimitFactor: 2.2,
    timedLimitMin: 45,
    escortMaxHp: 100,
    escortDamageFactor: 0.35,
    defendPrepZ: 3600,          // 守城关推进到这里停下布防（关卡生成与运行时共用同一口径）
    // 20261221c：守城关每一波敌人从防线前方多远出现（纵深）——从城堡方向一路冲过来，不再凭空出现在贴脸位置
    defendSpawnDz: 760,
    waveCoinReward: 10,
    generalCoinReward: 25,
    bossCoinReward: 50,
    gateMultiplier: 2,
    gateAddition: 25,

    // 难度曲线：前两关略松，第 3 关起每关 +5%，封顶 1.6（原 1.3，中后期一路平推没有压力）
    diffBase: 0.9,
    diffPerLevel: 0.05,
    diffMax: 1.6,
    // 关卡自平衡：满强度不可解时二分回退到「刚好能过」，保证每关都可解且贴着上限
    scaleMin: 0.15,
    scaleSearchSteps: 7,
    // 可解判定留余量：每个战斗节点后至少保留 keepRatio 的兵力，避免「刚好剩 1 个兵」的极限关
    keepRatio: 0.35,
    minKeepUnits: 4,
    escortKeepRatio: 0.3,   // 护送关生成时护送物至少要剩 30%，否则真打起来必掉

    // 营地犒赏：金币的长期出口，可反复购买，价格随次数递增
    rewardBaseCost: 60,
    rewardCostGrowth: 1.35,
    rewardMaxCost: 1200,
    rewardRecruitBase: 12,     // 首次征兵带来的额外开局兵力
    rewardRecruitGrowth: 4,    // 每次购买多带 4 兵
    rewardRecruitMax: 60,
    rewardDamageStep: 0.10,    // 每次「磨刀」+10% 全队伤害（不参与敌人强度放大）

    // 本地存档与合成音效
    saveKey: 'crowd-runner-save-v1',
    sfxGain: 0.32,             // 音效总音量
    sfxMinInterval: 0.045,     // 同类音效最小间隔（秒），收兵连吃时避免叠成噪音

    // 20261220a：限时关倒计时警报与震动反馈
    tickAlertSeconds: 10,      // 剩余不超过这么多秒时，目标条变红脉冲
    tickSoundSeconds: 5,       // 最后这么多秒每秒一声 tick 倒数
    vibrateThrottleMs: 300,    // 收兵震动最小间隔（毫秒），连吃兵牌时不连续震

    // 大奖励门的中线栅栏：贴身后不能再横穿，只能吃到所在一侧
    fenceLeadMax: 220,        // 栅栏从门前多远开始（逻辑纵深）
    fenceLeadMin: 150,        // 最短长度：保证门进入可收取范围前栅栏已经贴身
    fenceTail: 150,           // 栅栏延伸到门后多远（盖住门后 75 处兵牌的收取窗口，防止栅栏一结束就滑去另一侧）
    fenceGap: 240,            // 相邻两道栅栏之间必须留出的自由区（人群纵深约 140 + 约 1 秒换边时间）
    fenceHalfRatio: 0.020,    // 栅栏半宽（占屏宽）
    fenceHeightRatio: 0.105,  // 栅栏高度（占屏宽）
    fenceStep: 44,            // 立柱间距（逻辑纵深）
    pickupFlyTime: 0.28,      // 收到的兵牌飞向队伍的动画时长（秒）

    // 人群
    startCount: 18,          // 初始兵力
    maxDrawnUnits: 140,      // 单队最多绘制的小人数量，超出靠头顶数字体现（控性能）
    unitRadiusRatio: 0.020,  // 单个小人半径相对屏宽
    formationGapRatio: 0.038,// 小人阵型横向间距相对屏宽
    enemyUnitRatio: 0.015,   // 红兵潮里单个小人更小，以便铺出“人潮”密度
    waveColsRatio: 0.74,     // 红兵潮铺满的通道宽度比例

    // 颜色（翡翠峡谷 + 黄沙道 + 红蓝对抗）
    color: {
      skyTop: '#e9d9a8',
      skyBottom: '#dcc186',
      // 翡翠水晶峡谷壁
      jadeLight: '#16b58d',
      jade: '#0e8f6e',
      jadeDark: '#0a6b53',
      jadeShine: 'rgba(150,255,224,0.35)',
      // 黄沙赛道
      track: '#d8b577',
      trackEdge: '#c2985c',
      trackWall: '#a87f49',
      trackLine: 'rgba(120,84,40,0.22)',
      fog: 'rgba(238,224,180,0.5)',
      // 玩家蓝兵
      player: '#2f9bff',
      playerLight: '#7fc4ff',
      playerDark: '#1c7fe0',
      playerSkin: '#ffd9b3',
      // 敌军红兵
      enemy: '#ff4447',
      enemyLight: '#ff8587',
      enemyDark: '#d92f32',
      enemySkin: '#ffd2a8',
      // 兵牌
      plaqueBlue: '#2f7dff',
      plaqueBlueDark: '#1c5fd0',
      plaqueGold: '#ffd21f',
      plaqueGoldDark: '#e0a800',
      plaqueTextDark: '#5a3d00',
      // 武将
      generalRobe: '#b02733',
      generalRobeDark: '#831a24',
      generalFur: '#7d3c98',
      generalBeard: '#241b1b',
      generalSkin: '#f2c39b',
      generalHp: '#ff4d55',
      // 城堡 / HUD
      castle: '#9a8f7d',
      castleDark: '#746a5b',
      hudText: '#ffffff',
      hudShadow: 'rgba(0,0,0,0.4)',
      panel: 'rgba(20,26,22,0.8)',
      button: '#22b573',
      buttonDark: '#178f59',
      gold: '#ffd34d',
      // 大奖励门的中线木栅栏与红旗
      fenceWood: '#5d3a1c',
      fenceRail: '#9a6531',
      fencePost: '#7a4a22',
      fenceFlag: '#e8452f',
      fenceFlagDark: '#a82a1c',
      bone: '#f4f2ea',
      smoke: 'rgba(170,158,138,0.55)'
    }
  }

  // 游戏状态机枚举
  CR.STATE = {
    MENU: 'menu',
    PLAYING: 'playing',
    WIN: 'win',
    CAMP: 'camp',
    LOSE: 'lose'
  }
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : globalThis))

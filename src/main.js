/**
 * 主控：菜单/战斗/成长/营地/失败状态机，统一处理手动输入与一次性事件奖励。
 */
(function (global) {
  var CR = (global.CR = global.CR || {})
  var C = CR.CONFIG
  var S = CR.STATE
  var Content = CR.Content

  function inRect (p, r) { return p && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h }

  // 菜单按钮位置（与 render 保持一致）：有存档时「继续」+「重新开始」，否则只有「开始游戏」
  var MENU_START_Y = 0.76
  var MENU_CONTINUE_Y = 0.74
  var MENU_NEW_Y = 0.83

  function Main () {
    this.platform = CR.Platform.init()
    this.canvas = this.platform.canvas
    this.ctx = this.platform.ctx
    this.dpr = this.platform.dpr
    this.w = this.platform.width
    this.h = this.platform.height
    this.applySize(this.w, this.h)
    this.renderer = new CR.Renderer(this.ctx, this.w, this.h)
    this.fx = new CR.Entities.Fx()
    this.level = new CR.Level(this.w, this.h)
    this.player = null
    this.attackLevel = 0
    this.vitalityLevel = 0
    this.coins = 0
    this.equipment = []
    this.talents = []
    this.talentOptions = []
    this.equipmentOptions = []
    this.talentChosen = false
    this.checkpoint = null
    this.loseReason = 'army'
    this.state = S.MENU
    this.lastTs = 0
    this.calibrated = false
    // 暂停、存档、声音与营地犒赏
    this.paused = false
    this.muted = false
    this.rewardBought = 0      // 犒赏已购次数（决定下一次价格）
    this.pendingRecruits = 0   // 营地里买好、尚未带入关卡的征兵
    this.levelBonus = 0        // 本关实际生效的征兵加成（重试时沿用）
    this.bonusDamage = 0       // 犒赏「磨刀」累计的伤害加成（不放大敌人）
    this.best = { level: 0, count: 0 }
    this.saved = null
    // 20261220a：首关新手引导、限时关倒数 tick、震动节流
    this.guided = false        // 是否已看过首关引导（持久化）
    this.guideStep = -1        // 当前引导步骤，-1 表示不显示
    this._tickSec = -1         // 限时关倒数已发声的秒数
    this._lastVibAt = 0        // 上次收兵震动时间戳
    this.buffOpen = false      // 20261221a：小兵增益面板是否打开（打开时冻结战斗，点击任意处关闭）
    this.shake = 0             // 20261221b：震屏强度（像素），Boss 重劈时拉高，逐帧衰减
    this.storage = this.platform.storage || null
    this.audio = this.platform.audio || null
    this.loadSave()
    this.bindEvents()
    var self = this
    this.platform.onResize(function (size) { self.reconcile(size.width, size.height, size.dpr) })
    this.rafPending = false
    this._tickBound = this._tick.bind(this)
    if (this.platform.isWx && typeof wx !== 'undefined') {
      if (wx.onShow) wx.onShow(function () { self.schedule() })
      // 切到后台自动暂停，回来后由玩家自己点继续，避免切回来已经被打光
      if (wx.onHide) wx.onHide(function () { self.setPaused(true) })
    } else if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) self.setPaused(true)
        else self.schedule()
      })
      global.addEventListener('focus', function () { self.schedule() })
      global.addEventListener('keydown', function (e) {
        var k = (e.key || '').toLowerCase()
        if (k === 'p' || k === 'escape') self.togglePause()
        else if (k === 'm') self.toggleMute()
      })
    }
    this.schedule()
  }

  Main.prototype.schedule = function () {
    if (this.rafPending) return
    this.rafPending = true
    global.requestAnimationFrame(this._tickBound)
  }
  Main.prototype.reconcile = function (w, h, dpr) {
    if (dpr) this.dpr = dpr
    if (w === this.w && h === this.h) return
    this.w = w; this.h = h
    this.applySize(w, h)
    this.renderer.resize(w, h)
    this.level.resize(w, h)
    if (this.player) this.player.resize(w, h)
  }
  Main.prototype.applySize = function (w, h) {
    this.canvas.width = Math.round(w * this.dpr)
    this.canvas.height = Math.round(h * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }
  Main.prototype.bindEvents = function () {
    var self = this
    this.platform.bindPointer({
      down: function (p) { self.onPress(p) },
      move: function (p) { if (self.state === S.PLAYING && !self.paused && self.player) self.player.setTarget(p.x) },
      up: function () {}
    })
  }

  // —— 存档与声音 ——
  // 存储可能不可用（隐私模式、配额满、微信未授权），读写都要吞掉异常，不能影响开局
  Main.prototype.loadSave = function () {
    if (!this.storage) return
    var data = null
    try { data = this.storage.get(C.saveKey) } catch (e) { data = null }
    if (!data || typeof data !== 'object') return
    this.muted = !!data.muted
    this.guided = !!data.guided
    if (data.best) {
      this.best.level = data.best.level || 0
      this.best.count = data.best.count || 0
    }
    this.saved = data.run || null
  }

  Main.prototype.writeSave = function () {
    if (!this.storage) return
    try {
      this.storage.set(C.saveKey, { v: 1, muted: this.muted, guided: this.guided, best: this.best, run: this.saved })
    } catch (e) { /* 存储不可用时静默降级，游戏照常进行 */ }
  }

  // 每关开局存一次：关掉页面后可以从这一关开头继续
  Main.prototype.saveRun = function () {
    this.saved = {
      levelIndex: this.level.levelIndex,
      attackLevel: this.attackLevel,
      vitalityLevel: this.vitalityLevel,
      coins: this.coins,
      equipment: this.equipment.slice(),
      talents: this.talents.slice(),
      rewardBought: this.rewardBought,
      bonusDamage: this.bonusDamage,
      // 营地买好的征兵要么还没用（pendingRecruits），要么已经带进本关（levelBonus），两种都要存住，
      // 否则刷新页面继续时会出现「钱扣了、兵没了」
      levelBonus: this.levelBonus,
      pendingRecruits: this.pendingRecruits
    }
    this.writeSave()
  }

  Main.prototype.sfx = function (name) {
    if (this.muted || !this.audio) return
    this.audio.play(name)
  }

  Main.prototype.toggleMute = function () {
    this.muted = !this.muted
    this.writeSave()
    if (!this.muted && this.audio) this.audio.play('click')
  }

  // —— 暂停 ——
  Main.prototype.setPaused = function (on) {
    if (!!on === this.paused) return
    if (on && this.state !== S.PLAYING) return
    this.paused = !!on
    // 20261221a：切后台自动暂停时把增益面板一并收起，回来直接看到暂停面板
    if (this.paused) this.buffOpen = false
    // 恢复后重新计时，避免把暂停的那段时间算进这一帧的 dt
    if (!this.paused) this.lastTs = 0
  }

  Main.prototype.togglePause = function () {
    if (this.state !== S.PLAYING) return
    // 20261221a：增益面板打开时按 P / Esc 先收起面板，不进入暂停
    if (this.buffOpen) { this.buffOpen = false; this.sfx('click'); return }
    this.setPaused(!this.paused)
    this.sfx('pause')
  }

  Main.prototype.toMenu = function () {
    this.paused = false
    this.buffOpen = false
    this.shake = 0
    this.state = S.MENU
    this.fx.clear()
  }

  Main.prototype.resetRun = function () {
    this.attackLevel = 0; this.vitalityLevel = 0; this.coins = 0
    this.equipment = []; this.talents = []
    this.rewardBought = 0; this.pendingRecruits = 0; this.levelBonus = 0
    this.bonusDamage = 0
    this.checkpoint = null; this.saved = null
  }

  Main.prototype.newGame = function () {
    this.resetRun()
    this.startLevel(0)
  }

  Main.prototype.continueRun = function () {
    var s = this.saved
    if (!s) return false
    this.attackLevel = s.attackLevel || 0
    this.vitalityLevel = s.vitalityLevel || 0
    this.coins = s.coins || 0
    this.equipment = (s.equipment || []).slice()
    this.talents = (s.talents || []).slice()
    this.rewardBought = s.rewardBought || 0
    this.bonusDamage = s.bonusDamage || 0
    this.pendingRecruits = s.pendingRecruits || 0
    this.levelBonus = s.levelBonus || 0
    this.checkpoint = null
    this.state = S.MENU
    this.startLevel(s.levelIndex || 0, { resume: true })
    return true
  }

  Main.prototype.onPress = function (p) {
    if (this.audio) this.audio.unlock()
    // 20261221a：增益面板打开时点任意处关闭并恢复战斗（不触发收兵移动）
    if (this.buffOpen) { this.buffOpen = false; this.sfx('click'); return }
    if (this.paused) {
      if (inRect(p, this.renderer.buttonRect(0.50))) { this.setPaused(false); this.sfx('click') }
      else if (inRect(p, this.renderer.buttonRect(0.60))) this.toggleMute()
      else if (inRect(p, this.renderer.buttonRect(0.70))) { this.sfx('click'); this.toMenu() }
      return
    }
    if (this.state === S.PLAYING) {
      if (inRect(p, this.renderer.pauseRect())) { this.setPaused(true); this.sfx('pause'); return }
      if (inRect(p, this.renderer.buffRect())) { this.buffOpen = true; this.sfx('click'); return }
      this.player.setTarget(p.x)
      return
    }
    if (this.state === S.MENU) {
      if (this.saved && inRect(p, this.renderer.buttonRect(MENU_CONTINUE_Y))) { this.sfx('click'); this.continueRun(); return }
      if (inRect(p, this.renderer.buttonRect(this.saved ? MENU_NEW_Y : MENU_START_Y))) { this.sfx('click'); this.newGame(); return }
      return
    }
    if (this.state === S.WIN) {
      if (inRect(p, this.renderer.upgradeRect('attack'))) { this.sfx('click'); this.chooseUpgrade('attack') }
      else if (inRect(p, this.renderer.upgradeRect('vitality'))) { this.sfx('click'); this.chooseUpgrade('vitality') }
      return
    }
    if (this.state === S.CAMP) {
      for (var i = 0; i < this.talentOptions.length; i++) {
        if (inRect(p, this.renderer.talentRect(i))) { this.sfx('click'); this.chooseTalent(this.talentOptions[i].id); return }
      }
      for (var j = 0; j < this.equipmentOptions.length; j++) {
        if (inRect(p, this.renderer.equipmentRect(j))) {
          this.sfx(this.buyEquipment(this.equipmentOptions[j].id) ? 'buy' : 'deny')
          return
        }
      }
      for (var k = 0; k < Content.rewards.length; k++) {
        if (inRect(p, this.renderer.rewardRect(k))) {
          this.sfx(this.buyReward(Content.rewards[k].id) ? 'buy' : 'deny')
          return
        }
      }
      if (inRect(p, this.renderer.campButtonRect())) { this.sfx('click'); this.nextLevel() }
      return
    }
    if (this.state === S.LOSE && inRect(p, this.renderer.buttonRect(0.66))) { this.sfx('click'); this.startLevel(this.level.levelIndex) }
  }

  Main.prototype.saveCheckpoint = function () {
    this.checkpoint = {
      coins: this.coins, equipment: this.equipment.slice(), talents: this.talents.slice(),
      rewardBought: this.rewardBought, levelBonus: this.levelBonus, bonusDamage: this.bonusDamage
    }
  }

  Main.prototype.startLevel = function (idx, opts) {
    var retry = this.state === S.LOSE
    var resume = !!(opts && opts.resume)
    if (this.state === S.MENU && idx === 0 && !resume) this.resetRun()
    if (retry && this.checkpoint) {
      this.coins = this.checkpoint.coins
      this.equipment = this.checkpoint.equipment.slice()
      this.talents = this.checkpoint.talents.slice()
      this.rewardBought = this.checkpoint.rewardBought || 0
      this.levelBonus = this.checkpoint.levelBonus || 0
      this.bonusDamage = this.checkpoint.bonusDamage || 0
    } else if (!resume) {
      // 新的一关：把营地里买好的征兵带进来（敌人按未加成的开局兵力生成，所以这是实打实的优势）
      this.levelBonus = this.pendingRecruits || 0
      this.pendingRecruits = 0
    }
    var upgrades = {
      attackLevel: this.attackLevel, vitalityLevel: this.vitalityLevel,
      equipment: this.equipment, talents: this.talents, bonusDamage: this.bonusDamage
    }
    // 敌人强度按玩家当前成长生成，避免升级后后期关卡失去挑战
    var data = this.level.load(idx, upgrades)
    this.player = new CR.Entities.Player(this.w, this.h, data.start + this.levelBonus, upgrades)
    this.saveCheckpoint()
    this.fx.clear()
    this.loseReason = 'army'
    this.paused = false
    this.buffOpen = false
    this.shake = 0
    this.state = S.PLAYING
    // 20261220a：首关且尚未看过引导时，分步提示操作；引导完成或过关后持久化，不再出现
    this.guideStep = (idx === 0 && !this.guided) ? 0 : -1
    this._tickSec = -1
    this.saveRun()
  }

  // 营地犒赏：金币的长期出口，可反复购买，每次涨价
  Main.prototype.buyReward = function (id) {
    if (this.state !== S.CAMP) return false
    var item = Content.rewardById(id)
    if (!item) return false
    var cost = CR.Logic.rewardCost(this.rewardBought)
    if (this.coins < cost) return false
    var units = CR.Logic.rewardRecruitUnits(this.rewardBought)
    this.coins -= cost
    this.rewardBought++
    if (id === 'recruit') this.pendingRecruits += units
    else if (id === 'sharpen') this.bonusDamage += C.rewardDamageStep
    else if (id === 'fortify') this.vitalityLevel++
    return true
  }

  Main.prototype.chooseUpgrade = function (kind) {
    if (this.state !== S.WIN) return
    if (kind === 'attack') this.attackLevel++
    else if (kind === 'vitality') this.vitalityLevel++
    else return
    this.talentOptions = CR.Logic.talentChoices(this.level.levelIndex, this.talents)
    this.equipmentOptions = CR.Logic.equipmentOffers(this.equipment)
    this.talentChosen = this.talentOptions.length === 0
    this.state = S.CAMP
  }

  Main.prototype.chooseTalent = function (id) {
    if (this.state !== S.CAMP || this.talentChosen) return
    var valid = this.talentOptions.some(function (t) { return t.id === id })
    if (!valid) return
    this.talents.push(id)
    this.talentChosen = true
  }

  Main.prototype.buyEquipment = function (id) {
    if (this.state !== S.CAMP || this.equipment.indexOf(id) >= 0) return false
    var item = Content.equipmentById(id)
    var offered = this.equipmentOptions.some(function (e) { return e.id === id })
    if (!item || !offered || this.coins < item.cost) return false
    this.coins -= item.cost
    this.equipment.push(id)
    return true
  }

  Main.prototype.nextLevel = function () {
    if (this.state !== S.CAMP || !this.talentChosen) return
    this.startLevel(this.level.levelIndex + 1)
  }

  Main.prototype.emitCombatFx = function () {
    var enemies = this.level.liveEnemies()
    for (var i = 0; i < enemies.length; i++) {
      var it = enemies[i]
      if (!it._engaged || !(it._fxKills > 0)) continue
      var b = this.level.enemyBounds(it)
      var tx = this.level.projX(b.cx, it._proj.s)
      var ty = it._proj.sy - this.w * 0.05 * it._proj.s
      var sx = this.player.x + (Math.random() - 0.5) * this.w * 0.22
      var sy = this.level.groundY - this.w * 0.07
      var boneN = Math.max(1, Math.min(6, Math.round(it._fxKills * C.boneFxPerKill)))
      this.fx.addBullet(sx, sy, tx, ty, boneN)
    }
  }

  // 20261220a：震动反馈（微信短震 / 浏览器 Vibration API）。收兵传 throttle 节流，避免连吃兵牌时连续震
  Main.prototype.vibe = function (ms, throttle) {
    if (!this.platform || typeof this.platform.vibrate !== 'function') return
    var now = Date.now()
    if (throttle && now - (this._lastVibAt || 0) < C.vibrateThrottleMs) return
    this._lastVibAt = now
    try { this.platform.vibrate(ms) } catch (e) { /* 震动失败不影响游戏 */ }
  }

  // 关卡事件 → 音效名
  var SFX = {
    pickup: 'pickup', gate: 'gate', troop: 'troop', event: 'event',
    waveClear: 'waveClear', generalDown: 'generalDown', enemySkill: 'enemySkill',
    bossPhase: 'bossPhase', bossStrike: 'bossStrike', generalStrike: 'generalStrike',
    defendReady: 'troop', defendWave: 'enemySkill',
    lose: 'lose', gateMiss: 'miss', levelComplete: 'win'
  }

  // 关卡事件 → 震动强度（毫秒）；收兵单独走节流
  var VIB = {
    pickup: 10, gate: 18, troop: 18, event: 18, waveClear: 20,
    generalDown: 30, enemySkill: 25, bossPhase: 35, lose: 50, levelComplete: 30,
    bossStrike: 30, generalStrike: 16, defendReady: 16, defendWave: 20
  }

  Main.prototype.handleEvents = function (events) {
    for (var i = 0; i < events.length; i++) {
      var e = events[i]
      if (SFX[e.type]) this.sfx(SFX[e.type])
      if (VIB[e.type]) this.vibe(VIB[e.type], e.type === 'pickup')
      // 20261220a：首关引导按事件推进，看到过门/战斗后自动收尾并持久化
      if (this.guideStep >= 0) {
        if (this.guideStep === 0 && e.type === 'pickup') this.guideStep = 1
        else if (this.guideStep === 1 && (e.type === 'gate' || e.type === 'troop' || e.type === 'gateMiss')) this.guideStep = 2
        if (e.type === 'levelComplete' || e.type === 'lose') {
          this.guideStep = -1
          this.guided = true
          this.writeSave()
        }
      }
      if (e.coins > 0) {
        var gained = Math.max(1, Math.round(e.coins * (this.player.coinMultiplier || 1)))
        this.coins += gained
        this.fx.addFloat('+' + gained + '金币', this.player.x, this.level.groundY - 155, C.color.gold, false)
      }
      if (e.type === 'pickup') {
        this.player.addPulse()
        var ringColor = e.item.side === 'R' ? C.color.plaqueGold : C.color.playerLight
        this.fx.addRing(e.x, e.y, ringColor)
        this.fx.addFloat('+' + e.value, e.x, e.y - 30, ringColor, true)
      } else if (e.type === 'gate') {
        this.player.addPulse()
        this.fx.addRing(e.x, e.y, '#7dff9b')
        this.fx.addFloat('选择 ' + e.option.label + ' → ' + e.value + '兵', e.x, e.y - 35, '#b9ffc7', true, 1.6)
      } else if (e.type === 'troop') {
        this.fx.addRing(e.x, e.y, Content.unit(e.unitType).color)
        this.fx.addFloat('切换' + Content.unit(e.unitType).name, e.x, e.y - 35, Content.unit(e.unitType).color, true, 1.6)
      } else if (e.type === 'event') {
        this.fx.addBurst(e.x, e.y, C.color.gold, 18)
        this.fx.addFloat(Content.eventTypes[e.item.eventKind].label + ' · ' + e.outcome.text, e.x, e.y - 35, C.color.gold, true, 1.6)
      } else if (e.type === 'waveClear') {
        this.fx.addBurst(e.x, e.y, C.color.enemy, 24)
        this.fx.addFloat('全歼', e.x, e.y - 40, '#ffd9d9', true)
      } else if (e.type === 'generalDown') {
        this.fx.addBurst(e.x, e.y - this.w * 0.1, C.color.gold, 36)
        this.fx.addFloat(e.item.boss ? 'Boss击破' : '武将击破', this.player.x, this.level.groundY - 120, C.color.gold, true)
      } else if (e.type === 'enemySkill') {
        this.fx.addBurst(e.x, e.y, '#ff774d', 28)
        this.fx.addFloat('武将横扫', this.player.x, this.level.groundY - 190, '#ffad8a', true)
      } else if (e.type === 'defendReady') {
        // 20261221c：守城关抵达防线——提示接下来原地迎敌；随后每一波从城堡方向入场时再报波次
        this.fx.addRing(e.x, e.y, C.color.gold)
        this.fx.addFloat('抵达防线 · 原地守城', this.player.x, this.level.groundY - 170, C.color.gold, true, 1.6)
      } else if (e.type === 'defendWave') {
        var waveName = Content.unit(e.item.unitType).name
        this.fx.addRing(e.x, e.y, '#ff6655')
        this.fx.addFloat(e.boss ? '最终 Boss 亲征！' : '第 ' + e.round + '/4 波 · ' + waveName + '来袭',
          e.x, Math.max(this.h * 0.30, e.y - 20), '#ff9d8a', true, 1.5)
      } else if (e.type === 'bossStrike' || e.type === 'generalStrike') {
        // 20261221b：武将与 Boss 落刀瞬间——冲击环 + 尘土 + 飘字 + 震屏
        var heavy = e.type === 'bossStrike'
        this.fx.addRing(e.x, e.y, heavy ? '#ff4d55' : '#ffb066')
        this.fx.addBurst(e.x, e.y - this.w * 0.08, heavy ? '#ff3344' : '#ff9f5a', heavy ? 30 : 16)
        this.fx.addFloat(heavy ? 'Boss 重劈！' : '武将劈砍！', this.player.x,
          this.level.groundY - (heavy ? 220 : 190), heavy ? '#ff7b83' : '#ffc08a', true)
        this.shake = Math.max(this.shake || 0, heavy ? 11 : 6)
      } else if (e.type === 'bossPhase') {
        this.fx.addBurst(this.player.x, this.level.groundY - 90, '#ff3344', 40)
        this.fx.addFloat('Boss ' + e.phase + '阶段技！', this.player.x, this.level.groundY - 205, '#ff7b83', true)
      } else if (e.type === 'lose') {
        this.loseReason = e.reason || 'army'
        this.state = S.LOSE
      } else if (e.type === 'gateMiss') {
        this.fx.addFloat('居中穿过 · 错过' + (e.item.type === 'gate' ? '倍率门' : '兵种门'), e.x, e.y, '#ffd0a8', false, 1.4)
      } else if (e.type === 'levelComplete') {
        this.state = S.WIN
        // 刷新最高纪录并落盘
        var lv = this.level.levelIndex + 1
        var cnt = Math.round(this.player.count)
        if (lv > this.best.level) this.best.level = lv
        if (cnt > this.best.count) this.best.count = cnt
        this.writeSave()
      }
    }
  }

  // 20261221a：小兵增益面板的数据——每名小兵当前生效的全部加成，全部按真实公式现算
  Main.prototype.buffInfo = function () {
    var p = this.player
    if (!p) return null
    var unit = Content.unit(p.unitType)
    var beats = Content.unit(unit.strongAgainst)
    var counteredBy = ''
    for (var uid in Content.unitTypes) {
      if (Content.unitTypes[uid].strongAgainst === p.unitType) counteredBy = Content.unitTypes[uid].name
    }
    var eq = p.equipment || []
    var tal = p.talents || []
    // 单件来源的数值也从 buildModifiers 取，改了 buildModifiers 这里不会跑偏
    var eqMod = function (id) { return CR.Logic.buildModifiers({ equipment: [id] }) }
    var talMod = function (id) { return CR.Logic.buildModifiers({ talents: [id] }) }
    var pct = function (m) { var v = Math.round((m - 1) * 100); return (v > 0 ? '+' : '') + v + '%' }
    var mul = function (m) { return '×' + m.toFixed(2) }
    var none = '无加成'

    // 每兵生命 = 基础 1 + 体质等级 × 每级加血 + 明光铠 + 强健
    var hpParts = ['基础 1']
    if (p.vitalityLevel > 0) hpParts.push('体质Lv.' + p.vitalityLevel + ' +' + (p.vitalityLevel * C.hpPerVitalityUpgrade))
    if (eq.indexOf('armor') >= 0) hpParts.push('明光铠 +' + eqMod('armor').hpBonus)
    if (tal.indexOf('medic') >= 0) hpParts.push('强健 +' + talMod('medic').hpBonus)

    // 子弹伤害 = (1 + 攻击等级 × 每级增伤) × 装备/天赋伤害修正 × 磨刀犒赏
    var dmgParts = []
    if (p.attackLevel > 0) dmgParts.push('攻击Lv.' + p.attackLevel + ' +' + Math.round(p.attackLevel * C.attackDamagePerUpgrade * 100) + '%')
    if (eq.indexOf('blade') >= 0) dmgParts.push('青龙刀 ' + pct(eqMod('blade').damage))
    if (tal.indexOf('berserk') >= 0) dmgParts.push('破阵 ' + pct(talMod('berserk').damage))
    if (this.bonusDamage > 0) dmgParts.push('磨刀 +' + Math.round(this.bonusDamage * 100) + '%')
    var totalDamage = (1 + Math.max(0, p.attackLevel || 0) * C.attackDamagePerUpgrade) * p.damageMultiplier

    // 其余倍率直接取玩家实体的最终修正，保证与战斗口径一致
    var fireParts = tal.indexOf('rapid') >= 0 ? ['连射 ' + pct(talMod('rapid').fireRate)] : []
    var inParts = tal.indexOf('ironwall') >= 0 ? ['铁壁 ' + pct(talMod('ironwall').incoming)] : []
    var recParts = []
    if (eq.indexOf('bag') >= 0) recParts.push('行军囊 ' + pct(eqMod('bag').recruit))
    if (tal.indexOf('recruiter') >= 0) recParts.push('号令 ' + pct(talMod('recruiter').recruit))
    var coinParts = tal.indexOf('lucky') >= 0 ? ['掠夺 ' + pct(talMod('lucky').coin)] : []

    return {
      unit: unit.name,
      beats: beats ? beats.name : '',
      counteredBy: counteredBy,
      advantage: C.counterAdvantage,
      disadvantage: C.counterDisadvantage,
      rows: [
        { key: 'hp', label: '每兵生命', value: p.hpPerUnit + ' 血', detail: hpParts.join(' · ') },
        { key: 'damage', label: '子弹伤害', value: mul(totalDamage), detail: dmgParts.length ? dmgParts.join(' · ') : none },
        { key: 'fireRate', label: '射击速度', value: mul(p.fireRateMultiplier), detail: fireParts.length ? fireParts.join(' · ') : none },
        { key: 'incoming', label: '受到伤害', value: mul(p.incomingMultiplier), detail: inParts.length ? inParts.join(' · ') : none },
        { key: 'recruit', label: '收编兵力', value: mul(p.recruitMultiplier), detail: recParts.length ? recParts.join(' · ') : none },
        { key: 'coin', label: '金币获取', value: mul(p.coinMultiplier), detail: coinParts.length ? coinParts.join(' · ') : none }
      ],
      count: Math.round(p.count),
      coins: this.coins || 0
    }
  }

  Main.prototype.update = function (dt) {
    if (this.paused || this.buffOpen) return
    this.shake = Math.max(0, (this.shake || 0) - dt * 36)
    if (this.state !== S.PLAYING) { this.fx.update(dt); return }
    this.player.update(dt)
    var events = this.level.update(dt, this.player)
    this.emitCombatFx()
    this.handleEvents(events)
    // 20261220a：限时关最后 5 秒每秒一声 tick 倒数，配合目标条变红给压力反馈
    if (this.state === S.PLAYING && this.level.mode === 'timed' && this.level.timeLeft <= C.tickSoundSeconds) {
      var sec = Math.ceil(this.level.timeLeft)
      if (sec > 0 && sec !== this._tickSec) { this._tickSec = sec; this.sfx('tick') }
    }
    this.fx.update(dt)
  }

  Main.prototype.render = function () {
    var r = this.renderer
    if (this.state === S.MENU) {
      r.background(0); r.panel()
      r.title('倍增兵团', this.h * 0.19, 0.125, C.color.gold)
      r.line('手动左右收兵 · 倍率门 · 兵种克制', this.h * 0.32, 0.041)
      r.line('武将技能 · Boss三阶段 · 随机事件', this.h * 0.38, 0.038)
      r.line('破军 / 护送 / 守城 / 限时 四关轮换', this.h * 0.44, 0.038)
      r.line('攻击体质成长 + 金币装备 + 天赋三选一', this.h * 0.50, 0.035, '#d8e5dc')
      r.line('大奖励门中间有栅栏，贴身后只能吃一侧', this.h * 0.57, 0.032, '#aebbb1')
      if (this.best.level > 0) {
        r.line('最高纪录：第 ' + this.best.level + ' 关 · 最高兵力 ' + this.best.count, this.h * 0.63, 0.034, C.color.gold)
      }
      r.line('游戏中按 P 暂停 · 按 M 静音', this.h * 0.68, 0.030, '#8f9c92')
      if (this.saved) {
        var s = this.saved
        r.button(r.buttonRect(MENU_CONTINUE_Y), '继续第 ' + ((s.levelIndex || 0) + 1) + ' 关')
        r.button(r.buttonRect(MENU_NEW_Y), '重新开始', '#8a5a2b', '#6b4420')
      } else {
        r.button(r.buttonRect(MENU_START_Y), '开始游戏')
      }
      return
    }

    r.world(this.level, this.player, this.fx, this.coins, this.state === S.PLAYING, this.shake || 0)
    if (this.state === S.PLAYING) {
      if (!this.paused && !this.buffOpen && this.guideStep >= 0) r.guide(this.guideStep)
      r.pauseButton()
      r.buffButton()
      if (this.buffOpen) r.buffPanel(this.buffInfo())
      else if (this.paused) r.pausePanel(this.muted)
      return
    }
    if (this.state === S.WIN) {
      r.panel()
      r.title('Boss击破！', this.h * 0.22, 0.105, C.color.gold)
      r.line('剩余兵力：' + Math.round(this.player.count) + ' · 金币：' + this.coins, this.h * 0.325, 0.045)
      // 20261220a：战绩统计——用时与击破阵数，让通关成果可比较
      r.line('用时 ' + Math.round(this.level.elapsed) + ' 秒 · 击破 ' + this.level.defeatedEnemyCount() + ' 阵',
        this.h * 0.39, 0.038, '#e9eee9')
      r.line('先选一项永久成长，再进入战后营地', this.h * 0.455, 0.038, '#e9eee9')
      r.line('当前：攻击Lv.' + this.attackLevel + ' · 体质Lv.' + this.vitalityLevel, this.h * 0.51, 0.035, '#cfd6cf')
      r.upgradeButton(r.upgradeRect('attack'), '攻击强化', '子弹伤害 +25%', '#d89a22', '#a66c12')
      r.upgradeButton(r.upgradeRect('vitality'), '体质强化', '每兵生命 +1', '#258fda', '#1769a8')
    } else if (this.state === S.CAMP) {
      var lay = r.campLayout()
      var cost = CR.Logic.rewardCost(this.rewardBought)
      r.panel()
      r.title('战后营地', this.h * 0.12, 0.09, C.color.gold)
      r.line('金币 ' + this.coins + ' · 攻击Lv.' + this.attackLevel + ' · 体质Lv.' + this.vitalityLevel +
        (this.bonusDamage > 0 ? ' · 伤害+' + Math.round(this.bonusDamage * 100) + '%' : ''), this.h * 0.185, 0.036)
      r.line(this.talentChosen ? '天赋已选，可继续购买装备' : '天赋三选一', this.h * 0.25, 0.042)
      for (var i = 0; i < this.talentOptions.length; i++) {
        var t = this.talentOptions[i]
        r.campCard(r.talentRect(i), t.name, t.detail, this.talentChosen && this.talents.indexOf(t.id) >= 0 ? '已选择' : '', '#8b5cf6', '#5b3ca8')
      }
      r.line('金币装备（可选，不购买也能继续）', this.h * 0.46, 0.034, '#d8e5dc')
      for (var j = 0; j < this.equipmentOptions.length; j++) {
        var eq = this.equipmentOptions[j]
        var owned = this.equipment.indexOf(eq.id) >= 0
        r.campCard(r.equipmentRect(j), eq.name, eq.detail, owned ? '已装备' : eq.cost + '金币', '#c18b28', '#886016')
      }
      // 犒赏：金币的长期出口，价格随购买次数递增
      r.line('犒赏（可选 · 已购 ' + this.rewardBought + ' 次 · 本次 ' + cost + ' 金币）', lay.labelY, 0.032, '#d8e5dc')
      for (var k = 0; k < Content.rewards.length; k++) {
        var rw = Content.rewards[k]
        var detail = rw.detail
        if (rw.id === 'recruit') detail = '开局 +' + CR.Logic.rewardRecruitUnits(this.rewardBought) + ' 兵'
        else if (rw.id === 'sharpen' && this.bonusDamage > 0) detail = '伤害 +' + Math.round(this.bonusDamage * 100) + '% → +' + Math.round((this.bonusDamage + C.rewardDamageStep) * 100) + '%'
        var tone = rw.id === 'recruit' ? ['#2e9e5b', '#1f7a45'] : (rw.id === 'sharpen' ? ['#d89a22', '#a66c12'] : ['#258fda', '#1769a8'])
        r.campCard(r.rewardRect(k), rw.name, detail, this.coins >= cost ? cost + '金币' : '金币不足', tone[0], tone[1])
      }
      r.button(r.campButtonRect(), this.talentChosen ? '进入第 ' + (this.level.levelIndex + 2) + ' 关' : '请先选择天赋')
    } else if (this.state === S.LOSE) {
      r.panel()
      var title = this.loseReason === 'timeout' ? '时间耗尽' : (this.loseReason === 'escort' ? '粮车被毁' : '兵力打光了')
      var tip = this.loseReason === 'timeout' ? '多吃倍率门、选对克制兵种，加快击破' :
        (this.loseReason === 'escort' ? '尽快清掉近身敌军，别让粮车持续受损' : '左右多吃兵牌壮大兵力，再去群殴')
      r.title(title, this.h * 0.26, 0.1, '#ff8a8d')
      // 20261220a：失败战绩——进度与击破阵数，附最高纪录，让玩家知道“差多少”
      r.line('本关进度 ' + Math.round(this.level.progress() * 100) + '% · 击破 ' + this.level.defeatedEnemyCount() + ' 阵',
        this.h * 0.37, 0.04, '#ffd0d0')
      r.line(tip, this.h * 0.45, 0.04)
      r.line('重试保留此前成长，本关未结算奖励不保留', this.h * 0.52, 0.034, '#cfd6cf')
      if (this.best.level > 0) {
        r.line('最高纪录：第 ' + this.best.level + ' 关 · 最高兵力 ' + this.best.count, this.h * 0.575, 0.034, C.color.gold)
      }
      r.button(r.buttonRect(0.66), '重新挑战')
    }
  }

  Main.prototype._tick = function (ts) {
    this.rafPending = false
    if (!this.calibrated) {
      this.calibrated = true
      var m = this.platform.measure()
      this.reconcile(m.width, m.height, m.dpr)
    }
    var now = ts || 0
    var dt = this.lastTs ? Math.min(0.05, (now - this.lastTs) / 1000) : 0
    this.lastTs = now
    this.update(dt)
    this.render()
    this.schedule()
  }

  CR.Main = Main
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : globalThis))

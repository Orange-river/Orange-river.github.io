/**
 * 平台适配层：同一套游戏代码同时运行在「微信小游戏」与「普通浏览器」。
 * 对外统一提供：画布/上下文、逻辑像素宽高、设备像素比、指针事件、窗口尺寸变化。
 */
(function (global) {
  var CR = (global.CR = global.CR || {})
  var isWx = typeof wx !== 'undefined' && !!wx.createCanvas

  function init () {
    var canvas, ctx, width, height, dpr

    if (isWx) {
      var info = wx.getSystemInfoSync()
      dpr = info.pixelRatio || 1
      width = info.windowWidth
      height = info.windowHeight
      canvas = wx.createCanvas()
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx = canvas.getContext('2d')
      ctx.scale(dpr, dpr)
    } else {
      canvas = document.getElementById('game')
      dpr = global.devicePixelRatio || 1
      // 逻辑尺寸优先取画布 CSS 尺寸（index.html 已固定竖屏样式），缺省回退窗口尺寸
      var rc0 = canvas.getBoundingClientRect()
      width = Math.round(rc0.width) || global.innerWidth
      height = Math.round(rc0.height) || global.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx = canvas.getContext('2d')
      ctx.scale(dpr, dpr)
    }

    // 实时测量：浏览器首帧布局可能尚未应用竖屏样式，供游戏启动后校准
    function measure () {
      if (isWx) {
        var inf = wx.getSystemInfoSync()
        return { width: inf.windowWidth, height: inf.windowHeight, dpr: inf.pixelRatio || 1 }
      }
      var rc = canvas.getBoundingClientRect()
      return {
        width: Math.round(rc.width) || global.innerWidth,
        height: Math.round(rc.height) || global.innerHeight,
        dpr: global.devicePixelRatio || 1
      }
    }

    /**
     * 绑定统一指针事件。
     * @param {{down?:Function,move?:Function,up?:Function}} handlers 回调参数为逻辑坐标 {x,y}
     */
    function bindPointer (handlers) {
      handlers = handlers || {}
      if (isWx) {
        wx.onTouchStart(function (e) {
          var t = e.touches && e.touches[0]
          if (t && handlers.down) handlers.down({ x: t.clientX, y: t.clientY })
        })
        wx.onTouchMove(function (e) {
          var t = e.touches && e.touches[0]
          if (t && handlers.move) handlers.move({ x: t.clientX, y: t.clientY })
        })
        wx.onTouchEnd(function (e) {
          var t = e.changedTouches && e.changedTouches[0]
          if (handlers.up) handlers.up(t ? { x: t.clientX, y: t.clientY } : null)
        })
      } else {
        var pressing = false
        // 画布在页面中居中，指针坐标需换算为相对画布左上角
        function pos (e) {
          var rc = canvas.getBoundingClientRect()
          return { x: e.clientX - rc.left, y: e.clientY - rc.top }
        }
        function tpos (t) {
          var rc = canvas.getBoundingClientRect()
          return { x: t.clientX - rc.left, y: t.clientY - rc.top }
        }
        canvas.addEventListener('mousedown', function (e) {
          pressing = true
          if (handlers.down) handlers.down(pos(e))
        })
        global.addEventListener('mousemove', function (e) {
          if (pressing && handlers.move) handlers.move(pos(e))
        })
        global.addEventListener('mouseup', function (e) {
          if (pressing) {
            pressing = false
            if (handlers.up) handlers.up(pos(e))
          }
        })
        // 手机浏览器触摸
        canvas.addEventListener('touchstart', function (e) {
          e.preventDefault()
          if (handlers.down) handlers.down(tpos(e.touches[0]))
        }, { passive: false })
        canvas.addEventListener('touchmove', function (e) {
          e.preventDefault()
          if (handlers.move) handlers.move(tpos(e.touches[0]))
        }, { passive: false })
        canvas.addEventListener('touchend', function (e) {
          e.preventDefault()
          var t = e.changedTouches[0]
          if (handlers.up) handlers.up(t ? tpos(t) : null)
        }, { passive: false })
      }
    }

    function onResize (cb) {
      if (isWx) {
        if (wx.onWindowResize) {
          wx.onWindowResize(function (res) {
            width = res.windowWidth
            height = res.windowHeight
            cb({ width: width, height: height })
          })
        }
      } else {
        global.addEventListener('resize', function () {
          var m = measure()
          width = m.width
          height = m.height
          dpr = m.dpr
          cb({ width: width, height: height, dpr: dpr })
        })
      }
    }

    // —— 本地存档：浏览器用 localStorage，微信用 wx.setStorageSync；都不可用时退回内存，游戏照常能玩 ——
    var memoryStore = {}
    function storageGet (key) {
      try {
        if (isWx) {
          var v = wx.getStorageSync(key)
          return v === '' || v == null ? null : v
        }
        var raw = global.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : null
      } catch (e) {
        return memoryStore[key] || null
      }
    }
    function storageSet (key, value) {
      memoryStore[key] = value
      try {
        if (isWx) wx.setStorageSync(key, value)
        else global.localStorage.setItem(key, JSON.stringify(value))
      } catch (e) { /* 隐私模式或空间已满：保留内存态即可 */ }
    }

    // —— 合成音效：WebAudio 振荡器 + 音量包络，无任何外部资源；不支持时静默降级 ——
    var actx = null
    var master = null
    var lastPlayed = {}
    function makeAudioContext () {
      if (isWx) {
        if (typeof wx.createWebAudioContext !== 'function') return null
        try { return wx.createWebAudioContext() } catch (e) { return null }
      }
      var AC = global.AudioContext || global.webkitAudioContext
      if (!AC) return null
      try { return new AC() } catch (e) { return null }
    }
    function ensureAudio () {
      if (actx) return actx
      actx = makeAudioContext()
      if (!actx) return null
      try {
        master = actx.createGain()
        master.gain.value = CR.CONFIG.sfxGain
        master.connect(actx.destination)
      } catch (e) { actx = null; master = null }
      return actx
    }
    function tone (freq, dur, type, vol, slideTo, delay) {
      var t0 = actx.currentTime + (delay || 0)
      var osc = actx.createOscillator()
      var g = actx.createGain()
      osc.type = type || 'sine'
      osc.frequency.setValueAtTime(freq, t0)
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(vol || 0.5, t0 + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
      osc.connect(g)
      g.connect(master)
      osc.start(t0)
      osc.stop(t0 + dur + 0.03)
    }
    var SOUNDS = {
      pickup: function () { tone(660, 0.09, 'triangle', 0.5, 990) },
      gate: function () { tone(523, 0.08, 'triangle', 0.5); tone(784, 0.12, 'triangle', 0.5, null, 0.07) },
      troop: function () { tone(392, 0.08, 'square', 0.28); tone(587, 0.12, 'square', 0.28, null, 0.07) },
      event: function () { tone(988, 0.07, 'triangle', 0.45); tone(1319, 0.14, 'triangle', 0.45, null, 0.06) },
      waveClear: function () { tone(330, 0.08, 'triangle', 0.45); tone(440, 0.08, 'triangle', 0.45, null, 0.07); tone(554, 0.14, 'triangle', 0.45, null, 0.14) },
      generalDown: function () { tone(523, 0.1, 'triangle', 0.5); tone(659, 0.1, 'triangle', 0.5, null, 0.09); tone(784, 0.2, 'triangle', 0.5, null, 0.18) },
      enemySkill: function () { tone(150, 0.2, 'sawtooth', 0.32, 90) },
      // 20261221b：武将劈砍（短促破风 + 闷响）与 Boss 重劈（低沉重击）
      generalStrike: function () { tone(300, 0.07, 'sawtooth', 0.28, 140); tone(120, 0.1, 'triangle', 0.34, 70, 0.05) },
      bossStrike: function () { tone(190, 0.2, 'sawtooth', 0.34, 80); tone(86, 0.26, 'triangle', 0.42, 48, 0.03) },
      bossPhase: function () { tone(220, 0.28, 'sawtooth', 0.34, 110); tone(440, 0.2, 'square', 0.2, 220, 0.05) },
      miss: function () { tone(300, 0.12, 'sine', 0.35, 210) },
      win: function () { tone(523, 0.1, 'triangle', 0.5); tone(659, 0.1, 'triangle', 0.5, null, 0.1); tone(784, 0.1, 'triangle', 0.5, null, 0.2); tone(1047, 0.26, 'triangle', 0.5, null, 0.3) },
      lose: function () { tone(392, 0.16, 'triangle', 0.45, 330); tone(262, 0.34, 'triangle', 0.45, 196, 0.16) },
      click: function () { tone(520, 0.05, 'triangle', 0.35) },
      buy: function () { tone(784, 0.08, 'triangle', 0.45); tone(1047, 0.14, 'triangle', 0.45, null, 0.07) },
      deny: function () { tone(200, 0.14, 'square', 0.22, 150) },
      pause: function () { tone(440, 0.07, 'sine', 0.3, 330) },
      tick: function () { tone(880, 0.05, 'sine', 0.25) }
    }
    function playSound (name) {
      var fn = SOUNDS[name]
      if (!fn || !ensureAudio()) return
      var now = actx.currentTime
      var gap = CR.CONFIG.sfxMinInterval
      if (lastPlayed[name] != null && now - lastPlayed[name] < gap) return
      lastPlayed[name] = now
      try { fn() } catch (e) { /* 个别浏览器不支持指数斜坡时静默跳过 */ }
    }
    /** 浏览器要求先有用户手势才能出声：首次按下时调用一次。 */
    function unlockAudio () {
      var a = ensureAudio()
      if (a && a.state === 'suspended' && a.resume) { try { a.resume() } catch (e) { /* 忽略 */ } }
    }

    // —— 震动反馈：微信短震 / 浏览器 Vibration API，全部吞异常，不支持的环境静默降级 ——
    function vibrate (ms) {
      try {
        if (isWx) {
          if (typeof wx.vibrateShort === 'function') wx.vibrateShort({ type: 'light' })
        } else if (global.navigator && typeof global.navigator.vibrate === 'function') {
          global.navigator.vibrate(ms || 12)
        }
      } catch (e) { /* 震动不可用直接忽略，不影响游戏 */ }
    }

    return {
      isWx: isWx,
      canvas: canvas,
      ctx: ctx,
      measure: measure,
      get width () { return width },
      get height () { return height },
      get dpr () { return dpr },
      bindPointer: bindPointer,
      onResize: onResize,
      vibrate: vibrate,
      storage: { get: storageGet, set: storageSet },
      audio: { play: playSound, unlock: unlockAudio, names: Object.keys(SOUNDS) }
    }
  }

  CR.Platform = { init: init, isWx: isWx }
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : globalThis))

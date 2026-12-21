/**
 * 渲染层：全部用 Canvas 2D 程序化绘制，无外部图片资源，导入即能跑。
 * 三国小小兵风格：翡翠水晶峡谷 + 黄沙跑道，左右兵牌收编，红兵潮铺满通道，
 * 红袍武将头顶血条，近战时红兵碎成白骨与烟尘。2.5D 透视近大远小。
 */
(function (global) {
  var CR = (global.CR = global.CR || {})
  var C = CR.CONFIG
  var L = CR.Logic
  var Content = CR.Content

  function roundRect (ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  function fillEllipse (ctx, x, y, rx, ry, color) {
    if (!(rx > 0) || !(ry > 0)) return
    ctx.fillStyle = color
    ctx.beginPath()
    if (ctx.ellipse) {
      // 原生椭圆路径：省掉每个小人一次 save/translate/scale/restore
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    } else {
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1, ry / rx)
      ctx.arc(0, 0, rx, 0, Math.PI * 2)
      ctx.restore()
    }
    ctx.closePath()
    ctx.fill()
  }

  function strokeText (ctx, text, x, y, font, fill, width, align) {
    ctx.font = font
    ctx.textAlign = align || 'center'
    ctx.textBaseline = 'middle'
    var tw = ctx.measureText(text).width
    var tx = Math.max(tw / 2 + 6, Math.min(width - tw / 2 - 6, x))
    // 描边随字号缩放，避免小字被粗黑边糊住；描边与填字使用同一钳制坐标
    ctx.lineWidth = Math.max(2, Math.min(5, parseFloat(ctx.font) * 0.18))
    ctx.lineJoin = 'round'
    ctx.strokeStyle = C.color.hudShadow
    ctx.strokeText(text, tx, y)
    ctx.fillStyle = fill
    ctx.fillText(text, tx, y)
  }

  // 20261221a：按像素宽度逐字折行（增益面板的明细文字用；只在面板打开时调用，开销可忽略）
  function wrapLines (ctx, text, maxWidth) {
    var lines = []
    var cur = ''
    for (var i = 0; i < text.length; i++) {
      var next = cur + text[i]
      if (cur && ctx.measureText(next).width > maxWidth) {
        lines.push(cur)
        cur = text[i] === ' ' ? '' : text[i]
      } else {
        cur = next
      }
    }
    if (cur) lines.push(cur)
    return lines
  }

  function fmtMul (m) {
    return (Math.round(m * 100) / 100).toFixed(2)
  }

  function Renderer (ctx, w, h) {
    this.ctx = ctx
    this.w = w
    this.h = h
  }

  Renderer.prototype.resize = function (w, h) { this.w = w; this.h = h }

  Renderer.prototype.buttonRectAt = function (y) {
    var bw = Math.min(280, this.w * 0.66)
    var bh = 60
    return { x: (this.w - bw) / 2, y: y, w: bw, h: bh }
  }

  Renderer.prototype.buttonRect = function (yRatio) {
    return this.buttonRectAt(this.h * yRatio)
  }

  // 右上角暂停按钮（避开金币与左侧属性条）
  Renderer.prototype.pauseRect = function () {
    var s = 40
    return { x: this.w - s - 12, y: 58, w: s, h: s }
  }

  // 20261221a：左侧属性条下方的「小兵增益」入口按钮（战斗中可点，打开每名小兵的全部加成面板）
  Renderer.prototype.buffRect = function () {
    return { x: 12, y: 174, w: 104, h: 32 }
  }

  // 20261221a：增益面板底部的「关闭」按钮位置（点任意处也能关）
  Renderer.prototype.buffCloseRect = function () {
    var bw = Math.min(190, this.w * 0.52)
    var bh = 46
    var bottom = this.h - Math.max(10, this.h * 0.03)
    return { x: (this.w - bw) / 2, y: bottom - bh - 16, w: bw, h: bh }
  }

  // 营地布局：装备卡片下方接「犒赏」一行，再下方是进入下一关的按钮，全部按实际高度排，不压字
  Renderer.prototype.campLayout = function () {
    var eq = this.equipmentRect(0)
    var top = eq.y + eq.h + 10
    var cardH = Math.max(60, Math.min(80, this.h * 0.09))
    var cardY = top + 24
    return {
      labelY: top + 10,
      cardY: cardY,
      cardH: cardH,
      btnY: Math.min(cardY + cardH + 14, this.h - 68)
    }
  }

  Renderer.prototype.rewardRect = function (index) {
    var gap = 8
    var total = Math.min(410, this.w * 0.95)
    var bw = (total - gap * 2) / 3
    var left = (this.w - total) / 2
    var lay = this.campLayout()
    return { x: left + index * (bw + gap), y: lay.cardY, w: bw, h: lay.cardH }
  }

  Renderer.prototype.campButtonRect = function () {
    return this.buttonRectAt(this.campLayout().btnY)
  }

  // 通关后的免费二选一升级按钮
  Renderer.prototype.upgradeRect = function (kind) {
    var gap = 12
    var total = Math.min(360, this.w * 0.88)
    var bw = (total - gap) / 2
    var left = (this.w - total) / 2
    return { x: left + (kind === 'vitality' ? bw + gap : 0), y: this.h * 0.56, w: bw, h: 96 }
  }

  // 营地三选一天赋与两件装备卡片
  Renderer.prototype.talentRect = function (index) {
    var gap = 8
    var total = Math.min(410, this.w * 0.95)
    var bw = (total - gap * 2) / 3
    var left = (this.w - total) / 2
    return { x: left + index * (bw + gap), y: this.h * 0.29, w: bw, h: 112 }
  }

  Renderer.prototype.equipmentRect = function (index) {
    var gap = 12
    var total = Math.min(360, this.w * 0.88)
    var bw = (total - gap) / 2
    var left = (this.w - total) / 2
    return { x: left + index * (bw + gap), y: this.h * 0.50, w: bw, h: 100 }
  }

  // 背景渐变按画布尺寸缓存：每帧重建 4 个渐变对象在低端机上并不便宜
  Renderer.prototype.gradients = function () {
    var key = this.w + 'x' + this.h
    if (this._gradKey === key) return this._gradCache
    var ctx = this.ctx, w = this.w, h = this.h
    var horizon = h * C.horizonRatio
    var ground = h * C.playerLineRatio
    var sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, C.color.skyTop)
    sky.addColorStop(1, C.color.skyBottom)
    var jadeL = ctx.createLinearGradient(0, 0, w / 2, 0)
    jadeL.addColorStop(0, C.color.jadeDark)
    jadeL.addColorStop(0.6, C.color.jade)
    jadeL.addColorStop(1, C.color.jadeLight)
    var jadeR = ctx.createLinearGradient(w, 0, w / 2, 0)
    jadeR.addColorStop(0, C.color.jadeDark)
    jadeR.addColorStop(0.6, C.color.jade)
    jadeR.addColorStop(1, C.color.jadeLight)
    var farS = C.perspectiveK / (C.perspectiveK + C.viewFar)
    var farY = horizon + (ground - horizon) * farS
    var fog = ctx.createLinearGradient(0, farY - h * 0.02, 0, farY + h * 0.1)
    fog.addColorStop(0, 'rgba(238,224,180,0.45)')
    fog.addColorStop(1, 'rgba(238,224,180,0)')
    this._gradKey = key
    this._gradCache = { sky: sky, jadeL: jadeL, jadeR: jadeR, fog: fog }
    return this._gradCache
  }

  // 翡翠峡谷 + 黄沙跑道背景
  Renderer.prototype.background = function (traveled) {
    var ctx = this.ctx, w = this.w, h = this.h
    var horizon = h * C.horizonRatio
    var ground = h * C.playerLineRatio
    var grad = this.gradients()

    // 暖黄天空
    ctx.fillStyle = grad.sky
    ctx.fillRect(0, 0, w, h)

    var N = 24
    var halfNear = (w / 2) * (1 - 2 * C.trackMarginRatio)
    var leftPts = []
    var rightPts = []
    leftPts.push({ x: w / 2 - halfNear * 1.06, y: h, s: 1 })
    rightPts.push({ x: w / 2 + halfNear * 1.06, y: h, s: 1 })
    for (var k = 0; k <= N; k++) {
      var f = k / N
      var dz = C.viewFar * f * f
      var s = C.perspectiveK / (C.perspectiveK + dz)
      var sy = horizon + (ground - horizon) * s
      var hw = halfNear * s
      leftPts.push({ x: w / 2 - hw, y: sy, s: s })
      rightPts.push({ x: w / 2 + hw, y: sy, s: s })
    }
    var vpX = w / 2
    var vpY = horizon

    // 左右翡翠水晶山壁（屏幕边缘到跑道边界，向消失点收敛）
    this.drawJadeWall(leftPts, true, vpX, vpY, grad.jadeL)
    this.drawJadeWall(rightPts, false, vpX, vpY, grad.jadeR)

    // 跑道褐色护墙条带
    ctx.beginPath()
    for (var i = 0; i < leftPts.length; i++) {
      var lp = leftPts[i]
      var off = 14 * lp.s
      if (i === 0) ctx.moveTo(lp.x - off, lp.y)
      else ctx.lineTo(lp.x - off, lp.y)
    }
    for (var j = rightPts.length - 1; j >= 0; j--) ctx.lineTo(rightPts[j].x + 14 * rightPts[j].s, rightPts[j].y)
    ctx.closePath()
    ctx.fillStyle = C.color.trackWall
    ctx.fill()

    // 黄沙跑道本体
    ctx.beginPath()
    for (var a = 0; a < leftPts.length; a++) {
      if (a === 0) ctx.moveTo(leftPts[a].x, leftPts[a].y)
      else ctx.lineTo(leftPts[a].x, leftPts[a].y)
    }
    for (var b = rightPts.length - 1; b >= 0; b--) ctx.lineTo(rightPts[b].x, rightPts[b].y)
    ctx.closePath()
    ctx.fillStyle = C.color.track
    ctx.fill()

    // 透视石板横线
    var gap = 150
    var phase = traveled % gap
    for (var zz = -gap + phase; zz < C.viewFar; zz += gap) {
      var dz2 = Math.max(0, zz)
      var s2 = C.perspectiveK / (C.perspectiveK + dz2)
      var y2 = horizon + (ground - horizon) * s2
      var hw2 = halfNear * s2
      ctx.globalAlpha = 0.12 + 0.2 * s2
      ctx.strokeStyle = C.color.trackLine
      ctx.lineWidth = Math.max(0.8, 3 * s2)
      ctx.beginPath()
      ctx.moveTo(w / 2 - hw2 + 4 * s2, y2)
      ctx.lineTo(w / 2 + hw2 - 4 * s2, y2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // 中央一条虚线纵轴，提示行进方向
    ctx.strokeStyle = 'rgba(120,84,40,0.18)'
    ctx.lineWidth = 2
    ctx.setLineDash([10, 14])
    ctx.beginPath()
    ctx.moveTo(vpX, vpY)
    ctx.lineTo(w / 2, h)
    ctx.stroke()
    ctx.setLineDash([])

    // 远端景深雾
    var farS = C.perspectiveK / (C.perspectiveK + C.viewFar)
    var farY = horizon + (ground - horizon) * farS
    ctx.fillStyle = grad.fog
    ctx.fillRect(0, farY - h * 0.02, w, h * 0.12)
  }

  // 20261221c：守城关防线标线——横跨跑道的一道金线，提示“推到这里就停下迎敌”
  Renderer.prototype.defendLine = function (level) {
    var ctx = this.ctx, w = this.w
    if (level.mode !== 'defend' || !level.defendPrepZ) return
    var pr = level.project(level.defendPrepZ)
    if (pr.dz < -30 || pr.dz > C.viewFar) return
    var s = pr.s
    var halfNear = (w / 2) * (1 - 2 * C.trackMarginRatio)
    var hw = halfNear * s * 0.97
    var y = pr.sy
    ctx.save()
    ctx.lineCap = 'round'
    // 外侧柔光 + 亮芯
    ctx.strokeStyle = 'rgba(255,214,110,0.30)'
    ctx.lineWidth = Math.max(4, 16 * s)
    ctx.beginPath(); ctx.moveTo(w / 2 - hw, y); ctx.lineTo(w / 2 + hw, y); ctx.stroke()
    ctx.strokeStyle = '#ffd66e'
    ctx.lineWidth = Math.max(1.6, 5 * s)
    ctx.beginPath(); ctx.moveTo(w / 2 - hw, y); ctx.lineTo(w / 2 + hw, y); ctx.stroke()
    // 两端立柱
    var postH = Math.max(6, 26 * s)
    ctx.fillStyle = '#ffe9a6'
    ctx.fillRect(w / 2 - hw - 2 * s, y - postH, Math.max(2, 5 * s), postH)
    ctx.fillRect(w / 2 + hw - 3 * s, y - postH, Math.max(2, 5 * s), postH)
    // 标签胶囊
    var label = level.defendReady ? '守 城 防 线' : '防 线'
    var fs = Math.max(12, Math.round(w * 0.044 * Math.max(0.62, s)))
    ctx.font = 'bold ' + fs + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    var tw = ctx.measureText(label).width
    var bw = tw + fs * 1.3, bh = fs * 1.55
    var by = Math.max(44, y - postH - bh * 0.85)
    ctx.fillStyle = 'rgba(48,26,10,0.78)'
    roundRect(ctx, w / 2 - bw / 2, by - bh / 2, bw, bh, bh / 2); ctx.fill()
    ctx.strokeStyle = 'rgba(255,214,110,0.85)'
    ctx.lineWidth = Math.max(1, 2 * s)
    roundRect(ctx, w / 2 - bw / 2, by - bh / 2, bw, bh, bh / 2); ctx.stroke()
    ctx.fillStyle = '#ffe9a6'
    ctx.fillText(label, w / 2, by + 1)
    ctx.restore()
  }

  // 单侧翡翠山壁：多边形 + 水平渐变 + 向消失点收敛的水晶棱线
  Renderer.prototype.drawJadeWall = function (edgePts, isLeft, vpX, vpY, gradient) {
    var ctx = this.ctx, w = this.w, h = this.h
    var near = edgePts[0]
    ctx.beginPath()
    if (isLeft) {
      ctx.moveTo(0, h)
      ctx.lineTo(0, vpY)
      ctx.lineTo(vpX, vpY)
      ctx.lineTo(near.x, h)
    } else {
      ctx.moveTo(w, h)
      ctx.lineTo(w, vpY)
      ctx.lineTo(vpX, vpY)
      ctx.lineTo(near.x, h)
    }
    ctx.closePath()
    ctx.fillStyle = gradient
    ctx.fill()

    // 水晶切面棱线：从近端边缘等分点汇向消失点
    ctx.strokeStyle = C.color.jadeShine
    ctx.lineWidth = 1.5
    for (var t = 0.2; t <= 0.85; t += 0.2) {
      var bx = isLeft ? near.x * t : near.x + (w - near.x) * t
      ctx.beginPath()
      ctx.moveTo(bx, h)
      ctx.lineTo(vpX, vpY)
      ctx.stroke()
    }
  }

  // 单个小人：投影 + 暗底 + 肩 + 躯干 + 高光 + 头
  Renderer.prototype.unit = function (x, y, r, colors, phase) {
    var ctx = this.ctx
    var bob = Math.sin(phase) * r * 0.22
    y += bob
    fillEllipse(ctx, x, y + r * 1.18, r * 1.0, r * 0.42, 'rgba(0,0,0,0.22)')
    ctx.fillStyle = colors.dark
    roundRect(ctx, x - r * 0.9, y - r * 0.72, r * 1.8, r * 1.94, r * 0.74)
    ctx.fill()
    ctx.fillStyle = colors.body
    roundRect(ctx, x - r * 0.86, y - r * 0.66, r * 1.72, r * 0.62, r * 0.3)
    ctx.fill()
    roundRect(ctx, x - r * 0.66, y - r * 0.42, r * 1.32, r * 1.3, r * 0.5)
    ctx.fill()
    ctx.globalAlpha = 0.5
    ctx.fillStyle = colors.light
    roundRect(ctx, x - r * 0.56, y - r * 0.46, r * 0.4, r * 0.9, r * 0.2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = colors.skin
    ctx.beginPath()
    ctx.arc(x, y - r * 1.08, r * 0.54, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.beginPath()
    ctx.arc(x - r * 0.16, y - r * 1.22, r * 0.18, 0, Math.PI * 2)
    ctx.fill()
  }

  // 20261221a：小兵胸口的血量数字——1 血是深蓝底白字，多血是棕金底金字，一眼能分清是 1 血还是 2 血
  Renderer.prototype.unitHpTag = function (x, y, r, phase, hp) {
    var ctx = this.ctx
    var bob = Math.sin(phase) * r * 0.22
    var fs = Math.max(7, Math.round(r * 1.12))
    var cx = x
    var cy = y + bob + r * 0.26
    var br = Math.max(fs * 0.66, r * 0.62)
    var multi = hp > 1
    fillEllipse(ctx, cx, cy, br, br, multi ? 'rgba(122,72,0,0.82)' : 'rgba(6,18,32,0.66)')
    ctx.font = 'bold ' + fs + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = multi ? '#ffe45c' : '#ffffff'
    ctx.fillText(String(hp), cx, cy + 0.5)
  }

  // 椭圆盘人群（玩家用）；兵越多横向间距自动收窄，且整阵约束在给定边界内（栅栏贴身时为半侧跑道）
  // unitHp（20261221a 可选）：每名小兵血量，>0 时给每个绘制出来的小人印上血量数字；不传不画（兼容旧调用）
  // 返回 { topY, topR }：最高（最远）那个小人的屏幕位置，供头顶数字定位
  Renderer.prototype.crowd = function (centerX, baseZ, count, colors, phase, scaleMul, bounds, unitHp) {
    var w = this.w
    var level = this.level
    var drawN = Math.min(count, C.maxDrawnUnits)
    var cols = Math.round(L.clamp(Math.sqrt(drawN) * 1.2, 4, 12))
    var tl = level.trackLeft()
    var tw = level.trackWidth()
    var limL = bounds ? bounds.minX : tl
    var limR = bounds ? bounds.maxX : tl + tw
    var avail = Math.max(40, limR - limL)
    // 阵型最宽不超过可用宽度的 92%，兵多时自动压紧横向间距
    var gapX = Math.min(w * C.formationGapRatio, (avail * 0.92) / Math.max(1, cols - 1))
    var gapZ = w * C.formationDepthGapRatio
    var offs = L.formationOffsets(drawN, gapX, gapZ)
    // 靠边时把整阵中心向内收，保证左右缘都在边界内
    var rowW = (cols - 1) * gapX
    centerX = L.clamp(centerX, limL + rowW / 2 + 2, limR - rowW / 2 - 2)
    // 偏移表本身就是「远 → 近」顺序（dz 递减），透视下 y 单调递增，直接顺序绘制即可，无需每帧排序
    var topY = Infinity
    var topR = 0
    var showHp = unitHp > 0
    for (var i = 0; i < offs.length; i++) {
      var pr = level.project(baseZ + offs[i].dz)
      var s = pr.s
      var r = w * C.unitRadiusRatio * s * (scaleMul || 1)
      var ux = level.projX(centerX + offs[i].dx, s)
      var uPh = phase + i * 0.5
      this.unit(ux, pr.sy, r, colors, uPh)
      if (showHp) this.unitHpTag(ux, pr.sy, r, uPh, Math.round(unitHp))
      if (pr.sy < topY) { topY = pr.sy; topR = r }
    }
    return { topY: topY, topR: topR }
  }

  // 矩形方阵偏移：把红兵铺成填满通道宽度的人潮（同样按人数缓存，顺序为远 → 近）
  var waveCache = {}
  var waveCacheSize = 0
  function waveOffsets (drawN, widthX, gapX, gapZ) {
    var key = drawN + '|' + Math.round(widthX) + '|' + Math.round(gapX * 4) + '|' + Math.round(gapZ * 4)
    var hit = waveCache[key]
    if (hit) return hit
    var cols = Math.max(4, Math.round(widthX / gapX))
    var rows = Math.ceil(drawN / cols)
    var out = []
    var n = 0
    for (var r = 0; r < rows && n < drawN; r++) {
      var inRow = Math.min(cols, drawN - n)
      var rowW = (inRow - 1) * gapX
      var dz = (rows - 1 - r) * gapZ
      for (var c = 0; c < inRow; c++) {
        out.push({ dx: -rowW / 2 + c * gapX, dz: dz })
        n++
      }
    }
    if (waveCacheSize > 600) { waveCache = {}; waveCacheSize = 0 }
    waveCache[key] = out
    waveCacheSize++
    return out
  }

  Renderer.prototype.player = function (player) {
    var level = this.level
    var troopColor = Content.unit(player.unitType).color
    var palette = {
      body: troopColor, light: C.color.playerLight,
      dark: C.color.playerDark, skin: C.color.playerSkin
    }
    var scaleMul = 1 + player.pulse * 0.14
    var top = this.crowd(player.x, level.traveled, player.count, palette, player.phase, scaleMul, level.crowdBounds(player), player.hpPerUnit || 1)
    if (player.count > 0 && top.topY < Infinity) {
      strokeText(this.ctx, String(Math.round(player.count)), player.x, Math.max(46, top.topY - top.topR * 3.2),
        'bold ' + Math.round(this.w * 0.085) + 'px Arial', C.color.hudText, this.w)
    }
  }

  // 红兵潮：高密度矩形方阵铺满通道 + 头顶剩余兵力
  Renderer.prototype.wave = function (item) {
    var ctx = this.ctx, w = this.w
    var level = this.level
    var b = level.enemyBounds(item)
    var pr = item._proj || level.project(item.z - (item._adv || 0))
    var s = pr.s
    var palette = {
      body: C.color.enemy, light: C.color.enemyLight,
      dark: C.color.enemyDark, skin: C.color.enemySkin
    }
    var alive = Math.max(0, Math.round(item._hp))
    var drawN = Math.min(alive, C.maxDrawnUnits)
    var widthX = b.hw * 2
    var gapX = w * C.enemyUnitRatio * 1.9
    var gapZ = w * C.formationDepthGapRatio * 0.9
    var offs = waveOffsets(drawN, widthX, gapX, gapZ)
    var topY = Infinity
    var baseZ = item.z - (item._adv || 0)
    for (var i = 0; i < offs.length; i++) {
      var p = level.project(baseZ + offs[i].dz)
      var r = w * C.enemyUnitRatio * p.s
      this.unit(level.projX(b.cx + offs[i].dx, p.s), p.sy, r, palette, 2 + i * 0.4)
      if (p.sy < topY) topY = p.sy
    }

    if (offs.length) {
      var fs = Math.max(13, Math.round(w * 0.08 * s))
      strokeText(ctx, String(alive), level.projX(b.cx, s), Math.max(38, topY - w * 0.05 * s),
        'bold ' + fs + 'px Arial', '#ffe3e3', w)
      strokeText(ctx, Content.unit(item.unitType).name, level.projX(b.cx, s), Math.max(24, topY - w * 0.10 * s),
        'bold ' + Math.max(9, Math.round(fs * 0.48)) + 'px Arial', Content.unit(item.unitType).color, w)
    }
  }

  // 被收下的牌飞向队伍：返回插值后的位置、缩放与透明度
  Renderer.prototype.flyPos = function (item, cx, sy, s) {
    if (item._fly == null || !this.playerRef) return { cx: cx, sy: sy, s: s, alpha: 1 }
    var t = L.clamp(item._fly, 0, 1)
    var e = t * t * (3 - 2 * t)
    var w = this.w
    var px = this.playerRef.x, py = this.level.groundY - w * 0.10
    return { cx: cx + (px - cx) * e, sy: sy + (py - sy) * e, s: s * (1 - 0.55 * e), alpha: 1 - e * 0.6 }
  }

  // 兵牌：立体小石碑，蓝 +1 / 黄高值，立在左右路边
  Renderer.prototype.pickup = function (item) {
    var ctx = this.ctx, w = this.w
    var level = this.level
    var pr = item._proj || level.project(item.z - (item._adv || 0))
    var fp = this.flyPos(item, level.projX(level.pickupAnchorX(item), pr.s), pr.sy, pr.s)
    var s = fp.s
    var cx = fp.cx
    var sy = fp.sy
    ctx.globalAlpha = fp.alpha
    var pw = w * 0.078 * s
    var ph = w * 0.125 * s
    var x = cx - pw / 2
    var top = sy - ph
    var isGold = item.side === 'R'
    var main = isGold ? C.color.plaqueGold : C.color.plaqueBlue
    var dark = isGold ? C.color.plaqueGoldDark : C.color.plaqueBlueDark

    // 底座阴影（厚度）
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    roundRect(ctx, x + 3 * s, top + 4 * s, pw, ph, 5 * s)
    ctx.fill()
    // 牌身
    ctx.fillStyle = dark
    roundRect(ctx, x - 2 * s, top, pw, ph, 5 * s)
    ctx.fill()
    ctx.fillStyle = main
    roundRect(ctx, x, top + 2 * s, pw - 3 * s, ph - 4 * s, 5 * s)
    ctx.fill()
    // 顶部受光
    ctx.fillStyle = 'rgba(255,255,255,0.3)'
    roundRect(ctx, x + 3 * s, top + 3 * s, pw - 9 * s, ph * 0.26, 4 * s)
    ctx.fill()
    // 文案
    ctx.fillStyle = isGold ? C.color.plaqueTextDark : '#ffffff'
    ctx.font = 'bold ' + Math.max(11, Math.round(w * 0.056 * s)) + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(item.label, cx - 1 * s, top + ph * 0.58)
    ctx.globalAlpha = 1
  }

  // 门牌状态：已选边高亮、被栅栏锁死的一侧闪烁提示、另一侧变暗
  Renderer.prototype.gateState = function (item, side) {
    if (item._chosen) return item._chosen === side ? 'chosen' : 'off'
    if (item._missed) return 'off'
    if (this.level && this.level.fence === item && item._fenceSide) return item._fenceSide === side ? 'locked' : 'off'
    return 'normal'
  }

  // 门牌通用外框：按状态调透明度、描边与勾选标记
  Renderer.prototype.gateFrame = function (ctx, x, y, pw, ph, s, state, fill, stroke) {
    var pulse = 0.5 + 0.5 * Math.sin(this.clock / 150)
    ctx.globalAlpha = state === 'off' ? 0.38 : 1
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    roundRect(ctx, x + 3 * s, y + 4 * s, pw, ph, 8 * s); ctx.fill()
    ctx.fillStyle = fill
    roundRect(ctx, x, y, pw, ph, 8 * s); ctx.fill()
    if (state === 'locked' || state === 'chosen') {
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(2, (state === 'chosen' ? 4 : 3 + pulse * 2) * s)
    } else {
      ctx.strokeStyle = stroke
      ctx.lineWidth = Math.max(1, 2.4 * s)
    }
    roundRect(ctx, x, y, pw, ph, 8 * s); ctx.stroke()
    if (state === 'chosen') {
      var r = Math.max(7, 11 * s)
      ctx.fillStyle = C.color.gold
      ctx.beginPath(); ctx.arc(x + pw - r * 0.4, y + r * 0.4, r, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#3a2a00'
      ctx.font = 'bold ' + Math.round(r * 1.3) + 'px Arial'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText('✓', x + pw - r * 0.4, y + r * 0.45)
    }
    ctx.globalAlpha = 1
  }

  // 左右倍率门：两片独立路牌，中间由中线栅栏隔开，玩家只能吃到所在一侧
  Renderer.prototype.gate = function (item) {
    var ctx = this.ctx, w = this.w, level = this.level
    var pr = item._proj || level.project(item.z), s = pr.s
    var pw = w * 0.25 * s, ph = w * 0.16 * s
    var count = this.playerRef ? Math.round(this.playerRef.count) : 0
    var better = null
    if (count > 0 && !item._done) {
      var lc = L.applyGate(count, item.left), rc = L.applyGate(count, item.right)
      if (lc !== rc) better = lc > rc ? 'L' : 'R'
    }
    for (var i = 0; i < 2; i++) {
      var side = i === 0 ? 'L' : 'R'
      var option = side === 'L' ? item.left : item.right
      var cx = level.projX(level.sideAnchorX(side), s)
      var x = cx - pw / 2, y = pr.sy - ph
      var state = this.gateState(item, side)
      this.gateFrame(ctx, x, y, pw, ph, s, state, side === 'L' ? '#1fae67' : '#257fd1', 'rgba(255,255,255,0.7)')
      ctx.globalAlpha = state === 'off' ? 0.38 : 1
      strokeText(ctx, option.label, cx, y + ph * 0.42,
        'bold ' + Math.max(14, Math.round(w * 0.105 * s)) + 'px Arial', '#ffffff', w)
      // 实时显示选这一边后的兵力，帮助比较；门已结算后改为静态结论，不再跟随当前兵力刷新
      var sub = null
      if (item._done) sub = state === 'chosen' ? '已选择' : (item._missed ? '已错过' : '已放弃')
      else if (count > 0) sub = count + ' → ' + L.applyGate(count, option)
      if (sub) {
        strokeText(ctx, sub, cx, y + ph * 0.8,
          'bold ' + Math.max(10, Math.round(w * 0.042 * s)) + 'px Arial', '#fff6c8', w)
      }
      if (better === side) {
        ctx.fillStyle = C.color.gold
        ctx.beginPath()
        ctx.moveTo(cx, y - 14 * s); ctx.lineTo(cx - 7 * s, y - 3 * s); ctx.lineTo(cx + 7 * s, y - 3 * s)
        ctx.closePath(); ctx.fill()
      }
      ctx.globalAlpha = 1
    }
  }

  Renderer.prototype.troopGate = function (item) {
    var ctx = this.ctx, w = this.w, level = this.level
    var pr = item._proj || level.project(item.z), s = pr.s
    var pw = w * 0.28 * s, ph = w * 0.16 * s
    for (var i = 0; i < 2; i++) {
      var side = i === 0 ? 'L' : 'R'
      var type = side === 'L' ? item.left : item.right
      var unit = Content.unit(type)
      var cx = level.projX(level.sideAnchorX(side), s)
      var x = cx - pw / 2, y = pr.sy - ph
      var state = this.gateState(item, side)
      this.gateFrame(ctx, x, y, pw, ph, s, state, unit.color, '#ffffff')
      ctx.globalAlpha = state === 'off' ? 0.38 : 1
      strokeText(ctx, unit.name, cx, y + ph * 0.4,
        'bold ' + Math.max(12, Math.round(w * 0.072 * s)) + 'px Arial', '#ffffff', w)
      var beats = Content.unit(unit.strongAgainst)
      if (beats) {
        strokeText(ctx, '克 ' + beats.name, cx, y + ph * 0.78,
          'bold ' + Math.max(10, Math.round(w * 0.040 * s)) + 'px Arial', '#fff6c8', w)
      }
      ctx.globalAlpha = 1
    }
  }

  // 中线木栅栏的一段：深色栏体 + 两道亮色横栏 + 立柱与红旗
  Renderer.prototype.fencePost = function (cx, y, s, dir) {
    var ctx = this.ctx, w = this.w, col = C.color
    var H = w * C.fenceHeightRatio, half = w * C.fenceHalfRatio
    var pw = Math.max(2, half * 1.5 * s), ph = Math.max(4, H * 1.16 * s)
    // 地面阴影
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    fillEllipse(ctx, cx + pw * 0.6, y, pw * 1.6, pw * 0.5, 'rgba(0,0,0,0.25)')
    // 柱身
    ctx.fillStyle = col.fencePost
    roundRect(ctx, cx - pw / 2, y - ph, pw, ph, pw * 0.3); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.16)'
    ctx.fillRect(cx - pw * 0.34, y - ph + pw * 0.3, pw * 0.26, Math.max(1, ph - pw * 0.6))
    // 尖顶
    ctx.fillStyle = col.fenceWood
    ctx.beginPath()
    ctx.moveTo(cx - pw * 0.5, y - ph); ctx.lineTo(cx + pw * 0.5, y - ph); ctx.lineTo(cx, y - ph - pw * 1.1)
    ctx.closePath(); ctx.fill()
    // 红旗：旗杆 + 随时间飘动的三角旗
    var poleH = Math.max(6, pw * 3.4)
    var topY = y - ph - pw * 1.1
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = Math.max(1, pw * 0.22)
    ctx.beginPath(); ctx.moveTo(cx, topY); ctx.lineTo(cx, topY - poleH); ctx.stroke()
    var flut = Math.sin(this.clock / 190 + s * 7) * pw * 0.35
    var fw = Math.max(6, pw * 3.6), fh = Math.max(4, pw * 1.6)
    ctx.fillStyle = col.fenceFlag
    ctx.beginPath()
    ctx.moveTo(cx, topY - poleH)
    ctx.lineTo(cx + dir * fw, topY - poleH + fh * 0.5 + flut)
    ctx.lineTo(cx, topY - poleH + fh)
    ctx.closePath(); ctx.fill()
    ctx.strokeStyle = col.fenceFlagDark; ctx.lineWidth = 1
    ctx.stroke()
  }

  Renderer.prototype.fenceSeg = function (seg) {
    var ctx = this.ctx, w = this.w, level = this.level, col = C.color
    var pa = level.project(seg.za), pb = level.project(seg.zb)
    var sa = Math.max(0.02, pa.s), sb = Math.max(0.02, pb.s)
    var ya = pa.sy, yb = pb.sy
    var cx = w / 2
    var H = w * C.fenceHeightRatio, half = w * C.fenceHalfRatio
    var quad = function (pts, color) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(pts[0][0], pts[0][1])
      for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1])
      ctx.closePath(); ctx.fill()
    }
    var hex = function (hTop, hBot, color) {
      quad([
        [cx - half * sa, ya - hTop * H * sa], [cx + half * sa, ya - hTop * H * sa],
        [cx + half * sb, yb - hTop * H * sb], [cx + half * sb, yb - hBot * H * sb],
        [cx - half * sb, yb - hBot * H * sb], [cx - half * sa, ya - hBot * H * sa]
      ], color)
    }
    // 地面投影
    ctx.globalAlpha = 0.18
    quad([[cx - half * 2.4 * sa, ya], [cx + half * 2.4 * sa, ya], [cx + half * 2.4 * sb, yb], [cx - half * 2.4 * sb, yb]], '#000000')
    ctx.globalAlpha = 1
    // 栏体
    hex(1.0, 0, col.fenceWood)
    // 两道横栏
    hex(0.84, 0.70, col.fenceRail)
    hex(0.50, 0.36, col.fenceRail)
    // 远端立柱（红旗左右交替），近端收尾柱在最后一段补画
    var idx = Math.round((seg.za - L.fenceStart(seg.item)) / C.fenceStep)
    this.fencePost(cx, ya, sa, idx % 2 === 0 ? 1 : -1)
    if (seg.zb >= L.fenceEnd(seg.item) - 0.5) this.fencePost(cx, yb, sb, 1)
  }

  Renderer.prototype.event = function (item) {
    var ctx = this.ctx, w = this.w, level = this.level
    var pr = item._proj || level.project(item.z), s = pr.s
    var fp = this.flyPos(item, level.projX(level.pickupAnchorX(item), s), pr.sy, s)
    s = fp.s
    var cx = fp.cx
    ctx.globalAlpha = fp.alpha
    var def = Content.eventTypes[item.eventKind]
    var pw = w * 0.20 * s, ph = w * 0.16 * s
    var x = cx - pw / 2, y = pr.sy - ph
    ctx.fillStyle = item.eventKind === 'ambush' ? '#b64b34' : '#b98318'
    roundRect(ctx, x, y, pw, ph, 10 * s); ctx.fill()
    ctx.strokeStyle = '#ffe5a0'; ctx.lineWidth = Math.max(1, 3 * s)
    roundRect(ctx, x, y, pw, ph, 10 * s); ctx.stroke()
    strokeText(ctx, def.label, cx, y + ph * 0.36,
      'bold ' + Math.max(12, Math.round(w * 0.07 * s)) + 'px Arial', '#ffffff', w)
    strokeText(ctx, def.detail, cx, y + ph * 0.76,
      'bold ' + Math.max(10, Math.round(w * 0.038 * s)) + 'px Arial', '#fff4c8', w)
    ctx.globalAlpha = 1
  }

  Renderer.prototype.escort = function (level) {
    if (level.mode !== 'escort') return
    var ctx = this.ctx, w = this.w
    var pr = level.project(level.traveled - 105)
    var cx = w / 2, y = pr.sy
    var cw = w * 0.18, ch = w * 0.10
    ctx.fillStyle = '#76502c'; roundRect(ctx, cx - cw / 2, y - ch, cw, ch, 7); ctx.fill()
    ctx.fillStyle = '#d8a64a'; roundRect(ctx, cx - cw * 0.42, y - ch * 1.25, cw * 0.84, ch * 0.65, 6); ctx.fill()
    ctx.fillStyle = '#2d271f'
    ctx.beginPath(); ctx.arc(cx - cw * 0.3, y, cw * 0.13, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(cx + cw * 0.3, y, cw * 0.13, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(ctx, cx - cw / 2, y - ch * 1.65, cw, 9, 4); ctx.fill()
    ctx.fillStyle = '#68dc8a'; roundRect(ctx, cx - cw / 2, y - ch * 1.65, cw * level.escortHp / C.escortMaxHp, 9, 4); ctx.fill()
    strokeText(ctx, '粮车', cx, y - ch * 1.95, 'bold ' + Math.round(w * 0.035) + 'px Arial', '#ffffff', w)
  }

  // 红袍三国武将：宽袍 + 紫毛领 + 黑胡子 + 头盔 + 武器，头顶红血条数字
  // 20261221b：近战攻击动作——举刀蓄力（脚下预警圈收拢）→ 落刀劈砍（刀光弧 + 地面冲击波 + 身体前倾）
  //             → 收刀回正；冲锋路上也有小幅摆动，不再像贴图平移后直接碰撞
  Renderer.prototype.general = function (item) {
    var ctx = this.ctx, w = this.w
    var level = this.level
    var b = level.enemyBounds(item)
    var pr = item._proj || level.project(item.z - (item._adv || 0))
    var s = pr.s
    var cx = level.projX(b.cx, s)
    var sy = pr.sy
    var now = this.clock || 0
    var alive = item._hp > 0
    var fighting = item._engaged && item._melee && alive
    var atkInt = item.boss ? C.bossAttackInterval : C.generalAttackInterval
    var atkWind = item.boss ? C.bossAttackWindup : C.generalAttackWindup
    var atkClock = item._atkClock || 0
    var ARM_BASE = 0.22, ARM_UP = -0.5, ARM_DOWN = 2.35
    var armAng = ARM_BASE
    var lean = 0
    var windK = 0     // 蓄力进度 0→1
    var slashK = 0    // 落刀进度 0→1（只有很短的一瞬）
    if (fighting) {
      if (atkClock < atkWind) {
        windK = L.clamp(atkClock / atkWind, 0, 1)
        var we = windK * windK * (3 - 2 * windK)
        armAng = ARM_BASE + (ARM_UP - ARM_BASE) * we
        lean = -0.075 * we
      } else {
        var after = atkClock - atkWind
        var slashDur = Math.min(0.14, Math.max(0.08, atkInt - atkWind))
        if (after < slashDur) {
          slashK = Math.max(0.0001, after / slashDur)
          armAng = ARM_UP + (ARM_DOWN - ARM_UP) * (slashK * slashK)
          lean = -0.075 + 0.165 * slashK
        } else {
          var recK = L.clamp((after - slashDur) / Math.max(0.01, atkInt - atkWind - slashDur), 0, 1)
          var re = 1 - (1 - recK) * (1 - recK)
          armAng = ARM_DOWN + (ARM_BASE - ARM_DOWN) * re
          lean = 0.09 * (1 - re)
        }
      }
    } else if (item._engaged && alive) {
      // 冲锋路上：小幅左右晃 + 武器前后摆
      var runPh = now / 95
      lean = Math.sin(runPh) * 0.05
      armAng = ARM_BASE + Math.sin(runPh) * 0.18
    } else if (alive) {
      // 待机：极轻微的呼吸摆动
      lean = Math.sin(now / 520) * 0.012
      armAng = ARM_BASE + Math.sin(now / 600) * 0.05
    }
    var breathe = fighting ? 1 + Math.sin(now / 95) * 0.015 + windK * 0.06
      : (item._engaged ? 1 + Math.sin(now / 130) * 0.03 : 1)
    var rw = w * 0.26 * s * breathe
    var rh = w * 0.36 * s
    var bx = cx - rw / 2
    var by = sy - rh
    var sfx = item._strikeFx || 0   // 0.4 → 0：落刀后的冲击特效计时

    // 技能释放时红色冲击圈
    if (item._skillFx > 0) {
      ctx.globalAlpha = Math.min(1, item._skillFx)
      ctx.strokeStyle = '#ff3b43'; ctx.lineWidth = Math.max(3, 9 * s)
      ctx.beginPath(); ctx.arc(cx, sy - rh * 0.35, rw * (1.2 - item._skillFx * 0.3), 0, Math.PI * 2); ctx.stroke()
      ctx.globalAlpha = 1
    }

    // 影子
    fillEllipse(ctx, cx, sy + rw * 0.06, rw * 0.62, rw * 0.2, 'rgba(0,0,0,0.3)')

    // 20261221b：蓄力预警圈——越接近落刀收得越小、越亮，提示“这一下要来了”
    if (fighting && windK > 0) {
      ctx.save()
      ctx.globalAlpha = 0.28 + windK * 0.5
      ctx.strokeStyle = item.boss ? '#ff3b43' : '#ff9a4d'
      ctx.lineWidth = Math.max(2, (item.boss ? 5 : 3.5) * s)
      var wrx = rw * (1.35 - windK * 0.6)
      var wry = rw * (0.46 - windK * 0.18)
      ctx.beginPath()
      if (ctx.ellipse) ctx.ellipse(cx, sy + rw * 0.06, wrx, wry, 0, 0, Math.PI * 2)
      else ctx.arc(cx, sy + rw * 0.06, wrx, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // 20261221b：落刀冲击波——两圈椭圆从脚下向外扩散并淡出
    if (sfx > 0) {
      var fk = 1 - Math.max(0, sfx) / 0.4
      ctx.save()
      for (var wi = 0; wi < 2; wi++) {
        var wk = L.clamp(fk - wi * 0.16, 0, 1)
        if (wk <= 0) continue
        ctx.globalAlpha = (1 - wk) * 0.9
        ctx.strokeStyle = wi === 0 ? (item.boss ? '#ff4d55' : '#ffb066') : 'rgba(255,236,190,0.95)'
        ctx.lineWidth = Math.max(2, (item.boss ? 8 : 6) * s * (1 - wk * 0.55))
        var srx = rw * (0.75 + wk * 1.25)
        var sry = rw * (0.24 + wk * 0.44)
        ctx.beginPath()
        if (ctx.ellipse) ctx.ellipse(cx, sy + rw * 0.06, srx, sry, 0, 0, Math.PI * 2)
        else ctx.arc(cx, sy + rw * 0.06, srx, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 身体（绕脚底倾斜：蓄力后仰、落刀前倾；影子与血条不跟着转）
    ctx.save()
    if (lean) {
      ctx.translate(cx, sy)
      ctx.rotate(lean)
      ctx.translate(-cx, -sy)
    }

    // 武器（右手长柄大刀，绕握点旋转：ARM_BASE 常态 → ARM_UP 高举蓄力 → ARM_DOWN 劈到身前）
    var px = bx + rw * 0.92
    var py = by + rh * 0.62
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(armAng)
    ctx.strokeStyle = '#3a2c20'
    ctx.lineWidth = Math.max(2, 5 * s)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(0, rh * 0.32)
    ctx.lineTo(0, -rh * 0.5)
    ctx.stroke()
    ctx.fillStyle = '#d7dde3'
    ctx.beginPath()
    ctx.moveTo(-rw * 0.03, -rh * 0.5)
    ctx.quadraticCurveTo(rw * 0.2, -rh * 0.62, rw * 0.27, -rh * 0.36)
    ctx.quadraticCurveTo(rw * 0.12, -rh * 0.4, -rw * 0.02, -rh * 0.34)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.lineWidth = Math.max(1, 1.6 * s)
    ctx.beginPath()
    ctx.moveTo(0, -rh * 0.48)
    ctx.quadraticCurveTo(rw * 0.1, -rh * 0.52, rw * 0.2, -rh * 0.42)
    ctx.stroke()
    ctx.fillStyle = item.boss ? '#ff3b43' : '#c22f33'
    ctx.beginPath()
    ctx.arc(0, -rh * 0.31, Math.max(2, rw * 0.07), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // 战袍（暗红大袍，下摆正梯形）
    ctx.fillStyle = C.color.generalRobeDark
    ctx.beginPath()
    ctx.moveTo(bx, by + rh)
    ctx.lineTo(bx + rw * 0.12, by + rh * 0.3)
    ctx.lineTo(bx + rw * 0.88, by + rh * 0.3)
    ctx.lineTo(bx + rw, by + rh)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = C.color.generalRobe
    ctx.beginPath()
    ctx.moveTo(bx + rw * 0.1, by + rh * 0.96)
    ctx.lineTo(bx + rw * 0.2, by + rh * 0.34)
    ctx.lineTo(bx + rw * 0.8, by + rh * 0.34)
    ctx.lineTo(bx + rw * 0.9, by + rh * 0.96)
    ctx.closePath()
    ctx.fill()
    // 金色腰带
    ctx.fillStyle = C.color.gold
    ctx.fillRect(bx + rw * 0.16, by + rh * 0.62, rw * 0.68, rw * 0.07)
    // 紫色毛领（双肩一圈）
    ctx.fillStyle = C.color.generalFur
    ctx.beginPath()
    ctx.arc(cx, by + rh * 0.3, rw * 0.3, Math.PI * 0.05, Math.PI * 0.95)
    ctx.lineTo(cx + rw * 0.26, by + rh * 0.42)
    ctx.arc(cx, by + rh * 0.3, rw * 0.18, Math.PI * 0.95, Math.PI * 0.05, true)
    ctx.closePath()
    ctx.fill()
    // 脸
    ctx.fillStyle = C.color.generalSkin
    ctx.beginPath()
    ctx.arc(cx, by + rh * 0.26, rw * 0.2, 0, Math.PI * 2)
    ctx.fill()
    // 头盔（红盔 + 黑缨）
    ctx.fillStyle = '#7d1b22'
    ctx.beginPath()
    ctx.arc(cx, by + rh * 0.2, rw * 0.22, Math.PI, 0)
    ctx.fill()
    ctx.fillStyle = '#241b1b'
    ctx.beginPath()
    ctx.arc(cx, by + rh * 0.02, rw * 0.05, 0, Math.PI * 2)
    ctx.fill()
    // 粗黑眉须 + 络腮胡
    ctx.fillStyle = C.color.generalBeard
    ctx.fillRect(cx - rw * 0.16, by + rh * 0.2, rw * 0.1, rw * 0.03)
    ctx.fillRect(cx + rw * 0.06, by + rh * 0.2, rw * 0.1, rw * 0.03)
    ctx.beginPath()
    ctx.arc(cx, by + rh * 0.34, rw * 0.13, 0, Math.PI)
    ctx.fill()

    // 20261221b：刀光弧——落刀瞬间从高举角度扫到当前刀位，落刀后留一道逐渐淡出的残影
    var trailTo = 0
    var trailAlpha = 0
    if (slashK > 0) { trailTo = armAng; trailAlpha = 0.8 }
    else if (sfx > 0) { trailTo = ARM_DOWN; trailAlpha = (sfx / 0.4) * 0.42 }
    if (trailAlpha > 0.02) {
      var a0 = ARM_UP - Math.PI / 2
      var a1 = trailTo - Math.PI / 2
      ctx.save()
      ctx.globalAlpha = trailAlpha
      ctx.lineCap = 'round'
      ctx.strokeStyle = item.boss ? 'rgba(255,120,110,0.55)' : 'rgba(255,190,130,0.5)'
      ctx.lineWidth = rw * 0.24
      ctx.beginPath(); ctx.arc(px, py, rw * 0.92, a0, a1, false); ctx.stroke()
      ctx.strokeStyle = 'rgba(255,248,230,0.92)'
      ctx.lineWidth = rw * 0.11
      ctx.beginPath(); ctx.arc(px, py, rw * 1.02, a0, a1, false); ctx.stroke()
      ctx.restore()
    }

    ctx.restore()   // 结束身体倾斜

    // 头顶黑底红血条 + 数字
    var hp = item._hp
    var maxHp = item._maxHp || 1
    var bw = rw * 1.2
    var bh = Math.max(6, rw * 0.1)
    var bxx = cx - bw / 2
    var byy = by - bh * 2.6
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    roundRect(ctx, bxx - 3, byy - 3, bw + 6, bh + 6, bh)
    ctx.fill()
    ctx.fillStyle = '#3a2024'
    roundRect(ctx, bxx, byy, bw, bh, bh / 2)
    ctx.fill()
    ctx.fillStyle = C.color.generalHp
    roundRect(ctx, bxx, byy, bw * Math.max(0, hp / maxHp), bh, bh / 2)
    ctx.fill()
    strokeText(ctx, String(Math.max(0, Math.round(hp))), cx, byy - bh * 1.7,
      'bold ' + Math.max(10, Math.round(w * 0.05 * s)) + 'px Arial', '#ffffff', w)
    // 20261221b：攻击状态小标签拼在名字后面，静止截图也一眼能看出正在蓄力 / 落刀
    var stateTag = ''
    if (fighting && windK > 0) stateTag = item.boss ? ' · 蓄力·重劈' : ' · 蓄力·横扫'
    else if (sfx > 0) stateTag = item.boss ? ' · 重劈!' : ' · 劈砍!'
    if (item.boss) {
      strokeText(ctx, '最终BOSS · P' + (item._phase || 1) + stateTag, cx, byy - bh * 3.5,
        'bold ' + Math.max(10, Math.round(w * 0.045 * s)) + 'px Arial', C.color.gold, w)
    } else if (item.skill === 'sweep') {
      strokeText(ctx, '横扫武将 · ' + Content.unit(item.unitType).name + stateTag, cx, byy - bh * 3.5,
        'bold ' + Math.max(9, Math.round(w * 0.034 * s)) + 'px Arial', '#ffd0a8', w)
    }
  }

  Renderer.prototype.castle = function (item) {
    var ctx = this.ctx, w = this.w
    var level = this.level
    var pr = item._proj || level.project(item.z - (item._adv || 0))
    var s = pr.s
    var sy = pr.sy
    var cw = w * 0.9 * s
    var cx = w / 2
    var ch = w * 0.42 * s
    var left = cx - cw / 2
    var top = sy - ch
    ctx.fillStyle = C.color.castleDark
    roundRect(ctx, left, top, cw, ch, 8 * s)
    ctx.fill()
    ctx.fillStyle = C.color.castle
    roundRect(ctx, left + 6 * s, top + 8 * s, cw - 12 * s, ch - 8 * s, 6 * s)
    ctx.fill()
    ctx.fillStyle = C.color.castleDark
    var merlonW = cw / 7
    for (var i = 0; i < 7; i += 2) ctx.fillRect(left + i * merlonW, top - 10 * s, merlonW * 0.9, 14 * s)
    ctx.fillRect(left - 8 * s, top + ch * 0.18, 18 * s, ch * 0.82)
    ctx.fillRect(left + cw - 10 * s, top + ch * 0.18, 18 * s, ch * 0.82)
    ctx.fillStyle = 'rgba(255,255,255,0.16)'
    ctx.fillRect(left + cw * 0.82, top + 8 * s, cw * 0.12, ch - 8 * s)
    ctx.fillStyle = '#4a4034'
    roundRect(ctx, cx - cw * 0.11, sy - ch * 0.4, cw * 0.22, ch * 0.4, cw * 0.11)
    ctx.fill()
  }

  Renderer.prototype.fx = function (fx) {
    var ctx = this.ctx
    // 收编光环
    for (var ri = 0; ri < fx.rings.length; ri++) {
      var rg = fx.rings[ri]
      ctx.globalAlpha = Math.max(0, rg.life / rg.maxLife) * 0.8
      ctx.strokeStyle = rg.color
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // 碎骨（白色小块）+ 灰烟
    for (var bi = 0; bi < fx.bones.length; bi++) {
      var bn = fx.bones[bi]
      var alpha = Math.max(0, bn.life / bn.maxLife)
      for (var sm = 0; sm < bn.smokes.length; sm++) {
        var smk = bn.smokes[sm]
        ctx.globalAlpha = alpha * 0.62
        ctx.fillStyle = C.color.smoke
        ctx.beginPath()
        ctx.arc(bn.x + smk.dx, bn.y + smk.dy, smk.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = alpha
      ctx.fillStyle = C.color.bone
      ctx.strokeStyle = 'rgba(90,80,66,0.45)'
      ctx.lineWidth = 1
      for (var j = 0; j < bn.bones.length; j++) {
        var q = bn.bones[j]
        ctx.save()
        ctx.translate(bn.x + q.dx, bn.y + q.dy)
        ctx.rotate(q.rot)
        ctx.beginPath()
        ctx.rect(-q.size / 2, -q.size / 2, q.size, q.size * 0.62)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }
      ctx.globalAlpha = 1
    }

    // 子弹弹道：金色发光弹丸 + 长拖尾，清晰可辨的飞行射线
    for (var bu = 0; bu < fx.bullets.length; bu++) {
      var bl2 = fx.bullets[bu]
      var f = Math.min(1, bl2.t / bl2.dur)
      var bx = bl2.x0 + (bl2.x1 - bl2.x0) * f
      var by = bl2.y0 + (bl2.y1 - bl2.y0) * f
      var tf = Math.max(0, f - 0.55)
      var tx = bl2.x0 + (bl2.x1 - bl2.x0) * tf
      var ty = bl2.y0 + (bl2.y1 - bl2.y0) * tf
      // 外层金色光晕拖尾
      ctx.strokeStyle = 'rgba(255,196,60,0.55)'
      ctx.lineWidth = 6
      ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(bx, by); ctx.stroke()
      // 内层亮金芯
      ctx.strokeStyle = 'rgba(255,236,150,0.95)'
      ctx.lineWidth = 2.6
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(bx, by); ctx.stroke()
      // 弹丸：金色外晕 + 白亮芯
      ctx.fillStyle = 'rgba(255,210,80,0.9)'
      ctx.beginPath(); ctx.arc(bx, by, 5, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#fff6d8'
      ctx.beginPath(); ctx.arc(bx, by, 2.6, 0, Math.PI * 2); ctx.fill()
    }

    // 通用爆点
    for (var k = 0; k < fx.bursts.length; k++) {
      var b = fx.bursts[k]
      ctx.globalAlpha = Math.max(0, b.life / b.maxLife)
      ctx.fillStyle = b.color
      for (var jj = 0; jj < b.parts.length; jj++) {
        var p = b.parts[jj]
        ctx.beginPath()
        ctx.arc(b.x + p.dx, b.y + p.dy, p.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    // 飘字
    for (var i = 0; i < fx.floaters.length; i++) {
      var f = fx.floaters[i]
      ctx.globalAlpha = Math.max(0, f.life / f.maxLife)
      strokeText(ctx, f.text, f.x, f.y,
        'bold ' + Math.round(this.w * (f.big ? 0.085 : 0.06)) + 'px Arial', f.color, this.w)
      ctx.globalAlpha = 1
    }
  }

  Renderer.prototype.hud = function (level, player, coins) {
    var ctx = this.ctx, w = this.w
    var mode = Content.modes.filter(function (m) { return m.id === level.mode })[0] || Content.modes[0]
    ctx.fillStyle = 'rgba(0,0,0,0.52)'; roundRect(ctx, 12, 14, 96, 36, 18); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = 'bold ' + Math.round(w * 0.045) + 'px Arial'
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText('第 ' + (level.levelIndex + 1) + ' 关', 60, 32)
    ctx.fillStyle = 'rgba(0,0,0,0.52)'; roundRect(ctx, w - 122, 14, 110, 36, 18); ctx.fill()
    ctx.fillStyle = C.color.gold; ctx.fillText('金币 ' + (coins || 0), w - 67, 32)
    if (player) {
      // 关键属性拆成两行，避免小屏挤成一条无法辨认的小字
      ctx.fillStyle = 'rgba(0,0,0,0.62)'; roundRect(ctx, 12, 56, Math.min(w - 24, 300), 36, 14); ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold ' + Math.round(w * 0.043) + 'px Arial'; ctx.textAlign = 'left'
      ctx.fillText(Content.unit(player.unitType).name + ' · ' + mode.name, 23, 74)
      ctx.fillStyle = 'rgba(0,0,0,0.62)'; roundRect(ctx, 12, 96, Math.min(w - 24, 290), 34, 14); ctx.fill()
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold ' + Math.round(w * 0.038) + 'px Arial'
      ctx.fillText('攻' + (player.attackLevel || 0) + ' · 体' + (player.vitalityLevel || 0) + ' · 每兵' + (player.hpPerUnit || 1) + '血', 23, 113)
      var objective = ''
      if (level.mode === 'timed') objective = '剩余 ' + Math.ceil(level.timeLeft) + ' 秒'
      else if (level.mode === 'escort') objective = '粮车 ' + Math.ceil(level.escortHp) + '/' + C.escortMaxHp
      else if (level.mode === 'defend') {
        // 20261221c：布防路上显示推进进度，抵达防线后改为“守城波次 X/4”
        if (!level.defendReady) {
          var prepPct = Math.round(Math.max(0, Math.min(1, level.traveled / (level.defendPrepZ || 1))) * 100)
          objective = '布防推进 ' + prepPct + '%'
        } else objective = '守城波次 ' + Math.min(4, level.defeatedEnemyCount() + 1) + '/4'
      }
      if (objective) {
        // 20261220a：限时关剩余不足时目标条变红脉冲，给明确的倒计时压力
        var alert = level.mode === 'timed' && level.timeLeft <= C.tickAlertSeconds
        var pulse = 0.5 + 0.5 * Math.sin((this.clock || 0) / 150)
        ctx.fillStyle = alert ? 'rgba(190,32,32,' + (0.62 + 0.28 * pulse).toFixed(3) + ')' : 'rgba(0,0,0,0.62)'
        roundRect(ctx, 12, 134, 180, 32, 14); ctx.fill()
        ctx.fillStyle = alert ? '#ffe3e3' : '#ffffff'
        ctx.fillText(objective, 23, 150)
      }
    }
  }

  // 20261220a：首关新手引导浮条（gold 描边胶囊，只在 step >= 0 时显示）
  Renderer.prototype.guide = function (step) {
    if (!(step >= 0)) return
    var texts = [
      '按住屏幕左右拖动 · 控制队伍移动',
      '穿过蓝色兵牌 · 收编士兵壮大队伍',
      '贴向一侧吃门牌 · 居中穿过会错过'
    ]
    var text = texts[Math.min(step, texts.length - 1)]
    var ctx = this.ctx, w = this.w
    // 20261221a：引导浮条下移到「小兵增益」按钮下方，短屏上也不和入口按钮叠在一起
    var y = Math.max(this.h * 0.30, 238)
    ctx.font = 'bold ' + Math.round(w * 0.042) + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    var tw = ctx.measureText(text).width
    var bw = Math.min(w - 24, tw + 44), bh = 46
    var bx = (w - bw) / 2
    ctx.fillStyle = 'rgba(20,26,22,0.72)'
    roundRect(ctx, bx, y - bh / 2, bw, bh, bh / 2); ctx.fill()
    ctx.strokeStyle = C.color.gold
    ctx.lineWidth = 2
    roundRect(ctx, bx, y - bh / 2, bw, bh, bh / 2); ctx.stroke()
    ctx.fillStyle = '#fff6c8'
    ctx.fillText(text, w / 2, y)
  }

  Renderer.prototype.panel = function () {
    this.ctx.fillStyle = C.color.panel
    this.ctx.fillRect(0, 0, this.w, this.h)
  }

  Renderer.prototype.button = function (rect, text, color, dark) {
    var ctx = this.ctx
    ctx.fillStyle = dark || C.color.buttonDark
    roundRect(ctx, rect.x, rect.y + 4, rect.w, rect.h, 14)
    ctx.fill()
    ctx.fillStyle = color || C.color.button
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 14)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = 'bold ' + Math.round(this.w * 0.052) + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, rect.x + rect.w / 2, rect.y + rect.h / 2)
  }

  // 右上角暂停按钮：两块白色竖条
  Renderer.prototype.pauseButton = function () {
    var ctx = this.ctx
    var r = this.pauseRect()
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    roundRect(ctx, r.x, r.y, r.w, r.h, 12)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(r.x + r.w * 0.30, r.y + r.h * 0.26, r.w * 0.14, r.h * 0.48)
    ctx.fillRect(r.x + r.w * 0.56, r.y + r.h * 0.26, r.w * 0.14, r.h * 0.48)
  }

  // 暂停面板：继续 / 声音开关 / 回菜单
  Renderer.prototype.pausePanel = function (muted) {
    this.panel()
    this.title('已暂停', this.h * 0.30, 0.10, C.color.gold)
    this.line('按 P 或 Esc 也能继续 · 按 M 切换声音', this.h * 0.40, 0.034, '#e9eee9')
    this.button(this.buttonRect(0.50), '继续游戏')
    this.button(this.buttonRect(0.60), muted ? '声音：关 · 点此开启' : '声音：开 · 点此静音', '#4b5563', '#374151')
    this.button(this.buttonRect(0.70), '回到菜单', '#8a5a2b', '#6b4420')
  }

  // 20261221a：左侧「小兵增益」入口按钮（金色描边胶囊 + 右侧小箭头）
  Renderer.prototype.buffButton = function () {
    var ctx = this.ctx, w = this.w
    var r = this.buffRect()
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    roundRect(ctx, r.x, r.y, r.w, r.h, r.h / 2); ctx.fill()
    ctx.strokeStyle = C.color.gold
    ctx.lineWidth = 1.5
    roundRect(ctx, r.x, r.y, r.w, r.h, r.h / 2); ctx.stroke()
    ctx.fillStyle = C.color.gold
    ctx.font = 'bold ' + Math.round(w * 0.031) + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('小兵增益', r.x + r.w / 2 - 6, r.y + r.h / 2 + 0.5)
    // 右侧小三角，提示“点开看详情”
    var tx = r.x + r.w - 20, ty = r.y + r.h / 2
    ctx.beginPath()
    ctx.moveTo(tx - 4, ty - 5)
    ctx.lineTo(tx + 4, ty)
    ctx.lineTo(tx - 4, ty + 5)
    ctx.closePath()
    ctx.fill()
  }

  // 20261221a：小兵增益面板——覆盖全屏，列出每名小兵当前生效的全部加成（行数据由 Main.buffInfo 现算）
  Renderer.prototype.buffPanel = function (info) {
    var ctx = this.ctx, w = this.w, h = this.h
    this.panel()
    if (!info) return
    var cx = w / 2
    var cw = Math.min(w - 24, 420)
    var cardX = (w - cw) / 2
    var top = Math.max(14, h * 0.05)
    var bottom = h - Math.max(10, h * 0.03)

    ctx.fillStyle = 'rgba(12,18,22,0.94)'
    roundRect(ctx, cardX, top, cw, bottom - top, 18); ctx.fill()
    ctx.strokeStyle = 'rgba(255,211,77,0.6)'
    ctx.lineWidth = 2
    roundRect(ctx, cardX, top, cw, bottom - top, 18); ctx.stroke()

    var titleSize = Math.round(w * 0.060)
    var subSize = Math.round(w * 0.030)
    var labelSize = Math.round(w * 0.036)
    var valueSize = Math.round(w * 0.042)
    var detailSize = Math.round(w * 0.028)
    var textW = cw - 48

    var y = top + 14 + titleSize * 0.6
    strokeText(ctx, '小兵增益', cx, y, 'bold ' + titleSize + 'px Arial', C.color.gold, w)
    y += titleSize * 0.6 + 12

    // 兵种与克制关系
    ctx.font = 'bold ' + subSize + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#e9eee9'
    var sub = info.unit + ' · 克 ' + info.beats + ' ×' + fmtMul(info.advantage) + ' · 被 ' + info.counteredBy + ' 克 ×' + fmtMul(info.disadvantage)
    var subLines = wrapLines(ctx, sub, cw - 24)
    for (var si = 0; si < subLines.length; si++) {
      ctx.fillText(subLines[si], cx, y + subSize * 0.6)
      y += subSize * 1.35
    }
    y += 8

    // 六行最终属性：左侧名称、右侧最终数值、下一行明细列出每条来源
    for (var i = 0; i < info.rows.length; i++) {
      var row = info.rows[i]
      ctx.font = detailSize + 'px Arial'
      var lines = wrapLines(ctx, row.detail, textW)
      var lineH = Math.round(detailSize * 1.32)
      var rowH = labelSize + 12 + lines.length * lineH + 10
      ctx.fillStyle = 'rgba(255,255,255,0.07)'
      roundRect(ctx, cardX + 10, y, cw - 20, rowH, 10); ctx.fill()

      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold ' + labelSize + 'px Arial'
      ctx.fillText(row.label, cardX + 22, y + 6 + labelSize * 0.5)

      ctx.textAlign = 'right'
      ctx.fillStyle = C.color.gold
      ctx.font = 'bold ' + valueSize + 'px Arial'
      ctx.fillText(row.value, cardX + cw - 22, y + 6 + labelSize * 0.5)

      ctx.textAlign = 'left'
      ctx.fillStyle = '#a9b7ae'
      ctx.font = detailSize + 'px Arial'
      for (var li = 0; li < lines.length; li++) {
        ctx.fillText(lines[li], cardX + 22, y + 6 + labelSize + 8 + lineH * li + lineH * 0.5)
      }
      y += rowH + 6
    }

    // 底部说明与关闭按钮
    var closeR = this.buffCloseRect()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = Math.round(w * 0.028) + 'px Arial'
    ctx.fillStyle = '#9fb0a6'
    ctx.fillText('小兵身上的数字 = 每兵生命（血）', cx, closeR.y - 30)
    ctx.fillText('当前兵力 ' + info.count + ' · 金币 ' + info.coins, cx, closeR.y - 56)
    this.button(closeR, '关闭')
  }

  Renderer.prototype.upgradeButton = function (rect, title, detail, color, dark) {
    var ctx = this.ctx
    ctx.fillStyle = dark
    roundRect(ctx, rect.x, rect.y + 4, rect.w, rect.h, 14)
    ctx.fill()
    ctx.fillStyle = color
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 14)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold ' + Math.round(this.w * 0.047) + 'px Arial'
    ctx.fillText(title, rect.x + rect.w / 2, rect.y + rect.h * 0.34)
    ctx.font = Math.round(this.w * 0.033) + 'px Arial'
    ctx.fillText(detail, rect.x + rect.w / 2, rect.y + rect.h * 0.7)
  }

  Renderer.prototype.campCard = function (rect, title, detail, footer, color, dark) {
    var ctx = this.ctx
    ctx.fillStyle = dark; roundRect(ctx, rect.x, rect.y + 4, rect.w, rect.h, 12); ctx.fill()
    ctx.fillStyle = color; roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = 'bold ' + Math.round(this.w * 0.041) + 'px Arial'
    ctx.fillText(title, rect.x + rect.w / 2, rect.y + rect.h * 0.25)
    ctx.font = Math.round(this.w * 0.028) + 'px Arial'
    ctx.fillText(detail, rect.x + rect.w / 2, rect.y + rect.h * 0.54)
    if (footer) {
      ctx.font = 'bold ' + Math.round(this.w * 0.030) + 'px Arial'
      ctx.fillStyle = '#fff2b8'; ctx.fillText(footer, rect.x + rect.w / 2, rect.y + rect.h * 0.81)
    }
  }

  Renderer.prototype.title = function (text, y, size, color) {
    strokeText(this.ctx, text, this.w / 2, y,
      'bold ' + Math.round(this.w * size) + 'px Arial', color || '#fff', this.w)
  }

  Renderer.prototype.line = function (text, y, size, color) {
    var ctx = this.ctx
    ctx.font = Math.round(this.w * size) + 'px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color || '#eee'
    ctx.fillText(text, this.w / 2, y)
  }

  // 主渲染：远→近绘制世界（含栅栏分段），玩家最后覆盖
  // showHud 传 false 时不画左上角信息条：营地/结算等全屏面板自带同样的信息，避免与面板标题叠字
  // shake 为 20261221b 的震屏强度（像素），> 0 时整个世界画面小幅抖动
  Renderer.prototype.world = function (level, player, fx, coins, showHud, shake) {
    this.level = level
    this.playerRef = player
    this.clock = Date.now()
    var ctx = this.ctx
    var sh = shake || 0
    if (sh > 0) {
      ctx.save()
      ctx.translate(Math.sin(this.clock / 21) * sh, Math.cos(this.clock / 16) * sh * 0.7)
    }
    this.background(level.traveled)
    this.defendLine(level)
    var items = level.visibleItems()
    var segs = level.fenceSegments()
    var draws = []
    for (var i = 0; i < items.length; i++) {
      var it = items[i]
      draws.push({ key: it._proj ? it._proj.dz : it.z - level.traveled, item: it })
    }
    for (var j = 0; j < segs.length; j++) draws.push({ key: segs[j].dz - 0.5, seg: segs[j] })
    draws.sort(function (a, b) { return b.key - a.key })
    for (var k = 0; k < draws.length; k++) {
      var dr = draws[k]
      if (dr.seg) { this.fenceSeg(dr.seg); continue }
      var item = dr.item
      if (item.type === 'castle') this.castle(item)
      else if (item.type === 'pickup') this.pickup(item)
      else if (item.type === 'gate') this.gate(item)
      else if (item.type === 'troopGate') this.troopGate(item)
      else if (item.type === 'event') this.event(item)
      else if (item.type === 'wave') this.wave(item)
      else if (item.type === 'general') this.general(item)
    }
    this.escort(level)
    if (player.count > 0) this.player(player)
    this.fx(fx)
    if (showHud !== false) this.hud(level, player, coins)
    if (sh > 0) ctx.restore()
  }

  CR.Renderer = Renderer
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : globalThis))

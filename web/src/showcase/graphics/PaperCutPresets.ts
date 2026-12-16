/**
 * 内置中式非遗剪纸与多层纸雕灯艺术预设（PaperCutPresets）。
 *
 * 用途：
 * 1. 为首次进入工作室提供具有中式韵味的默认窗花展品、动态剪纸示例与多层纸雕灯；
 * 2. 在「做个纸雕灯」工作坊提供一键导入的高质量多层范例（宫殿廊桥 / 亭台仙鹤 / 松月山水 / 花开富贵），
 *    方便在无外部素材或演示现场直接体验所有光源、分层与光影质感功能。
 */

import type {
  AnimatedCutItem,
  ExhibitionArtwork,
  LampPaperLayer,
  PaperCutLamp,
} from '../types'
import { createDefaultLampLighting } from '../types'
import { makeOffscreenCanvas } from './ProceduralTextures'

export type PaperCutMotif =
  | 'diamond-fu'
  | 'diamond-chun'
  | 'diamond-xi'
  | 'rect-fu'
  | 'mandala'
  | 'dragon'
  | 'lotus'
  | 'peony'
  | 'folk'

/** 绘制单张精致传统中国红剪纸，返回 PNG Data URL */
export function renderPaperCutMotifDataUrl(
  type: PaperCutMotif,
  opts: { paperBg?: boolean; color?: string; width?: number; height?: number } = {},
): string {
  const W = opts.width ?? 512
  const H = opts.height ?? 512
  const S = Math.min(W, H)
  const { canvas, ctx } = makeOffscreenCanvas(W, H)
  const red = opts.color ?? '#c62420'
  const paperBg = opts.paperBg ?? false

  ctx.clearRect(0, 0, W, H)
  if (paperBg) {
    ctx.fillStyle = '#f2e8d8'
    ctx.fillRect(8, 8, W - 16, H - 16)
    ctx.strokeStyle = 'rgba(150, 128, 100, 0.25)'
    ctx.lineWidth = 2
    ctx.strokeRect(8, 8, W - 16, H - 16)
  }

  ctx.save()
  ctx.translate((W - S) / 2, (H - S) / 2)
  ctx.scale(S / 512, S / 512)
  ctx.fillStyle = red
  ctx.strokeStyle = red
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  const drawFlower = (cx: number, cy: number, r: number, petals = 8, hole = true) => {
    ctx.save()
    ctx.translate(cx, cy)
    for (let i = 0; i < petals; i++) {
      ctx.rotate((Math.PI * 2) / petals)
      ctx.beginPath()
      ctx.ellipse(0, -r * 0.62, r * 0.28, r * 0.45, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    if (hole) {
      ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
      ctx.fillStyle = paperBg ? '#f2e8d8' : '#000'
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = red
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  const drawChineseCorner = (x: number, y: number, sz: number, rot: number) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    ctx.lineWidth = 10
    ctx.beginPath()
    ctx.moveTo(0, sz)
    ctx.lineTo(0, 0)
    ctx.lineTo(sz, 0)
    ctx.moveTo(18, sz * 0.72)
    ctx.lineTo(18, 18)
    ctx.lineTo(sz * 0.72, 18)
    ctx.stroke()
    ctx.restore()
  }

  if (type === 'diamond-fu' || type === 'diamond-chun' || type === 'diamond-xi') {
    const ch = type === 'diamond-fu' ? '福' : type === 'diamond-chun' ? '春' : '喜'
    ctx.translate(256, 256)
    ctx.rotate(Math.PI / 4)
    const half = 512 * 0.34
    ctx.fillStyle = red
    ctx.fillRect(-half, -half, half * 2, half * 2)

    ctx.strokeStyle = paperBg ? '#f2e8d8' : 'rgba(0,0,0,1)'
    ctx.fillStyle = paperBg ? '#f2e8d8' : 'rgba(0,0,0,1)'
    ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
    ctx.lineWidth = 8
    ctx.strokeRect(-half + 18, -half + 18, (half - 18) * 2, (half - 18) * 2)
    ctx.lineWidth = 4
    ctx.strokeRect(-half + 32, -half + 32, (half - 32) * 2, (half - 32) * 2)

    const pts: [number, number][] = [
      [-half + 48, -half + 48],
      [half - 48, -half + 48],
      [-half + 48, half - 48],
      [half - 48, half - 48],
    ]
    for (const [px, py] of pts) {
      ctx.beginPath()
      ctx.arc(px, py, 12, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let t = -half + 24; t <= half - 24; t += 24) {
      ctx.beginPath()
      ctx.arc(t, -half, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(t, half, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(-half, t, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(half, t, 6, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.rotate(-Math.PI / 4)
    ctx.beginPath()
    ctx.arc(0, 0, half * 0.62, 0, Math.PI * 2)
    ctx.fill()

    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = red
    ctx.font = '900 165px "Kaiti", "STKaiti", "Songti SC", "SimSun", serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(ch, 0, 10)
  } else if (type === 'rect-fu') {
    const m = 34
    ctx.fillStyle = red
    ctx.fillRect(m, m, 512 - m * 2, 512 - m * 2)
    ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
    ctx.strokeStyle = paperBg ? '#f2e8d8' : '#000'
    ctx.fillStyle = paperBg ? '#f2e8d8' : '#000'
    ctx.lineWidth = 10
    ctx.strokeRect(m + 20, m + 20, 512 - (m + 20) * 2, 512 - (m + 20) * 2)
    for (let x = m + 36; x < 512 - m - 36; x += 28) {
      ctx.fillRect(x, m + 6, 12, 10)
      ctx.fillRect(x, 512 - m - 16, 12, 10)
    }
    for (let y = m + 36; y < 512 - m - 36; y += 28) {
      ctx.fillRect(m + 6, y, 10, 12)
      ctx.fillRect(512 - m - 16, y, 10, 12)
    }
    ctx.beginPath()
    ctx.arc(256, 256, 132, 0, Math.PI * 2)
    ctx.fill()
    for (const [cx, cy] of [
      [106, 106],
      [406, 106],
      [106, 406],
      [406, 406],
    ]) {
      ctx.beginPath()
      ctx.arc(cx, cy, 24, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = red
    ctx.strokeStyle = red
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.arc(256, 256, 118, 0, Math.PI * 2)
    ctx.stroke()
    ctx.font = '900 178px "Kaiti", "STKaiti", "SimSun", serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('福', 256, 268)
  } else if (type === 'mandala') {
    const cx = 256
    const cy = 256
    const N = 12
    ctx.fillStyle = red
    ctx.beginPath()
    for (let i = 0; i <= N * 8; i++) {
      const a = (i / (N * 8)) * Math.PI * 2
      const r = 198 + Math.sin(a * N) * 16 + Math.cos(a * N * 2) * 6
      const x = cx + Math.cos(a) * r
      const y = cy + Math.sin(a) * r
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fill()

    ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
    ctx.fillStyle = paperBg ? '#f2e8d8' : '#000'
    ctx.strokeStyle = paperBg ? '#f2e8d8' : '#000'
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(a)
      ctx.beginPath()
      ctx.ellipse(0, -158, 12, 28, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(0, -124)
      ctx.lineTo(14, -96)
      ctx.lineTo(0, -72)
      ctx.lineTo(-14, -96)
      ctx.closePath()
      ctx.fill()
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(16, -132, 12, 0.2, 2.2)
      ctx.stroke()
      ctx.restore()
    }
    ctx.beginPath()
    ctx.arc(cx, cy, 56, 0, Math.PI * 2)
    ctx.fill()

    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = red
    drawFlower(cx, cy, 52, 8, true)
  } else if (type === 'dragon') {
    ctx.translate(256, 256)
    ctx.strokeStyle = red
    ctx.fillStyle = red
    ctx.lineWidth = 38
    ctx.beginPath()
    ctx.moveTo(-95, 165)
    ctx.bezierCurveTo(130, 150, 130, 35, -15, 25)
    ctx.bezierCurveTo(-145, 15, -125, -105, 15, -110)
    ctx.bezierCurveTo(115, -115, 120, -175, 45, -180)
    ctx.stroke()

    ctx.beginPath()
    ctx.ellipse(25, -165, 42, 26, -0.25, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.moveTo(42, -182)
    ctx.quadraticCurveTo(85, -210, 108, -185)
    ctx.moveTo(28, -185)
    ctx.quadraticCurveTo(55, -225, 76, -218)
    ctx.moveTo(-10, -158)
    ctx.quadraticCurveTo(-55, -175, -75, -145)
    ctx.moveTo(-8, -148)
    ctx.quadraticCurveTo(-45, -135, -72, -112)
    ctx.stroke()

    for (let i = 0; i < 18; i++) {
      const t = i / 17
      const y = -135 + t * 285
      const x = Math.sin(t * Math.PI * 2.3) * 86
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (x > 0 ? 34 : -34), y - 14)
      ctx.lineTo(x + (x > 0 ? 18 : -18), y + 10)
      ctx.closePath()
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(-90, -145, 20, 0, Math.PI * 2)
    ctx.fill()
    drawFlower(-125, 90, 34, 6, true)
    drawFlower(118, -32, 30, 6, true)

    ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
    ctx.fillStyle = paperBg ? '#f2e8d8' : '#000'
    for (let i = 0; i < 20; i++) {
      const t = i / 19
      const y = -120 + t * 265
      const x = Math.sin(t * Math.PI * 2.3) * 78
      ctx.beginPath()
      ctx.arc(x, y, 7, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(16, -168, 7, 0, Math.PI * 2)
    ctx.fill()
  } else if (type === 'lotus') {
    const cx = 256
    const cy = 296
    ctx.fillStyle = red
    const layers = [
      { n: 7, spread: 1.35, len: 185, w: 48, yOff: 0 },
      { n: 5, spread: 0.95, len: 165, w: 46, yOff: -12 },
      { n: 3, spread: 0.52, len: 140, w: 40, yOff: -24 },
    ]
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        const t = L.n === 1 ? 0 : (i / (L.n - 1)) * 2 - 1
        const ang = t * L.spread
        ctx.save()
        ctx.translate(cx, cy + L.yOff)
        ctx.rotate(ang)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(-L.w, -L.len * 0.55, 0, -L.len)
        ctx.quadraticCurveTo(L.w, -L.len * 0.55, 0, 0)
        ctx.fill()
        ctx.restore()
      }
    }
    ctx.beginPath()
    ctx.ellipse(cx, cy + 32, 130, 32, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(cx - 8, cy + 45, 16, 85)

    ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
    ctx.strokeStyle = paperBg ? '#f2e8d8' : '#000'
    ctx.lineWidth = 5
    for (let i = -3; i <= 3; i++) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(i * 0.38)
      ctx.beginPath()
      ctx.moveTo(0, -25)
      ctx.lineTo(0, -135)
      ctx.stroke()
      ctx.restore()
    }
  } else if (type === 'peony') {
    drawFlower(256, 200, 118, 12, true)
    drawFlower(155, 320, 74, 9, true)
    drawFlower(356, 310, 80, 10, true)
    ctx.fillStyle = red
    const leaves: [number, number, number][] = [
      [115, 220, -0.8],
      [398, 215, 0.85],
      [255, 395, 0.1],
      [175, 415, -0.5],
      [345, 405, 0.55],
    ]
    for (const [lx, ly, rot] of leaves) {
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(rot)
      ctx.beginPath()
      ctx.moveTo(0, -52)
      ctx.quadraticCurveTo(32, -10, 0, 52)
      ctx.quadraticCurveTo(-32, -10, 0, -52)
      ctx.fill()
      ctx.globalCompositeOperation = paperBg ? 'source-over' : 'destination-out'
      ctx.strokeStyle = paperBg ? '#f2e8d8' : '#000'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(0, -34)
      ctx.lineTo(0, 34)
      ctx.stroke()
      ctx.restore()
    }
  } else {
    const m = 42
    ctx.strokeStyle = red
    ctx.lineWidth = 14
    ctx.strokeRect(m, m, 512 - m * 2, 512 - m * 2)
    drawChineseCorner(m + 14, m + 14, 72, 0)
    drawChineseCorner(512 - m - 14, m + 14, 72, Math.PI / 2)
    drawChineseCorner(512 - m - 14, 512 - m - 14, 72, Math.PI)
    drawChineseCorner(m + 14, 512 - m - 14, 72, -Math.PI / 2)

    ctx.fillStyle = red
    ctx.beginPath()
    ctx.moveTo(110, 210)
    ctx.quadraticCurveTo(256, 115, 402, 210)
    ctx.lineTo(368, 224)
    ctx.lineTo(144, 224)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(156, 224, 20, 170)
    ctx.fillRect(336, 224, 20, 170)
    ctx.fillRect(130, 392, 252, 24)
    drawFlower(256, 305, 76, 10, true)
    drawFlower(186, 148, 34, 6, true)
    drawFlower(326, 148, 34, 6, true)
  }

  ctx.restore()
  return canvas.toDataURL('image/png')
}

export type LampPresetKey = 'palace-bridge' | 'pavilion-crane' | 'pine-moon' | 'peony-blossom'

export interface LampPresetMeta {
  key: LampPresetKey
  title: string
  subtitle: string
  width: number
  height: number
}

export const LAMP_PRESETS: LampPresetMeta[] = [
  { key: 'palace-bridge', title: '廊桥古阁', subtitle: '4:3 横幅 · 远山古楼廊桥三层', width: 640, height: 480 },
  { key: 'pavilion-crane', title: '亭台仙鹤', subtitle: '3:4 竖幅 · 重檐亭台飞鹤三层', width: 480, height: 640 },
  { key: 'pine-moon', title: '松月山水', subtitle: '4:3 横幅 · 苍松明月远峰三层', width: 640, height: 480 },
  { key: 'peony-blossom', title: '花开富贵', subtitle: '1:1 方幅 · 团花牡丹窗棂三层', width: 520, height: 520 },
]

/** 辅助绘制白色（纸张实体）于黑底（镂空透光）上的单层掩码 */
function drawMaskLayer(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): string {
  const { canvas, ctx } = makeOffscreenCanvas(w, h)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  // 外围卡纸边框，确保装框稳固
  const b = Math.round(Math.min(w, h) * 0.032)
  ctx.fillRect(0, 0, w, b)
  ctx.fillRect(0, h - b, w, b)
  ctx.fillRect(0, 0, b, h)
  ctx.fillRect(w - b, 0, b, h)

  draw(ctx, w, h)
  return canvas.toDataURL('image/png')
}

/** 绘制中式飞檐亭台剪影（辅助） */
function drawPavilion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  scale: number,
): void {
  ctx.save()
  ctx.translate(cx, baseY)
  ctx.scale(scale, scale)

  // 二层飞檐
  ctx.beginPath()
  ctx.moveTo(-78, -148)
  ctx.quadraticCurveTo(0, -198, 78, -148)
  ctx.lineTo(54, -138)
  ctx.lineTo(-54, -138)
  ctx.closePath()
  ctx.fill()
  // 宝顶
  ctx.beginPath()
  ctx.moveTo(-5, -184)
  ctx.lineTo(0, -210)
  ctx.lineTo(5, -184)
  ctx.closePath()
  ctx.fill()

  // 一层飞檐
  ctx.beginPath()
  ctx.moveTo(-108, -98)
  ctx.quadraticCurveTo(0, -148, 108, -98)
  ctx.lineTo(84, -84)
  ctx.lineTo(-84, -84)
  ctx.closePath()
  ctx.fill()

  // 廊柱与镂空窗格
  ctx.fillRect(-62, -138, 11, 44)
  ctx.fillRect(51, -138, 11, 44)
  ctx.fillRect(-16, -138, 32, 44)

  ctx.fillRect(-74, -84, 14, 84)
  ctx.fillRect(60, -84, 14, 84)
  ctx.fillRect(-26, -84, 10, 84)
  ctx.fillRect(16, -84, 10, 84)
  // 基座台基
  ctx.fillRect(-92, -6, 184, 24)
  ctx.restore()
}

/** 生成 3 层真实错落景深的中国风纸雕灯掩码 */
export function buildPresetLampLayers(key: LampPresetKey): {
  width: number
  height: number
  layers: LampPaperLayer[]
  sourceDataUrl: string
} {
  const meta = LAMP_PRESETS.find((p) => p.key === key) ?? LAMP_PRESETS[0]
  const { width: w, height: h } = meta

  let m0 = ''
  let m1 = ''
  let m2 = ''

  if (key === 'palace-bridge') {
    // 第1层：远山云雾 + 远塔
    m0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.62)
      ctx.quadraticCurveTo(w * 0.16, h * 0.36, w * 0.34, h * 0.54)
      ctx.quadraticCurveTo(w * 0.56, h * 0.28, w * 0.78, h * 0.48)
      ctx.quadraticCurveTo(w * 0.9, h * 0.38, w, h * 0.5)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      // 远山古塔剪影
      ctx.fillRect(w * 0.73, h * 0.27, w * 0.022, h * 0.17)
      for (let t = 0; t < 4; t++) {
        const ty = h * (0.29 + t * 0.036)
        const tw = w * (0.028 + t * 0.009)
        ctx.beginPath()
        ctx.moveTo(w * 0.741 - tw, ty)
        ctx.lineTo(w * 0.741, ty - h * 0.022)
        ctx.lineTo(w * 0.741 + tw, ty)
        ctx.closePath()
        ctx.fill()
      }
    })

    // 第2层：中景廊桥与重檐阁楼
    m1 = drawMaskLayer(w, h, (ctx) => {
      // 中景山坡
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.72)
      ctx.quadraticCurveTo(w * 0.28, h * 0.6, w * 0.52, h * 0.72)
      ctx.quadraticCurveTo(w * 0.76, h * 0.58, w, h * 0.68)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 拱形廊桥
      ctx.lineWidth = h * 0.04
      ctx.beginPath()
      ctx.arc(w * 0.52, h * 0.86, w * 0.22, Math.PI * 1.12, Math.PI * 1.88)
      ctx.stroke()

      // 右侧重檐古阁
      drawPavilion(ctx, w * 0.76, h * 0.69, h / 560)
    })

    // 第3层：近景城楼大门与苍松
    m2 = drawMaskLayer(w, h, (ctx) => {
      // 左侧近景门楼与城墙
      ctx.fillRect(0, h * 0.74, w * 0.42, h * 0.26)
      // 拱门洞镂空
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(w * 0.21, h * 0.9, w * 0.055, Math.PI, 0)
      ctx.lineTo(w * 0.265, h)
      ctx.lineTo(w * 0.155, h)
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = '#ffffff'
      drawPavilion(ctx, w * 0.21, h * 0.75, h / 500)

      // 右侧近景松石
      ctx.beginPath()
      ctx.moveTo(w, h)
      ctx.lineTo(w * 0.78, h)
      ctx.quadraticCurveTo(w * 0.88, h * 0.76, w, h * 0.72)
      ctx.closePath()
      ctx.fill()
    })
  } else if (key === 'pavilion-crane') {
    m0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.64)
      ctx.quadraticCurveTo(w * 0.3, h * 0.48, w * 0.56, h * 0.6)
      ctx.quadraticCurveTo(w * 0.82, h * 0.46, w, h * 0.58)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      // 祥云带
      for (const [cx, cy, r] of [
        [w * 0.24, h * 0.35, 22],
        [w * 0.31, h * 0.34, 17],
        [w * 0.74, h * 0.29, 20],
        [w * 0.8, h * 0.3, 15],
      ]) {
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      }
    })

    m1 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.78)
      ctx.quadraticCurveTo(w * 0.5, h * 0.69, w, h * 0.78)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      drawPavilion(ctx, w * 0.5, h * 0.77, w / 370)
      // 展翅仙鹤
      for (const [cx, cy, sc] of [
        [w * 0.3, h * 0.28, 0.85],
        [w * 0.72, h * 0.22, 0.72],
      ]) {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(sc, sc)
        ctx.beginPath()
        ctx.moveTo(-48, 8)
        ctx.quadraticCurveTo(-14, -28, 4, 0)
        ctx.quadraticCurveTo(24, -22, 54, -4)
        ctx.quadraticCurveTo(16, 10, 2, 18)
        ctx.quadraticCurveTo(-18, 12, -48, 8)
        ctx.fill()
        ctx.restore()
      }
    })

    m2 = drawMaskLayer(w, h, (ctx) => {
      // 近景左右石阶与回纹栏杆
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.82)
      ctx.quadraticCurveTo(w * 0.24, h * 0.79, w * 0.36, h)
      ctx.closePath()
      ctx.fill()

      ctx.beginPath()
      ctx.moveTo(w, h)
      ctx.lineTo(w, h * 0.8)
      ctx.quadraticCurveTo(w * 0.76, h * 0.78, w * 0.64, h)
      ctx.closePath()
      ctx.fill()

      // 左上探出松枝
      ctx.lineWidth = 14
      ctx.beginPath()
      ctx.moveTo(0, h * 0.16)
      ctx.quadraticCurveTo(w * 0.18, h * 0.14, w * 0.34, h * 0.2)
      ctx.stroke()
      for (const [px, py, rx] of [
        [w * 0.16, h * 0.13, 38],
        [w * 0.29, h * 0.18, 34],
        [w * 0.09, h * 0.2, 30],
      ]) {
        ctx.beginPath()
        ctx.ellipse(px, py, rx, 14, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    })
  } else if (key === 'pine-moon') {
    m0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.58)
      ctx.quadraticCurveTo(w * 0.24, h * 0.32, w * 0.46, h * 0.56)
      ctx.quadraticCurveTo(w * 0.72, h * 0.26, w, h * 0.54)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
    })

    m1 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.74)
      ctx.quadraticCurveTo(w * 0.3, h * 0.56, w * 0.58, h * 0.72)
      ctx.quadraticCurveTo(w * 0.84, h * 0.6, w, h * 0.72)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      // 湖面孤舟
      ctx.beginPath()
      ctx.moveTo(w * 0.44, h * 0.7)
      ctx.quadraticCurveTo(w * 0.52, h * 0.76, w * 0.61, h * 0.7)
      ctx.lineTo(w * 0.57, h * 0.68)
      ctx.lineTo(w * 0.48, h * 0.68)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(w * 0.51, h * 0.66, 7, 0, Math.PI * 2)
      ctx.fill()
    })

    m2 = drawMaskLayer(w, h, (ctx) => {
      // 苍劲迎客松
      ctx.lineWidth = 22
      ctx.beginPath()
      ctx.moveTo(w * 0.08, h)
      ctx.bezierCurveTo(w * 0.16, h * 0.7, w * 0.1, h * 0.45, w * 0.28, h * 0.36)
      ctx.quadraticCurveTo(w * 0.42, h * 0.3, w * 0.54, h * 0.38)
      ctx.stroke()
      for (const [px, py, rx] of [
        [w * 0.26, h * 0.34, 62],
        [w * 0.42, h * 0.33, 56],
        [w * 0.54, h * 0.38, 44],
        [w * 0.16, h * 0.48, 46],
      ]) {
        ctx.beginPath()
        ctx.ellipse(px, py, rx, 19, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      // 右下石岸
      ctx.beginPath()
      ctx.moveTo(w, h)
      ctx.lineTo(w * 0.72, h)
      ctx.quadraticCurveTo(w * 0.85, h * 0.78, w, h * 0.76)
      ctx.closePath()
      ctx.fill()
    })
  } else {
    // peony-blossom
    m0 = drawMaskLayer(w, h, (ctx) => {
      // 远景圆窗透光环
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.42, 0, Math.PI * 2)
      ctx.fill()
    })
    m1 = drawMaskLayer(w, h, (ctx) => {
      // 盛放牡丹外瓣
      ctx.save()
      ctx.translate(w / 2, h / 2)
      for (let i = 0; i < 10; i++) {
        ctx.rotate((Math.PI * 2) / 10)
        ctx.beginPath()
        ctx.ellipse(0, -h * 0.22, w * 0.08, h * 0.13, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(0, 0, w * 0.11, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    })
    m2 = drawMaskLayer(w, h, (ctx) => {
      // 前景回纹边角与花蕊枝叶
      ctx.save()
      ctx.translate(w / 2, h / 2)
      for (let i = 0; i < 6; i++) {
        ctx.rotate((Math.PI * 2) / 6)
        ctx.beginPath()
        ctx.ellipse(0, -h * 0.09, w * 0.036, h * 0.065, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
      // 四角枝叶围合
      for (const [cx, cy] of [
        [w * 0.12, h * 0.12],
        [w * 0.88, h * 0.12],
        [w * 0.12, h * 0.88],
        [w * 0.88, h * 0.88],
      ]) {
        ctx.beginPath()
        ctx.arc(cx, cy, w * 0.11, 0, Math.PI * 2)
        ctx.fill()
      }
    })
  }

  const layers: LampPaperLayer[] = [
    { id: 'preset_l0', name: '远景层（透光最亮）', depthIndex: 0, maskDataUrl: m0, translucency: 1.05, visible: true },
    { id: 'preset_l1', name: '中景层（主纹样）', depthIndex: 1, maskDataUrl: m1, translucency: 0.78, visible: true },
    { id: 'preset_l2', name: '近景层（深色剪影）', depthIndex: 2, maskDataUrl: m2, translucency: 0.48, visible: true },
  ]

  return { width: w, height: h, layers, sourceDataUrl: m1 }
}

/** 创建工作室初始示范纸雕灯（保证工作台首屏即呈现精美质感） */
export function createInitialShowcaseLamps(): PaperCutLamp[] {
  const palace = buildPresetLampLayers('palace-bridge')
  const lighting = createDefaultLampLighting()
  lighting.areaStyle = 'gradient'
  lighting.areaGradientTop = '#1c1545'
  lighting.areaGradientBottom = '#eb7b30'
  lighting.pointKind = 'sun'
  lighting.pointX = 0.54
  lighting.pointY = 0.38
  lighting.pointRadius = 0.21

  return [
    {
      id: 'lamp_demo_palace',
      name: '廊桥古阁 · 暖灯',
      createdAt: Date.now() - 3600_000,
      width: palace.width,
      height: palace.height,
      aspectRatio: palace.width / palace.height,
      sourceDataUrl: palace.sourceDataUrl,
      layerMode: 'depth',
      frameColor: 'walnut',
      lighting,
      background: 'stars',
      foreground: 'pine',
      layers: palace.layers,
      backendSplit: false,
      splitNote: '内置三层非遗纸雕灯示范作品',
    },
  ]
}

/** 创建展览墙初始窗花作品（含不同比例，直接展示自适应框体能力） */
export function createInitialExhibitions(): ExhibitionArtwork[] {
  const specs: Array<{
    id: string
    name: string
    motif: PaperCutMotif
    w: number
    h: number
    paperBg: boolean
    frameTone: 'walnut' | 'ebony' | 'gold'
  }> = [
    { id: 'ex_1', name: '团花万字', motif: 'mandala', w: 512, h: 512, paperBg: true, frameTone: 'walnut' },
    { id: 'ex_2', name: '吉祥福字', motif: 'diamond-fu', w: 512, h: 512, paperBg: false, frameTone: 'walnut' },
    { id: 'ex_3', name: '祥龙瑞云', motif: 'dragon', w: 420, h: 560, paperBg: true, frameTone: 'ebony' },
    { id: 'ex_4', name: '清雅红莲', motif: 'lotus', w: 560, h: 420, paperBg: false, frameTone: 'walnut' },
    { id: 'ex_5', name: '花开富贵', motif: 'peony', w: 540, h: 460, paperBg: true, frameTone: 'gold' },
    { id: 'ex_6', name: '民俗亭阁', motif: 'folk', w: 440, h: 540, paperBg: true, frameTone: 'walnut' },
  ]

  return specs.map((s, idx) => ({
    id: s.id,
    name: s.name,
    imageDataUrl: renderPaperCutMotifDataUrl(s.motif, { paperBg: s.paperBg, width: s.w, height: s.h }),
    width: s.w,
    height: s.h,
    aspectRatio: s.w / s.h,
    hasPaperBacking: s.paperBg,
    frameTone: s.frameTone,
    createdAt: Date.now() - (specs.length - idx) * 60_000,
  }))
}

/** 创建「剪纸动起来」展板初始动态示例（含不同宽高比，测试自适应排版） */
export function createInitialAnimations(): AnimatedCutItem[] {
  return [
    {
      id: 'anim_1',
      name: '剪纸彩蝶飞舞',
      gifDataUrl: '',
      width: 480,
      height: 360,
      aspectRatio: 480 / 360,
      proceduralPreset: 'butterfly',
      createdAt: Date.now() - 180_000,
    },
    {
      id: 'anim_2',
      name: '红灯笼轻摇',
      gifDataUrl: '',
      width: 360,
      height: 480,
      aspectRatio: 360 / 480,
      proceduralPreset: 'lantern-sway',
      createdAt: Date.now() - 120_000,
    },
    {
      id: 'anim_3',
      name: '莲花吐蕊',
      gifDataUrl: '',
      width: 400,
      height: 400,
      aspectRatio: 1,
      proceduralPreset: 'lotus-bloom',
      createdAt: Date.now() - 60_000,
    },
  ]
}

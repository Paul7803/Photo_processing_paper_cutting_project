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

export type LampPresetKey = 'palace-bridge' | 'forest-deer' | 'pavilion-crane' | 'pine-moon'

export interface LampPresetMeta {
  key: LampPresetKey
  title: string
  subtitle: string
  width: number
  height: number
}

export const LAMP_PRESETS: LampPresetMeta[] = [
  { key: 'palace-bridge', title: '盛世廊桥', subtitle: '4:3 横幅 · 宫殿廊桥城楼 4 层精刻', width: 640, height: 480 },
  { key: 'forest-deer', title: '林间灵鹿', subtitle: '3:4 竖幅 · 瀑布幽谷灵鹿 5 层景深', width: 480, height: 640 },
  { key: 'pavilion-crane', title: '亭台仙鹤', subtitle: '3:4 竖幅 · 重檐亭台飞鹤 4 层', width: 480, height: 640 },
  { key: 'pine-moon', title: '松月山水', subtitle: '4:3 横幅 · 苍松明月孤舟 4 层', width: 640, height: 480 },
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

/** 生成精装级多层次中国风纸雕灯掩码（4~5层递进景深，对标实物纸雕灯精刻效果） */
export function buildPresetLampLayers(key: LampPresetKey): {
  width: number
  height: number
  layers: LampPaperLayer[]
  sourceDataUrl: string
} {
  const meta = LAMP_PRESETS.find((p) => p.key === key) ?? LAMP_PRESETS[0]
  const { width: w, height: h } = meta

  const layers: LampPaperLayer[] = []
  let sourceDataUrl = ''

  if (key === 'palace-bridge') {
    // 对标图2：盛世古阁廊桥城楼 4 层立体纸雕
    // L1: 远山层峦叠嶂 + 远塔山寺
    const l0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.52)
      ctx.quadraticCurveTo(w * 0.16, h * 0.28, w * 0.34, h * 0.44)
      ctx.quadraticCurveTo(w * 0.54, h * 0.18, w * 0.74, h * 0.4)
      ctx.quadraticCurveTo(w * 0.88, h * 0.26, w, h * 0.42)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 山脊细雕镂空云带
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.ellipse(w * 0.52, h * 0.37, w * 0.14, h * 0.025, -0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'

      // 远山古塔
      ctx.fillRect(w * 0.73, h * 0.18, w * 0.018, h * 0.16)
      for (let t = 0; t < 4; t++) {
        const ty = h * (0.2 + t * 0.032)
        const tw = w * (0.022 + t * 0.007)
        ctx.beginPath()
        ctx.moveTo(w * 0.739 - tw, ty)
        ctx.lineTo(w * 0.739, ty - h * 0.02)
        ctx.lineTo(w * 0.739 + tw, ty)
        ctx.closePath()
        ctx.fill()
      }
    })

    // L2: 中远拱形廊桥与河岸重檐阁楼
    const l1 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.66)
      ctx.quadraticCurveTo(w * 0.24, h * 0.54, w * 0.48, h * 0.64)
      ctx.quadraticCurveTo(w * 0.74, h * 0.52, w, h * 0.62)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 拱形廊桥主体与雕刻栏柱
      ctx.lineWidth = h * 0.032
      ctx.beginPath()
      ctx.arc(w * 0.54, h * 0.8, w * 0.22, Math.PI * 1.14, Math.PI * 1.86)
      ctx.stroke()
      ctx.lineWidth = h * 0.012
      ctx.beginPath()
      ctx.arc(w * 0.54, h * 0.765, w * 0.22, Math.PI * 1.16, Math.PI * 1.84)
      ctx.stroke()

      // 河岸水榭亭阁
      drawPavilion(ctx, w * 0.48, h * 0.63, h / 650)
      drawPavilion(ctx, w * 0.79, h * 0.62, h / 580)
    })

    // L3: 中景檐廊、灯火窗格与右侧楼阁
    const l2 = drawMaskLayer(w, h, (ctx) => {
      // 右侧近水古楼（带精致镂空窗列）
      ctx.fillRect(w * 0.72, h * 0.54, w * 0.28, h * 0.46)
      drawPavilion(ctx, w * 0.85, h * 0.56, h / 540)
      ctx.fillStyle = '#000000'
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(w * (0.76 + i * 0.048), h * 0.64, w * 0.026, h * 0.055)
      }
      ctx.fillStyle = '#ffffff'

      // 底部石栏与古桥小径
      ctx.fillRect(w * 0.34, h * 0.78, w * 0.44, h * 0.22)
      // 栏杆上远眺的行人剪影
      for (const px of [w * 0.51, w * 0.64]) {
        ctx.beginPath()
        ctx.arc(px, h * 0.742, 4.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillRect(px - 3, h * 0.748, 6, h * 0.036)
      }
    })

    // L4: 近景宏伟城门主楼（带发光拱门洞、门洞行人、双层重檐发光窗列）
    const l3 = drawMaskLayer(w, h, (ctx) => {
      // 底部厚重城墙与城台
      ctx.fillRect(0, h * 0.78, w * 0.46, h * 0.22)
      ctx.fillRect(w * 0.46, h * 0.84, w * 0.54, h * 0.16)

      // 城墙镂空拱形大门洞 + 洞中行走旅人剪影
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(w * 0.24, h * 0.91, w * 0.046, Math.PI, 0)
      ctx.lineTo(w * 0.286, h)
      ctx.lineTo(w * 0.194, h)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(w * 0.232, h * 0.93, 3.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillRect(w * 0.229, h * 0.935, 5, h * 0.055)

      // 主城楼重檐飞阁
      drawPavilion(ctx, w * 0.24, h * 0.78, h / 430)

      // 城楼墙体雕出精致成排透光长窗（对标图2发光灯楼窗口）
      ctx.fillStyle = '#000000'
      for (let r = 0; r < 2; r++) {
        const wy = h * (0.655 + r * 0.075)
        for (let c = 0; c < 7; c++) {
          ctx.fillRect(w * (0.145 + c * 0.028), wy, w * 0.016, h * 0.032)
        }
      }
      ctx.fillStyle = '#ffffff'
    })

    layers.push(
      { id: 'pal_l0', name: '远景 · 云峰古塔层', depthIndex: 0, maskDataUrl: l0, translucency: 1.08, visible: true },
      { id: 'pal_l1', name: '中远 · 拱桥水榭层', depthIndex: 1, maskDataUrl: l1, translucency: 0.94, visible: true },
      { id: 'pal_l2', name: '中景 · 檐廊阁楼层', depthIndex: 2, maskDataUrl: l2, translucency: 0.8, visible: true },
      { id: 'pal_l3', name: '近景 · 城门主楼层', depthIndex: 3, maskDataUrl: l3, translucency: 0.66, visible: true },
    )
    sourceDataUrl = l3
  } else if (key === 'forest-deer') {
    // 对标图3：5 层同心幽谷瀑布与林间灵鹿（极具立体浮雕纵深感）
    const drawCavePortal = (
      ctx: CanvasRenderingContext2D,
      insetX: number,
      insetTop: number,
      insetBottom: number,
      wobbleSeed: number,
    ) => {
      // 全纸底，再挖出不规则自然洞窟/林谷窗洞（层层递进收窄产生强烈隧道景深！）
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      const left = w * insetX
      const right = w * (1 - insetX)
      const top = h * insetTop
      const bottom = h * (1 - insetBottom)
      const steps = 18
      // 左壁自上而下
      ctx.moveTo(left + Math.sin(wobbleSeed) * 8, top + 16)
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const y = top + t * (bottom - top)
        const x = left + Math.sin(t * 7.5 + wobbleSeed) * w * 0.032 + Math.cos(t * 13 + wobbleSeed) * w * 0.015
        ctx.lineTo(x, y)
      }
      // 底部微起伏草线
      for (let i = 0; i <= 12; i++) {
        const t = i / 12
        const x = left + t * (right - left)
        const y = bottom - Math.sin(t * Math.PI) * h * 0.02 + Math.sin(t * 16 + wobbleSeed) * 5
        ctx.lineTo(x, y)
      }
      // 右壁自下而上
      for (let i = steps; i >= 0; i--) {
        const t = i / steps
        const y = top + t * (bottom - top)
        const x = right - Math.sin(t * 6.8 + wobbleSeed + 1.4) * w * 0.034 - Math.cos(t * 11 + wobbleSeed) * w * 0.014
        ctx.lineTo(x, y)
      }
      // 拱形洞顶
      ctx.quadraticCurveTo(w * 0.5, top - h * 0.035, left + Math.sin(wobbleSeed) * 8, top + 16)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffffff'
    }

    // L1: 最远层（深谷飞瀑光隙）
    const l0 = drawMaskLayer(w, h, (ctx) => {
      drawCavePortal(ctx, 0.28, 0.16, 0.22, 1.1)
      // 细流瀑布垂丝
      ctx.fillRect(w * 0.455, h * 0.16, w * 0.018, h * 0.36)
      ctx.fillRect(w * 0.515, h * 0.18, w * 0.014, h * 0.32)
      ctx.fillStyle = '#000000'
      ctx.fillRect(w * 0.461, h * 0.24, w * 0.006, h * 0.14)
      ctx.fillStyle = '#ffffff'
    })

    // L2: 中远岩壁与垂藤
    const l1 = drawMaskLayer(w, h, (ctx) => {
      drawCavePortal(ctx, 0.22, 0.12, 0.18, 2.5)
      // 垂落细藤蔓与远坡
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(w * 0.34, h * 0.11)
      ctx.quadraticCurveTo(w * 0.38, h * 0.24, w * 0.35, h * 0.34)
      ctx.moveTo(w * 0.68, h * 0.12)
      ctx.quadraticCurveTo(w * 0.64, h * 0.22, w * 0.67, h * 0.3)
      ctx.stroke()
    })

    // L3: 中景林木枝干与山石
    const l2 = drawMaskLayer(w, h, (ctx) => {
      drawCavePortal(ctx, 0.16, 0.09, 0.15, 4.0)
      // 上方探入松枝
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.moveTo(w * 0.14, h * 0.23)
      ctx.quadraticCurveTo(w * 0.34, h * 0.21, w * 0.52, h * 0.25)
      ctx.moveTo(w * 0.86, h * 0.31)
      ctx.quadraticCurveTo(w * 0.66, h * 0.29, w * 0.52, h * 0.33)
      ctx.stroke()
      for (const [px, py, rx] of [
        [w * 0.34, h * 0.21, 32],
        [w * 0.46, h * 0.24, 28],
        [w * 0.66, h * 0.29, 34],
        [w * 0.56, h * 0.32, 26],
      ]) {
        ctx.beginPath()
        ctx.ellipse(px, py, rx, 11, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    })

    // L4: 近景林间蕨类灌木与山坡
    const l3 = drawMaskLayer(w, h, (ctx) => {
      drawCavePortal(ctx, 0.11, 0.06, 0.13, 5.7)
      // 左右精刻蕨叶与花丛
      const drawFern = (fx: number, fy: number, dir: number, len: number) => {
        ctx.save()
        ctx.translate(fx, fy)
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(dir * len * 0.5, -len * 0.55, dir * len, -len * 0.38)
        ctx.stroke()
        for (let k = 1; k <= 7; k++) {
          const t = k / 7
          const lx = dir * len * t
          const ly = -len * (0.48 * Math.sin(t * Math.PI * 0.72))
          ctx.beginPath()
          ctx.ellipse(lx, ly - 5, 11 * (1 - t * 0.4), 3.6, dir * -0.5, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }
      drawFern(w * 0.12, h * 0.85, 1, w * 0.22)
      drawFern(w * 0.88, h * 0.85, -1, w * 0.24)
      drawFern(w * 0.86, h * 0.7, -1, w * 0.2)
    })

    // L5: 前景优雅雄鹿剪影 + 细密林间草尖
    const l4 = drawMaskLayer(w, h, (ctx) => {
      drawCavePortal(ctx, 0.07, 0.045, 0.11, 7.2)

      // 底部细腻尖草丛
      for (let x = w * 0.08; x <= w * 0.92; x += 9) {
        const gh = 14 + Math.sin(x * 0.13) * 8 + (x % 3) * 4
        ctx.beginPath()
        ctx.moveTo(x - 3, h * 0.9)
        ctx.lineTo(x + Math.sin(x) * 4, h * 0.89 - gh)
        ctx.lineTo(x + 3, h * 0.9)
        ctx.closePath()
        ctx.fill()
      }

      // 灵鹿剪影（躯干、修长四肢、抬起前蹄、昂首回望、繁复鹿角）
      ctx.save()
      ctx.translate(w * 0.5, h * 0.72)
      const s = w / 480
      ctx.scale(s, s)
      // 躯干
      ctx.beginPath()
      ctx.ellipse(8, 2, 56, 25, -0.06, 0, Math.PI * 2)
      ctx.fill()
      // 优美修长颈部与鹿首
      ctx.beginPath()
      ctx.moveTo(-36, -8)
      ctx.quadraticCurveTo(-52, -44, -46, -78)
      ctx.lineTo(-32, -82)
      ctx.quadraticCurveTo(-24, -42, -14, -12)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(-52, -82, 20, 11, -0.22, 0, Math.PI * 2)
      ctx.fill()
      // 鹿耳
      ctx.beginPath()
      ctx.ellipse(-34, -93, 9, 4, -0.7, 0, Math.PI * 2)
      ctx.fill()
      // 分叉鹿角
      ctx.lineWidth = 4.2
      ctx.beginPath()
      ctx.moveTo(-42, -90)
      ctx.quadraticCurveTo(-56, -122, -74, -138)
      ctx.moveTo(-54, -110)
      ctx.lineTo(-68, -116)
      ctx.moveTo(-62, -124)
      ctx.lineTo(-56, -142)
      ctx.moveTo(-38, -91)
      ctx.quadraticCurveTo(-30, -124, -16, -142)
      ctx.moveTo(-30, -112)
      ctx.lineTo(-42, -126)
      ctx.moveTo(-24, -126)
      ctx.lineTo(-8, -134)
      ctx.stroke()

      // 四肢（前左蹄优雅轻抬，其余三蹄稳立草地）
      ctx.lineWidth = 9
      ctx.beginPath()
      // 抬起的前腿
      ctx.moveTo(-30, 16)
      ctx.lineTo(-46, 46)
      ctx.lineTo(-32, 74)
      // 支撑的前腿
      ctx.moveTo(-18, 16)
      ctx.lineTo(-20, 96)
      // 后腿两支
      ctx.moveTo(42, 14)
      ctx.lineTo(54, 52)
      ctx.lineTo(44, 96)
      ctx.moveTo(54, 12)
      ctx.lineTo(66, 54)
      ctx.lineTo(64, 96)
      ctx.stroke()
      // 小短尾
      ctx.beginPath()
      ctx.ellipse(65, -4, 9, 5, -0.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    })

    layers.push(
      { id: 'deer_l0', name: '远景 · 幽谷瀑布层', depthIndex: 0, maskDataUrl: l0, translucency: 1.12, visible: true },
      { id: 'deer_l1', name: '中远 · 岩壁垂藤层', depthIndex: 1, maskDataUrl: l1, translucency: 0.98, visible: true },
      { id: 'deer_l2', name: '中景 · 松枝洞谷层', depthIndex: 2, maskDataUrl: l2, translucency: 0.86, visible: true },
      { id: 'deer_l3', name: '近景 · 蕨草灌木层', depthIndex: 3, maskDataUrl: l3, translucency: 0.74, visible: true },
      { id: 'deer_l4', name: '前景 · 林间灵鹿层', depthIndex: 4, maskDataUrl: l4, translucency: 0.64, visible: true },
    )
    sourceDataUrl = l4
  } else if (key === 'pavilion-crane') {
    const l0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.62)
      ctx.quadraticCurveTo(w * 0.3, h * 0.44, w * 0.56, h * 0.58)
      ctx.quadraticCurveTo(w * 0.82, h * 0.42, w, h * 0.56)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      for (const [cx, cy, r] of [
        [w * 0.24, h * 0.35, 22],
        [w * 0.32, h * 0.34, 16],
        [w * 0.74, h * 0.29, 20],
        [w * 0.81, h * 0.3, 14],
      ]) {
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      }
    })
    const l1 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.72)
      ctx.quadraticCurveTo(w * 0.5, h * 0.62, w, h * 0.72)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      for (const [cx, cy, sc] of [
        [w * 0.28, h * 0.27, 0.88],
        [w * 0.73, h * 0.22, 0.74],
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
    const l2 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.8)
      ctx.quadraticCurveTo(w * 0.5, h * 0.72, w, h * 0.8)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      drawPavilion(ctx, w * 0.5, h * 0.78, w / 360)
    })
    const l3 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.84)
      ctx.quadraticCurveTo(w * 0.24, h * 0.8, w * 0.38, h)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(w, h)
      ctx.lineTo(w, h * 0.82)
      ctx.quadraticCurveTo(w * 0.76, h * 0.79, w * 0.62, h)
      ctx.closePath()
      ctx.fill()
    })
    layers.push(
      { id: 'pav_l0', name: '远景 · 云山层', depthIndex: 0, maskDataUrl: l0, translucency: 1.08, visible: true },
      { id: 'pav_l1', name: '中远 · 飞鹤层', depthIndex: 1, maskDataUrl: l1, translucency: 0.94, visible: true },
      { id: 'pav_l2', name: '中景 · 重檐亭台层', depthIndex: 2, maskDataUrl: l2, translucency: 0.78, visible: true },
      { id: 'pav_l3', name: '近景 · 石阶围合层', depthIndex: 3, maskDataUrl: l3, translucency: 0.66, visible: true },
    )
    sourceDataUrl = l2
  } else {
    // pine-moon 4 层
    const l0 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.56)
      ctx.quadraticCurveTo(w * 0.24, h * 0.3, w * 0.48, h * 0.54)
      ctx.quadraticCurveTo(w * 0.74, h * 0.24, w, h * 0.52)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
    })
    const l1 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.68)
      ctx.quadraticCurveTo(w * 0.34, h * 0.54, w * 0.62, h * 0.68)
      ctx.quadraticCurveTo(w * 0.84, h * 0.56, w, h * 0.66)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
    })
    const l2 = drawMaskLayer(w, h, (ctx) => {
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.8)
      ctx.quadraticCurveTo(w * 0.5, h * 0.75, w, h * 0.8)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
      // 湖面孤舟与渔翁
      ctx.beginPath()
      ctx.moveTo(w * 0.44, h * 0.74)
      ctx.quadraticCurveTo(w * 0.53, h * 0.8, w * 0.63, h * 0.74)
      ctx.lineTo(w * 0.59, h * 0.72)
      ctx.lineTo(w * 0.48, h * 0.72)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(w * 0.51, h * 0.695, 7, 0, Math.PI * 2)
      ctx.fill()
    })
    const l3 = drawMaskLayer(w, h, (ctx) => {
      ctx.lineWidth = 20
      ctx.beginPath()
      ctx.moveTo(w * 0.08, h)
      ctx.bezierCurveTo(w * 0.16, h * 0.7, w * 0.1, h * 0.44, w * 0.28, h * 0.35)
      ctx.quadraticCurveTo(w * 0.42, h * 0.29, w * 0.54, h * 0.36)
      ctx.stroke()
      for (const [px, py, rx] of [
        [w * 0.26, h * 0.33, 58],
        [w * 0.42, h * 0.32, 52],
        [w * 0.54, h * 0.36, 42],
        [w * 0.16, h * 0.46, 44],
      ]) {
        ctx.beginPath()
        ctx.ellipse(px, py, rx, 17, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.beginPath()
      ctx.moveTo(w, h)
      ctx.lineTo(w * 0.74, h)
      ctx.quadraticCurveTo(w * 0.86, h * 0.78, w, h * 0.76)
      ctx.closePath()
      ctx.fill()
    })
    layers.push(
      { id: 'pm_l0', name: '远景 · 叠峰层', depthIndex: 0, maskDataUrl: l0, translucency: 1.08, visible: true },
      { id: 'pm_l1', name: '中远 · 烟波山岸层', depthIndex: 1, maskDataUrl: l1, translucency: 0.94, visible: true },
      { id: 'pm_l2', name: '中景 · 孤舟渔火层', depthIndex: 2, maskDataUrl: l2, translucency: 0.78, visible: true },
      { id: 'pm_l3', name: '近景 · 迎客苍松层', depthIndex: 3, maskDataUrl: l3, translucency: 0.66, visible: true },
    )
    sourceDataUrl = l3
  }

  return { width: w, height: h, layers, sourceDataUrl }
}

/** 创建工作室初始示范纸雕灯（对标图2古阁暖金精装风） */
export function createInitialShowcaseLamps(): PaperCutLamp[] {
  const palace = buildPresetLampLayers('palace-bridge')
  const lighting = createDefaultLampLighting()
  lighting.areaStyle = 'gradient'
  lighting.areaGradientTop = '#522612'
  lighting.areaGradientBottom = '#ffcf6e'
  lighting.pointKind = 'sun'
  lighting.pointX = 0.54
  lighting.pointY = 0.42
  lighting.pointRadius = 0.24
  lighting.shadowDepth = 1.1
  lighting.rimLightIntensity = 0.95

  return [
    {
      id: 'lamp_demo_palace',
      name: '盛世廊桥 · 精装灯',
      createdAt: Date.now() - 3600_000,
      width: palace.width,
      height: palace.height,
      aspectRatio: palace.width / palace.height,
      sourceDataUrl: palace.sourceDataUrl,
      layerMode: 'depth',
      frameColor: 'obsidian',
      lighting,
      background: 'none',
      foreground: 'canopy',
      layers: palace.layers,
      backendSplit: false,
      splitNote: '内置四层非遗精刻纸雕灯示范作品',
    },
  ]
}

/** 创建展览墙初始窗花作品（统一采用透明镂空底图，便于实时开关「衬底米白宣纸」） */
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
    imageDataUrl: renderPaperCutMotifDataUrl(s.motif, { paperBg: false, width: s.w, height: s.h }),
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

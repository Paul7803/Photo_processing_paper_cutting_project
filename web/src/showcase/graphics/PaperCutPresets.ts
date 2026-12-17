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
  LanternPanel,
  PaperCutLamp,
} from '../types'
import { createDefaultLampLighting, createDefaultLanternConfig } from '../types'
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

/** 绘制单张精致传统中国红剪纸，返回离屏 Canvas（同步复用） */
export function renderPaperCutMotifCanvas(
  type: PaperCutMotif,
  opts: { paperBg?: boolean; color?: string; width?: number; height?: number } = {},
): HTMLCanvasElement {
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
  return canvas
}

/** 绘制单张精致传统中国红剪纸，返回 PNG Data URL */
export function renderPaperCutMotifDataUrl(
  type: PaperCutMotif,
  opts: { paperBg?: boolean; color?: string; width?: number; height?: number } = {},
): string {
  return renderPaperCutMotifCanvas(type, opts).toDataURL('image/png')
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

/** 四面纸雕灯笼内置单层非遗主题（对标概念图四面方案：楼阁山水 / 戏曲人物 / 松鹤延年 / 荷塘月色） */
export type LanternPanelPresetKey =
  | 'pavilion-landscape'
  | 'opera-figure'
  | 'pine-cranes'
  | 'lotus-moonlight'

export interface LanternPanelPresetMeta {
  key: LanternPanelPresetKey
  title: string
  subtitle: string
}

export const LANTERN_PANEL_PRESETS: LanternPanelPresetMeta[] = [
  { key: 'pavilion-landscape', title: '楼阁山水', subtitle: '古塔拱桥 · 亭台残月' },
  { key: 'opera-figure', title: '戏曲人物', subtitle: '凤冠花旦 · 精雕剪影' },
  { key: 'pine-cranes', title: '松鹤延年', subtitle: '古松虬枝 · 双鹤对鸣' },
  { key: 'lotus-moonlight', title: '荷塘月色', subtitle: '明月清荷 · 芦苇水波' },
]

/** 将任意内置窗花主题转为单层四面灯笼掩码（白=红纸实体，黑=镂空透光，自动配齐四边红纸边框） */
export function renderMotifAsLanternMask(motif: PaperCutMotif, w = 420, h = 630): string {
  const { canvas, ctx } = makeOffscreenCanvas(w, h)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, w, h)

  // 先以纯白绘出窗花本体（同步 Canvas 合成，无异步加载延迟）
  const pad = Math.round(w * 0.08)
  const innerSize = w - pad * 2
  const motifCanvas = renderPaperCutMotifCanvas(motif, {
    paperBg: false,
    color: '#ffffff',
    width: innerSize,
    height: innerSize,
  })
  // 同步绘制外围经典中式剪纸红边与上下回纹连接托筋
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  const b = Math.round(w * 0.048)
  ctx.fillRect(0, 0, w, b)
  ctx.fillRect(0, h - b, w, b)
  ctx.fillRect(0, 0, b, h)
  ctx.fillRect(w - b, 0, b, h)

  // 上下装饰回纹框带，让方形窗花在 2:3 竖幅灯面中浑然一体
  const bandH = Math.round(h * 0.11)
  ctx.lineWidth = Math.max(4, Math.round(w * 0.014))
  ctx.strokeRect(b * 1.4, b * 1.4, w - b * 2.8, h - b * 2.8)
  ctx.beginPath()
  ctx.moveTo(b, b + bandH)
  ctx.lineTo(w - b, b + bandH)
  ctx.moveTo(b, h - b - bandH)
  ctx.lineTo(w - b, h - b - bandH)
  ctx.stroke()

  // 四角连接斜筋防止中间图案悬空
  ctx.lineWidth = Math.max(5, Math.round(w * 0.016))
  ctx.beginPath()
  ctx.moveTo(b, b + bandH)
  ctx.lineTo(w * 0.25, h * 0.32)
  ctx.moveTo(w - b, b + bandH)
  ctx.lineTo(w * 0.75, h * 0.32)
  ctx.moveTo(b, h - b - bandH)
  ctx.lineTo(w * 0.25, h * 0.68)
  ctx.moveTo(w - b, h - b - bandH)
  ctx.lineTo(w * 0.75, h * 0.68)
  ctx.stroke()

  ctx.drawImage(motifCanvas, pad, Math.round((h - innerSize) / 2), innerSize, innerSize)
  return canvas.toDataURL('image/png')
}

/** 绘制四面纸雕灯笼专用竖幅单层剪纸掩码（2:3 统一比例，白色 = 红纸实体，黑色 = 镂空透光） */
export function buildLanternPanelMask(
  key: LanternPanelPresetKey,
  w = 420,
  h = 630,
): string {
  return drawMaskLayer(w, h, (ctx) => {
    const s = w / 420
    const b = Math.round(w * 0.036)

    // 精致内细框
    ctx.lineWidth = 5 * s
    ctx.strokeRect(b * 1.4, b * 1.4, w - b * 2.8, h - b * 2.8)

    if (key === 'pavilion-landscape') {
      // ===== 面一：楼阁山水（古塔 + 拱桥 + 水榭亭阁 + 松树 + 祥云 + 弯月） =====
      // 祥云（左上）
      const drawCloud = (cx: number, cy: number, cw: number) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.lineWidth = 6.5 * s
        ctx.beginPath()
        ctx.moveTo(-cw * 0.55, 0)
        ctx.bezierCurveTo(-cw * 0.5, -cw * 0.22, -cw * 0.16, -cw * 0.24, -cw * 0.04, -cw * 0.08)
        ctx.bezierCurveTo(cw * 0.08, -cw * 0.26, cw * 0.42, -cw * 0.22, cw * 0.52, -cw * 0.02)
        ctx.quadraticCurveTo(cw * 0.62, cw * 0.08, cw * 0.34, cw * 0.1)
        ctx.lineTo(-cw * 0.42, cw * 0.1)
        ctx.closePath()
        ctx.fill()
        // 云中细镂空丝线
        ctx.fillStyle = '#000000'
        ctx.fillRect(-cw * 0.34, -cw * 0.02, cw * 0.58, 3.8 * s)
        ctx.fillStyle = '#ffffff'
        ctx.restore()
      }
      drawCloud(w * 0.22, h * 0.115, 118 * s)
      drawCloud(w * 0.17, h * 0.21, 84 * s)

      // 弯月（右上以连云托起一弯红月轮廓，内部镂空透亮）
      ctx.beginPath()
      ctx.arc(w * 0.78, h * 0.145, 29 * s, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(w * 0.78, h * 0.145, 22 * s, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(w * 0.745, h * 0.132, 19 * s, 0, Math.PI * 2)
      ctx.fill()
      // 细线连至右框防悬浮
      ctx.lineWidth = 4.5 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.84, h * 0.145)
      ctx.lineTo(w - b, h * 0.145)
      ctx.stroke()

      // 五层远景古塔（中偏左）
      const tx = w * 0.39
      const tBase = h * 0.53
      // 塔刹
      ctx.beginPath()
      ctx.moveTo(tx - 4 * s, h * 0.14)
      ctx.lineTo(tx, h * 0.095)
      ctx.lineTo(tx + 4 * s, h * 0.14)
      ctx.closePath()
      ctx.fill()
      for (let tier = 0; tier < 5; tier++) {
        const ty = h * 0.155 + tier * (38 * s)
        const tw = (22 + tier * 9) * s
        const bw = tw * 0.62
        // 翘檐屋顶
        ctx.beginPath()
        ctx.moveTo(tx - tw, ty + 14 * s)
        ctx.quadraticCurveTo(tx - tw * 0.45, ty + 3 * s, tx, ty - 6 * s)
        ctx.quadraticCurveTo(tx + tw * 0.45, ty + 3 * s, tx + tw, ty + 14 * s)
        ctx.lineTo(tx + bw, ty + 19 * s)
        ctx.lineTo(tx - bw, ty + 19 * s)
        ctx.closePath()
        ctx.fill()
        // 塔身与小窗洞
        ctx.fillRect(tx - bw * 0.88, ty + 18 * s, bw * 1.76, 22 * s)
        ctx.fillStyle = '#000000'
        ctx.fillRect(tx - 4.5 * s, ty + 23 * s, 9 * s, 11 * s)
        ctx.fillStyle = '#ffffff'
      }
      ctx.fillRect(tx - 54 * s, tBase - 20 * s, 108 * s, 28 * s)

      // 远山起伏
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.44)
      ctx.quadraticCurveTo(w * 0.16, h * 0.34, w * 0.3, h * 0.48)
      ctx.quadraticCurveTo(w * 0.52, h * 0.38, w * 0.72, h * 0.47)
      ctx.quadraticCurveTo(w * 0.88, h * 0.36, w, h * 0.46)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 挖出大片湖面与天空光带（让亭阁与拱桥通透立体）
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.moveTo(w * 0.14, h * 0.63)
      ctx.quadraticCurveTo(w * 0.5, h * 0.54, w * 0.86, h * 0.63)
      ctx.lineTo(w * 0.86, h * 0.88)
      ctx.quadraticCurveTo(w * 0.5, h * 0.84, w * 0.14, h * 0.88)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffffff'

      // 左侧近景重檐水榭亭台
      drawPavilion(ctx, w * 0.24, h * 0.84, 0.72 * s)
      // 右侧阁楼与松枝
      drawPavilion(ctx, w * 0.79, h * 0.75, 0.56 * s)

      // 右上伸出的苍松松针
      ctx.lineWidth = 7 * s
      ctx.beginPath()
      ctx.moveTo(w - b, h * 0.32)
      ctx.quadraticCurveTo(w * 0.84, h * 0.3, w * 0.72, h * 0.36)
      ctx.stroke()
      for (const [px, py, rx] of [
        [w * 0.84, h * 0.29, 34 * s],
        [w * 0.74, h * 0.34, 28 * s],
        [w * 0.9, h * 0.36, 26 * s],
      ]) {
        ctx.beginPath()
        ctx.ellipse(px, py, rx, 11 * s, -0.1, 0, Math.PI * 2)
        ctx.fill()
      }

      // 中景经典单孔拱桥
      ctx.lineWidth = 14 * s
      ctx.beginPath()
      ctx.arc(w * 0.53, h * 0.86, 82 * s, Math.PI * 1.15, Math.PI * 1.85)
      ctx.stroke()
      ctx.lineWidth = 5 * s
      ctx.beginPath()
      ctx.arc(w * 0.53, h * 0.835, 82 * s, Math.PI * 1.16, Math.PI * 1.84)
      ctx.stroke()

      // 底部湖岸与水波纹细线
      ctx.fillRect(0, h * 0.88, w, h * 0.12)
      ctx.lineWidth = 4.5 * s
      for (let i = 0; i < 4; i++) {
        const wy = h * (0.76 + i * 0.032)
        const ww = (68 + (i % 2) * 28) * s
        ctx.beginPath()
        ctx.moveTo(w * 0.53 - ww * 0.5, wy)
        ctx.quadraticCurveTo(w * 0.53, wy - 5 * s, w * 0.53 + ww * 0.5, wy)
        ctx.stroke()
      }
      // 挖出拱门光洞与波光
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.arc(w * 0.24, h * 0.93, 24 * s, Math.PI, 0)
      ctx.lineTo(w * 0.24 + 24 * s, h - b)
      ctx.lineTo(w * 0.24 - 24 * s, h - b)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffffff'
    } else if (key === 'opera-figure') {
      // ===== 面二：戏曲人物（经典京剧花旦侧影 + 繁复凤冠绒球镂空花饰，呼应概念图面二） =====
      const drawFiligreeFlower = (cx: number, cy: number, r: number, petals = 7) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.fillStyle = '#ffffff'
        for (let i = 0; i < petals; i++) {
          ctx.rotate((Math.PI * 2) / petals)
          ctx.beginPath()
          ctx.ellipse(0, -r * 0.58, r * 0.28, r * 0.44, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = '#000000'
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      // 两侧精雕细枝边饰（连接人物与画框，保证全图连贯不断裂）
      const drawEdgeLeaf = (x: number, y: number, ang: number, len: number) => {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(ang)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(len * 0.45, -len * 0.22, len, 0)
        ctx.quadraticCurveTo(len * 0.45, len * 0.22, 0, 0)
        ctx.fill()
        ctx.restore()
      }
      for (let i = 0; i < 6; i++) {
        drawEdgeLeaf(b, h * (0.16 + i * 0.13), 0.35, 36 * s)
        drawEdgeLeaf(w - b, h * (0.18 + i * 0.13), Math.PI - 0.35, 36 * s)
      }

      // 1. 精致花旦侧脸轮廓（面向右侧，高鼻樱唇丹凤眼）
      ctx.lineWidth = 6.5 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.65, h * 0.36)
      ctx.quadraticCurveTo(w * 0.72, h * 0.42, w * 0.71, h * 0.475) // 额头与眉骨
      ctx.lineTo(w * 0.765, h * 0.535) // 鼻梁与鼻尖
      ctx.quadraticCurveTo(w * 0.74, h * 0.555, w * 0.72, h * 0.562) // 人中
      ctx.quadraticCurveTo(w * 0.742, h * 0.578, w * 0.72, h * 0.596) // 樱唇
      ctx.quadraticCurveTo(w * 0.726, h * 0.625, w * 0.68, h * 0.648) // 下巴
      ctx.quadraticCurveTo(w * 0.61, h * 0.662, w * 0.56, h * 0.642) // 下颌线
      ctx.stroke()

      // 弯眉、丹凤眼与朱唇点缀
      ctx.lineWidth = 4.5 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.62, h * 0.485)
      ctx.quadraticCurveTo(w * 0.675, h * 0.468, w * 0.71, h * 0.485)
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(w * 0.672, h * 0.512, 13 * s, 4.5 * s, -0.12, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(w * 0.712, h * 0.58, 9 * s, 4.2 * s, 0.1, 0, Math.PI * 2)
      ctx.fill()

      // 2. 云鬓发髻与修长颈部、华美戏服云肩立领
      ctx.beginPath()
      ctx.moveTo(w * 0.52, h * 0.63)
      ctx.quadraticCurveTo(w * 0.64, h * 0.65, w * 0.67, h * 0.72)
      ctx.lineTo(w * 0.76, h - b)
      ctx.lineTo(w * 0.28, h - b)
      ctx.lineTo(w * 0.34, h * 0.72)
      ctx.quadraticCurveTo(w * 0.38, h * 0.64, w * 0.45, h * 0.62)
      ctx.closePath()
      ctx.fill()

      // 戏服云肩精雕镂空花纹
      ctx.fillStyle = '#000000'
      for (const [fx, fy, fr] of [
        [w * 0.44, h * 0.78, 16 * s],
        [w * 0.56, h * 0.78, 16 * s],
        [w * 0.5, h * 0.87, 19 * s],
        [w * 0.39, h * 0.89, 12 * s],
        [w * 0.62, h * 0.88, 12 * s],
      ]) {
        ctx.beginPath()
        ctx.arc(fx, fy, fr, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = '#ffffff'
      drawFiligreeFlower(w * 0.44, h * 0.78, 15 * s, 6)
      drawFiligreeFlower(w * 0.56, h * 0.78, 15 * s, 6)
      drawFiligreeFlower(w * 0.5, h * 0.87, 18 * s, 8)

      // 3. 华丽重工凤冠头饰（大弧度扇形盔头 + 绒球 + 镂空牡丹花簇 + 垂珠流苏）
      ctx.beginPath()
      ctx.moveTo(w * 0.68, h * 0.38)
      ctx.bezierCurveTo(w * 0.8, h * 0.24, w * 0.68, h * 0.08, w * 0.48, h * 0.085)
      ctx.bezierCurveTo(w * 0.22, h * 0.095, w * 0.11, h * 0.28, w * 0.16, h * 0.48)
      ctx.bezierCurveTo(w * 0.18, h * 0.62, w * 0.28, h * 0.72, w * 0.42, h * 0.68)
      ctx.quadraticCurveTo(w * 0.56, h * 0.63, w * 0.58, h * 0.47)
      ctx.quadraticCurveTo(w * 0.61, h * 0.41, w * 0.68, h * 0.38)
      ctx.closePath()
      ctx.fill()

      // 挖出凤冠内繁复精致的剪纸镂空透光孔洞，再叠加雕花
      ctx.fillStyle = '#000000'
      const crownHoles: Array<[number, number, number]> = [
        [w * 0.48, h * 0.19, 34 * s],
        [w * 0.32, h * 0.27, 32 * s],
        [w * 0.56, h * 0.3, 28 * s],
        [w * 0.26, h * 0.43, 30 * s],
        [w * 0.44, h * 0.42, 32 * s],
        [w * 0.34, h * 0.57, 26 * s],
        [w * 0.48, h * 0.55, 22 * s],
      ]
      for (const [cx, cy, r] of crownHoles) {
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = '#ffffff'
      for (const [cx, cy, r] of crownHoles) {
        drawFiligreeFlower(cx, cy, r * 0.92, 7)
      }

      // 凤冠外缘成排圆润绒球与凤翎
      for (let i = 0; i < 9; i++) {
        const ang = -Math.PI * 0.88 + (i / 8) * Math.PI * 0.82
        const px = w * 0.46 + Math.cos(ang) * (138 * s)
        const py = h * 0.31 + Math.sin(ang) * (152 * s)
        ctx.beginPath()
        ctx.arc(px, py, 14 * s, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#000000'
        ctx.beginPath()
        ctx.arc(px, py, 5 * s, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
      }

      // 垂坠耳环与流苏穗子
      ctx.lineWidth = 4.5 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.54, h * 0.57)
      ctx.lineTo(w * 0.53, h * 0.67)
      ctx.moveTo(w * 0.24, h * 0.56)
      ctx.lineTo(w * 0.22, h * 0.76)
      ctx.moveTo(w * 0.29, h * 0.61)
      ctx.lineTo(w * 0.27, h * 0.78)
      ctx.stroke()
      // 顶部连接筋防凤冠脱离顶框
      ctx.lineWidth = 7 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.48, b)
      ctx.lineTo(w * 0.48, h * 0.1)
      ctx.stroke()
    } else if (key === 'pine-cranes') {
      // ===== 面三：松鹤延年（苍松虬枝 + 双鹤对立 + 远山祥云，呼应概念图面三） =====
      // 远山与水面留白
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.56)
      ctx.quadraticCurveTo(w * 0.22, h * 0.44, w * 0.44, h * 0.58)
      ctx.quadraticCurveTo(w * 0.74, h * 0.4, w, h * 0.52)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 挖出山间云雾与中景亮区，衬托双鹤优美身姿
      ctx.fillStyle = '#000000'
      ctx.beginPath()
      ctx.ellipse(w * 0.5, h * 0.64, w * 0.37, h * 0.19, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'

      // 左侧虬曲古松树干与探向右上的主枝
      ctx.lineWidth = 22 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.1, h)
      ctx.bezierCurveTo(w * 0.16, h * 0.74, w * 0.08, h * 0.42, w * 0.18, h * 0.22)
      ctx.quadraticCurveTo(w * 0.34, h * 0.1, w * 0.72, h * 0.16)
      ctx.stroke()

      ctx.lineWidth = 11 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.15, h * 0.36)
      ctx.quadraticCurveTo(w * 0.32, h * 0.28, w * 0.52, h * 0.31)
      ctx.moveTo(w * 0.36, h * 0.15)
      ctx.quadraticCurveTo(w * 0.58, h * 0.22, w * 0.82, h * 0.25)
      ctx.stroke()

      // 扇形工笔松针团簇
      const drawPineCrown = (cx: number, cy: number, rx: number, ry: number) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.beginPath()
        ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2)
        ctx.lineTo(rx, ry * 0.25)
        ctx.lineTo(-rx, ry * 0.25)
        ctx.closePath()
        ctx.fill()
        // 针簇间透光细缝
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 3 * s
        for (let i = -3; i <= 3; i++) {
          ctx.beginPath()
          ctx.moveTo(i * rx * 0.14, ry * 0.15)
          ctx.lineTo(i * rx * 0.24, -ry * 0.62)
          ctx.stroke()
        }
        ctx.restore()
      }
      drawPineCrown(w * 0.32, h * 0.14, 62 * s, 28 * s)
      drawPineCrown(w * 0.56, h * 0.13, 70 * s, 30 * s)
      drawPineCrown(w * 0.76, h * 0.21, 58 * s, 26 * s)
      drawPineCrown(w * 0.44, h * 0.28, 56 * s, 24 * s)
      drawPineCrown(w * 0.24, h * 0.26, 48 * s, 22 * s)

      // 绘制优雅仙鹤（dir = 1 面向右，dir = -1 面向左）
      const drawCrane = (cx: number, baseY: number, dir: number, sc: number) => {
        ctx.save()
        ctx.translate(cx, baseY)
        ctx.scale(dir * sc * s, sc * s)

        // 纤细双腿
        ctx.lineWidth = 5.5
        ctx.beginPath()
        ctx.moveTo(-6, -12)
        ctx.lineTo(-10, 68)
        ctx.moveTo(8, -12)
        ctx.lineTo(18, 28)
        ctx.lineTo(4, 66)
        ctx.stroke()

        // 丰满躯干与翘尾羽
        ctx.beginPath()
        ctx.ellipse(0, -28, 42, 22, -0.22, 0, Math.PI * 2)
        ctx.fill()
        // 尾羽花瓣状剪影
        ctx.beginPath()
        ctx.moveTo(-34, -18)
        ctx.quadraticCurveTo(-68, -6, -64, 24)
        ctx.quadraticCurveTo(-40, 14, -22, -8)
        ctx.closePath()
        ctx.fill()

        // 优雅 S 形长颈与鹤首长喙
        ctx.lineWidth = 10
        ctx.beginPath()
        ctx.moveTo(26, -36)
        ctx.bezierCurveTo(44, -62, 22, -94, 42, -112)
        ctx.stroke()
        ctx.beginPath()
        ctx.ellipse(48, -115, 13, 8, -0.1, 0, Math.PI * 2)
        ctx.fill()
        // 长喙
        ctx.beginPath()
        ctx.moveTo(58, -117)
        ctx.lineTo(86, -111)
        ctx.lineTo(58, -110)
        ctx.closePath()
        ctx.fill()

        // 羽翼镂空纹路
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 3.2
        ctx.beginPath()
        ctx.moveTo(-24, -22)
        ctx.quadraticCurveTo(0, -34, 22, -26)
        ctx.moveTo(-28, -13)
        ctx.quadraticCurveTo(-4, -23, 18, -18)
        ctx.stroke()
        ctx.restore()
      }

      drawCrane(w * 0.36, h * 0.77, 1, 0.92)
      drawCrane(w * 0.68, h * 0.76, -1, 0.86)

      // 底部山石苔草
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.lineTo(0, h * 0.83)
      ctx.quadraticCurveTo(w * 0.28, h * 0.8, w * 0.5, h * 0.86)
      ctx.quadraticCurveTo(w * 0.76, h * 0.79, w, h * 0.84)
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()
    } else {
      // ===== 面四：荷塘月色（大圆明月 + 浮云 + 盛放红莲 + 莲叶芦苇 + 水波，呼应概念图面四） =====
      // 上方留大圆满月透光区（环以祥云托月）
      const drawSoftCloud = (cx: number, cy: number, cw: number) => {
        ctx.beginPath()
        ctx.ellipse(cx, cy, cw * 0.5, cw * 0.13, 0, 0, Math.PI * 2)
        ctx.ellipse(cx - cw * 0.24, cy - cw * 0.06, cw * 0.24, cw * 0.11, 0, 0, Math.PI * 2)
        ctx.ellipse(cx + cw * 0.22, cy - cw * 0.05, cw * 0.22, cw * 0.1, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      drawSoftCloud(w * 0.2, h * 0.15, 118 * s)
      drawSoftCloud(w * 0.82, h * 0.24, 110 * s)

      // 满月细圈（连着云带，中间大面积镂空发射最明亮月光！）
      ctx.lineWidth = 7 * s
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.22, 68 * s, 0, Math.PI * 2)
      ctx.stroke()
      ctx.lineWidth = 5 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.22, h * 0.16)
      ctx.lineTo(w * 0.36, h * 0.18)
      ctx.moveTo(w * 0.65, h * 0.24)
      ctx.lineTo(w * 0.8, h * 0.24)
      ctx.stroke()

      // 远山与岸线
      ctx.beginPath()
      ctx.moveTo(0, h * 0.55)
      ctx.quadraticCurveTo(w * 0.28, h * 0.43, w * 0.54, h * 0.52)
      ctx.quadraticCurveTo(w * 0.78, h * 0.42, w, h * 0.51)
      ctx.lineTo(w, h * 0.57)
      ctx.lineTo(0, h * 0.57)
      ctx.closePath()
      ctx.fill()

      // 绘制剪纸莲花（带镂空花脉）
      const drawLotusBloom = (cx: number, cy: number, sc: number) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(sc * s, sc * s)
        const petals = [
          { ang: -0.95, len: 68, wid: 22 },
          { ang: -0.52, len: 78, wid: 24 },
          { ang: 0, len: 86, wid: 26 },
          { ang: 0.52, len: 78, wid: 24 },
          { ang: 0.95, len: 68, wid: 22 },
        ]
        for (const p of petals) {
          ctx.save()
          ctx.rotate(p.ang)
          ctx.fillStyle = '#ffffff'
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.quadraticCurveTo(-p.wid, -p.len * 0.55, 0, -p.len)
          ctx.quadraticCurveTo(p.wid, -p.len * 0.55, 0, 0)
          ctx.fill()
          // 花瓣内细镂空叶脉
          ctx.strokeStyle = '#000000'
          ctx.lineWidth = 3.2
          ctx.beginPath()
          ctx.moveTo(0, -14)
          ctx.lineTo(0, -p.len * 0.72)
          ctx.stroke()
          ctx.restore()
        }
        ctx.restore()
      }

      // 绘制大荷叶（波浪边缘 + 放射叶脉镂空）
      const drawLotusPad = (cx: number, cy: number, rx: number, ry: number, tilt: number) => {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(tilt)
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
        ctx.fill()
        // 放射叶脉镂空
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 3.2 * s
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.2
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(Math.cos(a) * rx * 0.78, Math.sin(a) * ry * 0.78)
          ctx.stroke()
        }
        ctx.restore()
      }

      // 荷茎与纤细芦苇草
      ctx.lineWidth = 8 * s
      ctx.beginPath()
      ctx.moveTo(w * 0.48, h * 0.64)
      ctx.quadraticCurveTo(w * 0.45, h * 0.78, w * 0.48, h)
      ctx.moveTo(w * 0.25, h * 0.7)
      ctx.quadraticCurveTo(w * 0.28, h * 0.82, w * 0.26, h)
      ctx.moveTo(w * 0.76, h * 0.68)
      ctx.quadraticCurveTo(w * 0.73, h * 0.82, w * 0.75, h)
      ctx.moveTo(w * 0.64, h * 0.56)
      ctx.quadraticCurveTo(w * 0.62, h * 0.75, w * 0.6, h)
      ctx.stroke()

      // 左右摇曳细芦苇叶
      ctx.lineWidth = 5 * s
      for (const [rx, ry, tx, ty] of [
        [w * 0.12, h, w * 0.22, h * 0.42],
        [w * 0.16, h, w * 0.08, h * 0.46],
        [w * 0.86, h, w * 0.78, h * 0.38],
        [w * 0.9, h, w * 0.94, h * 0.48],
      ]) {
        ctx.beginPath()
        ctx.moveTo(rx, ry)
        ctx.quadraticCurveTo((rx + tx) * 0.5, (ry + ty) * 0.48, tx, ty)
        ctx.stroke()
      }

      // 荷叶与亭亭玉立的荷花/花苞
      drawLotusPad(w * 0.24, h * 0.73, 66 * s, 26 * s, -0.14)
      drawLotusPad(w * 0.75, h * 0.74, 68 * s, 26 * s, 0.16)
      drawLotusPad(w * 0.5, h * 0.82, 74 * s, 24 * s, 0.02)

      drawLotusBloom(w * 0.48, h * 0.66, 1.05)
      drawLotusBloom(w * 0.24, h * 0.7, 0.72)
      drawLotusBloom(w * 0.76, h * 0.67, 0.78)

      // 含苞待放花蕾
      ctx.beginPath()
      ctx.moveTo(w * 0.64, h * 0.58)
      ctx.quadraticCurveTo(w * 0.6, h * 0.52, w * 0.64, h * 0.47)
      ctx.quadraticCurveTo(w * 0.68, h * 0.52, w * 0.64, h * 0.58)
      ctx.fill()

      // 底部涟漪水波
      ctx.fillRect(0, h * 0.9, w, h * 0.1)
      ctx.lineWidth = 4.5 * s
      for (let i = 0; i < 3; i++) {
        const wy = h * (0.855 + i * 0.024)
        ctx.beginPath()
        ctx.moveTo(w * (0.16 + i * 0.06), wy)
        ctx.quadraticCurveTo(w * 0.5, wy - 6 * s, w * (0.84 - i * 0.06), wy)
        ctx.stroke()
      }
    }
  })
}

/** 构建默认四面经典非遗主题灯笼剪纸板（面一~面四） */
export function buildDefaultLanternPanels(): [LanternPanel, LanternPanel, LanternPanel, LanternPanel] {
  const specs: Array<{ key: LanternPanelPresetKey; label: string; title: string }> = [
    { key: 'pavilion-landscape', label: '面一', title: '楼阁山水' },
    { key: 'opera-figure', label: '面二', title: '戏曲人物' },
    { key: 'pine-cranes', label: '面三', title: '松鹤延年' },
    { key: 'lotus-moonlight', label: '面四', title: '荷塘月色' },
  ]
  return specs.map((sp, idx) => {
    const mask = buildLanternPanelMask(sp.key, 420, 630)
    return {
      id: `lantern_panel_${idx}`,
      label: sp.label,
      title: sp.title,
      maskDataUrl: mask,
      sourceDataUrl: mask,
    }
  }) as [LanternPanel, LanternPanel, LanternPanel, LanternPanel]
}

/** 创建一盏默认的四面中式红纸雕灯笼（默认室内暖光色、统一红纸、单层贴图） */
export function createDemoLanternLamp(overrides?: Partial<PaperCutLamp>): PaperCutLamp {
  const panels = buildDefaultLanternPanels()
  const lantern = createDefaultLanternConfig(panels)
  const lighting = createDefaultLampLighting()
  lighting.areaStyle = 'solid'
  lighting.areaColor = lantern.glowColor
  lighting.areaIntensity = lantern.glowIntensity
  lighting.pointKind = 'none'

  return {
    id: overrides?.id ?? `lantern_${Date.now().toString(36)}`,
    name: overrides?.name ?? '四面非遗 · 宫灯纸雕',
    createdAt: overrides?.createdAt ?? Date.now(),
    kind: 'lantern',
    width: 420,
    height: 630,
    aspectRatio: 420 / 630,
    sourceDataUrl: panels[0].maskDataUrl,
    layerMode: 'single',
    frameColor: 'walnut',
    lighting,
    background: 'none',
    foreground: 'none',
    layers: [
      {
        id: 'lantern_single_0',
        name: '单层红纸剪纸',
        depthIndex: 0,
        maskDataUrl: panels[0].maskDataUrl,
        translucency: 1.0,
        visible: true,
      },
    ],
    lantern,
    backendSplit: false,
    splitNote: '四面纸雕灯笼 · 单层统一中国红剪纸',
    ...overrides,
  }
}

/** 创建工作室初始示范纸雕灯（同时陈列一盏四面宫灯纸雕 + 一盏相框式精装纸雕灯，呼应概念图） */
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

  const demoLantern = createDemoLanternLamp({
    id: 'lamp_demo_lantern',
    name: '四面非遗 · 宫灯纸雕',
    createdAt: Date.now() - 1800_000,
  })

  return [
    demoLantern,
    {
      id: 'lamp_demo_palace',
      name: '盛世廊桥 · 精装灯',
      createdAt: Date.now() - 3600_000,
      kind: 'shadowbox',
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

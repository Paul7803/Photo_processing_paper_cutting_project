import { stageLamp, scenicForeground } from './LampScenery'
/**
 * 纸雕灯物理光影合成器（LampCompositor · 精装升级版）。
 *
 * 物理光学模型升级（对标实物纸雕灯效果）：
 * 1. 【真实背光采样 + Beer-Lambert 透光衰减】：
 *    所有纸层本质上都是同一种素白特种宣纸/艺术卡纸，而非生硬涂色的色块。
 *    每一层在像素 (x, y) 处的可见色彩与明度，均由真实 2D 背板光场（含面光源渐变/色带 + 太阳/月亮）
 *    经过柔和散射后，按该层的 Z 轴物理透光率 T(d) 逐通道衰减计算得出，彻底杜绝层间色彩割裂感；
 * 2. 【激光切面微高光与边缘溢光（Rim Light & Edge Bloom）】：
 *    识别 1~3px 切割轮廓边界，采集局部背光色叠加切面暖光，呈现真实激光雕刻的通透边缘；
 * 3. 【真实高斯柔化层间阴影（Soft Cast Shadow）】：
 *    通过离屏高斯模糊为每一层生成柔和定向阴影，赋予肉眼可见的纸张厚度与前后景纵深；
 * 4. 【疏离清雅的远空细烟花】与【精细中式花叶前景（古松针簇 / 竹节修竹 / 繁枝镂空树冠）】。
 */

import { loadHtmlImage } from '../input/PatternInputAdapter'
import type {
  LampBackgroundEffect,
  LampForegroundEffect,
  LampFrameColor,
  LampLightingConfig,
  LanternConfig,
  PaperCutLamp,
} from '../types'
import { LANTERN_PAPER_RED_HEX } from '../types'
import {
  createSeededRandom,
  getSpecialtyPaperFiberCanvas,
  makeOffscreenCanvas,
} from './ProceduralTextures'

/** 高级感相框色彩定义（曜石黑 / 温润胡桃棕 / 素雅瓷白） */
export const FRAME_FINISH_PALETTE: Record<
  LampFrameColor,
  {
    label: string
    baseHex: string
    accentHex: string
    innerHex: string
    cssBorder: string
    roughness: number
  }
> = {
  obsidian: {
    label: '曜石黑',
    baseHex: '#232226',
    accentHex: '#38373d',
    innerHex: '#151417',
    cssBorder: '#242327',
    roughness: 0.34,
  },
  walnut: {
    label: '胡桃棕',
    baseHex: '#b5845c',
    accentHex: '#caa07b',
    innerHex: '#875e3d',
    cssBorder: '#a87a54',
    roughness: 0.38,
  },
  ivory: {
    label: '素雅白',
    baseHex: '#f2f4f7',
    accentHex: '#fafbfd',
    innerHex: '#d8dde3',
    cssBorder: '#e8ecf0',
    roughness: 0.35,
  },
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean
  const n = parseInt(full, 16)
  if (Number.isNaN(n)) return [255, 200, 130]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return `rgb(${Math.round(lerp(ar, br, t))}, ${Math.round(lerp(ag, bg, t))}, ${Math.round(lerp(ab, bb, t))})`
}

/**
 * 渲染背板光源层画布（面光源纯色/冷暖渐变/三色分层 + 可共存的点光源太阳/月亮 + 柔和灯箱漫反射）。
 */
export function renderBackplateCanvas(
  lighting: LampLightingConfig,
  width: number,
  height: number,
  ambientScale = 1.0,
): HTMLCanvasElement {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  ctx.fillStyle = '#0c0910'
  ctx.fillRect(0, 0, width, height)

  const areaStrength = clamp(lighting.areaIntensity * ambientScale, 0, 2.2)
  const modeFactor = lighting.mode === 'interlayer' ? 0.28 + lighting.scatterStrength * 0.22 : 1.0

  // 1. 面光源
  if (lighting.areaEnabled) {
    ctx.save()
    ctx.globalAlpha = clamp(0.92 * areaStrength * modeFactor, 0.1, 1)
    if (lighting.areaStyle === 'solid') {
      ctx.fillStyle = lighting.areaColor
      ctx.fillRect(0, 0, width, height)
    } else if (lighting.areaStyle === 'gradient') {
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, lighting.areaGradientTop)
      grad.addColorStop(0.54, mixHex(lighting.areaGradientTop, lighting.areaGradientBottom, 0.54))
      grad.addColorStop(1, lighting.areaGradientBottom)
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
    } else {
      // 三段顺滑色带（如顶部紫蓝、中部珊瑚粉、底部暖金）
      const [c0, c1, c2] = lighting.areaBandColors
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, c0)
      grad.addColorStop(0.28, c0)
      grad.addColorStop(0.5, c1)
      grad.addColorStop(0.72, c2)
      grad.addColorStop(1, c2)
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
    }

    // 柔和内腔发光提亮（保留高饱和色彩，不泛灰发白）
    const diffuse = ctx.createRadialGradient(
      width * 0.5,
      height * 0.58,
      Math.min(width, height) * 0.04,
      width * 0.5,
      height * 0.58,
      Math.max(width, height) * 0.72,
    )
    diffuse.addColorStop(0, `rgba(255, 224, 130, ${clamp(0.22 * lighting.scatterStrength, 0, 0.34)})`)
    diffuse.addColorStop(0.62, 'rgba(255, 196, 92, 0.04)')
    diffuse.addColorStop(1, 'rgba(8, 4, 16, 0.14)')
    ctx.fillStyle = diffuse
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }

  // 2. 点光源（太阳 / 月亮，可与面光源共存，紧凑亮核 + 饱和色彩晕散，避免整幅泛白）
  if (lighting.pointKind !== 'none') {
    const px = clamp(lighting.pointX, 0.06, 0.94) * width
    const py = clamp(lighting.pointY, 0.06, 0.94) * height
    const minSide = Math.min(width, height)
    const coreR = minSide * clamp(lighting.pointRadius * 0.36, 0.03, 0.14)
    const scatterR = minSide * clamp(lighting.pointRadius * 1.95 * (0.62 + lighting.scatterStrength * 0.44), 0.16, 0.72)
    const ptInt = clamp(
      lighting.pointIntensity * ambientScale * (lighting.mode === 'interlayer' ? 0.55 : 1),
      0.1,
      1.8,
    )
    const [pr, pg, pb] =
      lighting.pointKind === 'moon' ? [168, 206, 255] : [255, 198, 66]

    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    const halo = ctx.createRadialGradient(px, py, coreR * 0.2, px, py, scatterR)
    halo.addColorStop(0, `rgba(255, 248, 212, ${clamp(0.82 * ptInt, 0, 0.92)})`)
    halo.addColorStop(0.24, `rgba(${pr}, ${pg}, ${pb}, ${clamp(0.62 * ptInt, 0, 0.8)})`)
    halo.addColorStop(0.58, `rgba(${pr}, ${pg}, ${pb}, ${clamp(0.2 * ptInt * lighting.scatterStrength, 0, 0.45)})`)
    halo.addColorStop(1, `rgba(${pr}, ${pg}, ${pb}, 0)`)
    ctx.fillStyle = halo
    ctx.fillRect(0, 0, width, height)

    const disc = ctx.createRadialGradient(px, py, 0, px, py, coreR)
    if (lighting.pointKind === 'moon') {
      disc.addColorStop(0, '#f4f9ff')
      disc.addColorStop(0.7, '#cfe4ff')
      disc.addColorStop(1, 'rgba(168, 206, 255, 0)')
    } else {
      disc.addColorStop(0, '#fffce6')
      disc.addColorStop(0.55, '#ffe184')
      disc.addColorStop(1, 'rgba(255, 190, 56, 0)')
    }
    ctx.fillStyle = disc
    ctx.beginPath()
    ctx.arc(px, py, coreR, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  applyPaperFiberOverlay(ctx, width, height, lighting.paperFiberStrength * 0.2)
  return canvas
}

/**
 * 构建经过柔和散射模糊的 2D 光场像素数组，供所有纸层实时采样当地背光色彩，
 * 让纸雕灯的色彩随背板紫蓝/暖金/月白自然过渡、浑然一体。
 */
export function buildDiffusedLightField(
  backplateCanvas: HTMLCanvasElement,
  scatterStrength: number,
): Uint8ClampedArray {
  const w = backplateCanvas.width
  const h = backplateCanvas.height
  const { canvas, ctx } = makeOffscreenCanvas(w, h)
  const blurPx = Math.max(4, Math.round(Math.min(w, h) * 0.038 * (0.55 + scatterStrength * 0.65)))
  ctx.filter = `blur(${blurPx}px)`
  ctx.drawImage(backplateCanvas, 0, 0, w, h)
  ctx.filter = 'none'
  return ctx.getImageData(0, 0, w, h).data
}

/**
 * 渲染单层夹层发光片（用于 `mode === 'interlayer'` 时置于目标纸层正下方）。
 */
export function renderInterLayerEmitterCanvas(
  lighting: LampLightingConfig,
  width: number,
  height: number,
  ambientScale = 1.0,
): HTMLCanvasElement {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.clearRect(0, 0, width, height)

  const back = renderBackplateCanvas(
    { ...lighting, mode: 'backplate' },
    width,
    height,
    ambientScale * 1.08,
  )
  ctx.save()
  ctx.globalAlpha = 0.88
  ctx.drawImage(back, 0, 0)
  ctx.restore()

  // 柔和边缘渐隐，让夹层光带像真实的隐形柔性导光膜
  const mask = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.2,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.68,
  )
  mask.addColorStop(0, 'rgba(0,0,0,0)')
  mask.addColorStop(1, 'rgba(0,0,0,0.42)')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, width, height)

  return canvas
}

/**
 * 渲染可选背景装饰层：
 * - `stars`     : 细碎克制的针孔星幕；
 * - `fireworks` : 疏离清雅的远空细丝烟花（仅 3 朵远景小烟花，留白充足，细星芒无厚重光斑）。
 */
export function renderBackgroundDecorationCanvas(
  effect: LampBackgroundEffect,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (effect === 'none') return null
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.clearRect(0, 0, width, height)
  const rand = createSeededRandom(effect === 'stars' ? 1207 : 3199)

  if (effect === 'stars' || effect === 'moonLake') {
    const count = effect === 'moonLake' ? 570 : Math.round((width * height) / 2600)
    for (let i = 0; i < count; i++) {
      const x = rand() * width
      const y = rand() * height * (effect === 'moonLake' ? .5 : .68)
      const r = (0.45 + Math.pow(rand(), 2.5) * 1.55) * (effect === 'moonLake' ? Math.min(width, height)/625 : 1)
      const alpha = 0.22 + rand() * 0.68
      ctx.fillStyle = `rgba(255, 250, 236, ${alpha})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()

      if (r > 1.55) {
        ctx.strokeStyle = `rgba(255, 248, 228, ${alpha * 0.48})`
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(x - r * 3.0, y)
        ctx.lineTo(x + r * 3.0, y)
        ctx.moveTo(x, y - r * 3.0)
        ctx.lineTo(x, y + r * 3.0)
        ctx.stroke()
      }
    }
  } else if (effect === 'fireworks') {
    // 疏离远空微光细烟花：仅 3 朵错落分布于高空，半径小、丝线极细、尾端微星点缀
    const minSide = Math.min(width, height)
    const bursts: Array<{ x: number; y: number; r: number; rays: number; tint: string }> = [
      { x: width * 0.19, y: height * 0.2, r: minSide * 0.056, rays: 18, tint: '255, 236, 188' },
      { x: width * 0.81, y: height * 0.24, r: minSide * 0.064, rays: 22, tint: '255, 222, 178' },
      { x: width * 0.56, y: height * 0.14, r: minSide * 0.042, rays: 14, tint: '255, 244, 212' },
    ]

    for (const b of bursts) {
      // 极淡的中心微光点（拒绝大块发糊光斑）
      ctx.fillStyle = `rgba(${b.tint}, 0.65)`
      ctx.beginPath()
      ctx.arc(b.x, b.y, 1.3, 0, Math.PI * 2)
      ctx.fill()

      for (let i = 0; i < b.rays; i++) {
        const ang = (i / b.rays) * Math.PI * 2 + (rand() - 0.5) * 0.12
        const len = b.r * (0.55 + rand() * 0.52)
        const startDist = b.r * 0.18
        const sx = b.x + Math.cos(ang) * startDist
        const sy = b.y + Math.sin(ang) * startDist
        const ex = b.x + Math.cos(ang) * len
        const ey = b.y + Math.sin(ang) * len + len * 0.19 // 优雅自然下垂弧度
        const mx = (sx + ex) * 0.5
        const my = (sy + ey) * 0.5 - len * 0.05

        const lg = ctx.createLinearGradient(sx, sy, ex, ey)
        lg.addColorStop(0, `rgba(${b.tint}, 0.03)`)
        lg.addColorStop(0.65, `rgba(${b.tint}, 0.42)`)
        lg.addColorStop(1, `rgba(255, 252, 238, 0.88)`)

        ctx.strokeStyle = lg
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.quadraticCurveTo(mx, my, ex, ey)
        ctx.stroke()

        // 沿弧线撒落 2 颗极细火星微粒
        for (const t of [0.72, 1.0]) {
          const px = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * mx + t * t * ex
          const py = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * my + t * t * ey
          ctx.fillStyle = `rgba(255, 250, 235, ${t === 1 ? 0.92 : 0.48})`
          ctx.beginPath()
          ctx.arc(px, py, t === 1 ? 0.95 : 0.6, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // 少量飘散的远景微星尘
      for (let s = 0; s < 7; s++) {
        const a = rand() * Math.PI * 2
        const d = b.r * (1.08 + rand() * 0.45)
        ctx.fillStyle = `rgba(${b.tint}, ${0.22 + rand() * 0.35})`
        ctx.beginPath()
        ctx.arc(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d + d * 0.14, 0.65, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  return canvas
}

/**
 * 渲染精细中式植物前景剪纸掩码（不喧宾夺主，精细激光镂空轮廓）：
 * - `pine`   : 古松虬枝 + 根根分明的扇形松针簇 + 边角苔草；
 * - `bamboo` : 带真实竹节的修长墨竹 + 尖细披针形“个/介”字竹叶群；
 * - `canopy` : 灵感源自图2宫殿纸雕的繁枝细叶拱门 + 底部蕨草剪影。
 */
export function renderForegroundMaskCanvas(
  effect: LampForegroundEffect,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (effect === 'none') return null
  if (effect === 'forest' || effect === 'grove' || effect === 'walkers' || effect === 'willows') {
    return scenicForeground(effect, width, height)
  }
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const m = Math.min(width, height)
  const b = Math.round(m * 0.024)
  ctx.fillRect(0, 0, width, b)
  ctx.fillRect(0, height - b, width, b)
  ctx.fillRect(0, 0, b, height)
  ctx.fillRect(width - b, 0, b, height)

  /** 绘制精细扇形松针簇（13根细松针呈工笔扇面散开） */
  const drawPineNeedleFan = (cx: number, cy: number, radius: number, baseAngle: number, spread = 1.65) => {
    const needles = 13
    ctx.save()
    ctx.translate(cx, cy)
    for (let i = 0; i < needles; i++) {
      const t = i / (needles - 1) - 0.5
      const ang = baseAngle + t * spread
      const len = radius * (0.76 + (1 - Math.abs(t) * 1.4) * 0.34)
      ctx.lineWidth = Math.max(1.2, m * 0.0042)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len)
      ctx.stroke()
    }
    // 针簇基部实心承托，防断针
    ctx.beginPath()
    ctx.arc(0, 0, radius * 0.16, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  /** 绘制单片尖细柳叶/竹叶 */
  const drawPointedLeaf = (x: number, y: number, len: number, thick: number, angle: number) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(len * 0.42, -thick, len, 0)
    ctx.quadraticCurveTo(len * 0.42, thick, 0, 0)
    ctx.fill()
    ctx.restore()
  }

  /** 绘制精致底部细蕨草丛 */
  const drawCornerGrass = (flipX: number) => {
    ctx.save()
    ctx.translate(flipX < 0 ? width : 0, height)
    ctx.scale(flipX, 1)
    const blades: [number, number, number, number][] = [
      [width * 0.03, -m * 0.12, width * 0.09, -m * 0.14],
      [width * 0.06, -m * 0.09, width * 0.13, -m * 0.09],
      [width * 0.09, -m * 0.07, width * 0.17, -m * 0.05],
      [width * 0.02, -m * 0.16, width * 0.06, -m * 0.19],
    ]
    for (const [bx, by, tx, ty] of blades) {
      ctx.beginPath()
      ctx.moveTo(bx - 3, 0)
      ctx.quadraticCurveTo(bx, by * 0.6, tx, ty)
      ctx.quadraticCurveTo(bx + 4, by * 0.45, bx + 5, 0)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }

  if (effect === 'pine') {
    const drawPineCorner = (flipX: number, yShift: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)

      // 遒劲曲折主干（由粗渐细）
      ctx.lineWidth = m * 0.02
      ctx.beginPath()
      ctx.moveTo(0, height * (0.28 + yShift))
      ctx.bezierCurveTo(
        width * 0.05,
        height * (0.2 + yShift),
        width * 0.09,
        height * (0.14 + yShift),
        width * 0.19,
        height * (0.12 + yShift),
      )
      ctx.stroke()

      // 分叉细枝
      ctx.lineWidth = m * 0.011
      ctx.beginPath()
      ctx.moveTo(width * 0.15, height * (0.13 + yShift))
      ctx.quadraticCurveTo(width * 0.22, height * (0.1 + yShift), width * 0.29, height * (0.11 + yShift))
      ctx.moveTo(width * 0.08, height * (0.18 + yShift))
      ctx.quadraticCurveTo(width * 0.14, height * (0.2 + yShift), width * 0.2, height * (0.22 + yShift))
      ctx.moveTo(width * 0.03, height * (0.24 + yShift))
      ctx.quadraticCurveTo(width * 0.06, height * (0.09 + yShift), width * 0.11, height * (0.05 + yShift))
      ctx.stroke()

      // 错落分布的精细松针扇簇
      drawPineNeedleFan(width * 0.11, height * (0.06 + yShift), m * 0.052, -Math.PI * 0.45)
      drawPineNeedleFan(width * 0.19, height * (0.11 + yShift), m * 0.056, -Math.PI * 0.48)
      drawPineNeedleFan(width * 0.27, height * (0.11 + yShift), m * 0.048, -Math.PI * 0.4)
      drawPineNeedleFan(width * 0.2, height * (0.22 + yShift), m * 0.044, -Math.PI * 0.35)
      drawPineNeedleFan(width * 0.06, height * (0.12 + yShift), m * 0.048, -Math.PI * 0.55)
      ctx.restore()
    }
    drawPineCorner(1, 0)
    drawPineCorner(-1, 0.02)
    drawCornerGrass(1)
    drawCornerGrass(-1)
  } else if (effect === 'bamboo') {
    const drawBambooSide = (flipX: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)

      // 主竹竿 + 真实竹节凸起
      const culms: Array<{ x0: number; x1: number; w: number }> = [
        { x0: width * 0.035, x1: width * 0.055, w: m * 0.011 },
        { x0: width * 0.075, x1: width * 0.03, w: m * 0.008 },
      ]
      for (const c of culms) {
        ctx.lineWidth = c.w
        ctx.beginPath()
        ctx.moveTo(c.x0, height)
        ctx.quadraticCurveTo((c.x0 + c.x1) * 0.5 + width * 0.012, height * 0.52, c.x1, 0)
        ctx.stroke()

        // 竹节环 + 分枝与「个/介」字竹叶群
        for (let n = 1; n <= 5; n++) {
          const t = n / 6
          const ny = height * (1 - t)
          const nx = lerp(c.x0, c.x1, t) + Math.sin(t * Math.PI) * width * 0.006
          // 竹节小凸起
          ctx.lineWidth = c.w * 1.45
          ctx.beginPath()
          ctx.moveTo(nx - c.w * 0.7, ny)
          ctx.lineTo(nx + c.w * 0.7, ny)
          ctx.stroke()

          if (n === 1 || n === 3 || n === 4 || n === 5) {
            // 细枝伸向画框内沿
            const twigLen = m * (0.055 + (n % 2) * 0.025)
            const tx = nx + twigLen * 0.85
            const ty = ny - twigLen * 0.45
            ctx.lineWidth = Math.max(1.2, m * 0.0038)
            ctx.beginPath()
            ctx.moveTo(nx, ny)
            ctx.lineTo(tx, ty)
            ctx.stroke()

            // 3~5 片尖细竹叶呈「介」字散落
            const angles = [-0.45, -0.1, 0.25, 0.65, 1.05]
            angles.forEach((a, idx) => {
              drawPointedLeaf(
                tx - idx * 1.5,
                ty + idx * 1.2,
                m * (0.055 + (idx % 2) * 0.022),
                m * 0.0075,
                a,
              )
            })
          }
        }
      }
      ctx.restore()
    }
    drawBambooSide(1)
    drawBambooSide(-1)
  } else {
    // canopy：灵感源自图2，精细弯曲古木枝干 + 层叠细密柳叶/花叶簇（留出自然透光孔隙）
    const rand = createSeededRandom(5512)
    const drawCanopySide = (flipX: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)

      // 边缘细树干与伸向顶部的枝干
      ctx.lineWidth = m * 0.022
      ctx.beginPath()
      ctx.moveTo(width * 0.015, height)
      ctx.bezierCurveTo(width * 0.04, height * 0.68, width * 0.025, height * 0.34, width * 0.06, height * 0.14)
      ctx.quadraticCurveTo(width * 0.13, height * 0.05, width * 0.3, height * 0.045)
      ctx.stroke()

      // 次级细丫分叉
      ctx.lineWidth = m * 0.01
      const branches: Array<[number, number, number, number, number, number]> = [
        [width * 0.045, height * 0.24, width * 0.12, height * 0.16, width * 0.22, height * 0.15],
        [width * 0.14, height * 0.08, width * 0.23, height * 0.09, width * 0.35, height * 0.075],
        [width * 0.035, height * 0.42, width * 0.08, height * 0.36, width * 0.13, height * 0.35],
        [width * 0.03, height * 0.78, width * 0.09, height * 0.84, width * 0.16, height * 0.89],
      ]
      for (const [x0, y0, cx, cy, x1, y1] of branches) {
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.quadraticCurveTo(cx, cy, x1, y1)
        ctx.stroke()

        // 沿分枝精致排布成对细尖叶片（错落有孔隙，透光极佳）
        for (let k = 1; k <= 7; k++) {
          const t = k / 7
          const lx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1
          const ly = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1
          const baseAng = Math.atan2(y1 - y0, x1 - x0)
          drawPointedLeaf(lx, ly, m * (0.036 + rand() * 0.018), m * 0.009, baseAng - 0.55 - rand() * 0.3)
          drawPointedLeaf(lx, ly, m * (0.034 + rand() * 0.018), m * 0.009, baseAng + 0.55 + rand() * 0.3)
        }
      }

      // 顶部垂落细枝叶穗
      for (const [px, py] of [
        [width * 0.11, height * 0.05],
        [width * 0.22, height * 0.05],
        [width * 0.32, height * 0.04],
      ]) {
        for (let j = 0; j < 5; j++) {
          drawPointedLeaf(
            px + (j - 2) * m * 0.014,
            py + j * m * 0.006,
            m * 0.038,
            m * 0.0085,
            Math.PI * 0.38 + (j - 2) * 0.22,
          )
        }
      }

      ctx.restore()
    }
    drawCanopySide(1)
    drawCanopySide(-1)
    drawCornerGrass(1)
    drawCornerGrass(-1)
  }

  return canvas
}

/**
 * 为单层剪纸掩码生成真实高斯模糊柔和阴影贴图（用于 3D 预览器中的物理层间投影）。
 */
export async function renderSoftShadowCanvas(
  maskSource: string | HTMLCanvasElement,
  width: number,
  height: number,
  blurRadiusPx: number,
  shadowAlpha: number,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  const src = makeOffscreenCanvas(width, height)
  if (typeof maskSource === 'string') {
    const img = await loadHtmlImage(maskSource)
    src.ctx.drawImage(img, 0, 0, width, height)
  } else {
    src.ctx.drawImage(maskSource, 0, 0, width, height)
  }
  const sPx = src.ctx.getImageData(0, 0, width, height)
  // 保留 8-bit 亚像素抗锯齿覆盖率，避免阴影边缘出现二值锯齿
  const maxAlpha = clamp(shadowAlpha, 0, 0.95)
  for (let i = 0; i < width * height; i++) {
    const cov = sPx.data[i * 4] / 255
    sPx.data[i * 4] = 8
    sPx.data[i * 4 + 1] = 4
    sPx.data[i * 4 + 2] = 10
    sPx.data[i * 4 + 3] = Math.round(cov * maxAlpha * 255)
  }
  src.ctx.putImageData(sPx, 0, 0)

  ctx.clearRect(0, 0, width, height)
  ctx.filter = `blur(${Math.max(2, blurRadiusPx)}px)`
  ctx.drawImage(src.canvas, 0, 0)
  ctx.filter = 'none'
  return canvas
}

/**
 * 基于真实 2D 背光散射场与 Beer-Lambert 透光衰减渲染单个纸雕层。
 * 每一像素直接采样对应位置的真实背光颜色（紫/金/蓝/琥珀），因此无论多少层、
 * 无论什么光源配色，都能呈现实物级浑然一体的前深后浅层次感与特种纸质感。
 */
export async function renderPaperLayerCanvas(
  maskSource: string | HTMLCanvasElement,
  depthIndex: number,
  totalLayers: number,
  lighting: LampLightingConfig,
  width: number,
  height: number,
  layerTranslucency = 1.0,
  ambientScale = 1.0,
  precomputedLightField?: Uint8ClampedArray,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  const mCanvas = makeOffscreenCanvas(width, height)
  mCanvas.ctx.imageSmoothingEnabled = true
  mCanvas.ctx.imageSmoothingQuality = 'high'
  if (typeof maskSource === 'string') {
    const img = await loadHtmlImage(maskSource)
    mCanvas.ctx.drawImage(img, 0, 0, width, height)
  } else {
    mCanvas.ctx.drawImage(maskSource, 0, 0, width, height)
  }
  const maskData = mCanvas.ctx.getImageData(0, 0, width, height).data

  // 若未传入预计算光场，按当前光源即时生成
  const lightField =
    precomputedLightField ??
    buildDiffusedLightField(
      renderBackplateCanvas(lighting, width, height, ambientScale),
      lighting.scatterStrength,
    )

  const fiberCanvas = getSpecialtyPaperFiberCanvas()
  const fSize = fiberCanvas.width
  const fiberData = fiberCanvas.getContext('2d')!.getImageData(0, 0, fSize, fSize).data

  const [tintR, tintG, tintB] = hexToRgb(lighting.paperTint)
  const paperR = lerp(1.0, tintR / 255, 0.52)
  const paperG = lerp(1.0, tintG / 255, 0.52)
  const paperB = lerp(1.0, tintB / 255, 0.52)

  // 计算该层的物理透光率 T（远景高透亮 → 近景极深剪影）
  const normDepth = totalLayers <= 1 ? 0.58 : clamp(depthIndex / (totalLayers - 1), 0, 1)
  const curve = clamp(lighting.translucencyCurve, 0.5, 1.75)

  let transmittance: number
  let opacity: number
  let rimStrength: number

  if (lighting.mode === 'interlayer') {
    const activeIdx = clamp(lighting.activeInterLayerIndex, 0, Math.max(0, totalLayers - 1))
    const dist = Math.abs(depthIndex - activeIdx)
    const isBehind = depthIndex < activeIdx
    const scatterFall = Math.exp(-dist * (1.15 - lighting.scatterStrength * 0.42))

    if (dist === 0) {
      transmittance = 0.88 * clamp(layerTranslucency, 0.7, 1.25)
      opacity = 0.84
      rimStrength = 1.05 * lighting.rimLightIntensity
    } else if (isBehind) {
      transmittance = (0.28 + 0.34 * scatterFall * lighting.scatterStrength) * clamp(layerTranslucency, 0.7, 1.2)
      opacity = 0.9
      rimStrength = 0.42 * scatterFall * lighting.rimLightIntensity
    } else {
      transmittance = 0.08 + 0.24 * scatterFall * lighting.scatterStrength
      opacity = 0.98
      rimStrength = 0.78 * scatterFall * lighting.rimLightIntensity
    }
  } else {
    // 标准背板模式：Beer-Lambert 指数透光衰减（远景 ~0.82，中景 ~0.44，近景 ~0.09）
    const baseT = Math.pow(0.095, Math.pow(normDepth, curve)) * 0.88
    transmittance = clamp(baseT * clamp(layerTranslucency, 0.65, 1.28), 0.05, 0.88)
    opacity = clamp(lerp(0.86, 0.995, Math.pow(normDepth, 0.72)), 0.8, 0.995)
    // 柔克制的自然切面微高光（远中景细腻柔和，最前景仅微弱包边，绝不出现生硬白线描边）
    rimStrength = clamp(lerp(0.46, 0.24, normDepth) * lighting.rimLightIntensity, 0, 0.7)
  }

  const out = ctx.createImageData(width, height)
  const outPx = out.data

  // 关键抗锯齿升级：保留连续 0..1 亚像素覆盖率（来自 SVG 矢量光栅化或抗锯齿画布），彻底告别 1-bit 锯齿！
  const cov = new Float32Array(width * height)
  for (let i = 0; i < width * height; i++) {
    const p4 = i * 4
    // 兼顾黑底白掩码与透明底 SVG 掩码
    const lum = maskData[p4] / 255
    const alpha = maskData[p4 + 3] / 255
    cov[i] = lum * alpha
  }

  const fiberAmt = clamp(lighting.paperFiberStrength, 0, 1) * 0.22
  const expScale = clamp(0.85 + lighting.areaIntensity * 0.22, 0.6, 1.45) * ambientScale

  // 纸张厚度引起的微弱暖色透射倾向（真实宣纸厚处略暖、薄处忠实呈现背光色）
  const tR = Math.pow(transmittance, 0.88)
  const tG = Math.pow(transmittance, 0.99)
  const tB = Math.pow(transmittance, 1.08)
  const lightX = (lighting.pointKind === 'none' ? .35 : lighting.pointX)*width
  const lightY = (lighting.pointKind === 'none' ? .12 : lighting.pointY)*height

  for (let y = 0; y < height; y++) {
    const fy = y % fSize
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const c = cov[i]
      if (c <= 0.008) continue

      // 连续抗锯齿边缘梯度检测：计算 4 邻域最小覆盖率，平滑过渡激光切面高光，绝无阶梯锯齿
      const nMin1 = Math.min(
        x > 0 ? cov[i - 1] : 1,
        x < width - 1 ? cov[i + 1] : 1,
        y > 0 ? cov[i - width] : 1,
        y < height - 1 ? cov[i + width] : 1,
      )
      const nMin2 = Math.min(
        x > 1 ? cov[i - 2] : 1,
        x < width - 2 ? cov[i + 2] : 1,
        y > 1 ? cov[i - width * 2] : 1,
        y < height - 2 ? cov[i + width * 2] : 1,
      )
      const edgeProx = clamp((1 - nMin1) * 0.72 + (1 - nMin2) * 0.28, 0, 1)

      // 采样当前坐标正后方的真实背光散射 RGB
      const p4 = i * 4
      const lr = lightField[p4]
      const lg = lightField[p4 + 1]
      const lb = lightField[p4 + 2]

      // 纸面内部纤维明暗起伏（非塑料质感关键）
      const fIdx = (((fy + depthIndex*73) % fSize) * fSize + ((x + depthIndex*127) % fSize)) * 4
      const fiberMod = 1 + ((fiberData[fIdx] - 128) / 128) * fiberAmt

      // 物理透射主色（保留背光宝石般的高饱和紫/金色彩层次 + 极微弱内腔底光）
      const lum = (lr + lg + lb) / 3
      const satBoost = 1.24
      const sr = clamp(lum + (lr - lum) * satBoost, 0, 255)
      const sg = clamp(lum + (lg - lum) * satBoost, 0, 255)
      const sb = clamp(lum + (lb - lum) * satBoost, 0, 255)

      const cavityR = 11 + sr * 0.045
      const cavityG = 8 + sg * 0.04
      const cavityB = 12 + sb * 0.05

      let r = (sr * paperR * tR * expScale + cavityR) * fiberMod
      let g = (sg * paperG * tG * expScale + cavityG) * fiberMod
      let b = (sb * paperB * tB * expScale + cavityB) * fiberMod

      // 细腻柔和的激光切面微高光（按连续覆盖率梯度平滑融合）
      if (edgeProx > 0.02 && rimStrength > 0.03) {
        // Cut faces turned toward the emitter catch more light than the far edge.
        const nx = (x ? cov[i-1] : c) - (x+1 < width ? cov[i+1] : c)
        const ny = (y ? cov[i-width] : c) - (y+1 < height ? cov[i+width] : c)
        const dx = lightX-x, dy = lightY-y
        const facing = (nx*dx+ny*dy)/Math.sqrt((nx*nx+ny*ny+.04)*(dx*dx+dy*dy+1))
        const edgeW = edgeProx * (.39+.31*facing) * clamp(rimStrength, 0, 0.85)
        const rimR = clamp(sr * 1.12 + 16, 0, 255)
        const rimG = clamp(sg * 1.08 + 12, 0, 255)
        const rimB = clamp(sb * 1.04 + 8, 0, 255)
        r = lerp(r, rimR, clamp(edgeW, 0, 0.48))
        g = lerp(g, rimG, clamp(edgeW, 0, 0.48))
        b = lerp(b, rimB, clamp(edgeW, 0, 0.46))
      }

      outPx[p4] = clamp(Math.round(r), 0, 255)
      outPx[p4 + 1] = clamp(Math.round(g), 0, 255)
      outPx[p4 + 2] = clamp(Math.round(b), 0, 255)
      outPx[p4 + 3] = clamp(Math.round(opacity * c * 255), 0, 255)
    }
  }

  ctx.putImageData(out, 0, 0)
  return canvas
}

/**
 * 合成完整精装纸雕灯前视图（含真实背光散射、高斯层间投影、边缘溢光、内框压暗暗角）。
 */
export async function composeLampFrontCanvas(
  lamp: PaperCutLamp,
  maxSide = 640,
  ambientScale = 1.0,
): Promise<HTMLCanvasElement> {
  const ratio = lamp.aspectRatio || 1
  const width = ratio >= 1 ? maxSide : Math.max(160, Math.round(maxSide * ratio))
  const height = ratio >= 1 ? Math.max(160, Math.round(maxSide / ratio)) : maxSide

  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  lamp = await stageLamp(lamp, width, height)
  const { lighting } = lamp

  // 1. 背板与光源层 + 共享散射光场
  const backplate = renderBackplateCanvas(lighting, width, height, ambientScale)
  const lightField = buildDiffusedLightField(backplate, lighting.scatterStrength)
  ctx.drawImage(backplate, 0, 0)

  // 2. 可选背景层（星空 / 疏离细烟花）
  const bgDeco = renderBackgroundDecorationCanvas(lamp.background, width, height)
  if (bgDeco) {
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = lighting.mode === 'interlayer' ? 0.5 : 0.9
    ctx.drawImage(bgDeco, 0, 0)
    ctx.restore()
  }

  // 3. 逐层叠加剪纸实体与真实层间柔化阴影
  const visibleLayers = lamp.layers.filter((l) => l.visible)
  const total = visibleLayers.length
  const shadowDirX = lighting.pointKind !== 'none' ? (0.5 - lighting.pointX) * 12 : 0
  const shadowDirY = lighting.pointKind !== 'none' ? (0.5 - lighting.pointY) * 12 + 4 : 5

  for (let idx = 0; idx < total; idx++) {
    const layer = visibleLayers[idx]

    if (
      lighting.mode === 'interlayer' &&
      idx === clamp(lighting.activeInterLayerIndex, 0, total - 1)
    ) {
      const emitter = renderInterLayerEmitterCanvas(lighting, width, height, ambientScale)
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(emitter, 0, 0)
      ctx.restore()
    }

    const layerCanvas = await renderPaperLayerCanvas(
      layer.svgDataUrl ?? layer.maskDataUrl,
      idx,
      total,
      lighting,
      width,
      height,
      layer.translucency,
      ambientScale,
      lightField,
    )

    const depthFactor = total <= 1 ? 0.72 : (idx + 1) / total

    // 柔和层间投影（使用真实模糊阴影，呈现明显的前后浮雕立体感）
    if (lighting.shadowDepth > 0.04) {
      const blur = Math.max(
        3,
        Math.min(width, height) * (0.015 + depthFactor * 0.022) * lighting.shadowDepth * lighting.layerSpacing,
      )
      ctx.save()
      ctx.shadowColor = `rgba(6, 3, 10, ${clamp((0.42 + depthFactor * 0.44) * lighting.shadowDepth, 0, 0.92)})`
      ctx.shadowBlur = blur
      ctx.shadowOffsetX = shadowDirX * (0.35 + depthFactor * 0.65) * lighting.layerSpacing * 0.55
      ctx.shadowOffsetY = shadowDirY * (0.35 + depthFactor * 0.65) * lighting.layerSpacing * 0.55
      ctx.drawImage(layerCanvas, 0, 0)
      ctx.restore()
    } else {
      ctx.drawImage(layerCanvas, 0, 0)
    }

    // 边缘微弱暖/冷逆光光晕（克制叠加，避免多层 screen 累积导致中景过曝泛白）
    if (lighting.rimLightIntensity > 0.08) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = 0.055 * clamp(lighting.rimLightIntensity, 0, 1.2)
      ctx.filter = `blur(${Math.max(2, Math.round(Math.min(width, height) * 0.008))}px)`
      ctx.drawImage(layerCanvas, 0, 0)
      ctx.filter = 'none'
      ctx.restore()
    }
  }

  // 4. 可选精细植物前景层
  const fgMask = renderForegroundMaskCanvas(lamp.foreground, width, height)
  if (fgMask) {
    const fgLayer = await renderPaperLayerCanvas(
      fgMask,
      total,
      total + 1,
      lighting,
      width,
      height,
      0.8,
      ambientScale,
      lightField,
    )
    ctx.save()
    ctx.shadowColor = `rgba(4, 2, 8, ${clamp(0.84 * lighting.shadowDepth, 0, 0.95)})`
    ctx.shadowBlur = Math.max(6, Math.min(width, height) * 0.03 * lighting.shadowDepth)
    ctx.shadowOffsetX = shadowDirX * 0.6
    ctx.shadowOffsetY = Math.max(4, shadowDirY * 0.6)
    ctx.drawImage(fgLayer, 0, 0)
    ctx.restore()
  }

  // 5. 极轻微的灯箱内沿压暗（3D 场景已有实体深框，仅保留微弱暗角避免四角发黑）
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.48,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78,
  )
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vig.addColorStop(1, 'rgba(8, 4, 5, 0.1)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, width, height)

  return canvas
}

/**
 * 渲染四面灯笼单个贴纸面（单层统一中国红剪纸贴于透光宣纸灯壁之上）。
 *
 * 物理光学模型：
 * 1. 内层宣纸灯壁：由内部灯泡 `glowColor` 与 `glowIntensity` 照亮，呈现中心亮、四周木框边缘略微柔暗的真实宫灯晕散；
 * 2. 外层单层剪纸：统一采用中国红宣纸（`paperRedHex`），透光区直接呈现内部发光色彩，红纸实体区根据内部光色与亮度
 *    计算红纸背光透射 + 宣纸纤维肌理 + 切口微暖溢光，在任意发光色与亮度下都保持自然醇正的剪纸红质感。
 */
export async function renderLanternPanelCanvas(
  maskSource: string | HTMLCanvasElement,
  lantern: Pick<LanternConfig, 'glowColor' | 'glowIntensity' | 'paperRedHex' | 'paperFiberStrength'>,
  width = 480,
  height = 720,
  ambientScale = 1.0,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  // 1. 采样掩码（保持原图比例居中或贴合铺满，保留亚像素抗锯齿覆盖率）
  const mCanvas = makeOffscreenCanvas(width, height)
  mCanvas.ctx.fillStyle = '#000000'
  mCanvas.ctx.fillRect(0, 0, width, height)
  mCanvas.ctx.imageSmoothingEnabled = true
  mCanvas.ctx.imageSmoothingQuality = 'high'
  if (typeof maskSource === 'string') {
    const img = await loadHtmlImage(maskSource)
    // 智能等比适配：保持剪纸主体完整不畸变，四周补齐细红边使其稳固贴合灯框
    const srcW = Math.max(1, img.naturalWidth || img.width || width)
    const srcH = Math.max(1, img.naturalHeight || img.height || height)
    const srcRatio = srcW / srcH
    const dstRatio = width / height
    if (Math.abs(srcRatio - dstRatio) < 0.14) {
      mCanvas.ctx.drawImage(img, 0, 0, width, height)
    } else {
      // 四边保留均匀红框，内部等比居中铺设剪纸
      const border = Math.round(Math.min(width, height) * 0.042)
      mCanvas.ctx.fillStyle = '#ffffff'
      mCanvas.ctx.fillRect(0, 0, width, border)
      mCanvas.ctx.fillRect(0, height - border, width, border)
      mCanvas.ctx.fillRect(0, 0, border, height)
      mCanvas.ctx.fillRect(width - border, 0, border, height)

      const innerW = width - border * 2
      const innerH = height - border * 2
      let drawW = innerW
      let drawH = innerH
      if (srcRatio > innerW / innerH) {
        drawH = Math.round(innerW / srcRatio)
      } else {
        drawW = Math.round(innerH * srcRatio)
      }
      const dx = Math.round((width - drawW) / 2)
      const dy = Math.round((height - drawH) / 2)
      mCanvas.ctx.drawImage(img, dx, dy, drawW, drawH)
    }
  } else {
    mCanvas.ctx.drawImage(maskSource, 0, 0, width, height)
  }

  const maskData = mCanvas.ctx.getImageData(0, 0, width, height).data
  const fiberCanvas = getSpecialtyPaperFiberCanvas()
  const fSize = fiberCanvas.width
  const fiberData = fiberCanvas.getContext('2d')!.getImageData(0, 0, fSize, fSize).data

  const [gr, gg, gb] = hexToRgb(lantern.glowColor || '#ffbd6b')
  const [redR, redG, redB] = hexToRgb(lantern.paperRedHex || LANTERN_PAPER_RED_HEX)
  const intensity = clamp(lantern.glowIntensity * ambientScale, 0.15, 2.2)
  const fiberAmt = clamp(lantern.paperFiberStrength ?? 0.72, 0, 1) * 0.18

  // 构建亚像素覆盖率矩阵（0 = 镂空透光，1 = 红纸实体）
  const totalPx = width * height
  const cov = new Float32Array(totalPx)
  for (let i = 0; i < totalPx; i++) {
    const p4 = i * 4
    cov[i] = (maskData[p4] / 255) * (maskData[p4 + 3] / 255)
  }

  const out = ctx.createImageData(width, height)
  const outPx = out.data

  // 内部灯芯中心在面板略偏中上位置，产生自然宫灯中心柔亮、四角温润过渡
  const cx = width * 0.5
  const cy = height * 0.46
  const invRx = 1 / (width * 0.66)
  const invRy = 1 / (height * 0.62)

  for (let y = 0; y < height; y++) {
    const fy = y % fSize
    const dy = (y - cy) * invRy
    const dy2 = dy * dy
    // 木框上下边缘内凹微暗角
    const edgeV = Math.min(y / (height * 0.09), (height - 1 - y) / (height * 0.09), 1)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const p4 = i * 4
      const dx = (x - cx) * invRx
      const distSq = dx * dx + dy2
      const edgeH = Math.min(x / (width * 0.09), (width - 1 - x) / (width * 0.09), 1)
      const frameAO = 0.78 + 0.22 * clamp(Math.min(edgeH, edgeV), 0, 1)

      // 内层灯芯径向光衰减（中心微炽白 + 边缘饱和灯色）
      const radial = Math.exp(-distSq * 0.62)
      const coreLift = Math.pow(radial, 2.1) * clamp(intensity * 0.36, 0, 0.55)
      const lightEnergy = (0.52 + 0.56 * radial) * intensity * frameAO

      const fIdx = (fy * fSize + (x % fSize)) * 4
      const fiberNorm = (fiberData[fIdx] - 128) / 128
      const diffuserFiber = 1 + fiberNorm * fiberAmt * 0.62
      const paperFiber = 1 + fiberNorm * fiberAmt * 1.15

      // 镂空透光处：内部宣纸散射光色
      const diffR = clamp((lerp(gr, 255, coreLift) * lightEnergy) * diffuserFiber, 0, 255)
      const diffG = clamp((lerp(gg, 250, coreLift * 0.92) * lightEnergy) * diffuserFiber, 0, 255)
      const diffB = clamp((lerp(gb, 232, coreLift * 0.85) * lightEnergy) * diffuserFiber, 0, 255)

      const c = cov[i]
      if (c <= 0.006) {
        outPx[p4] = Math.round(diffR)
        outPx[p4 + 1] = Math.round(diffG)
        outPx[p4 + 2] = Math.round(diffB)
        outPx[p4 + 3] = 255
        continue
      }

      // 连续抗锯齿切口边缘检测：给单层红纸切口叠加极细微的暖光绕射溢边
      const nMin = Math.min(
        x > 0 ? cov[i - 1] : 1,
        x < width - 1 ? cov[i + 1] : 1,
        y > 0 ? cov[i - width] : 1,
        y < height - 1 ? cov[i + width] : 1,
      )
      const edgeProx = clamp(1 - nMin, 0, 1)

      // 统一中国红宣纸的物理背光透射模型：
      // 保留醇正朱砂中国红色相，同时随内部发光色与亮度自然透出暖红通透感（低亮深绛红，高亮炽艳朱红）
      const lightLum = (gr * 0.299 + gg * 0.587 + gb * 0.114) / 255
      const redTrans = (0.36 + 0.42 * radial) * clamp(0.42 + intensity * 0.58, 0.28, 1.55) * frameAO
      const paperR =
        (redR * (0.48 + 0.52 * redTrans) + (diffR / 255) * redR * 0.34 + lightLum * 12) * paperFiber
      const paperG =
        (redG * (0.34 + 0.48 * redTrans) + (diffG / 255) * redG * 0.32) * paperFiber
      const paperB =
        (redB * (0.3 + 0.42 * redTrans) + (diffB / 255) * redB * 0.28) * paperFiber

      // 激光/刻刀切面边缘微暖光渗色
      const rimMix = edgeProx * 0.22
      const finalPaperR = clamp(lerp(paperR, Math.min(255, diffR * 0.86 + redR * 0.25), rimMix), 0, 255)
      const finalPaperG = clamp(lerp(paperG, Math.min(255, diffG * 0.52 + redG * 0.2), rimMix), 0, 255)
      const finalPaperB = clamp(lerp(paperB, Math.min(255, diffB * 0.38 + redB * 0.16), rimMix), 0, 255)

      outPx[p4] = Math.round(lerp(diffR, finalPaperR, c))
      outPx[p4 + 1] = Math.round(lerp(diffG, finalPaperG, c))
      outPx[p4 + 2] = Math.round(lerp(diffB, finalPaperB, c))
      outPx[p4 + 3] = 255
    }
  }

  ctx.putImageData(out, 0, 0)
  return canvas
}

function applyPaperFiberOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength: number,
): void {
  if (strength <= 0.01) return
  const fiber = getSpecialtyPaperFiberCanvas()
  const pat = ctx.createPattern(fiber, 'repeat')
  if (!pat) return
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = clamp(strength, 0, 0.6)
  ctx.fillStyle = pat
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

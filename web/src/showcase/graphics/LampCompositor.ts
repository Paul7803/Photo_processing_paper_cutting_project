/**
 * 纸雕灯物理光影合成器（LampCompositor）。
 *
 * 严格对标设计图（背板与光源层、层间阴影、微观光影质感与防失真）实现纸雕灯的核心光学质感：
 * 1. 背板光源层：支持面光源（纯色 / 冷暖双色渐变 / 三色分层）+ 可共存的点光源（太阳/月亮，自由定位）+ 漫反射光晕；
 * 2. 单层夹层发光模式：支持将隐形发光片置于任意第 k 层之下，产生该层强溢光与向前后相邻层自然衰减的散射效果；
 * 3. 前深后浅透光控制：远景纸层高透光暖亮、中景温润琥珀、近景极深剪影，符合真实背光穿透规律；
 * 4. 激光切面边缘溢光（Rim Light）+ 边缘柔和光晕（Edge Bloom）；
 * 5. 特种手工宣纸纤维肌理叠加（Paper Fiber），彻底消除廉价数码塑料感；
 * 6. 层间定向投影（Inter-layer Drop Shadow），依据光源位置偏移投影方向，营造真实物理厚度感；
 * 7. 可选背景层（星空镂空 / 精致微光烟花）与可选前景帧景层（松枝 / 竹叶 / 繁枝拱门）。
 */

import { loadHtmlImage } from '../input/PatternInputAdapter'
import type {
  LampBackgroundEffect,
  LampForegroundEffect,
  LampFrameColor,
  LampLightingConfig,
  LampPaperLayer,
  PaperCutLamp,
} from '../types'
import {
  createSeededRandom,
  getSpecialtyPaperFiberCanvas,
  makeOffscreenCanvas,
} from './ProceduralTextures'

/** 高级感相框色彩定义（曜石黑 / 胡桃棕 / 素雅白） */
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
    baseHex: '#1b1a19',
    accentHex: '#2f2d2b',
    innerHex: '#121010',
    cssBorder: '#1f1d1c',
    roughness: 0.42,
  },
  walnut: {
    label: '胡桃棕',
    baseHex: '#523220',
    accentHex: '#6c442d',
    innerHex: '#2b190f',
    cssBorder: '#4f301e',
    roughness: 0.48,
  },
  ivory: {
    label: '素雅白',
    baseHex: '#ebe4d8',
    accentHex: '#f6f1e8',
    innerHex: '#d5cbb9',
    cssBorder: '#e5ddd0',
    roughness: 0.52,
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

/**
 * 渲染背板光源层画布（支持面光源纯色/渐变/分层 + 点光源太阳/月亮共存 + 漫反射光晕）。
 */
export function renderBackplateCanvas(
  lighting: LampLightingConfig,
  width: number,
  height: number,
  ambientScale = 1.0,
): HTMLCanvasElement {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  // 底层微弱暗底，避免完全黑死
  ctx.fillStyle = '#0d090f'
  ctx.fillRect(0, 0, width, height)

  const areaStrength = clamp(lighting.areaIntensity * ambientScale, 0, 2.2)

  // 1. 面光源（在背板模式下全力输出；在夹层模式下弱化为底腔环境余晖）
  const modeFactor = lighting.mode === 'interlayer' ? 0.24 + lighting.scatterStrength * 0.22 : 1.0
  if (lighting.areaEnabled) {
    ctx.save()
    ctx.globalAlpha = clamp(0.85 * areaStrength * modeFactor, 0.08, 1)
    if (lighting.areaStyle === 'solid') {
      ctx.fillStyle = lighting.areaColor
      ctx.fillRect(0, 0, width, height)
    } else if (lighting.areaStyle === 'gradient') {
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, lighting.areaGradientTop)
      grad.addColorStop(0.58, mixHex(lighting.areaGradientTop, lighting.areaGradientBottom, 0.56))
      grad.addColorStop(1, lighting.areaGradientBottom)
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
    } else {
      // 颜色分层（三段柔和过渡色带，模拟多色灯带分段打光）
      const [c0, c1, c2] = lighting.areaBandColors
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, c0)
      grad.addColorStop(0.32, c0)
      grad.addColorStop(0.42, c1)
      grad.addColorStop(0.66, c1)
      grad.addColorStop(0.76, c2)
      grad.addColorStop(1, c2)
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
    }

    // 中心柔和灯箱漫反射提亮
    const diffuse = ctx.createRadialGradient(
      width * 0.5,
      height * 0.55,
      Math.min(width, height) * 0.04,
      width * 0.5,
      height * 0.55,
      Math.max(width, height) * 0.72,
    )
    diffuse.addColorStop(0, `rgba(255, 240, 204, ${clamp(0.34 * lighting.scatterStrength, 0, 0.55)})`)
    diffuse.addColorStop(1, 'rgba(0, 0, 0, 0.22)')
    ctx.fillStyle = diffuse
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }

  // 2. 点光源（太阳 / 月亮，可与面光源共存，带核心高亮 + 多阶漫反射光晕）
  if (lighting.pointKind !== 'none') {
    const px = clamp(lighting.pointX, 0.06, 0.94) * width
    const py = clamp(lighting.pointY, 0.06, 0.94) * height
    const minSide = Math.min(width, height)
    const coreR = minSide * clamp(lighting.pointRadius * 0.42, 0.035, 0.18)
    const scatterR = minSide * clamp(lighting.pointRadius * 2.55 * (0.6 + lighting.scatterStrength * 0.5), 0.18, 0.95)
    const ptInt = clamp(lighting.pointIntensity * ambientScale * (lighting.mode === 'interlayer' ? 0.55 : 1), 0.1, 2.0)

    const [pr, pg, pb] =
      lighting.pointKind === 'moon' ? [225, 239, 255] : hexToRgb(lighting.pointColor)

    // 大范围漫反射散射光晕
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    const halo = ctx.createRadialGradient(px, py, coreR * 0.4, px, py, scatterR)
    halo.addColorStop(0, `rgba(255, 255, 248, ${clamp(0.95 * ptInt, 0, 1)})`)
    halo.addColorStop(0.24, `rgba(${pr}, ${pg}, ${pb}, ${clamp(0.76 * ptInt, 0, 1)})`)
    halo.addColorStop(0.58, `rgba(${pr}, ${pg}, ${pb}, ${clamp(0.28 * ptInt * lighting.scatterStrength, 0, 0.75)})`)
    halo.addColorStop(1, `rgba(${pr}, ${pg}, ${pb}, 0)`)
    ctx.fillStyle = halo
    ctx.fillRect(0, 0, width, height)

    // 太阳/月亮实心发光盘
    const disc = ctx.createRadialGradient(px, py, 0, px, py, coreR * 1.15)
    if (lighting.pointKind === 'moon') {
      disc.addColorStop(0, '#ffffff')
      disc.addColorStop(0.75, '#eaf4ff')
      disc.addColorStop(0.95, 'rgba(210, 232, 255, 0.85)')
      disc.addColorStop(1, 'rgba(210, 232, 255, 0)')
    } else {
      disc.addColorStop(0, '#fffff4')
      disc.addColorStop(0.62, '#fff0b8')
      disc.addColorStop(0.92, `rgba(${pr}, ${pg}, ${pb}, 0.88)`)
      disc.addColorStop(1, `rgba(${pr}, ${pg}, ${pb}, 0)`)
    }
    ctx.fillStyle = disc
    ctx.beginPath()
    ctx.arc(px, py, coreR * 1.15, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // 叠加极细微磨砂背板质感
  applyPaperFiberOverlay(ctx, width, height, lighting.paperFiberStrength * 0.25)

  return canvas
}

/**
 * 渲染单层夹层发光片（用于 `mode === 'interlayer'` 时直接置于某层剪纸后方的柔性发光膜）。
 */
export function renderInterLayerEmitterCanvas(
  lighting: LampLightingConfig,
  width: number,
  height: number,
  ambientScale = 1.0,
): HTMLCanvasElement {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.clearRect(0, 0, width, height)

  const [r, g, b] =
    lighting.areaStyle === 'solid'
      ? hexToRgb(lighting.areaColor)
      : lighting.areaStyle === 'gradient'
        ? hexToRgb(lighting.areaGradientBottom)
        : hexToRgb(lighting.areaBandColors[2])

  const cx = lighting.pointKind !== 'none' ? lighting.pointX * width : width * 0.5
  const cy = lighting.pointKind !== 'none' ? lighting.pointY * height : height * 0.52
  const maxR = Math.max(width, height) * 0.72
  const intensity = clamp(lighting.areaIntensity * ambientScale, 0.2, 1.8)

  const grad = ctx.createRadialGradient(cx, cy, Math.min(width, height) * 0.05, cx, cy, maxR)
  grad.addColorStop(0, `rgba(255, 250, 228, ${clamp(0.92 * intensity, 0, 1)})`)
  grad.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${clamp(0.74 * intensity, 0, 0.92)})`)
  grad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, ${clamp(0.32 * intensity, 0, 0.55)})`)
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.08)`)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  return canvas
}

/**
 * 渲染可选背景装饰层（星空微孔 / 精致细丝烟花），背景透明，仅叠加精致光点。
 */
export function renderBackgroundDecorationCanvas(
  effect: LampBackgroundEffect,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (effect === 'none') return null
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.clearRect(0, 0, width, height)
  const rand = createSeededRandom(effect === 'stars' ? 1207 : 2088)

  if (effect === 'stars') {
    // 细碎针孔星幕（参考图 image 2 的星空镂空幕布）
    const count = Math.round((width * height) / 2200)
    for (let i = 0; i < count; i++) {
      const x = rand() * width
      const y = rand() * height * 0.72
      const r = 0.55 + Math.pow(rand(), 2.2) * 1.85
      const alpha = 0.25 + rand() * 0.72
      ctx.fillStyle = `rgba(255, 249, 232, ${alpha})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()

      if (r > 1.75) {
        // 极细十字星芒
        ctx.strokeStyle = `rgba(255, 248, 224, ${alpha * 0.55})`
        ctx.lineWidth = 0.7
        ctx.beginPath()
        ctx.moveTo(x - r * 3.2, y)
        ctx.lineTo(x + r * 3.2, y)
        ctx.moveTo(x, y - r * 3.2)
        ctx.lineTo(x, y + r * 3.2)
        ctx.stroke()
      }
    }
  } else if (effect === 'fireworks') {
    // 较小较细的精致背景烟花（点缀在天空上部，细腻优雅不抢主体）
    const bursts: Array<{ x: number; y: number; r: number; rays: number; hue: string }> = [
      { x: width * 0.22, y: height * 0.23, r: Math.min(width, height) * 0.085, rays: 22, hue: '#ffe6a8' },
      { x: width * 0.78, y: height * 0.2, r: Math.min(width, height) * 0.095, rays: 26, hue: '#ffd2a6' },
      { x: width * 0.52, y: height * 0.15, r: Math.min(width, height) * 0.062, rays: 18, hue: '#fff2c8' },
      { x: width * 0.36, y: height * 0.31, r: Math.min(width, height) * 0.052, rays: 16, hue: '#ffe0b5' },
      { x: width * 0.68, y: height * 0.33, r: Math.min(width, height) * 0.058, rays: 18, hue: '#ffd8b0' },
    ]

    for (const b of bursts) {
      // 烟花微弱中心光晕
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * 0.85)
      g.addColorStop(0, 'rgba(255, 248, 220, 0.55)')
      g.addColorStop(1, 'rgba(255, 210, 140, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r * 0.85, 0, Math.PI * 2)
      ctx.fill()

      // 纤细放射状花丝与尾端星点
      for (let i = 0; i < b.rays; i++) {
        const ang = (i / b.rays) * Math.PI * 2 + (rand() - 0.5) * 0.08
        const len = b.r * (0.68 + rand() * 0.38)
        const ex = b.x + Math.cos(ang) * len
        const ey = b.y + Math.sin(ang) * len + len * 0.14 // 微弱重力弧度
        const mx = b.x + Math.cos(ang) * len * 0.55
        const my = b.y + Math.sin(ang) * len * 0.55

        const lg = ctx.createLinearGradient(b.x, b.y, ex, ey)
        lg.addColorStop(0, 'rgba(255, 245, 210, 0.15)')
        lg.addColorStop(0.65, b.hue)
        lg.addColorStop(1, 'rgba(255, 246, 220, 0.92)')

        ctx.strokeStyle = lg
        ctx.lineWidth = 0.85
        ctx.beginPath()
        ctx.moveTo(b.x, b.y)
        ctx.quadraticCurveTo(mx, my, ex, ey)
        ctx.stroke()

        // 末端极细金火花
        ctx.fillStyle = 'rgba(255, 250, 230, 0.95)'
        ctx.beginPath()
        ctx.arc(ex, ey, 1.15, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  return canvas
}

/**
 * 渲染可选前景装饰层掩码（松枝 / 竹叶 / 繁枝拱门，克制分布在画面四角边缘，不喧宾夺主）。
 */
export function renderForegroundMaskCanvas(
  effect: LampForegroundEffect,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (effect === 'none') return null
  const { canvas, ctx } = makeOffscreenCanvas(width, height)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const m = Math.min(width, height)
  const b = Math.round(m * 0.025)
  ctx.fillRect(0, 0, width, b)
  ctx.fillRect(0, height - b, width, b)
  ctx.fillRect(0, 0, b, height)
  ctx.fillRect(width - b, 0, b, height)

  if (effect === 'pine') {
    // 两侧上角探出的清雅松枝
    const drawPineCorner = (flipX: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)
      ctx.lineWidth = m * 0.022
      ctx.beginPath()
      ctx.moveTo(0, height * 0.24)
      ctx.quadraticCurveTo(width * 0.08, height * 0.14, width * 0.22, height * 0.11)
      ctx.moveTo(width * 0.05, height * 0.18)
      ctx.quadraticCurveTo(width * 0.13, height * 0.2, width * 0.19, height * 0.23)
      ctx.stroke()

      const needles: [number, number, number, number][] = [
        [width * 0.12, height * 0.12, m * 0.075, m * 0.024],
        [width * 0.21, height * 0.1, m * 0.068, m * 0.022],
        [width * 0.18, height * 0.22, m * 0.055, m * 0.019],
        [width * 0.06, height * 0.08, m * 0.062, m * 0.022],
      ]
      for (const [nx, ny, rx, ry] of needles) {
        ctx.beginPath()
        ctx.ellipse(nx, ny, rx, ry, -0.15, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    drawPineCorner(1)
    drawPineCorner(-1)
  } else if (effect === 'bamboo') {
    // 左右边缘轻盈细竹叶
    const drawBambooSide = (flipX: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)
      ctx.lineWidth = m * 0.013
      ctx.beginPath()
      ctx.moveTo(width * 0.03, height)
      ctx.quadraticCurveTo(width * 0.06, height * 0.55, width * 0.04, 0)
      ctx.stroke()

      const leaves: [number, number, number, number][] = [
        [width * 0.06, height * 0.16, 0.35, m * 0.08],
        [width * 0.05, height * 0.22, 0.72, m * 0.065],
        [width * 0.06, height * 0.42, 0.45, m * 0.07],
        [width * 0.05, height * 0.72, -0.35, m * 0.065],
        [width * 0.06, height * 0.82, 0.25, m * 0.075],
      ]
      for (const [lx, ly, rot, len] of leaves) {
        ctx.save()
        ctx.translate(lx, ly)
        ctx.rotate(rot)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(len * 0.5, -len * 0.15, len, 0)
        ctx.quadraticCurveTo(len * 0.5, len * 0.15, 0, 0)
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
    drawBambooSide(1)
    drawBambooSide(-1)
  } else {
    // canopy：四角环抱细枝叶拱门（灵感源自 image 2 & image 5）
    const drawCanopySide = (flipX: number) => {
      ctx.save()
      ctx.translate(flipX < 0 ? width : 0, 0)
      ctx.scale(flipX, 1)
      ctx.lineWidth = m * 0.025
      ctx.beginPath()
      ctx.moveTo(0, height)
      ctx.quadraticCurveTo(width * 0.06, height * 0.62, width * 0.04, height * 0.22)
      ctx.quadraticCurveTo(width * 0.12, height * 0.08, width * 0.29, height * 0.06)
      ctx.stroke()

      const clusters: [number, number, number][] = [
        [width * 0.11, height * 0.07, m * 0.048],
        [width * 0.2, height * 0.06, m * 0.042],
        [width * 0.28, height * 0.07, m * 0.032],
        [width * 0.08, height * 0.17, m * 0.04],
        [width * 0.05, height * 0.34, m * 0.032],
        [width * 0.07, height * 0.9, m * 0.048],
        [width * 0.14, height * 0.94, m * 0.036],
      ]
      for (const [cx, cy, r] of clusters) {
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    drawCanopySide(1)
    drawCanopySide(-1)
  }

  return canvas
}

/**
 * 计算某一纸层（depthIndex / totalLayers）在当前光源模式下的物理着色与透光度参数。
 * 遵循参考图 image 4 的色彩明度阶梯：
 * 远景（#cf8534 暖金透光）→ 中景（#5b2816 半透琥珀）→ 最前景（#140c16 深邃剪影）。
 */
export function computeLayerOpticalProfile(
  depthIndex: number,
  totalLayers: number,
  lighting: LampLightingConfig,
  layerTranslucency = 1.0,
  ambientScale = 1.0,
): {
  paperRgb: [number, number, number]
  opacity: number
  emissiveBoost: number
  rimAlpha: number
} {
  const normDepth = totalLayers <= 1 ? 0.62 : depthIndex / (totalLayers - 1) // 0=最远, 1=最近
  const curve = Math.pow(normDepth, clamp(lighting.translucencyCurve, 0.45, 1.8))

  // 取光源代表暖色，融合纸张底色
  const lightHex =
    lighting.areaStyle === 'solid'
      ? lighting.areaColor
      : lighting.areaStyle === 'gradient'
        ? lighting.areaGradientBottom
        : lighting.areaBandColors[2]
  const [lr, lg, lb] = hexToRgb(lightHex)
  const [tr, tg, tb] = hexToRgb(lighting.paperTint)

  // 远景（透光暖亮）到近景（极深剪影）基准色
  const farRgb: [number, number, number] = [
    clamp(lr * 0.62 + tr * 0.38, 0, 255),
    clamp(lg * 0.56 + tg * 0.34, 0, 255),
    clamp(lb * 0.44 + tb * 0.28, 0, 255),
  ]
  const midRgb: [number, number, number] = [
    clamp(lr * 0.38 + 38, 0, 255),
    clamp(lg * 0.24 + 20, 0, 255),
    clamp(lb * 0.16 + 14, 0, 255),
  ]
  const nearRgb: [number, number, number] = [24, 15, 22]

  let baseRgb: [number, number, number]
  if (curve < 0.5) {
    const u = curve * 2
    baseRgb = [
      lerp(farRgb[0], midRgb[0], u),
      lerp(farRgb[1], midRgb[1], u),
      lerp(farRgb[2], midRgb[2], u),
    ]
  } else {
    const u = (curve - 0.5) * 2
    baseRgb = [
      lerp(midRgb[0], nearRgb[0], u),
      lerp(midRgb[1], nearRgb[1], u),
      lerp(midRgb[2], nearRgb[2], u),
    ]
  }

  // 默认背板模式：远景更通透 (opacity ~ 0.72)，前景更遮光 (opacity ~ 0.97)
  let opacity = clamp(lerp(0.72, 0.97, curve) / clamp(layerTranslucency, 0.55, 1.3), 0.52, 0.99)
  let emissiveBoost = clamp(lerp(0.82, 0.14, curve) * lighting.areaIntensity * ambientScale, 0.05, 1.5)
  let rimAlpha = clamp(lerp(0.32, 0.78, curve) * lighting.rimLightIntensity * ambientScale, 0, 1)

  // 单层夹层发光模式：光源位于 activeInterLayerIndex 之下，该层获得峰值透射与散射，远离该层平滑衰减
  if (lighting.mode === 'interlayer') {
    const activeIdx = clamp(lighting.activeInterLayerIndex, 0, Math.max(0, totalLayers - 1))
    const dist = Math.abs(depthIndex - activeIdx)
    const isBehindLight = depthIndex < activeIdx
    const scatterFalloff = Math.exp(-dist * (1.25 - lighting.scatterStrength * 0.48))

    if (dist === 0) {
      // 光源正上方的目标剪纸层：最高透光溢色与切面金边
      baseRgb = [
        lerp(baseRgb[0], Math.min(255, lr * 0.92 + 40), 0.72),
        lerp(baseRgb[1], Math.min(255, lg * 0.86 + 32), 0.72),
        lerp(baseRgb[2], Math.min(255, lb * 0.74 + 24), 0.72),
      ]
      opacity = clamp(0.76 / clamp(layerTranslucency, 0.65, 1.25), 0.58, 0.9)
      emissiveBoost = clamp(1.25 * lighting.areaIntensity * ambientScale, 0.2, 1.8)
      rimAlpha = clamp(0.95 * lighting.rimLightIntensity * ambientScale, 0, 1)
    } else if (isBehindLight) {
      // 位于光源后方的纸层：承接背向散射柔光
      const backGlow = 0.28 + 0.45 * scatterFalloff * lighting.scatterStrength
      baseRgb = [
        lerp(nearRgb[0], farRgb[0], backGlow),
        lerp(nearRgb[1], farRgb[1], backGlow),
        lerp(nearRgb[2], farRgb[2], backGlow),
      ]
      opacity = 0.86
      emissiveBoost = clamp(0.42 * backGlow * ambientScale, 0.06, 0.9)
      rimAlpha = clamp(0.35 * scatterFalloff * lighting.rimLightIntensity, 0, 0.7)
    } else {
      // 位于光源前方的纸层：强逆光剪影 + 边缘散射溢光
      const frontGlow = 0.24 * scatterFalloff * lighting.scatterStrength
      baseRgb = [
        lerp(nearRgb[0], midRgb[0], frontGlow),
        lerp(nearRgb[1], midRgb[1], frontGlow),
        lerp(nearRgb[2], midRgb[2], frontGlow),
      ]
      opacity = 0.96
      emissiveBoost = clamp(0.22 * scatterFalloff * ambientScale, 0.04, 0.5)
      rimAlpha = clamp(0.68 * scatterFalloff * lighting.rimLightIntensity, 0, 0.85)
    }
  }

  return { paperRgb: baseRgb, opacity, emissiveBoost, rimAlpha }
}

/**
 * 将单层黑白掩码渲染为具有「特种纸纤维肌理 + 局部背光透射渐变 + 激光切面边缘溢光」的高级纸层贴图。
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
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  // 1. 提取二值掩码矩阵
  const mCanvas = makeOffscreenCanvas(width, height)
  if (typeof maskSource === 'string') {
    const img = await loadHtmlImage(maskSource)
    mCanvas.ctx.drawImage(img, 0, 0, width, height)
  } else {
    mCanvas.ctx.drawImage(maskSource, 0, 0, width, height)
  }
  const maskData = mCanvas.ctx.getImageData(0, 0, width, height).data

  const profile = computeLayerOpticalProfile(
    depthIndex,
    totalLayers,
    lighting,
    layerTranslucency,
    ambientScale,
  )

  const fiberCanvas = getSpecialtyPaperFiberCanvas()
  const fSize = fiberCanvas.width
  const fiberData = fiberCanvas.getContext('2d')!.getImageData(0, 0, fSize, fSize).data

  const out = ctx.createImageData(width, height)
  const outPx = out.data

  const [br, bg, bb] = profile.paperRgb
  const [rimR, rimG, rimB] =
    lighting.pointKind === 'moon' ? [220, 236, 255] : [255, 218, 148]
  const pxLight = lighting.pointKind !== 'none' ? lighting.pointX * width : width * 0.5
  const pyLight = lighting.pointKind !== 'none' ? lighting.pointY * height : height * 0.55
  const maxDist = Math.hypot(width, height) * 0.65
  const fiberAmt = clamp(lighting.paperFiberStrength, 0, 1) * 0.24
  const scatter = clamp(lighting.scatterStrength, 0, 1.5)

  // 判断像素是否为纸张实体
  const isPaper = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i++) {
    isPaper[i] = maskData[i * 4] > 127 ? 1 : 0
  }

  for (let y = 0; y < height; y++) {
    const fy = y % fSize
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!isPaper[i]) continue

      // 检测是否位于激光切割边缘（上下左右任一邻域为镂空）
      const onEdge =
        (x > 0 && !isPaper[i - 1]) ||
        (x < width - 1 && !isPaper[i + 1]) ||
        (y > 0 && !isPaper[i - width]) ||
        (y < height - 1 && !isPaper[i + width])

      const nearEdge =
        onEdge ||
        (x > 1 && !isPaper[i - 2]) ||
        (x < width - 2 && !isPaper[i + 2]) ||
        (y > 1 && !isPaper[i - width * 2]) ||
        (y < height - 2 && !isPaper[i + width * 2])

      // 距离光源越近，纸张半透明透光暖晕越强
      const dist = Math.hypot(x - pxLight, y - pyLight) / maxDist
      const localGlow = Math.pow(clamp(1 - dist, 0, 1), 1.65) * (0.28 + scatter * 0.22) * profile.emissiveBoost

      // 特种宣纸纤维明暗微扰
      const fIdx = (fy * fSize + (x % fSize)) * 4
      const fiberNoise = ((fiberData[fIdx] - 128) / 128) * fiberAmt

      let r = br * (1 + localGlow * 0.72 + fiberNoise) + rimR * localGlow * 0.22
      let g = bg * (1 + localGlow * 0.66 + fiberNoise) + rimG * localGlow * 0.18
      let b = bb * (1 + localGlow * 0.52 + fiberNoise) + rimB * localGlow * 0.12

      // 激光切面高光与边缘溢光（Rim Lighting）
      if (nearEdge && profile.rimAlpha > 0.02) {
        const edgeBoost = (onEdge ? 1.0 : 0.45) * profile.rimAlpha * (0.6 + localGlow * 0.65)
        r = lerp(r, rimR, clamp(edgeBoost * 0.78, 0, 0.92))
        g = lerp(g, rimG, clamp(edgeBoost * 0.76, 0, 0.92))
        b = lerp(b, rimB, clamp(edgeBoost * 0.68, 0, 0.88))
      }

      outPx[i * 4] = clamp(Math.round(r), 0, 255)
      outPx[i * 4 + 1] = clamp(Math.round(g), 0, 255)
      outPx[i * 4 + 2] = clamp(Math.round(b), 0, 255)
      outPx[i * 4 + 3] = clamp(Math.round(profile.opacity * 255), 0, 255)
    }
  }

  ctx.putImageData(out, 0, 0)
  return canvas
}

/**
 * 合成完整纸雕灯前视图（含背板光、背景星/烟花、逐层投影、夹层单层发光、边缘光晕与前景帧景）。
 * 可直接用于：
 * - 工作台 3D 纸雕灯缩略预览与高质量贴图；
 * - 独立 HTML 导出与截图；
 * - 创作者界面实时对照。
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
  const { lighting } = lamp

  // 1. 背板与光源层
  const backplate = renderBackplateCanvas(lighting, width, height, ambientScale)
  ctx.drawImage(backplate, 0, 0)

  // 2. 可选背景层（星空 / 精致烟花）
  const bgDeco = renderBackgroundDecorationCanvas(lighting.mode === 'interlayer' ? lamp.background : lamp.background, width, height)
  if (bgDeco) {
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = lighting.mode === 'interlayer' ? 0.55 : 0.92
    ctx.drawImage(bgDeco, 0, 0)
    ctx.restore()
  }

  // 3. 按远 → 近顺序叠加剪纸层，并施加真实层间投影与边缘光晕
  const visibleLayers = lamp.layers.filter((l) => l.visible)
  const total = visibleLayers.length

  // 依据点光源位置计算投影微偏移方向（背离光源方向投射）
  const shadowDirX = lighting.pointKind !== 'none' ? (0.5 - lighting.pointX) * 14 : 0
  const shadowDirY = lighting.pointKind !== 'none' ? (0.5 - lighting.pointY) * 14 + 4 : 5

  for (let idx = 0; idx < total; idx++) {
    const layer = visibleLayers[idx]

    // 若处于单层夹层发光模式，在目标层正下方插入发光散射层
    if (lighting.mode === 'interlayer' && idx === clamp(lighting.activeInterLayerIndex, 0, total - 1)) {
      const emitter = renderInterLayerEmitterCanvas(lighting, width, height, ambientScale)
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(emitter, 0, 0)
      ctx.restore()
    }

    const layerCanvas = await renderPaperLayerCanvas(
      layer.maskDataUrl,
      idx,
      total,
      lighting,
      width,
      height,
      layer.translucency,
      ambientScale,
    )

    // 先绘制轻微边缘逆光光晕（Edge Bloom）
    if (lighting.rimLightIntensity > 0.05) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.shadowColor =
        lighting.pointKind === 'moon'
          ? `rgba(195, 224, 255, ${0.26 * lighting.rimLightIntensity})`
          : `rgba(255, 198, 112, ${0.32 * lighting.rimLightIntensity})`
      ctx.shadowBlur = Math.max(4, Math.min(width, height) * 0.024 * lighting.rimLightIntensity)
      ctx.globalAlpha = 0.25
      ctx.drawImage(layerCanvas, 0, 0)
      ctx.restore()
    }

    // 绘制带层间投影的纸张实体（越靠前阴影越深越宽，产生真实物理纵深感）
    const depthFactor = total <= 1 ? 0.7 : (idx + 1) / total
    ctx.save()
    ctx.shadowColor = `rgba(6, 3, 10, ${clamp((0.36 + depthFactor * 0.48) * lighting.shadowDepth, 0, 0.92)})`
    ctx.shadowBlur = Math.max(
      2,
      Math.min(width, height) * (0.014 + depthFactor * 0.022) * lighting.shadowDepth * lighting.layerSpacing,
    )
    ctx.shadowOffsetX = shadowDirX * (0.4 + depthFactor * 0.7) * lighting.layerSpacing * 0.55
    ctx.shadowOffsetY = shadowDirY * (0.4 + depthFactor * 0.7) * lighting.layerSpacing * 0.55
    ctx.drawImage(layerCanvas, 0, 0)
    ctx.restore()
  }

  // 4. 可选前景帧景装饰层（最深剪影 + 强投影）
  const fgMask = renderForegroundMaskCanvas(lamp.foreground, width, height)
  if (fgMask) {
    const fgLayer = await renderPaperLayerCanvas(
      fgMask,
      total,
      total + 1,
      lighting,
      width,
      height,
      0.85,
      ambientScale,
    )
    ctx.save()
    ctx.shadowColor = `rgba(4, 2, 8, ${clamp(0.82 * lighting.shadowDepth, 0, 0.95)})`
    ctx.shadowBlur = Math.max(6, Math.min(width, height) * 0.032 * lighting.shadowDepth)
    ctx.shadowOffsetX = shadowDirX * 0.65
    ctx.shadowOffsetY = Math.max(4, shadowDirY * 0.65)
    ctx.drawImage(fgLayer, 0, 0)
    ctx.restore()
  }

  // 5. 灯箱内框柔和暗角（Inner Frame Vignette）
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.34,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.74,
  )
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vig.addColorStop(1, 'rgba(10, 5, 4, 0.36)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, width, height)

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

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const r = Math.round(lerp(ar, br, t))
  const g = Math.round(lerp(ag, bg, t))
  const bl = Math.round(lerp(ab, bb, t))
  return `rgb(${r}, ${g}, ${bl})`
}

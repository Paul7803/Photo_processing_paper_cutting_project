/**
 * 剪纸导出引擎（纯前端）。
 *
 * - SVG：复用 MaskVectorizer 的 Marching Squares + RDP + 保角贝塞尔拟合，
 *   输出带毫米物理尺寸、evenodd 镂空的真实矢量切割稿；
 * - PNG：按 1×/2×/4× 放大掩码，叠加手工宣纸纤维纹理与刻边微阴影，输出白底 / 暖米色底 / 透明底高清图。
 */

import { hexToRgb, loadImage } from '../lib/mask'
import { vectorizeMaskToSvg } from '../showcase/graphics/MaskVectorizer'
import { getSpecialtyPaperFiberCanvas } from '../showcase/graphics/ProceduralTextures'

export interface SvgExportOptions {
  maskDataUrl: string
  pxPerMm: number
  paperColor: string
  /** 用于 <title> 与默认文件名的基础名称 */
  title?: string
  filename?: string
  /** 轮廓追踪最长边上限，默认 1600（不小于掩码边长时按原始分辨率追踪） */
  traceMaxSide?: number
  /** RDP 抽稀容差（像素），默认 0.75 */
  simplifyEpsilon?: number
}

export type PngBackground = 'white' | 'warm' | 'transparent'

const PNG_BACKGROUND_COLORS: Record<Exclude<PngBackground, 'transparent'>, [number, number, number]> = {
  white: [255, 255, 255],
  warm: [245, 239, 230],
}

export interface PngExportOptions {
  maskDataUrl: string
  paperColor: string
  scale: number
  /** 背景：white 白底（默认）/ warm 暖米色底 / transparent 透明底 */
  background?: PngBackground
  /** 用于默认文件名的基础名称 */
  title?: string
  filename?: string
  /** 是否叠加宣纸纤维纹理，默认 true */
  texture?: boolean
}

export interface ExportedSvg {
  svg: string
  svgDataUrl: string
  filename: string
  widthPx: number
  heightPx: number
  widthMm: number
  heightMm: number
  pathCount: number
  note: string
}

export interface ExportedPng {
  dataUrl: string
  filename: string
  width: number
  height: number
  scale: number
  background: PngBackground
  note: string
}

const SVG_TRACE_MAX_SIDE = 1600
const SVG_SIMPLIFY_EPSILON = 0.75

let cachedFiberPixels: { size: number; data: Uint8ClampedArray } | null = null

function getPaperFiberPixels(): { size: number; data: Uint8ClampedArray } {
  if (!cachedFiberPixels) {
    const canvas = getSpecialtyPaperFiberCanvas()
    const size = canvas.width
    const data =
      canvas.getContext('2d')?.getImageData(0, 0, size, size).data ??
      new Uint8ClampedArray()
    cachedFiberPixels = { size, data }
  }
  return cachedFiberPixels
}

export function sanitizeExportName(name: string, fallback = 'papercut'): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
  return cleaned || fallback
}

function formatNumber(value: number, digits = 2): string {
  return String(Number(value.toFixed(digits)))
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value)
}

/**
 * 将二值掩码矢量化并封装为带毫米物理尺寸的 SVG 切割稿。
 */
export async function exportPapercutSvg(options: SvgExportOptions): Promise<ExportedSvg> {
  const { maskDataUrl, paperColor, title } = options
  if (!Number.isFinite(options.pxPerMm) || options.pxPerMm <= 0) {
    throw new Error('导出参数异常：pxPerMm 必须大于 0')
  }

  const traceMaxSide = Math.max(64, options.traceMaxSide ?? SVG_TRACE_MAX_SIDE)
  const simplifyEpsilon = Math.max(0, options.simplifyEpsilon ?? SVG_SIMPLIFY_EPSILON)
  const baseName = sanitizeExportName(options.filename ?? title ?? 'papercut')
  const filename = baseName.toLowerCase().endsWith('.svg') ? baseName : `${baseName}.svg`

  const vec = await vectorizeMaskToSvg(maskDataUrl, {
    traceMaxSide,
    simplifyEpsilon,
    denoise: false,
    fillColor: paperColor,
    transparentBg: true,
  })

  if (vec.pathCount === 0) {
    throw new Error('当前图层没有可导出的剪纸轮廓')
  }

  const bodyMatch = /^<svg[^>]*>([\s\S]*)<\/svg>$/.exec(vec.svg.trim())
  const body = bodyMatch ? bodyMatch[1].trim() : ''

  const widthMm = vec.width / options.pxPerMm
  const heightMm = vec.height / options.pxPerMm
  const mmW = formatNumber(widthMm)
  const mmH = formatNumber(heightMm)
  const pxPerMm = formatNumber(options.pxPerMm, 3)
  const titleText = escapeXml(title?.trim() || baseName)

  const svg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${mmW}mm" height="${mmH}mm" viewBox="0 0 ${vec.width} ${vec.height}" shape-rendering="geometricPrecision">`,
    `  <title>${titleText}</title>`,
    `  <desc>物理尺寸 ${mmW} × ${mmH} mm（${pxPerMm} px/mm）· 矢量轮廓 ${vec.pathCount} 条 · evenodd 镂空</desc>`,
    `  <g id="papercut" fill="${paperColor}" fill-rule="evenodd" stroke="none">`,
    `    ${body}`,
    '  </g>',
    '</svg>',
    '',
  ].join('\n')

  return {
    svg,
    svgDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    filename,
    widthPx: vec.width,
    heightPx: vec.height,
    widthMm,
    heightMm,
    pathCount: vec.pathCount,
    note: `已矢量化 ${vec.pathCount} 条闭合轮廓 · 物理尺寸 ${mmW} × ${mmH} mm（${pxPerMm} px/mm）`,
  }
}

/**
 * 渲染带宣纸纤维纹理与刻边微阴影的 PNG 高清图。
 */
export async function exportPapercutPng(options: PngExportOptions): Promise<ExportedPng> {
  const { maskDataUrl, paperColor, background = 'white' } = options
  const scale = Math.max(1, Math.min(8, Math.round(options.scale)))
  const baseName = sanitizeExportName(options.filename ?? options.title ?? 'papercut')
  const filename = baseName.toLowerCase().endsWith('.png') ? baseName : `${baseName}.png`

  const img = await loadImage(maskDataUrl)
  const srcW = img.naturalWidth || img.width
  const srcH = img.naturalHeight || img.height
  if (!srcW || !srcH) throw new Error('掩码图片无效，无法导出 PNG')

  const outW = srcW * scale
  const outH = srcH * scale
  const pixels = outW * outH

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = outW
  maskCanvas.height = outH
  const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true })
  if (!maskCtx) throw new Error('无法创建掩码渲染画布')
  maskCtx.imageSmoothingEnabled = scale > 1
  maskCtx.imageSmoothingQuality = 'high'
  maskCtx.drawImage(img, 0, 0, outW, outH)
  const maskPx = maskCtx.getImageData(0, 0, outW, outH).data

  const coverage = new Uint8Array(pixels)
  for (let i = 0; i < pixels; i++) {
    const p = i * 4
    const alpha = maskPx[p + 3]
    coverage[i] = alpha >= 255 ? maskPx[p] : Math.round((maskPx[p] * alpha) / 255)
  }

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 PNG 输出画布')
  const out = ctx.createImageData(outW, outH)
  const data = out.data

  const [baseR, baseG, baseB] = hexToRgb(paperColor)
  const bgRgb = background === 'transparent' ? null : PNG_BACKGROUND_COLORS[background]
  const fiber = options.texture !== false ? getPaperFiberPixels() : null
  const fiberData = fiber?.data.length ? fiber.data : null
  const fiberMask = fiber ? fiber.size - 1 : 0
  const invScale = 1 / scale
  const lastX = outW - 1
  const lastY = outH - 1

  for (let y = 0; y < outH; y++) {
    const fiberRow = fiberData ? (Math.floor(y * invScale) & fiberMask) * 256 : 0
    const rowStart = y * outW
    // 轻微自上而下的受光渐变，避免大面积纸色发平
    const lightY = 1.035 - 0.07 * (y / Math.max(1, lastY))
    for (let x = 0; x < outW; x++) {
      const i = rowStart + x
      const cov = coverage[i]
      const p = i * 4
      if (cov === 0) {
        if (bgRgb) {
          data[p] = bgRgb[0]
          data[p + 1] = bgRgb[1]
          data[p + 2] = bgRgb[2]
          data[p + 3] = 255
        }
        continue
      }

      let grain = 1
      if (fiberData) {
        const fx = Math.floor(x * invScale) & fiberMask
        const fiber = fiberData[(fiberRow + fx) * 4] / 255
        grain = 0.95 + (fiber - 0.5) * 0.36
      }

      const covR = x < lastX ? coverage[i + 1] : 0
      const covL = x > 0 ? coverage[i - 1] : 0
      const covD = y < lastY ? coverage[i + outW] : 0
      const covU = y > 0 ? coverage[i - outW] : 0
      const grad =
        Math.max(
          Math.abs(cov - covR),
          Math.abs(cov - covL),
          Math.abs(cov - covD),
          Math.abs(cov - covU),
        ) / 255
      // 刻边微阴影：纸与镂空交界处压暗，模拟真实纸张切口的厚度
      const edge = 1 - Math.min(0.32, grad * 0.36)
      const k = grain * edge * lightY
      const paperR = clampByte(baseR * k)
      const paperG = clampByte(baseG * k)
      const paperB = clampByte(baseB * k)

      if (bgRgb) {
        const a = cov / 255
        const inv = 1 - a
        data[p] = clampByte(paperR * a + bgRgb[0] * inv)
        data[p + 1] = clampByte(paperG * a + bgRgb[1] * inv)
        data[p + 2] = clampByte(paperB * a + bgRgb[2] * inv)
        data[p + 3] = 255
      } else {
        data[p] = paperR
        data[p + 1] = paperG
        data[p + 2] = paperB
        data[p + 3] = cov
      }
    }
  }

  ctx.putImageData(out, 0, 0)

  const backgroundLabel =
    background === 'white' ? '白色背景' : background === 'warm' ? '暖米色背景' : '透明底'

  return {
    dataUrl: canvas.toDataURL('image/png'),
    filename,
    width: outW,
    height: outH,
    scale,
    background,
    note: `已渲染 ${outW} × ${outH} px（${scale}×）· ${backgroundLabel} · 含宣纸纤维纹理与刻边质感`,
  }
}

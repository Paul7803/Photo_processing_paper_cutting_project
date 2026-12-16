/**
 * 可扩展剪纸输入适配器（PatternInputAdapter）。
 *
 * 由于小组内部算法与前后端数据契约仍在演进中，本模块将所有潜在输入源统一抽象为
 * `NormalizedPattern`，屏蔽上游格式差异：
 * - `binary`  : 0/1 二值文本、JSON 二维数组、Uint8Array
 * - `raster`  : PNG / JPG / WebP 文件或 Data URL
 * - `svg`     : SVG 矢量文件或源码字符串
 * - `gif`     : 动态 GIF 文件（用于「剪纸动起来」展板，同时可提取首帧）
 * - `project` : 直接承接前序工作台（useProject）输出的 Layer 掩码
 */

import type { Layer } from '../../types/project'
import { vectorizeCanvasMaskSync } from '../graphics/MaskVectorizer'
import type { NormalizedPattern, PatternInputFormat } from '../types'

/** 通用输入描述符，支持后续注册自定义解析器 */
export type RawPatternInput =
  | { kind: 'file'; file: File }
  | { kind: 'binary-matrix'; name?: string; matrix: number[][] }
  | { kind: 'binary-text'; name?: string; text: string }
  | { kind: 'svg-text'; name?: string; svg: string }
  | { kind: 'data-url'; name?: string; dataUrl: string; format?: PatternInputFormat }
  | { kind: 'project-layer'; layer: Layer }

/** 自定义格式解析器扩展点 */
export interface CustomInputParser {
  name: string
  canHandle: (input: RawPatternInput) => boolean
  parse: (input: RawPatternInput) => Promise<NormalizedPattern>
}

const MAX_NORMALIZED_SIDE = 960

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

/** 异步加载图像对象 */
export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法解析或加载该图像资源'))
    img.src = src
  })
}

/** 读取 File 为 Data URL */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取本地文件失败'))
    reader.readAsDataURL(file)
  })
}

/** 读取 File 为 UTF-8 文本 */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取文本文件失败'))
    reader.readAsText(file, 'utf-8')
  })
}

/**
 * 将 0/1 二值文本（支持 JSON 数组、空格/逗号分隔矩阵、纯 01 多行文本）解析为二维数组。
 */
export function parseBinaryTextToMatrix(raw: string): number[][] {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('二值输入为空')

  // 1) 尝试 JSON 格式（如 [[0,1,1],[1,0,0]] 或 { mask: [...] }）
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown
    const arr = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && 'mask' in parsed
        ? (parsed as { mask: unknown }).mask
        : null
    if (Array.isArray(arr) && arr.length > 0 && Array.isArray(arr[0])) {
      return (arr as number[][]).map((row) => row.map((v) => (Number(v) > 0 ? 1 : 0)))
    }
  }

  // 2) 多行 01 文本（支持紧密 "010110" 或空格/逗号分隔 "0, 1, 0"）
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  const matrix: number[][] = []
  for (const line of lines) {
    if (/^[01]+$/.test(line)) {
      matrix.push(Array.from(line, (ch) => (ch === '1' ? 1 : 0)))
    } else {
      const cells = line
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map((token) => (Number(token) > 0 ? 1 : 0))
      if (cells.length > 0) matrix.push(cells)
    }
  }

  if (matrix.length === 0 || matrix[0].length === 0) {
    throw new Error('未能识别有效的 0/1 二值编码矩阵')
  }
  const width = Math.max(...matrix.map((r) => r.length))
  return matrix.map((r) => (r.length === width ? r : [...r, ...new Array<number>(width - r.length).fill(0)]))
}

/**
 * 将任意尺寸图像按等比缩放限制到合理画布分辨率，并自动提取干净的二值剪纸掩码。
 * 约定：
 * - 若图像包含透明通道（例如透明底 PNG / SVG 矢量图），优先按 Alpha 通道判定纸张实体；
 * - 若为不透明照片/扫描图，则按 Otsu 自适应阈值区分主体（暗或高饱和前景为纸，亮底为镂空）。
 */
function normalizeImageElement(
  img: HTMLImageElement,
  name: string,
  sourceFormat: PatternInputFormat,
  overrideOriginalDataUrl?: string,
): NormalizedPattern {
  const natW = Math.max(1, img.naturalWidth || img.width || 512)
  const natH = Math.max(1, img.naturalHeight || img.height || 512)
  const scale = Math.min(1, MAX_NORMALIZED_SIDE / Math.max(natW, natH))
  const width = Math.max(16, Math.round(natW * scale))
  const height = Math.max(16, Math.round(natH * scale))

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = width
  srcCanvas.height = height
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) throw new Error('无法创建 2D Canvas 上下文')
  srcCtx.drawImage(img, 0, 0, width, height)

  const imgData = srcCtx.getImageData(0, 0, width, height)
  const px = imgData.data
  const total = width * height

  // 检测是否存在有意义的透明镂空区域
  let transparentCount = 0
  for (let i = 0; i < total; i++) {
    if (px[i * 4 + 3] < 200) transparentCount++
  }
  const hasTransparency = transparentCount > total * 0.02

  // 构建掩码画布（白色 255 = 纸，黑色 0 = 镂空）
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = width
  maskCanvas.height = height
  const maskCtx = maskCanvas.getContext('2d')!
  const maskData = maskCtx.createImageData(width, height)

  if (hasTransparency) {
    for (let i = 0; i < total; i++) {
      const v = px[i * 4 + 3] >= 120 ? 255 : 0
      maskData.data[i * 4] = v
      maskData.data[i * 4 + 1] = v
      maskData.data[i * 4 + 2] = v
      maskData.data[i * 4 + 3] = 255
    }
  } else {
    // 计算灰度直方图并使用 Otsu 阈值自动区分纸张与镂空
    const hist = new Uint32Array(256)
    const lum = new Uint8Array(total)
    for (let i = 0; i < total; i++) {
      const y = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2])
      lum[i] = y
      hist[y]++
    }
    let sumAll = 0
    for (let t = 0; t < 256; t++) sumAll += t * hist[t]
    let sumBg = 0
    let weightBg = 0
    let maxVar = -1
    let threshold = 128
    for (let t = 0; t < 256; t++) {
      weightBg += hist[t]
      if (weightBg === 0) continue
      const weightFg = total - weightBg
      if (weightFg === 0) break
      sumBg += t * hist[t]
      const mBg = sumBg / weightBg
      const mFg = (sumAll - sumBg) / weightFg
      const between = weightBg * weightFg * (mBg - mFg) * (mBg - mFg)
      if (between > maxVar) {
        maxVar = between
        threshold = t
      }
    }

    // 检查四角平均亮度：若四角偏亮（白底图），暗色为纸张；若四角偏暗（黑底白码），亮色为纸张
    const corners = [0, width - 1, (height - 1) * width, total - 1]
    const cornerAvg = corners.reduce((acc, idx) => acc + lum[idx], 0) / 4
    const brightIsPaper = cornerAvg < 96

    for (let i = 0; i < total; i++) {
      const isPaper = brightIsPaper ? lum[i] >= threshold : lum[i] <= threshold
      const v = isPaper ? 255 : 0
      maskData.data[i * 4] = v
      maskData.data[i * 4 + 1] = v
      maskData.data[i * 4 + 2] = v
      maskData.data[i * 4 + 3] = 255
    }
  }

  maskCtx.putImageData(maskData, 0, 0)

  // 自动将像素级二值掩码转换为平滑矢量 SVG，消除位图边缘锯齿
  const vectorized = vectorizeCanvasMaskSync(maskCanvas, {
    traceMaxSide: 320,
    simplifyEpsilon: 1.1,
  })

  return {
    id: createId('pat'),
    name,
    sourceFormat,
    width,
    height,
    aspectRatio: width / height,
    originalDataUrl: overrideOriginalDataUrl ?? srcCanvas.toDataURL('image/png'),
    maskDataUrl: maskCanvas.toDataURL('image/png'),
    svgDataUrl: vectorized.svgDataUrl,
  }
}

/** 将 0/1 矩阵渲染为标准剪纸掩码和宣纸红底预览图 */
function normalizeBinaryMatrix(matrix: number[][], name: string): NormalizedPattern {
  const h = matrix.length
  const w = matrix[0].length
  // 若矩阵像素较小（如 32x32），整数倍放大保证边缘清晰
  const scale = Math.max(1, Math.min(12, Math.floor(512 / Math.max(w, h))))
  const width = w * scale
  const height = h * scale

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = width
  maskCanvas.height = height
  const mctx = maskCanvas.getContext('2d')!
  mctx.fillStyle = '#000000'
  mctx.fillRect(0, 0, width, height)
  mctx.fillStyle = '#ffffff'

  const previewCanvas = document.createElement('canvas')
  previewCanvas.width = width
  previewCanvas.height = height
  const pctx = previewCanvas.getContext('2d')!
  pctx.clearRect(0, 0, width, height)
  pctx.fillStyle = '#c82420'

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (matrix[y][x] > 0) {
        mctx.fillRect(x * scale, y * scale, scale, scale)
        pctx.fillRect(x * scale, y * scale, scale, scale)
      }
    }
  }

  // 将 0/1 像素矩阵矢量化为平滑 SVG 轮廓（彻底消除块状阶梯锯齿）
  const vectorized = vectorizeCanvasMaskSync(maskCanvas, {
    traceMaxSide: Math.max(64, Math.min(320, Math.max(width, height))),
    simplifyEpsilon: 1.25,
  })

  return {
    id: createId('bin'),
    name,
    sourceFormat: 'binary',
    width,
    height,
    aspectRatio: width / height,
    originalDataUrl: previewCanvas.toDataURL('image/png'),
    maskDataUrl: maskCanvas.toDataURL('image/png'),
    svgDataUrl: vectorized.svgDataUrl,
    binaryMatrix: matrix,
  }
}

/**
 * 剪纸输入适配器主类：提供统一入口 `normalize()` 及自定义解析器注册能力。
 */
export class PatternInputAdapter {
  private readonly customParsers: CustomInputParser[] = []

  /** 注册团队后续新增的自定义格式解析器（如 DXF、RLE、后端专用掩码协议） */
  registerParser(parser: CustomInputParser): void {
    this.customParsers.push(parser)
  }

  /** 将任意支持的原始输入归一化为 `NormalizedPattern` */
  async normalize(input: RawPatternInput): Promise<NormalizedPattern> {
    for (const parser of this.customParsers) {
      if (parser.canHandle(input)) {
        return parser.parse(input)
      }
    }

    switch (input.kind) {
      case 'binary-matrix':
        return normalizeBinaryMatrix(input.matrix, input.name ?? '二值剪纸矩阵')

      case 'binary-text': {
        const matrix = parseBinaryTextToMatrix(input.text)
        return normalizeBinaryMatrix(matrix, input.name ?? '01编码剪纸')
      }

      case 'svg-text': {
        const blob = new Blob([input.svg], { type: 'image/svg+xml;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        try {
          const img = await loadHtmlImage(url)
          return normalizeImageElement(img, input.name ?? 'SVG矢量剪纸', 'svg')
        } finally {
          URL.revokeObjectURL(url)
        }
      }

      case 'data-url': {
        const img = await loadHtmlImage(input.dataUrl)
        return normalizeImageElement(
          img,
          input.name ?? '导入剪纸',
          input.format ?? 'raster',
          input.dataUrl,
        )
      }

      case 'project-layer': {
        const img = await loadHtmlImage(input.layer.maskDataUrl)
        // 主工程图层本身即为 255=纸、0=镂空，同时着色为传统朱砂红作为预览
        const pat = normalizeImageElement(img, input.layer.name || '工作台剪纸', 'project')
        const colored = await this.tintMaskAsPaperCut(input.layer.maskDataUrl, input.layer.paperColor || '#c82420')
        return {
          ...pat,
          maskDataUrl: input.layer.maskDataUrl,
          originalDataUrl: colored,
        }
      }

      case 'file':
        return this.parseFile(input.file)
    }
  }

  /** 按文件扩展名与 MIME 类型自动分派解析器 */
  private async parseFile(file: File): Promise<NormalizedPattern> {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const baseName = file.name.replace(/\.[^.]+$/, '') || '未命名作品'

    if (ext === 'txt' || ext === 'json' || ext === 'bin' || ext === 'csv') {
      const text = await readFileAsText(file)
      const matrix = parseBinaryTextToMatrix(text)
      return normalizeBinaryMatrix(matrix, baseName)
    }

    if (ext === 'svg' || file.type === 'image/svg+xml') {
      const svgText = await readFileAsText(file)
      return this.normalize({ kind: 'svg-text', name: baseName, svg: svgText })
    }

    const dataUrl = await readFileAsDataUrl(file)
    const img = await loadHtmlImage(dataUrl)
    const format: PatternInputFormat = ext === 'gif' || file.type === 'image/gif' ? 'gif' : 'raster'
    return normalizeImageElement(img, baseName, format, dataUrl)
  }

  /** 将黑白掩码转为带透明通道的红色剪纸预览（便于展示墙与工作台） */
  async tintMaskAsPaperCut(maskDataUrl: string, paperColor = '#c62420'): Promise<string> {
    const img = await loadHtmlImage(maskDataUrl)
    const w = img.naturalWidth || 512
    const h = img.naturalHeight || 512
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const hex = paperColor.replace('#', '')
    const r = parseInt(hex.slice(0, 2), 16) || 198
    const g = parseInt(hex.slice(2, 4), 16) || 36
    const b = parseInt(hex.slice(4, 6), 16) || 32
    for (let i = 0; i < w * h; i++) {
      const on = data.data[i * 4] > 127
      data.data[i * 4] = r
      data.data[i * 4 + 1] = g
      data.data[i * 4 + 2] = b
      data.data[i * 4 + 3] = on ? 255 : 0
    }
    ctx.putImageData(data, 0, 0)
    return canvas.toDataURL('image/png')
  }
}

/** 全局单例输入适配器 */
export const patternInputAdapter = new PatternInputAdapter()

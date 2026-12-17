/** 分层接口与离线回退。 */
import { api } from '../../api/client'
import { vectorizeCanvasMaskSync, vectorizeMaskToSvg } from '../graphics/MaskVectorizer'
import type { LampLayerMode, LampPaperLayer, NormalizedPattern } from '../types'
import { loadHtmlImage } from './PatternInputAdapter'

export interface SplitLayersOptions {
  pattern: NormalizedPattern
  mode: LampLayerMode
  /** 目标层数（单层固定 1；深度与自适应默认 3） */
  layerCount?: number
  /** 可选：用户或后端提供的外部深度图（灰度越亮代表越近前景） */
  depthMapDataUrl?: string
  /** 是否尝试优先调用后端 `/api/layers/split` 接口 */
  preset?: 'balanced' | 'composition' | 'silhouette'
  preferBackend?: boolean
}

export interface SplitLayersResult {
  layers: LampPaperLayer[]
  backendUsed: boolean
  note: string
}

const LAYER_LABELS = ['远景薄纸层', '中远承光层', '中景主体层', '近景勾勒层', '前景剪影层']

function pickLayerLabel(index: number, total: number): string {
  if (total === 1) return '单层主剪纸'
  if (total === 3) return ['远景层（透光最亮）', '中景层（主纹样）', '近景层（深色剪影）'][index]
  const mapped = Math.round((index / Math.max(1, total - 1)) * (LAYER_LABELS.length - 1))
  return `第 ${index + 1} 层 · ${LAYER_LABELS[mapped]}`
}

/**
 * 基于输入图像（或深度图）计算每像素的 [0, 1] 归一化深度场：
 * 0 = 最远背景，1 = 最近前景。
 */
async function buildDepthField(
  sourceDataUrl: string,
  depthMapDataUrl: string | undefined,
  mode: LampLayerMode,
  width: number,
  height: number,
): Promise<{ depth: Float32Array; alpha: Uint8Array }> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!

  // 1) 若显式传入深度图，直接使用其灰度作为深度场
  if (depthMapDataUrl) {
    const dImg = await loadHtmlImage(depthMapDataUrl)
    ctx.drawImage(dImg, 0, 0, width, height)
    const dPx = ctx.getImageData(0, 0, width, height).data
    const depth = new Float32Array(width * height)
    const alpha = new Uint8Array(width * height)
    for (let i = 0; i < width * height; i++) {
      depth[i] = (0.299 * dPx[i * 4] + 0.587 * dPx[i * 4 + 1] + 0.114 * dPx[i * 4 + 2]) / 255
      alpha[i] = 255
    }
    return { depth, alpha }
  }

  // 2) 从原图推导结构/明度/垂直透视混合深度场（模拟传统纸雕灯「上远下近、亮远暗近、边近中空」的视觉景深）
  const img = await loadHtmlImage(sourceDataUrl)
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)
  const px = ctx.getImageData(0, 0, width, height).data
  const total = width * height
  const depth = new Float32Array(total)
  const alpha = new Uint8Array(total)

  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height - 1) // 0=顶部(远), 1=底部(近)
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      const r = px[idx * 4]
      const g = px[idx * 4 + 1]
      const b = px[idx * 4 + 2]
      const a = px[idx * 4 + 3]
      alpha[idx] = a

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      // 距离中心边缘的径向距离（用于为最前景保留自然围合感）
      const dx = (x / width - 0.5) * 2
      const dy = (y / height - 0.5) * 2
      const edgeBias = Math.min(1, Math.hypot(dx, dy) * 0.72)

      if (mode === 'depth') {
        // 深度模式：暗部与底部更靠近前景，亮部偏远景
        depth[idx] = Math.min(1, Math.max(0, (1 - lum) * 0.62 + ny * 0.28 + edgeBias * 0.1))
      } else {
        // 自适应模式：以明暗与饱和度层次为主导，精准拆分剪影与细部
        const maxC = Math.max(r, g, b) / 255
        const minC = Math.min(r, g, b) / 255
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0
        depth[idx] = Math.min(1, Math.max(0, (1 - lum) * 0.72 + sat * 0.18 + ny * 0.1))
      }
    }
  }

  return { depth, alpha }
}

/**
 * 纸雕灯多模式分层服务类。
 */
export class LayerSplitterService {
  async split(options: SplitLayersOptions): Promise<SplitLayersResult> {
    const { pattern, mode, depthMapDataUrl, preferBackend = true } = options
    const targetCount = mode === 'single' ? 1 : Math.max(2, Math.min(5, options.layerCount ?? 3))

    // 单层纸雕灯：优先沿用平滑矢量 SVG 掩码，若缺失则现场转换
    if (mode === 'single') {
      const svgDataUrl =
        pattern.svgDataUrl ?? (await vectorizeMaskToSvg(pattern.maskDataUrl, { traceMaxSide: 800, simplifyEpsilon: 0.75, denoise: false })).svgDataUrl
      return {
        layers: [
          {
            id: 'lamp_layer_0',
            name: pickLayerLabel(0, 1),
            depthIndex: 0,
            maskDataUrl: pattern.maskDataUrl,
            svgDataUrl,
            translucency: 0.9,
            visible: true,
          },
        ],
        backendUsed: false,
        note: '单层纸雕模式：已转换为平滑矢量 SVG 轮廓渲染',
      }
    }

    // 优先尝试后端分层算法接口（仅在后端已真正实现时采用，并自动转为平滑矢量 SVG）
    if (preferBackend) {
      try {
        const inputType = pattern.inputType ?? 'papercut'
        const res = await api.splitLayers({
          inputType, mode, nLayers: targetCount, preset: options.preset,
          maskDataUrl: inputType === 'image' ? undefined : pattern.maskDataUrl,
          originalDataUrl: inputType === 'image' ? pattern.originalDataUrl : pattern.referenceUrl,
          depthMapDataUrl: mode === 'depth' ? depthMapDataUrl : undefined,
        })
        if (!res.stubbed && res.layers.length >= 1) {
          const vectorizedLayers = await Promise.all(
            res.layers.map(async (l, idx) => {
              const vec = await vectorizeMaskToSvg(l.maskDataUrl, { traceMaxSide: 640, simplifyEpsilon: 0.9 })
              return {
                id: l.layerId || `lamp_layer_${idx}`,
                name: l.name || pickLayerLabel(idx, res.layers.length),
                depthIndex: idx,
                maskDataUrl: l.maskDataUrl,
                svgDataUrl: vec.svgDataUrl,
                translucency: 1 - (idx / Math.max(1, res.layers.length - 1)) * 0.55,
                visible: true,
              }
            }),
          )
          return {
            layers: vectorizedLayers,
            backendUsed: true,
            note: `${res.note || `已调用后端算法拆分为 ${res.layers.length} 层`} · 已矢量 SVG 抗锯齿平滑`,
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('422')) {
          throw new Error(error.message.match(/"detail":"([^"]+)"/)?.[1] ?? '请检查分层输入')
        }
        console.warn('分层服务不可用，使用本地算法', error)
      }
    }

    const fallback = await this.splitLocally(pattern, mode, targetCount, mode === 'depth' ? depthMapDataUrl : undefined)
    return { ...fallback, note: '本地回退 · ' + fallback.note }
  }

  /**
   * 前端高质量多层分层引擎：
   * 利用累积深度切片（越靠后的纸层保留更大支撑区域，越靠前的纸层只保留近景剪影并留出窗框），
   * 保证真实纸雕灯叠放时既有通透背光开口，又不会出现整块遮死或悬浮孤岛。
   */
  private async splitLocally(
    pattern: NormalizedPattern,
    mode: LampLayerMode,
    count: number,
    depthMapDataUrl?: string,
  ): Promise<SplitLayersResult> {
    const w = Math.min(560, pattern.width)
    const h = Math.max(16, Math.round(w / pattern.aspectRatio))

    // 读取原图深度场 & 二值掩码
    const { depth, alpha } = await buildDepthField(pattern.originalDataUrl, depthMapDataUrl, mode, w, h)
    const maskImg = await loadHtmlImage(pattern.maskDataUrl)
    const maskCanvas = document.createElement('canvas')
    maskCanvas.width = w
    maskCanvas.height = h
    const mctx = maskCanvas.getContext('2d')!
    mctx.drawImage(maskImg, 0, 0, w, h)
    const maskPx = mctx.getImageData(0, 0, w, h).data

    // 计算有效像素的深度分位数，让每层面积比例均衡自然
    const samples: number[] = []
    for (let i = 0; i < w * h; i += 2) {
      if (alpha[i] > 80) samples.push(depth[i])
    }
    samples.sort((a, b) => a - b)
    const quantile = (q: number) => {
      if (samples.length === 0) return q
      return samples[Math.min(samples.length - 1, Math.floor(q * samples.length))]
    }

    const layers: LampPaperLayer[] = []
    const borderPx = Math.max(8, Math.round(Math.min(w, h) * 0.036))

    for (let k = 0; k < count; k++) {
      // k = 0 最远层（切出较大透光天空/留白，保留连绵背景）；k = count-1 最近层（深色剪影主体 + 外围画框）
      const t = k / Math.max(1, count - 1) // 0 -> 1
      const thresh = quantile(0.24 + t * 0.44)

      const lc = document.createElement('canvas')
      lc.width = w
      lc.height = h
      const lctx = lc.getContext('2d')!
      const out = lctx.createImageData(w, h)

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x
          const inFrameRim =
            x < borderPx || x >= w - borderPx || y < borderPx || y >= h - borderPx

          const isOriginalPaper = maskPx[i * 4] > 127
          const hasAlpha = alpha[i] > 90

          let solid = false
          if (inFrameRim) {
            // 每层外沿保留真实装框卡纸边，保证装入灯箱不散架
            solid = true
          } else if (hasAlpha) {
            if (k === 0) {
              // 远景层：柔和承托远景区域，并在上部留出通透背光窗
              solid = depth[i] >= thresh * 0.85 || (isOriginalPaper && y > h * 0.56)
            } else if (k === count - 1) {
              // 最近前景层：保留最深主体剪影，其余全部镂空透出中后景光晕
              solid = depth[i] >= thresh && (isOriginalPaper || depth[i] >= quantile(0.76))
            } else {
              // 中景层：保留核心构图与主体细节
              solid = depth[i] >= thresh || (isOriginalPaper && depth[i] >= quantile(0.4))
            }
          }

          const v = solid ? 255 : 0
          out.data[i * 4] = v
          out.data[i * 4 + 1] = v
          out.data[i * 4 + 2] = v
          out.data[i * 4 + 3] = 255
        }
      }

      lctx.putImageData(out, 0, 0)
      // 关键优化：对每个像素阈值切片执行 Marching Squares + 保角贝塞尔 SVG 矢量化，彻底消除像素阶梯锯齿
      const vec = vectorizeCanvasMaskSync(lc, {
        traceMaxSide: 300,
        simplifyEpsilon: 1.2,
      })
      layers.push({
        id: `lamp_layer_${k}`,
        name: pickLayerLabel(k, count),
        depthIndex: k,
        maskDataUrl: lc.toDataURL('image/png'),
        svgDataUrl: vec.svgDataUrl,
        translucency: Number((1.05 - t * 0.55).toFixed(2)),
        visible: true,
      })
    }

    return {
      layers,
      backendUsed: false,
      note:
        mode === 'depth'
          ? depthMapDataUrl
            ? `已按自定义深度图拆分为 ${count} 层并完成 SVG 矢量平滑`
            : `已按景深估计拆分为 ${count} 层并完成 SVG 矢量平滑`
          : `已按自适应明暗结构拆分为 ${count} 层并完成 SVG 矢量平滑`,
    }
  }
}

export const layerSplitterService = new LayerSplitterService()

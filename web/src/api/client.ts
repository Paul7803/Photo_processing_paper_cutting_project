/**
 * 后端调用的唯一出口。组件里不要直接 fetch。
 * 新增后端能力时，在这里加一个函数即可。
 */

import type {
  AnimateResponse,
  BridgeResponse,
  FoldUnfoldResponse,
  GlyphFontOption,
  HealthResponse,
  PngExportResponse,
  Point,
  Report,
  SplitResponse,
  SplitRequest,
  SvgExportResponse,
  SwingTarget,
  TransformParams,
  TransformResponse,
} from '../types/project'

const BASE = import.meta.env.VITE_API_BASE ?? ''

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = text
    try {
      const body = JSON.parse(text)
      if (typeof body.detail === 'string') detail = body.detail
      else if (Array.isArray(body.detail)) {
        detail = body.detail
          .map((item: { loc?: (string | number)[]; msg?: string }) => {
            const field = item.loc?.filter((part) => part !== 'body').join('.') ?? ''
            return item.msg ? `${field ? `${field}: ` : ''}${item.msg}` : JSON.stringify(item)
          })
          .join('; ')
      }
    } catch { /* Proxy errors may be plain text. */ }
    throw new Error(detail || `${res.status} ${res.statusText}`)
  }
  return (await res.json()) as T
}

function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),

  // ---- 变换 ----
  previewSubject: (imageDataUrl: string, params: Pick<TransformParams, "mode" | "extraction" | "guides">, signal: AbortSignal) =>
    post<{ overlay: string, empty: boolean }>('/api/transform/photo/subject', { imageDataUrl, params }, signal),
  transformPhoto: (imageDataUrl: string, params: TransformParams, signal?: AbortSignal) =>
    post<TransformResponse>('/api/transform/photo', { imageDataUrl, params }, signal),
  transformText: (prompt: string, params: TransformParams) =>
    post<TransformResponse>('/api/transform/text', { prompt, params }),
  listGlyphFonts: () => request<GlyphFontOption[]>('/api/transform/fonts'),
  transformGlyph: (text: string, font: string, params: TransformParams, signal?: AbortSignal) =>
    post<TransformResponse>('/api/transform/glyph', { text, font, params }, signal),

  // ---- 工作台 ----
  unfold: (sectorMaskDataUrl: string, n: number, size: number) =>
    post<FoldUnfoldResponse>('/api/fold/unfold', { sectorMaskDataUrl, n, size }),
  analyze: (maskDataUrl: string, minWidthPx: number) =>
    post<Report>('/api/manufact/analyze', { maskDataUrl, minWidthPx }),
  bridge: (maskDataUrl: string, minWidthPx: number) =>
    post<BridgeResponse>('/api/manufact/bridge', { maskDataUrl, minWidthPx }),

  // ---- 展示 ----
  splitLayers: (input: SplitRequest | string, nLayers = 3) =>
    post<SplitResponse>('/api/layers/split',
      typeof input === 'string' ? { maskDataUrl: input, nLayers } : input),
  animateFrames: (args: {
    maskDataUrl: string
    pins: Point[]
    targets: SwingTarget[]
    nFrames: number
    fps: number
  }) => post<AnimateResponse>('/api/animate/frames', args),

  // ---- 导出 ----
  exportSvg: (maskDataUrl: string, pxPerMm: number, paperColor: string) =>
    post<SvgExportResponse>('/api/export/svg', { maskDataUrl, pxPerMm, paperColor }),
  exportPng: (maskDataUrl: string, paperColor: string, scale: number) =>
    post<PngExportResponse>('/api/export/png', { maskDataUrl, paperColor, scale }),
}

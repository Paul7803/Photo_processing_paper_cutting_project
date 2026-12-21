/**
 * 剪纸作品高速缩略图组件（带内存 LRU 缓存）。
 * 将灰度掩码按纸色渲染为 160px 透明底剪纸 PNG，供工作台托盘与下游应用选择器流畅展示多张作品。
 */

import { useEffect, useState } from 'react'
import { DEFAULT_PAPER_COLOR, type Project } from '../types/project'

const THUMB_SIZE = 160
const MAX_CACHE = 96
const thumbCache = new Map<string, string>()

function cacheKey(maskDataUrl: string, color: string): string {
  const tail = maskDataUrl.length > 96 ? maskDataUrl.slice(-96) : maskDataUrl
  const head = maskDataUrl.slice(0, 48)
  return `${maskDataUrl.length}|${head}|${tail}|${color.toLowerCase()}`
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b]
    }
  }
  return [200, 16, 46]
}

async function renderThumb(maskDataUrl: string, paperColor: string): Promise<string> {
  const key = cacheKey(maskDataUrl, paperColor)
  const hit = thumbCache.get(key)
  if (hit) {
    // 刷新 LRU 顺序
    thumbCache.delete(key)
    thumbCache.set(key, hit)
    return hit
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('缩略图加载失败'))
    el.src = maskDataUrl
  })

  const natW = Math.max(1, img.naturalWidth || THUMB_SIZE)
  const natH = Math.max(1, img.naturalHeight || THUMB_SIZE)
  const scale = Math.min(1, THUMB_SIZE / Math.max(natW, natH))
  const w = Math.max(16, Math.round(natW * scale))
  const h = Math.max(16, Math.round(natH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return maskDataUrl
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h)
  const [r, g, b] = parseHexRgb(paperColor)
  const px = data.data
  for (let i = 0; i < w * h; i++) {
    const on = px[i * 4] > 127
    px[i * 4] = r
    px[i * 4 + 1] = g
    px[i * 4 + 2] = b
    px[i * 4 + 3] = on ? 255 : 0
  }
  ctx.putImageData(data, 0, 0)
  const out = canvas.toDataURL('image/png')

  if (thumbCache.size >= MAX_CACHE) {
    const oldest = thumbCache.keys().next().value
    if (oldest !== undefined) thumbCache.delete(oldest)
  }
  thumbCache.set(key, out)
  return out
}

export function sourceKindLabel(kind: Project['meta']['source']['kind']): string {
  switch (kind) {
    case 'photo':
      return '照片'
    case 'glyph':
      return '汉字'
    case 'design':
      return '花样'
    case 'scratch':
      return '自绘'
    case 'text':
      return '文字'
    default:
      return '剪纸'
  }
}

export function WorkbenchThumb({
  maskDataUrl,
  paperColor = DEFAULT_PAPER_COLOR,
  alt = '',
  className = '',
}: {
  maskDataUrl: string
  paperColor?: string
  alt?: string
  className?: string
}) {
  const key = cacheKey(maskDataUrl, paperColor)
  const cached = thumbCache.get(key)
  const [src, setSrc] = useState<string | null>(cached ?? null)

  useEffect(() => {
    const immediate = thumbCache.get(key)
    if (immediate) {
      setSrc(immediate)
      return
    }
    let cancelled = false
    void renderThumb(maskDataUrl, paperColor)
      .then((url) => {
        if (!cancelled) setSrc(url)
      })
      .catch(() => {
        if (!cancelled) setSrc(null)
      })
    return () => {
      cancelled = true
    }
  }, [key, maskDataUrl, paperColor])

  if (!src) {
    return (
      <div
        className={`flex items-center justify-center bg-[#f5efe6] text-[10px] text-[#8d7660] ${className}`}
      >
        …
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={`bg-[#f5efe6] object-contain ${className}`}
    />
  )
}

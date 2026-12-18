/**
 * 动态 GIF 帧播放器（GifFramePlayer）。
 *
 * 用于在 Three.js 3D 展板 CanvasTexture 中实时播放用户导入的 `.gif` 文件，
 * 同时支持为内置示例渲染雅致的程序化剪纸微动画。
 * - 优先使用现代浏览器原生 `ImageDecoder` API 解码 GIF 每一帧与真实延时；
 * - 若环境不支持 `ImageDecoder`，优雅回退到静态图像帧，并在 2D 特写展板由原生 <img> 完整播放动画。
 */

import type { AnimatedCutItem } from '../types'
import { loadHtmlImage } from '../input/PatternInputAdapter'

interface DecodedFrame {
  canvas: HTMLCanvasElement
  durationMs: number
}

interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } }
  decode: (opts: { frameIndex: number }) => Promise<{
    image: CanvasImageSource & { duration?: number; close?: () => void }
  }>
  close: () => void
}

/**
 * 单个 GIF 或程序化剪纸动画的纹理播放控制器。
 */
export class GifFramePlayer {
  readonly item: AnimatedCutItem
  readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private frames: DecodedFrame[] = []
  private currentFrame = 0
  private elapsedMs = 0
  private disposed = false

  constructor(item: AnimatedCutItem, maxSide = 320) {
    this.item = item
    const ratio = item.aspectRatio || 1
    this.canvas = document.createElement('canvas')
    this.canvas.width = ratio >= 1 ? maxSide : Math.max(96, Math.round(maxSide * ratio))
    this.canvas.height = ratio >= 1 ? Math.max(96, Math.round(maxSide / ratio)) : maxSide
    this.ctx = this.canvas.getContext('2d')!

    if (!item.proceduralPreset && item.gifDataUrl) {
      void this.decodeGif(item.gifDataUrl)
    } else {
      this.drawProceduralFrame(0)
    }
  }

  /** 尝试利用 WebCodecs ImageDecoder 解码真实 GIF 帧序列 */
  private async decodeGif(dataUrl: string): Promise<void> {
    try {
      const WinWithDecoder = window as unknown as {
        ImageDecoder?: new (init: { data: BufferSource; type: string }) => ImageDecoderLike
      }

      if (WinWithDecoder.ImageDecoder && dataUrl.startsWith('data:image/gif')) {
        const res = await fetch(dataUrl)
        const buf = await res.arrayBuffer()
        const decoder = new WinWithDecoder.ImageDecoder({ data: buf, type: 'image/gif' })
        await decoder.tracks.ready
        const count = Math.min(60, decoder.tracks.selectedTrack?.frameCount ?? 1)
        const decoded: DecodedFrame[] = []

        for (let i = 0; i < count; i++) {
          if (this.disposed) break
          const { image } = await decoder.decode({ frameIndex: i })
          const fc = document.createElement('canvas')
          fc.width = this.canvas.width
          fc.height = this.canvas.height
          const fctx = fc.getContext('2d')!
          fctx.drawImage(image, 0, 0, fc.width, fc.height)
          const durationMs = Math.max(40, Math.round((image.duration ?? 100_000) / 1000))
          image.close?.()
          decoded.push({ canvas: fc, durationMs })
        }
        decoder.close()
        if (!this.disposed && decoded.length > 0) {
          this.frames = decoded
          this.blitFrame(0)
          return
        }
      }

      // 回退：直接加载首帧图像
      const img = await loadHtmlImage(dataUrl)
      if (this.disposed) return
      const fc = document.createElement('canvas')
      fc.width = this.canvas.width
      fc.height = this.canvas.height
      const fctx = fc.getContext('2d')!
      fctx.drawImage(img, 0, 0, fc.width, fc.height)
      this.frames = [{ canvas: fc, durationMs: 1000 }]
      this.blitFrame(0)
    } catch {
      // 解码失败时绘制雅致占位底纹
      this.drawProceduralFrame(0)
    }
  }

  private blitFrame(index: number): void {
    const frame = this.frames[index]
    if (!frame) return
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.ctx.drawImage(frame.canvas, 0, 0, this.canvas.width, this.canvas.height)
  }

  /**
   * 推进动画时间（返回 true 表示画布内容已更新，需要刷新 Three.js 纹理）。
   */
  update(deltaSeconds: number, totalTime: number): boolean {
    if (this.disposed) return false

    if (this.item.proceduralPreset) {
      this.elapsedMs += deltaSeconds * 1000
      if (this.elapsedMs < 50) return false
      this.elapsedMs %= 50
      this.drawProceduralFrame(totalTime)
      return true
    }

    if (this.frames.length <= 1) return false

    this.elapsedMs += deltaSeconds * 1000
    const current = this.frames[this.currentFrame]
    if (this.elapsedMs >= current.durationMs) {
      this.elapsedMs %= current.durationMs
      this.currentFrame = (this.currentFrame + 1) % this.frames.length
      this.blitFrame(this.currentFrame)
      return true
    }
    return false
  }

  /** 绘制内置中式剪纸微动示例（供初始展板展示与演示） */
  private drawProceduralFrame(t: number): void {
    const w = this.canvas.width
    const h = this.canvas.height
    const ctx = this.ctx
    const cx = w / 2
    const cy = h / 2

    // 宣纸米底 + 细红框
    ctx.fillStyle = '#f3eadb'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = 'rgba(182, 34, 28, 0.25)'
    ctx.lineWidth = 3
    ctx.strokeRect(8, 8, w - 16, h - 16)

    ctx.save()
    ctx.fillStyle = '#c4241e'
    ctx.strokeStyle = '#c4241e'
    ctx.lineCap = 'round'

    const preset = this.item.proceduralPreset ?? 'butterfly'
    if (preset === 'butterfly') {
      const flap = 0.58 + 0.42 * Math.abs(Math.sin(t * 3.4))
      const bob = Math.sin(t * 2.1) * h * 0.04
      ctx.translate(cx, cy + bob)
      for (const side of [-1, 1]) {
        ctx.save()
        ctx.scale(side * flap, 1)
        ctx.beginPath()
        ctx.moveTo(0, -4)
        ctx.bezierCurveTo(w * 0.22, -h * 0.34, w * 0.4, -h * 0.14, w * 0.28, h * 0.04)
        ctx.bezierCurveTo(w * 0.16, h * 0.06, w * 0.08, h * 0.02, 0, 2)
        ctx.fill()

        ctx.beginPath()
        ctx.moveTo(0, 4)
        ctx.bezierCurveTo(w * 0.24, h * 0.06, w * 0.26, h * 0.28, w * 0.08, h * 0.28)
        ctx.bezierCurveTo(w * 0.02, h * 0.22, 0, h * 0.12, 0, 4)
        ctx.fill()

        // 翅面月牙镂空
        ctx.fillStyle = '#f3eadb'
        ctx.beginPath()
        ctx.arc(w * 0.17, -h * 0.11, w * 0.045, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#c4241e'
        ctx.restore()
      }
      ctx.fillRect(-3, -h * 0.16, 6, h * 0.34)
    } else if (preset === 'lantern-sway') {
      const sway = Math.sin(t * 2.0) * 0.14
      ctx.translate(cx, h * 0.14)
      ctx.rotate(sway)
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, h * 0.14)
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(0, h * 0.36, w * 0.24, h * 0.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#f3eadb'
      ctx.lineWidth = 2.5
      for (const rx of [-0.11, 0, 0.11]) {
        ctx.beginPath()
        ctx.ellipse(0, h * 0.36, Math.abs(rx) * w + 2, h * 0.19, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      // 摇曳灯穗
      ctx.strokeStyle = '#c4241e'
      ctx.lineWidth = 3
      for (const ox of [-8, 0, 8]) {
        ctx.beginPath()
        ctx.moveTo(ox * 0.5, h * 0.56)
        ctx.quadraticCurveTo(ox + Math.sin(t * 3.2) * 8, h * 0.68, ox * 1.1 + Math.sin(t * 2.5) * 12, h * 0.78)
        ctx.stroke()
      }
    } else if (preset === 'lotus-bloom') {
      const bloom = 0.84 + 0.16 * Math.sin(t * 2.2)
      ctx.translate(cx, cy + h * 0.06)
      ctx.scale(bloom, bloom)
      const petals = 8
      for (let i = 0; i < petals; i++) {
        ctx.save()
        ctx.rotate((i / petals) * Math.PI * 2 + Math.sin(t * 0.8) * 0.08)
        ctx.beginPath()
        ctx.ellipse(0, -h * 0.21, w * 0.08, h * 0.18, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      ctx.fillStyle = '#f3eadb'
      ctx.beginPath()
      ctx.arc(0, 0, w * 0.08, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#c4241e'
      ctx.beginPath()
      ctx.arc(0, 0, w * 0.04, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // crane-flight
      const wing = Math.sin(t * 3.0) * h * 0.12
      const glide = Math.sin(t * 1.4) * w * 0.05
      ctx.translate(cx + glide, cy)
      ctx.beginPath()
      ctx.moveTo(-w * 0.34, wing * 0.4)
      ctx.quadraticCurveTo(-w * 0.08, -h * 0.24 - wing, w * 0.06, -h * 0.02)
      ctx.quadraticCurveTo(w * 0.2, -h * 0.2 + wing * 0.6, w * 0.34, -h * 0.04)
      ctx.quadraticCurveTo(w * 0.12, h * 0.08, 0, h * 0.14)
      ctx.quadraticCurveTo(-w * 0.14, h * 0.08, -w * 0.34, wing * 0.4)
      ctx.fill()
    }
    ctx.restore()
  }

  dispose(): void {
    this.disposed = true
    this.frames = []
  }
}

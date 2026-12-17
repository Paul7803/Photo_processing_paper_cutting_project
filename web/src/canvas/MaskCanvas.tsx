/**
 * 掩码画布：渲染 + 视图（平移/缩放）+ 指针事件分发。
 *
 * 这里**不放任何工具算法**：工具逻辑全部在 tools.ts 里，
 * 画布只负责把指针事件换算成掩码坐标并交给当前工具。
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { DEFAULT_PAPER_COLOR, type Layer } from '../types/project'
import { maskFromDataUrl, maskToDataUrl, maskToImageData, type MaskBuffer } from '../lib/mask'
import { translateMask } from './maskOps'
import type { Tool, ToolContext } from './tools'

export interface MaskCanvasHandle {
  /** 取当前活动图层的掩码缓冲（只读用途：分析/导出）。 */
  getBuffer: () => (MaskBuffer & { layerId: string }) | null
  /** 触发一次性工具动作（旋转/展开…）。 */
  applyTool: () => void
  /** 实时预览整体平移（不修改底层掩码、不进入撤销栈）。 */
  previewTranslate: (dx: number, dy: number) => void
  /** 提交平移为单次操作（dx=0 且 dy=0 时仅清除预览）。 */
  commitTranslate: (dx: number, dy: number) => void
  /** 取消平移预览并恢复原状。 */
  cancelTranslate: () => void
  redraw: () => void
}

interface Props {
  layers: Layer[]
  activeLayerId: string | null
  tool: Tool | null
  toolParams: Record<string, unknown>
  onMaskChange: (layerId: string, maskDataUrl: string) => void
  onOp: (label: string, params?: Record<string, unknown>) => void
  onCommit: () => void
  readOnly?: boolean
}

const MIN_SCALE = 0.1
const MAX_SCALE = 8

export const MaskCanvas = forwardRef<MaskCanvasHandle, Props>(function MaskCanvas(
  { layers, activeLayerId, tool, toolParams, onMaskChange, onOp, onCommit, readOnly = false },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)
  const offscreenMetaRef = useRef<{ dataUrl: string; color: string; width: number; height: number } | null>(null)
  const bufferRef = useRef<(MaskBuffer & { layerId: string; dataUrl: string }) | null>(null)
  const translatePreviewRef = useRef<{ dx: number; dy: number } | null>(null)
  const viewRef = useRef({ scale: 1, ox: 0, oy: 0 })
  const dragRef = useRef<{ mode: 'pan' | 'tool'; x: number; y: number } | null>(null)
  const fittedLayerRef = useRef<string | null>(null)
  const toolRef = useRef(tool)
  const toolParamsRef = useRef(toolParams)
  toolRef.current = tool
  toolParamsRef.current = toolParams

  const active = layers.find((l) => l.layerId === activeLayerId) ?? layers[0] ?? null
  const color = active?.paperColor ?? DEFAULT_PAPER_COLOR

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#1b1714'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    const buf = bufferRef.current
    if (!buf) {
      ctx.fillStyle = '#7a6f66'
      ctx.font = '14px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('尚无图层：请先在"① 输入"阶段生成剪纸', canvas.width / 2, canvas.height / 2)
      return
    }

    let off = offscreenRef.current
    if (!off) {
      off = document.createElement('canvas')
      offscreenRef.current = off
    }
    if (off.width !== buf.width || off.height !== buf.height) {
      off.width = buf.width
      off.height = buf.height
      offscreenMetaRef.current = null
    }
    const preview = translatePreviewRef.current
    const cached = offscreenMetaRef.current
    const canReuseOffscreen =
      preview !== null &&
      cached !== null &&
      cached.dataUrl === buf.dataUrl &&
      cached.color === color &&
      cached.width === buf.width &&
      cached.height === buf.height

    if (!canReuseOffscreen) {
      off.getContext('2d')?.putImageData(maskToImageData(buf, color), 0, 0)
      offscreenMetaRef.current = {
        dataUrl: buf.dataUrl,
        color,
        width: buf.width,
        height: buf.height,
      }
    }

    const v = viewRef.current
    ctx.save()
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.scale, v.scale)
    ctx.fillStyle = '#f5efe6'
    ctx.fillRect(0, 0, buf.width, buf.height)
    ctx.imageSmoothingEnabled = false
    if (preview) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, buf.width, buf.height)
      ctx.clip()
      ctx.drawImage(off, Math.round(preview.dx), Math.round(preview.dy))
      ctx.restore()
    } else {
      ctx.drawImage(off, 0, 0)
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'
    ctx.lineWidth = 1 / v.scale
    ctx.strokeRect(0, 0, buf.width, buf.height)
    toolRef.current?.renderOverlay?.(ctx, buf.width, buf.height, toolParamsRef.current, v.scale)
    ctx.restore()
  }, [color])

  // 切换工具或调整参数时刷新辅助参考线（如折痕扇区预览）
  useEffect(() => {
    draw()
  }, [tool, toolParams, draw])

  const fitView = useCallback(() => {
    const canvas = canvasRef.current
    const buf = bufferRef.current
    if (!canvas || !buf) return
    const scale = Math.min(canvas.width / buf.width, canvas.height / buf.height) * 0.9
    viewRef.current = {
      scale,
      ox: (canvas.width - buf.width * scale) / 2,
      oy: (canvas.height - buf.height * scale) / 2,
    }
  }, [])

  // 活动图层或其掩码变化时，重新解码到本地缓冲
  useEffect(() => {
    let cancelled = false
    translatePreviewRef.current = null
    if (!active) {
      bufferRef.current = null
      offscreenMetaRef.current = null
      draw()
      return
    }
    const layerId = active.layerId
    const dataUrl = active.maskDataUrl
    // 若本地缓冲刚刚提交并已同步为同一快照，无需重复异步解码 PNG
    if (
      bufferRef.current &&
      bufferRef.current.layerId === layerId &&
      bufferRef.current.dataUrl === dataUrl
    ) {
      draw()
      return
    }
    maskFromDataUrl(dataUrl)
      .then((buf) => {
        if (cancelled) return
        bufferRef.current = { ...buf, layerId, dataUrl }
        offscreenMetaRef.current = null
        if (fittedLayerRef.current !== layerId) {
          fittedLayerRef.current = layerId
          fitView()
        }
        draw()
      })
      .catch((err) => console.error(err))
    return () => {
      cancelled = true
    }
  }, [active?.layerId, active?.maskDataUrl, draw, fitView])

  // 画布尺寸跟随容器
  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return
    const observer = new ResizeObserver(() => {
      canvas.width = container.clientWidth
      canvas.height = container.clientHeight
      draw()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [draw])

  // 滚轮缩放（需非 passive 才能阻止页面滚动）
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = viewRef.current
      const rect = el.getBoundingClientRect()
      const cx = e.clientX - rect.left
      const cy = e.clientY - rect.top
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))
      const ratio = next / v.scale
      viewRef.current = {
        scale: next,
        ox: cx - (cx - v.ox) * ratio,
        oy: cy - (cy - v.oy) * ratio,
      }
      draw()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [draw])

  const makeContext = (point: { x: number; y: number } | null): ToolContext | null => {
    const buf = bufferRef.current
    if (!buf) return null
    return {
      mask: buf.mask,
      width: buf.width,
      height: buf.height,
      snapshotKey: buf.dataUrl,
      point,
      params: toolParams,
      log: (label, params) => onOp(label, params),
      commit: () => {
        onCommit()
        const nextUrl = maskToDataUrl(buf)
        buf.dataUrl = nextUrl
        offscreenMetaRef.current = null
        onMaskChange(buf.layerId, nextUrl)
        return nextUrl
      },
      setTranslatePreview: (dx, dy) => {
        translatePreviewRef.current = { dx, dy }
        draw()
      },
      clearTranslatePreview: () => {
        translatePreviewRef.current = null
        draw()
      },
      redraw: draw,
    }
  }

  const toMaskPoint = (e: React.PointerEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const v = viewRef.current
    return {
      x: (e.clientX - rect.left - v.ox) / v.scale,
      y: (e.clientY - rect.top - v.oy) / v.scale,
    }
  }

  const handlePointerDown = (e: React.PointerEvent) => {
    const useTool = !readOnly && tool && tool.id !== 'view.pan' && e.button === 0
    if (useTool) {
      dragRef.current = { mode: 'tool', x: e.clientX, y: e.clientY }
      const ctx = makeContext(toMaskPoint(e))
      if (ctx) tool.onPointerDown?.(ctx)
    } else {
      dragRef.current = { mode: 'pan', x: e.clientX, y: e.clientY }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.mode === 'pan') {
      const v = viewRef.current
      viewRef.current = {
        ...v,
        ox: v.ox + (e.clientX - drag.x),
        oy: v.oy + (e.clientY - drag.y),
      }
      drag.x = e.clientX
      drag.y = e.clientY
      draw()
      return
    }
    const ctx = makeContext(toMaskPoint(e))
    if (ctx) {
      tool?.onPointerMove?.(ctx)
      draw()
    }
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (drag?.mode === 'tool') {
      const ctx = makeContext(toMaskPoint(e))
      if (ctx) tool?.onPointerUp?.(ctx)
      draw()
    }
  }

  const handlePointerCancel = (e: React.PointerEvent) => {
    const drag = dragRef.current
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (drag?.mode === 'tool') {
      const ctx = makeContext(toMaskPoint(e))
      if (ctx) {
        if (tool?.onPointerCancel) {
          tool.onPointerCancel(ctx)
        } else {
          tool?.onPointerUp?.(ctx)
        }
      }
      draw()
    } else if (translatePreviewRef.current) {
      translatePreviewRef.current = null
      draw()
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      getBuffer: () => bufferRef.current,
      applyTool: () => {
        if (!tool?.onApply) return
        const ctx = makeContext(null)
        if (ctx) tool.onApply(ctx)
        draw()
      },
      previewTranslate: (dx: number, dy: number) => {
        if (!bufferRef.current) return
        translatePreviewRef.current = { dx: Math.round(dx), dy: Math.round(dy) }
        draw()
      },
      commitTranslate: (dx: number, dy: number) => {
        translatePreviewRef.current = null
        const buf = bufferRef.current
        if (!buf) return
        const ix = Math.round(dx)
        const iy = Math.round(dy)
        if (ix === 0 && iy === 0) {
          draw()
          return
        }
        translateMask(buf.mask, buf.width, buf.height, ix, iy)
        onCommit()
        const nextUrl = maskToDataUrl(buf)
        buf.dataUrl = nextUrl
        offscreenMetaRef.current = null
        onMaskChange(buf.layerId, nextUrl)
        onOp(`平移 (${ix}, ${iy})`, { dx: ix, dy: iy })
        draw()
      },
      cancelTranslate: () => {
        if (!translatePreviewRef.current) return
        translatePreviewRef.current = null
        draw()
      },
      redraw: draw,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw, tool, toolParams, onCommit, onMaskChange, onOp],
  )

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="剪纸画布"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        className="h-full w-full cursor-crosshair touch-none"
      />
    </div>
  )
})

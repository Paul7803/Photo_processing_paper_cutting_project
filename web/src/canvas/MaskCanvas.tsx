/**
 * 掩码画布：渲染 + 视图（平移/缩放）+ 指针事件分发。
 *
 * 这里**不放任何工具算法**：工具逻辑全部在 tools.ts 里，
 * 画布只负责把指针事件换算成掩码坐标并交给当前工具。
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { DEFAULT_PAPER_COLOR, type Layer } from '../types/project'
import { maskFromDataUrl, maskToDataUrl, maskToImageData, type MaskBuffer } from '../lib/mask'
import type { Tool, ToolContext } from './tools'

export interface MaskCanvasHandle {
  /** 取当前活动图层的掩码缓冲（只读用途：分析/导出）。 */
  getBuffer: () => (MaskBuffer & { layerId: string }) | null
  /** 触发一次性工具动作（旋转/平移/展开…）。 */
  applyTool: () => void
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
  const bufferRef = useRef<(MaskBuffer & { layerId: string }) | null>(null)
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
    }
    off.getContext('2d')?.putImageData(maskToImageData(buf, color), 0, 0)

    const v = viewRef.current
    ctx.save()
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.scale, v.scale)
    ctx.fillStyle = '#f5efe6'
    ctx.fillRect(0, 0, buf.width, buf.height)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(off, 0, 0)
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
    if (!active) {
      bufferRef.current = null
      draw()
      return
    }
    const layerId = active.layerId
    maskFromDataUrl(active.maskDataUrl)
      .then((buf) => {
        if (cancelled) return
        bufferRef.current = { ...buf, layerId }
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
      point,
      params: toolParams,
      log: (label, params) => onOp(label, params),
      commit: () => {
        onCommit()
        onMaskChange(buf.layerId, maskToDataUrl(buf))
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
      redraw: draw,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw, tool, toolParams],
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
        onPointerCancel={handlePointerUp}
        className="h-full w-full cursor-crosshair touch-none"
      />
    </div>
  )
})

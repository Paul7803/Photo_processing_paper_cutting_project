/**
 * 掩码画布：渲染 + 视图（平移/缩放）+ 指针事件分发。
 *
 * 这里**不放任何工具算法**：工具逻辑全部在 tools.ts 里，
 * 画布只负责把指针事件换算成掩码坐标并交给当前工具。
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { DEFAULT_PAPER_COLOR, type FoldState, type Layer } from '../types/project'
import { maskFromDataUrl, maskToDataUrl, maskToImageData, type MaskBuffer } from '../lib/mask'
import {
  applyFoldedSymmetryEdit,
  foldStartAngleRad,
  isPointInFoldSector,
  mapPointToFoldSectors,
  normalizeAngleDeg,
  normalizeFoldN,
  stampPattern,
  translateMask,
  type StampPattern,
} from './maskOps'
import { drawFoldGuides, type StampDraft, type Tool, type ToolContext } from './tools'

export interface MaskCanvasHandle {
  /** 取当前活动图层的掩码缓冲（只读用途：分析/导出）。 */
  getBuffer: () => (MaskBuffer & { layerId: string }) | null
  /** 触发一次性工具动作（旋转/折叠/展开…）。 */
  applyTool: () => void
  /** 将当前印章贴纸草稿正式盖到掩码上（含折叠态对称镜像），并写入撤销栈。 */
  commitStamp: (draft: StampDraft) => boolean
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
  fold?: FoldState
  onFoldChange?: (next: FoldState) => void
  stampDraft?: StampDraft | null
  onStampDraftChange?: (next: StampDraft | null) => void
  onMaskChange: (layerId: string, maskDataUrl: string) => void
  onOp: (label: string, params?: Record<string, unknown>) => void
  onCommit: () => void
  readOnly?: boolean
}

const DEFAULT_FOLD: FoldState = { enabled: false, n: 8, angleDeg: 0 }
const MIN_SCALE = 0.1
const MAX_SCALE = 8
const STAMP_MIN_SIZE = 16
const STAMP_MAX_SIZE = 260
const ROTATE_STEM_SCREEN_PX = 26
const HANDLE_HIT_SCREEN_PX = 12

type StampHitKind = 'rotate' | 'resize' | 'move' | 'outside'

function hitTestStampBox(
  pt: { x: number; y: number },
  draft: StampDraft,
  viewScale: number,
): StampHitKind {
  const rad = (draft.angle * Math.PI) / 180
  const cosA = Math.cos(-rad)
  const sinA = Math.sin(-rad)
  const dx = pt.x - draft.x
  const dy = pt.y - draft.y
  const lx = dx * cosA - dy * sinA
  const ly = dx * sinA + dy * cosA

  const half = draft.size / 2
  const hitR = HANDLE_HIT_SCREEN_PX / viewScale
  const rotY = -half - ROTATE_STEM_SCREEN_PX / viewScale

  if (Math.hypot(lx, ly - rotY) <= hitR * 1.25) return 'rotate'

  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    if (Math.hypot(lx - sx * half, ly - sy * half) <= hitR * 1.2) return 'resize'
  }

  if (Math.abs(lx) <= half && Math.abs(ly) <= half) return 'move'
  return 'outside'
}

export const MaskCanvas = forwardRef<MaskCanvasHandle, Props>(function MaskCanvas(
  {
    layers,
    activeLayerId,
    tool,
    toolParams,
    fold = DEFAULT_FOLD,
    onFoldChange,
    stampDraft = null,
    onStampDraftChange,
    onMaskChange,
    onOp,
    onCommit,
    readOnly = false,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)
  const offscreenMetaRef = useRef<{ dataUrl: string; color: string; width: number; height: number } | null>(null)
  const bufferRef = useRef<(MaskBuffer & { layerId: string; dataUrl: string }) | null>(null)
  const translatePreviewRef = useRef<{ dx: number; dy: number } | null>(null)
  const viewRef = useRef({ scale: 1, ox: 0, oy: 0 })
  const dragRef = useRef<
    | { mode: 'pan' | 'tool'; x: number; y: number }
    | { mode: 'stamp'; kind: 'move' | 'resize' | 'rotate'; grabX: number; grabY: number }
    | null
  >(null)
  const fittedLayerRef = useRef<string | null>(null)
  const stampPreviewCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement; padSize: number } | null>(null)
  const toolRef = useRef(tool)
  const toolParamsRef = useRef(toolParams)
  const foldRef = useRef(fold)
  const stampDraftRef = useRef(stampDraft)
  toolRef.current = tool
  toolParamsRef.current = toolParams
  foldRef.current = fold
  stampDraftRef.current = stampDraft

  const getStampPreview = useCallback((draft: StampDraft) => {
    const key = `${draft.pattern}|${draft.size}|${draft.density}|${draft.angle}`
    const cached = stampPreviewCacheRef.current
    if (cached && cached.key === key) return cached

    const padSize = Math.ceil(draft.size * 1.45) + 20
    const tmpMask = new Uint8Array(padSize * padSize)
    tmpMask.fill(255)
    const center = (padSize - 1) / 2
    stampPattern(tmpMask, padSize, padSize, center, center, draft.pattern, draft.size, draft.density, draft.angle)

    const canvas = document.createElement('canvas')
    canvas.width = padSize
    canvas.height = padSize
    const cctx = canvas.getContext('2d')
    if (cctx) {
      const imgData = cctx.createImageData(padSize, padSize)
      for (let i = 0; i < tmpMask.length; i++) {
        if (tmpMask[i] === 0) {
          imgData.data[i * 4] = 248
          imgData.data[i * 4 + 1] = 241
          imgData.data[i * 4 + 2] = 230
          imgData.data[i * 4 + 3] = 232
        }
      }
      cctx.putImageData(imgData, 0, 0)
    }

    const entry = { key, canvas, padSize }
    stampPreviewCacheRef.current = entry
    return entry
  }, [])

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
    const currentFold = foldRef.current
    ctx.save()
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.scale, v.scale)
    ctx.fillStyle = '#f5efe6'
    ctx.fillRect(0, 0, buf.width, buf.height)
    ctx.imageSmoothingEnabled = false

    const offsetX = preview ? Math.round(preview.dx) : 0
    const offsetY = preview ? Math.round(preview.dy) : 0

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, buf.width, buf.height)
    ctx.clip()

    if (currentFold.enabled) {
      // 折叠态：非主扇区半透明显示，可用主扇区保持 100% 不透明
      ctx.save()
      ctx.globalAlpha = 0.28
      ctx.drawImage(off, offsetX, offsetY)
      ctx.restore()

      const cx = buf.width / 2
      const cy = buf.height / 2
      const r = Math.hypot(buf.width, buf.height)
      const n = normalizeFoldN(currentFold.n)
      const startAngle = foldStartAngleRad(currentFold.angleDeg)
      const sectorAngle = (2 * Math.PI) / n
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.arc(cx, cy, r, startAngle, startAngle + sectorAngle)
      ctx.closePath()
      ctx.clip()
      ctx.drawImage(off, offsetX, offsetY)
      ctx.restore()
    } else {
      ctx.drawImage(off, offsetX, offsetY)
    }
    ctx.restore()

    ctx.strokeStyle = 'rgba(0,0,0,0.3)'
    ctx.lineWidth = 1 / v.scale
    ctx.strokeRect(0, 0, buf.width, buf.height)

    if (currentFold.enabled) {
      drawFoldGuides(ctx, buf.width, buf.height, currentFold.n, currentFold.angleDeg, v.scale)
    }

    // 纹样印章贴纸草稿：实时渲染纹样预览（折叠态同步渲染各折镜像）+ 可拖拽/缩放/旋转虚线框
    const activeStamp = stampDraftRef.current
    if (activeStamp) {
      const { canvas: previewCanvas, padSize } = getStampPreview(activeStamp)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, buf.width, buf.height)
      ctx.clip()

      // 先画主印章预览
      ctx.save()
      ctx.shadowColor = 'rgba(20, 14, 10, 0.35)'
      ctx.shadowBlur = 2.5 / v.scale
      ctx.drawImage(previewCanvas, activeStamp.x - padSize / 2, activeStamp.y - padSize / 2)
      ctx.restore()

      // 折叠状态下同步在其余 n-1 个半透明扇区预览对应镜像印章
      if (currentFold.enabled) {
        const n = normalizeFoldN(currentFold.n)
        const sectorAngle = (2 * Math.PI) / n
        const startAngle = foldStartAngleRad(currentFold.angleDeg)
        const centers = mapPointToFoldSectors(
          activeStamp.x,
          activeStamp.y,
          buf.width,
          buf.height,
          n,
          currentFold.angleDeg,
        )
        for (let k = 1; k < n; k++) {
          ctx.save()
          ctx.globalAlpha = 0.5
          ctx.translate(centers[k].x, centers[k].y)
          if (k % 2 === 0) {
            ctx.rotate(k * sectorAngle)
          } else {
            const axis = startAngle + ((k + 1) / 2) * sectorAngle
            ctx.rotate(axis)
            ctx.scale(1, -1)
            ctx.rotate(-axis)
          }
          ctx.drawImage(previewCanvas, -padSize / 2, -padSize / 2)
          ctx.restore()
        }
      }
      ctx.restore()

      // 绘制可交互虚线方框、四角缩放手柄与顶部旋转手柄
      const half = activeStamp.size / 2
      const rotStem = ROTATE_STEM_SCREEN_PX / v.scale
      const handleR = 5.5 / v.scale
      ctx.save()
      ctx.translate(activeStamp.x, activeStamp.y)
      ctx.rotate((activeStamp.angle * Math.PI) / 180)

      // 双层虚线框（暗底 + 亮线，在红纸与米白底上都清晰可见）
      ctx.setLineDash([6 / v.scale, 4 / v.scale])
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.65)'
      ctx.lineWidth = 2.5 / v.scale
      ctx.strokeRect(-half, -half, activeStamp.size, activeStamp.size)
      ctx.strokeStyle = '#fff5e6'
      ctx.lineWidth = 1.4 / v.scale
      ctx.strokeRect(-half, -half, activeStamp.size, activeStamp.size)

      // 顶部旋转连接杆
      ctx.setLineDash([])
      ctx.strokeStyle = '#fff5e6'
      ctx.lineWidth = 1.6 / v.scale
      ctx.beginPath()
      ctx.moveTo(0, -half)
      ctx.lineTo(0, -half - rotStem)
      ctx.stroke()

      // 顶部旋转圆形手柄
      ctx.beginPath()
      ctx.arc(0, -half - rotStem, handleR * 1.15, 0, Math.PI * 2)
      ctx.fillStyle = '#c8102e'
      ctx.fill()
      ctx.strokeStyle = '#fff5e6'
      ctx.lineWidth = 1.5 / v.scale
      ctx.stroke()

      // 四角缩放手柄
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const hx = sx * half
        const hy = sy * half
        ctx.fillStyle = '#fff5e6'
        ctx.strokeStyle = '#c8102e'
        ctx.lineWidth = 1.5 / v.scale
        ctx.fillRect(hx - handleR, hy - handleR, handleR * 2, handleR * 2)
        ctx.strokeRect(hx - handleR, hy - handleR, handleR * 2, handleR * 2)
      }

      // 中心十字点
      ctx.beginPath()
      ctx.arc(0, 0, 2.5 / v.scale, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(200, 16, 46, 0.85)'
      ctx.fill()
      ctx.restore()
    }

    toolRef.current?.renderOverlay?.(
      ctx,
      buf.width,
      buf.height,
      toolParamsRef.current,
      v.scale,
      currentFold,
    )
    ctx.restore()
  }, [color, getStampPreview])

  // 切换工具、调整参数、折叠状态或印章草稿变化时刷新画面与参考线
  useEffect(() => {
    draw()
  }, [tool, toolParams, fold, stampDraft, draw])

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
      fold: foldRef.current,
      setFold: (next) => {
        foldRef.current = next
        onFoldChange?.(next)
      },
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
    if (useTool && tool.id === 'cut.stamp') {
      const buf = bufferRef.current
      const pt = toMaskPoint(e)
      if (!buf || !pt) return

      const currentFold = foldRef.current
      const existing = stampDraftRef.current
      const v = viewRef.current

      if (existing) {
        const hit = hitTestStampBox(pt, existing, v.scale)
        if (hit === 'rotate') {
          dragRef.current = { mode: 'stamp', kind: 'rotate', grabX: 0, grabY: 0 }
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }
        if (hit === 'resize') {
          dragRef.current = { mode: 'stamp', kind: 'resize', grabX: 0, grabY: 0 }
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }
        if (hit === 'move') {
          dragRef.current = {
            mode: 'stamp',
            kind: 'move',
            grabX: pt.x - existing.x,
            grabY: pt.y - existing.y,
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }
      }

      // 在方框外点击：折叠态下忽略非主扇区点击；否则在点击处放置/移入新印章并允许直接拖动
      if (
        currentFold.enabled &&
        !isPointInFoldSector(pt.x, pt.y, buf.width, buf.height, currentFold.n, currentFold.angleDeg)
      ) {
        return
      }

      const params = toolParamsRef.current
      const next: StampDraft = existing
        ? { ...existing, x: Math.round(pt.x), y: Math.round(pt.y) }
        : {
            x: Math.round(pt.x),
            y: Math.round(pt.y),
            pattern: (typeof params.pattern === 'string' ? params.pattern : 'sawtooth') as StampPattern,
            size: Math.max(STAMP_MIN_SIZE, Math.min(STAMP_MAX_SIZE, Number(params.size) || 84)),
            density: Math.max(1, Math.min(10, Math.round(Number(params.density) || 3))),
            angle: normalizeAngleDeg(Number(params.angle) || 0),
          }
      stampDraftRef.current = next
      onStampDraftChange?.(next)
      dragRef.current = { mode: 'stamp', kind: 'move', grabX: 0, grabY: 0 }
      draw()
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }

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
    if (!drag) {
      const canvas = canvasRef.current
      const buf = bufferRef.current
      const currentFold = foldRef.current
      if (canvas) {
        if (!readOnly && tool?.id === 'cut.stamp' && buf) {
          const pt = toMaskPoint(e)
          const existing = stampDraftRef.current
          if (pt && existing) {
            const hit = hitTestStampBox(pt, existing, viewRef.current.scale)
            if (hit === 'rotate') {
              canvas.style.cursor = 'grab'
              return
            }
            if (hit === 'resize') {
              canvas.style.cursor = 'nwse-resize'
              return
            }
            if (hit === 'move') {
              canvas.style.cursor = 'move'
              return
            }
          }
          if (currentFold.enabled && pt) {
            const allowed = isPointInFoldSector(
              pt.x,
              pt.y,
              buf.width,
              buf.height,
              currentFold.n,
              currentFold.angleDeg,
            )
            canvas.style.cursor = allowed ? 'crosshair' : 'not-allowed'
            return
          }
          canvas.style.cursor = 'crosshair'
        } else if (!readOnly && currentFold.enabled && tool?.group === 'cut' && buf) {
          const pt = toMaskPoint(e)
          const allowed =
            pt !== null &&
            isPointInFoldSector(pt.x, pt.y, buf.width, buf.height, currentFold.n, currentFold.angleDeg)
          canvas.style.cursor = allowed ? 'crosshair' : 'not-allowed'
        } else {
          canvas.style.cursor = ''
        }
      }
      return
    }
    if (drag.mode === 'stamp') {
      const buf = bufferRef.current
      const existing = stampDraftRef.current
      const pt = toMaskPoint(e)
      if (!buf || !existing || !pt) return

      let next: StampDraft | null = null
      if (drag.kind === 'move') {
        const nx = Math.max(0, Math.min(buf.width, Math.round(pt.x - drag.grabX)))
        const ny = Math.max(0, Math.min(buf.height, Math.round(pt.y - drag.grabY)))
        const currentFold = foldRef.current
        if (
          !currentFold.enabled ||
          isPointInFoldSector(nx, ny, buf.width, buf.height, currentFold.n, currentFold.angleDeg)
        ) {
          next = { ...existing, x: nx, y: ny }
        }
      } else if (drag.kind === 'resize') {
        const dist = Math.hypot(pt.x - existing.x, pt.y - existing.y)
        const nextSize = Math.max(
          STAMP_MIN_SIZE,
          Math.min(STAMP_MAX_SIZE, Math.round((dist / Math.SQRT2) * 2)),
        )
        next = { ...existing, size: nextSize }
      } else if (drag.kind === 'rotate') {
        const rawAngle = Math.round((Math.atan2(pt.x - existing.x, -(pt.y - existing.y)) * 180) / Math.PI)
        next = { ...existing, angle: normalizeAngleDeg(rawAngle) }
      }

      if (next) {
        stampDraftRef.current = next
        onStampDraftChange?.(next)
        draw()
      }
      return
    }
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
      commitStamp: (draft: StampDraft) => {
        const buf = bufferRef.current
        if (!buf) return false
        const currentFold = foldRef.current
        let changed = true
        if (currentFold.enabled) {
          changed = applyFoldedSymmetryEdit(
            buf.mask,
            buf.width,
            buf.height,
            currentFold.n,
            currentFold.angleDeg,
            0,
            (fp) => {
              fp.fill(255)
              stampPattern(
                fp,
                buf.width,
                buf.height,
                draft.x,
                draft.y,
                draft.pattern,
                draft.size,
                draft.density,
                draft.angle,
              )
              for (let i = 0; i < fp.length; i++) {
                fp[i] = fp[i] === 0 ? 255 : 0
              }
            },
          )
        } else {
          stampPattern(
            buf.mask,
            buf.width,
            buf.height,
            draft.x,
            draft.y,
            draft.pattern,
            draft.size,
            draft.density,
            draft.angle,
          )
        }
        if (!changed) return false
        onCommit()
        const nextUrl = maskToDataUrl(buf)
        buf.dataUrl = nextUrl
        offscreenMetaRef.current = null
        onMaskChange(buf.layerId, nextUrl)
        onOp(`纹样印章（${draft.pattern}）`, {
          pattern: draft.pattern,
          size: draft.size,
          density: draft.density,
          angle: draft.angle,
          x: Math.round(draft.x),
          y: Math.round(draft.y),
        })
        stampDraftRef.current = null
        draw()
        return true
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

/**
 * 掩码画布：渲染 + 视图（平移/缩放）+ 指针事件分发。
 *
 * 这里**不放任何工具算法**：工具逻辑全部在 tools.ts 里，
 * 画布只负责把指针事件换算成掩码坐标并交给当前工具。
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { CANVAS_SIZE, DEFAULT_PAPER_COLOR, defaultFoldState, type FoldState, type Layer } from '../types/project'
import { maskFromDataUrl, maskToDataUrl, maskToImageData, type MaskBuffer } from '../lib/mask'
import {
  applyFoldSymmetryEdit,
  foldStartAngleRad,
  foldTransformsAtPoint,
  isPointInFoldRegion,
  lineFoldClipPolygon,
  normalizeAngleDeg,
  normalizeFoldN,
  stampPattern,
  type StampPattern,
} from './maskOps'
import { drawFoldGuides, type StampDraft, type Tool, type ToolContext } from './tools'

export interface MaskCanvasHandle {
  /** 取当前活动图层的掩码缓冲（只读用途：分析/导出）。 */
  getBuffer: () => (MaskBuffer & { layerId: string }) | null
  /** 触发一次性工具动作（旋转/折叠/展开…）；条件未满足时返回 false。 */
  applyTool: () => boolean
  /** 将当前印章贴纸草稿正式盖到掩码上（含折叠态对称镜像），并写入撤销栈。 */
  commitStamp: (draft: StampDraft) => boolean
  /** 实时预览整体平移（不修改底层掩码、不进入撤销栈）。 */
  previewTranslate: (dx: number, dy: number) => void
  /** 提交无损平移为单次操作（实际偏移为 0 时仅清除预览）。 */
  commitTranslate: (dx: number, dy: number) => void
  /** 将当前纸张复位到切割垫正中 (0, 0)。 */
  resetTranslate: () => void
  /** 取消平移预览并恢复原状。 */
  cancelTranslate: () => void
  /** 一键重置切割垫居中与默认缩放视角。 */
  resetView: () => void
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
  onOffsetChange?: (layerId: string, offsetX: number, offsetY: number) => void
  onMaskChange: (layerId: string, maskDataUrl: string) => void
  onOp: (label: string, params?: Record<string, unknown>) => void
  onCommit: () => void
  readOnly?: boolean
  /** 使用半透明毛玻璃画布背景（展示页桌面嵌入选景），替代木桌 + 绿色切割垫 */
  glassBackground?: boolean
  /** 展示页 3D 桌面切割垫在容器中的屏幕像素矩形；提供时画布全透明并把 2D 纸稿直接贴合到该垫子上 */
  surfaceRect?: { x: number; y: number; width: number; height: number } | null
  /** 3D 桌面模式下的画布平移回调，返回更新后的切割垫屏幕投影矩形 */
  onSurfacePan?: (
    dx: number,
    dy: number,
  ) => { x: number; y: number; width: number; height: number } | null
  /** 3D 桌面模式下的画布缩放回调（以光标位置为锚点），返回更新后的切割垫屏幕投影矩形 */
  onSurfaceZoom?: (
    factor: number,
    cx: number,
    cy: number,
  ) => { x: number; y: number; width: number; height: number } | null
  /** 3D 桌面模式下的视角一键复位回调，返回复位后的切割垫屏幕投影矩形 */
  onSurfaceReset?: () => { x: number; y: number; width: number; height: number } | null
}

const DEFAULT_FOLD: FoldState = defaultFoldState()
const MIN_SCALE = 0.1
const MAX_SCALE = 8
const STAMP_MIN_SIZE = 16
const STAMP_MAX_SIZE = 260
const ROTATE_STEM_SCREEN_PX = 26
const HANDLE_HIT_SCREEN_PX = 12
const MAT_ASPECT = 1440 / 760
const MAT_HEIGHT_RATIO = 1.24

function getPaperOffsetBounds(width: number, height: number): { maxX: number; maxY: number } {
  const matH = CANVAS_SIZE * MAT_HEIGHT_RATIO
  const matW = matH * MAT_ASPECT
  const refW = Math.min(width, CANVAS_SIZE)
  const refH = Math.min(height, CANVAS_SIZE)
  return {
    maxX: Math.max(0, Math.round((matW - refW * 0.88) / 2)),
    maxY: Math.max(0, Math.round((matH - refH * 0.88) / 2)),
  }
}

function clampOffset(
  x: number,
  y: number,
  width: number,
  height: number,
): { ox: number; oy: number } {
  const { maxX, maxY } = getPaperOffsetBounds(width, height)
  return {
    ox: Math.max(-maxX, Math.min(maxX, Math.round(x))),
    oy: Math.max(-maxY, Math.min(maxY, Math.round(y))),
  }
}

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

/** 将画布裁剪到全部折痕叠加后的可编辑区域（各折痕可编辑区域的交集）。 */
function applyFoldStackClip(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fold: FoldState,
): void {
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const r = Math.hypot(width, height)
  for (const op of fold.folds) {
    if (op.kind === 'line') {
      const poly = lineFoldClipPolygon(width, height, op.line, op.side)
      if (poly.length < 3) return
      ctx.beginPath()
      ctx.moveTo(poly[0].x, poly[0].y)
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y)
      ctx.closePath()
      ctx.clip()
    } else {
      const n = normalizeFoldN(op.n)
      const sectorAngle = (2 * Math.PI) / n
      const startAngle = foldStartAngleRad(op.angleDeg)
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.arc(cx, cy, r, startAngle, startAngle + sectorAngle)
      ctx.closePath()
      ctx.clip()
    }
  }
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
    onOffsetChange,
    onMaskChange,
    onOp,
    onCommit,
    readOnly = false,
    glassBackground = false,
    surfaceRect = null,
    onSurfacePan,
    onSurfaceZoom,
    onSurfaceReset,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)
  const woodPatternRef = useRef<CanvasPattern | null>(null)
  const cuttingMatRef = useRef<HTMLCanvasElement | null>(null)
  const offscreenMetaRef = useRef<{ dataUrl: string; color: string; width: number; height: number } | null>(null)
  const bufferRef = useRef<(MaskBuffer & { layerId: string; dataUrl: string }) | null>(null)
  const translatePreviewRef = useRef<{ dx: number; dy: number } | null>(null)
  const viewRef = useRef({ scale: 1, ox: 0, oy: 0 })
  const dragRef = useRef<
    | { mode: 'pan' | 'tool'; x: number; y: number }
    | { mode: 'translate'; startWorldX: number; startWorldY: number; dx: number; dy: number }
    | { mode: 'stamp'; kind: 'move' | 'resize' | 'rotate'; grabX: number; grabY: number }
    | null
  >(null)
  const fittedLayerRef = useRef<string | null>(null)
  const sizedRef = useRef(false)
  const stampPreviewCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement; padSize: number } | null>(null)
  const toolRef = useRef(tool)
  const toolParamsRef = useRef(toolParams)
  const foldRef = useRef(fold)
  const stampDraftRef = useRef(stampDraft)
  const paperOffsetRef = useRef({ ox: 0, oy: 0 })
  const surfaceRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(surfaceRect)
  const onSurfacePanRef = useRef(onSurfacePan)
  const onSurfaceZoomRef = useRef(onSurfaceZoom)
  const onSurfaceResetRef = useRef(onSurfaceReset)
  const isNavigatingRef = useRef(false)
  const navIdleTimerRef = useRef<number | null>(null)
  const navRafRef = useRef<number | null>(null)
  const hoverRafRef = useRef<number | null>(null)
  const hoverPointRef = useRef<{ x: number; y: number } | null>(null)
  const spacePressedRef = useRef(false)
  const pendingNavRef = useRef({ dx: 0, dy: 0, zoomFactor: 1, zoomCx: 0, zoomCy: 0 })
  onSurfacePanRef.current = onSurfacePan
  onSurfaceZoomRef.current = onSurfaceZoom
  onSurfaceResetRef.current = onSurfaceReset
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
          imgData.data[i * 4] = 45
          imgData.data[i * 4 + 1] = 104
          imgData.data[i * 4 + 2] = 92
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
  const activeOffsetX = active?.offsetX ?? 0
  const activeOffsetY = active?.offsetY ?? 0
  paperOffsetRef.current = { ox: activeOffsetX, oy: activeOffsetY }

  /** 缓存暖色原木桌面木纹贴图（与 3D 工作室原木大桌色调一致） */
  const getWoodPattern = useCallback((ctx: CanvasRenderingContext2D): CanvasPattern | null => {
    if (woodPatternRef.current) return woodPatternRef.current
    const tile = document.createElement('canvas')
    tile.width = 256
    tile.height = 256
    const tctx = tile.getContext('2d')
    if (!tctx) return null
    tctx.clearRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 2) {
      const wave = Math.sin(y * 0.11) * 0.55 + Math.cos(y * 0.045) * 0.45
      tctx.fillStyle =
        wave > 0
          ? `rgba(255, 214, 158, ${(0.035 + wave * 0.03).toFixed(4)})`
          : `rgba(42, 18, 6, ${(0.06 - wave * 0.04).toFixed(4)})`
      tctx.fillRect(0, y, 256, 1.5)
    }
    const pattern = ctx.createPattern(tile, 'repeat')
    woodPatternRef.current = pattern
    return pattern
  }, [])

  /** 缓存有限边界的 2:1 绿色刻度自愈切割垫（复刻 3D 工作室桌面切割垫的配色、网格与标尺数字） */
  const getCuttingMatCanvas = useCallback((): HTMLCanvasElement => {
    if (cuttingMatRef.current) return cuttingMatRef.current
    const mw = 1440
    const mh = 760
    const c = document.createElement('canvas')
    c.width = mw
    c.height = mh
    const g = c.getContext('2d')!

    // 明亮通透的经典切割垫青绿色 + 右上台灯方向柔和提亮
    const baseGrad = g.createRadialGradient(mw * 0.62, mh * 0.32, 40, mw * 0.5, mh * 0.5, mw * 0.72)
    baseGrad.addColorStop(0, '#3a8071')
    baseGrad.addColorStop(0.55, '#2f6d60')
    baseGrad.addColorStop(1, '#265c51')
    g.fillStyle = baseGrad
    g.fillRect(0, 0, mw, mh)

    const padX = 48
    const padY = 44
    const gw = mw - padX * 2
    const gh = mh - padY * 2
    const cols = 24
    const rows = 12

    // 细刻度格
    g.strokeStyle = 'rgba(232, 250, 242, 0.26)'
    g.lineWidth = 1.2
    g.beginPath()
    for (let i = 0; i <= cols; i++) {
      const x = padX + (gw / cols) * i
      g.moveTo(x, padY)
      g.lineTo(x, padY + gh)
    }
    for (let j = 0; j <= rows; j++) {
      const y = padY + (gh / rows) * j
      g.moveTo(padX, y)
      g.lineTo(padX + gw, y)
    }
    g.stroke()

    // 主刻度线（每 4 格加粗）与内框
    g.strokeStyle = 'rgba(240, 253, 246, 0.62)'
    g.lineWidth = 2.2
    g.strokeRect(padX, padY, gw, gh)
    g.beginPath()
    for (let i = 4; i < cols; i += 4) {
      const x = padX + (gw / cols) * i
      g.moveTo(x, padY)
      g.lineTo(x, padY + gh)
    }
    for (let j = 4; j < rows; j += 4) {
      const y = padY + (gh / rows) * j
      g.moveTo(padX, y)
      g.lineTo(padX + gw, y)
    }
    g.stroke()

    // 左右 45° 对角裁切参考虚线（与 3D 切割垫一致）
    g.strokeStyle = 'rgba(232, 250, 242, 0.26)'
    g.lineWidth = 1.5
    g.setLineDash([8, 8])
    g.beginPath()
    g.moveTo(padX, padY + gh)
    g.lineTo(padX + gh, padY)
    g.moveTo(padX + gw, padY + gh)
    g.lineTo(padX + gw - gh, padY)
    g.stroke()
    g.setLineDash([])

    // 上下及左右标尺数字
    g.fillStyle = 'rgba(240, 253, 246, 0.76)'
    g.font = '600 15px monospace'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (let i = 0; i <= cols; i += 2) {
      const x = padX + (gw / cols) * i
      g.fillText(String(i), x, padY - 18)
      g.fillText(String(i), x, padY + gh + 20)
    }
    for (let j = 0; j <= rows; j += 2) {
      const y = padY + (gh / rows) * j
      g.fillText(String(j), padX - 22, y)
      g.fillText(String(j), padX + gw + 22, y)
    }

    // 切割垫外缘微亮倒角边
    g.strokeStyle = 'rgba(220, 248, 236, 0.28)'
    g.lineWidth = 2
    g.strokeRect(1, 1, mw - 2, mh - 2)

    cuttingMatRef.current = c
    return c
  }, [])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    const v = viewRef.current
    const tableSurface = surfaceRectRef.current !== null

    if (tableSurface) {
      // 展示页桌面直操作：画布完全透明，下面的 3D 桌面自带切割垫就是操作平面
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    } else if (glassBackground) {
      // 半透明毛玻璃底（由容器 backdrop-blur 提供磨砂层次），不绘制木纹与绿色刻度垫
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const glassGrad = ctx.createRadialGradient(
        canvas.width * 0.5,
        canvas.height * 0.42,
        12,
        canvas.width * 0.5,
        canvas.height * 0.5,
        Math.max(canvas.width, canvas.height) * 0.72,
      )
      glassGrad.addColorStop(0, 'rgba(255, 228, 188, 0.14)')
      glassGrad.addColorStop(0.55, 'rgba(32, 22, 16, 0.02)')
      glassGrad.addColorStop(1, 'rgba(10, 7, 5, 0.18)')
      ctx.fillStyle = glassGrad
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else {
      // 1. 外围明亮暖胡桃木桌面（缩放或拖出切割垫边界时自然露出）
      const cxScreen = canvas.width * 0.56
      const cyScreen = canvas.height * 0.36
      const outerR = Math.max(canvas.width, canvas.height) * 0.92
      const woodGrad = ctx.createRadialGradient(cxScreen, cyScreen, 24, cxScreen, cyScreen, outerR)
      woodGrad.addColorStop(0, '#9c6338')
      woodGrad.addColorStop(0.55, '#7c4b27')
      woodGrad.addColorStop(1, '#583318')
      ctx.fillStyle = woodGrad
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      // 木纹随画布平移缩放联动，呈现真实木桌俯视感
      const woodPattern = getWoodPattern(ctx)
      if (woodPattern) {
        ctx.save()
        ctx.translate(v.ox, v.oy)
        ctx.scale(v.scale, v.scale)
        ctx.fillStyle = woodPattern
        ctx.fillRect(
          -v.ox / v.scale - 64,
          -v.oy / v.scale - 64,
          canvas.width / v.scale + 128,
          canvas.height / v.scale + 128,
        )
        ctx.restore()
      }
    }

    const buf = bufferRef.current
    const worldW = CANVAS_SIZE
    const worldH = CANVAS_SIZE

    ctx.save()
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.scale, v.scale)

    if (!glassBackground && !tableSurface) {
      // 2. 桌面中央有限边界的 2:1 绿色刻度切割垫（无论是否有图层，始终位于世界坐标系，随平移缩放与桌面同步运动）
      const matCanvas = getCuttingMatCanvas()
      const matH = worldH * MAT_HEIGHT_RATIO
      const matW = matH * MAT_ASPECT
      const matX = (worldW - matW) / 2
      const matY = (worldH - matH) / 2

      ctx.save()
      ctx.shadowColor = 'rgba(26, 12, 4, 0.56)'
      ctx.shadowBlur = 26
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 10
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(matCanvas, matX, matY, matW, matH)
      ctx.restore()
    }

    if (!buf) {
      ctx.restore()
      ctx.fillStyle = glassBackground || tableSurface ? '#f5e6d3' : '#f2faf5'
      ctx.font = '14px "Noto Serif SC", "PingFang SC", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('尚无图层：请先在「① 输入」阶段生成或从零选择剪纸', canvas.width / 2, canvas.height / 2)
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

    const currentFold = foldRef.current

    // 3. 纸张局部坐标系：按 CANVAS_SIZE 居中锚定，扩展画布旋转时保持 1:1 恒定物理大小
    const baseOffset = paperOffsetRef.current
    const { ox: paperOx, oy: paperOy } = clampOffset(
      baseOffset.ox + (preview ? Math.round(preview.dx) : 0),
      baseOffset.oy + (preview ? Math.round(preview.dy) : 0),
      buf.width,
      buf.height,
    )
    const centerPadX = (CANVAS_SIZE - buf.width) / 2
    const centerPadY = (CANVAS_SIZE - buf.height) / 2

    ctx.translate(centerPadX + paperOx, centerPadY + paperOy)
    ctx.imageSmoothingEnabled = false

    // 彩色剪纸图形直接铺在绿色切割垫上，镂空处透出下方切割垫
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, buf.width, buf.height)
    ctx.clip()

    const navigating = isNavigatingRef.current
    if (currentFold.enabled && currentFold.folds.length > 0) {
      // 折叠态：锁定区域半透明显示，可编辑区域（多次折叠的交集）保持 100% 不透明
      ctx.save()
      ctx.globalAlpha = 0.3
      ctx.drawImage(off, 0, 0)
      ctx.restore()

      ctx.save()
      applyFoldStackClip(ctx, buf.width, buf.height, currentFold)
      ctx.globalAlpha = 1
      ctx.shadowColor = navigating ? 'rgba(8, 22, 16, 0.28)' : 'rgba(8, 22, 16, 0.44)'
      ctx.shadowBlur = navigating ? 0 : 10
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = navigating ? 3 : 4
      ctx.drawImage(off, 0, 0)
      ctx.restore()
    } else {
      ctx.save()
      ctx.shadowColor = navigating ? 'rgba(8, 22, 16, 0.28)' : 'rgba(8, 22, 16, 0.44)'
      ctx.shadowBlur = navigating ? 0 : 10
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = navigating ? 3 : 4
      ctx.drawImage(off, 0, 0)
      ctx.restore()
    }
    ctx.restore()

    // 轻盈的纸张裁切范围参考虚线框（随纸张整体同步移动）
    ctx.save()
    ctx.strokeStyle = 'rgba(245, 250, 240, 0.32)'
    ctx.lineWidth = 1.15 / v.scale
    ctx.setLineDash([8 / v.scale, 6 / v.scale])
    ctx.strokeRect(0, 0, buf.width, buf.height)
    ctx.restore()

    if (currentFold.enabled) {
      drawFoldGuides(ctx, buf.width, buf.height, currentFold, v.scale)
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

      // 折叠状态下同步在锁定区域预览实际存在物理纸层的镜像印章
      if (currentFold.enabled && currentFold.folds.length > 0) {
        const transforms = foldTransformsAtPoint(
          activeStamp.x,
          activeStamp.y,
          buf.width,
          buf.height,
          currentFold,
        )
        for (let k = 1; k < transforms.length; k++) {
          const t = transforms[k]
          ctx.save()
          ctx.globalAlpha = 0.5
          ctx.transform(t.m00, t.m10, t.m01, t.m11, t.tx, t.ty)
          ctx.drawImage(previewCanvas, activeStamp.x - padSize / 2, activeStamp.y - padSize / 2)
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
      hoverPointRef.current,
    )
    ctx.restore()
  }, [color, getCuttingMatCanvas, getStampPreview, getWoodPattern, glassBackground])

  // 切换工具、调整参数、折叠状态、印章草稿或纸张偏移变化时刷新画面
  useEffect(() => {
    draw()
  }, [tool, toolParams, fold, stampDraft, activeOffsetX, activeOffsetY, draw])

  const fitView = useCallback((): boolean => {
    const canvas = canvasRef.current
    if (!sizedRef.current || !canvas || canvas.width <= 0 || canvas.height <= 0) return false
    const w = CANVAS_SIZE
    const h = CANVAS_SIZE
    const rect = surfaceRectRef.current
    if (rect && rect.width > 0 && rect.height > 0) {
      const matH = h * MAT_HEIGHT_RATIO
      const matW = matH * MAT_ASPECT
      const matX = (w - matW) / 2
      const matY = (h - matH) / 2
      const scale = Math.min(rect.width / matW, rect.height / matH)
      const mappedW = matW * scale
      const mappedH = matH * scale
      viewRef.current = {
        scale,
        ox: rect.x + (rect.width - mappedW) / 2 - matX * scale,
        oy: rect.y + (rect.height - mappedH) / 2 - matY * scale,
      }
      return true
    }
    const scale = Math.min(canvas.width / w, canvas.height / h) * 0.78
    viewRef.current = {
      scale,
      ox: (canvas.width - w * scale) / 2,
      oy: (canvas.height - h * scale) / 2,
    }
    return true
  }, [])

  // 活动图层或其掩码变化时，重新解码到本地缓冲
  useEffect(() => {
    let cancelled = false
    translatePreviewRef.current = null
    if (!active) {
      bufferRef.current = null
      offscreenMetaRef.current = null
      if (fittedLayerRef.current !== '__empty__') {
        fittedLayerRef.current = fitView() ? '__empty__' : null
      }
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
          if (fitView()) fittedLayerRef.current = layerId
        }
        draw()
      })
      .catch((err) => console.error(err))
    return () => {
      cancelled = true
    }
  }, [active?.layerId, active?.maskDataUrl, draw, fitView])

  // 展示页桌面切割垫投影矩形更新时，把 2D 虚拟垫子重新对齐到 3D 桌面垫子上
  useEffect(() => {
    surfaceRectRef.current = surfaceRect
    if (!surfaceRect || !sizedRef.current) return
    fitView()
    fittedLayerRef.current = bufferRef.current?.layerId ?? '__empty__'
    draw()
  }, [surfaceRect, fitView, draw])

  // 将高刷鼠标/触控板的平移与缩放事件合并到每帧一次 rAF，并让 3D 俯视相机与 2D 纸稿同帧渲染
  const scheduleNavFlush = useCallback(() => {
    isNavigatingRef.current = true
    if (navIdleTimerRef.current !== null) {
      window.clearTimeout(navIdleTimerRef.current)
    }
    navIdleTimerRef.current = window.setTimeout(() => {
      navIdleTimerRef.current = null
      isNavigatingRef.current = false
      draw()
    }, 120)

    if (navRafRef.current !== null) return
    navRafRef.current = window.requestAnimationFrame(() => {
      navRafRef.current = null
      const pending = pendingNavRef.current
      const dx = pending.dx
      const dy = pending.dy
      const zoomFactor = pending.zoomFactor
      const zoomCx = pending.zoomCx
      const zoomCy = pending.zoomCy
      pending.dx = 0
      pending.dy = 0
      pending.zoomFactor = 1

      if (surfaceRectRef.current && (onSurfacePanRef.current || onSurfaceZoomRef.current)) {
        let nextRect: { x: number; y: number; width: number; height: number } | null = null
        if ((dx !== 0 || dy !== 0) && onSurfacePanRef.current) {
          nextRect = onSurfacePanRef.current(dx, dy)
        }
        if (zoomFactor !== 1 && onSurfaceZoomRef.current) {
          nextRect = onSurfaceZoomRef.current(zoomFactor, zoomCx, zoomCy) ?? nextRect
        }
        if (nextRect) {
          surfaceRectRef.current = nextRect
          fitView()
          draw()
        }
        return
      }

      const v = viewRef.current
      let nextScale = v.scale
      let nextOx = v.ox + dx
      let nextOy = v.oy + dy
      if (zoomFactor !== 1) {
        nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * zoomFactor))
        const ratio = nextScale / v.scale
        nextOx = zoomCx - (zoomCx - nextOx) * ratio
        nextOy = zoomCy - (zoomCy - nextOy) * ratio
      }
      viewRef.current = { scale: nextScale, ox: nextOx, oy: nextOy }
      draw()
    })
  }, [draw, fitView])

  const scheduleHoverDraw = useCallback(() => {
    if (hoverRafRef.current !== null) return
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null
      draw()
    })
  }, [draw])

  // 按住 Space 临时切换为抓手平移视角
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea,select,button')) return
      e.preventDefault()
      if (!spacePressedRef.current) {
        spacePressedRef.current = true
        if (canvasRef.current && !dragRef.current) {
          canvasRef.current.style.cursor = 'grab'
        }
      }
    }
    const releaseSpace = () => {
      if (!spacePressedRef.current) return
      spacePressedRef.current = false
      if (canvasRef.current && !dragRef.current) {
        canvasRef.current.style.cursor = ''
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') releaseSpace()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseSpace)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseSpace)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (navRafRef.current !== null) window.cancelAnimationFrame(navRafRef.current)
      if (hoverRafRef.current !== null) window.cancelAnimationFrame(hoverRafRef.current)
      if (navIdleTimerRef.current !== null) window.clearTimeout(navIdleTimerRef.current)
    }
  }, [])

  // 画布尺寸跟随容器
  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return
    const observer = new ResizeObserver(() => {
      canvas.width = container.clientWidth
      canvas.height = container.clientHeight
      sizedRef.current = canvas.width > 0 && canvas.height > 0
      const targetKey = bufferRef.current?.layerId ?? '__empty__'
      if (sizedRef.current && fittedLayerRef.current !== targetKey) {
        if (fitView()) fittedLayerRef.current = targetKey
      }
      draw()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [draw, fitView])

  // 滚轮缩放（需非 passive 才能阻止页面滚动）
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const pending = pendingNavRef.current
      pending.zoomFactor *= e.deltaY < 0 ? 1.1 : 1 / 1.1
      pending.zoomCx = e.clientX - rect.left
      pending.zoomCy = e.clientY - rect.top
      scheduleNavFlush()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [scheduleNavFlush])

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
      setMaskBuffer: (next) => {
        buf.mask = next.mask
        buf.width = next.width
        buf.height = next.height
        offscreenMetaRef.current = null
      },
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

  const toWorldPoint = (e: React.PointerEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const v = viewRef.current
    return {
      x: (e.clientX - rect.left - v.ox) / v.scale,
      y: (e.clientY - rect.top - v.oy) / v.scale,
    }
  }

  const toMaskPoint = (e: React.PointerEvent) => {
    const world = toWorldPoint(e)
    const buf = bufferRef.current
    if (!world || !buf) return world
    const preview = translatePreviewRef.current
    const baseOffset = paperOffsetRef.current
    const { ox, oy } = clampOffset(
      baseOffset.ox + (preview ? Math.round(preview.dx) : 0),
      baseOffset.oy + (preview ? Math.round(preview.dy) : 0),
      buf.width,
      buf.height,
    )
    const centerPadX = (CANVAS_SIZE - buf.width) / 2
    const centerPadY = (CANVAS_SIZE - buf.height) / 2
    return {
      x: world.x - centerPadX - ox,
      y: world.y - centerPadY - oy,
    }
  }

  const commitPaperOffsetDelta = useCallback(
    (dx: number, dy: number) => {
      translatePreviewRef.current = null
      const buf = bufferRef.current
      if (!buf) return
      const base = paperOffsetRef.current
      const { ox: nextOx, oy: nextOy } = clampOffset(
        base.ox + Math.round(dx),
        base.oy + Math.round(dy),
        buf.width,
        buf.height,
      )
      const appliedDx = nextOx - base.ox
      const appliedDy = nextOy - base.oy
      if (appliedDx === 0 && appliedDy === 0) {
        draw()
        return
      }
      onCommit()
      paperOffsetRef.current = { ox: nextOx, oy: nextOy }
      onOffsetChange?.(buf.layerId, nextOx, nextOy)
      onOp(`平移 (${appliedDx}, ${appliedDy})`, {
        dx: appliedDx,
        dy: appliedDy,
        offsetX: nextOx,
        offsetY: nextOy,
      })
      draw()
    },
    [draw, onCommit, onOffsetChange, onOp],
  )

  const handlePointerDown = (e: React.PointerEvent) => {
    const useTool = !readOnly && !spacePressedRef.current && tool && tool.id !== 'view.pan' && e.button === 0
    if (useTool && tool.id === 'transform.translate') {
      const world = toWorldPoint(e)
      if (!world || !bufferRef.current) return
      dragRef.current = {
        mode: 'translate',
        startWorldX: world.x,
        startWorldY: world.y,
        dx: 0,
        dy: 0,
      }
      translatePreviewRef.current = { dx: 0, dy: 0 }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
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
        !isPointInFoldRegion(pt.x, pt.y, buf.width, buf.height, currentFold)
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
      if (ctx) {
        offscreenMetaRef.current = null
        tool.onPointerDown?.(ctx)
      }
    } else {
      dragRef.current = { mode: 'pan', x: e.clientX, y: e.clientY }
      if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing'
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    const hasHoverPreview =
      !readOnly && (tool?.id === 'cut.brush' || tool?.id === 'cut.erase' || tool?.id === 'cut.punch')
    if (!drag) {
      const canvas = canvasRef.current
      const buf = bufferRef.current
      const currentFold = foldRef.current
      if (hasHoverPreview && buf) {
        hoverPointRef.current = toMaskPoint(e)
        scheduleHoverDraw()
      } else if (hoverPointRef.current) {
        hoverPointRef.current = null
        scheduleHoverDraw()
      }
      if (canvas) {
        if (spacePressedRef.current || tool?.id === 'view.pan') {
          canvas.style.cursor = 'grab'
          return
        }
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
            const allowed = isPointInFoldRegion(pt.x, pt.y, buf.width, buf.height, currentFold)
            canvas.style.cursor = allowed ? 'crosshair' : 'not-allowed'
            return
          }
          canvas.style.cursor = 'crosshair'
        } else if (!readOnly && currentFold.enabled && tool?.group === 'cut' && buf) {
          const pt = toMaskPoint(e)
          const allowed =
            pt !== null && isPointInFoldRegion(pt.x, pt.y, buf.width, buf.height, currentFold)
          canvas.style.cursor = allowed ? 'crosshair' : 'not-allowed'
        } else {
          canvas.style.cursor = ''
        }
      }
      return
    }
    if (drag.mode === 'translate') {
      const world = toWorldPoint(e)
      if (!world) return
      drag.dx = Math.round(world.x - drag.startWorldX)
      drag.dy = Math.round(world.y - drag.startWorldY)
      translatePreviewRef.current = { dx: drag.dx, dy: drag.dy }
      draw()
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
          isPointInFoldRegion(nx, ny, buf.width, buf.height, currentFold)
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
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      drag.x = e.clientX
      drag.y = e.clientY
      pendingNavRef.current.dx += dx
      pendingNavRef.current.dy += dy
      scheduleNavFlush()
      return
    }
    const pt = toMaskPoint(e)
    if (hasHoverPreview) hoverPointRef.current = pt
    const ctx = makeContext(pt)
    if (ctx) {
      offscreenMetaRef.current = null
      tool?.onPointerMove?.(ctx)
      draw()
    }
  }

  const handlePointerLeave = () => {
    if (hoverPointRef.current) {
      hoverPointRef.current = null
      draw()
    }
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current
    dragRef.current = null
    if (canvasRef.current && drag?.mode === 'pan') {
      canvasRef.current.style.cursor = spacePressedRef.current || tool?.id === 'view.pan' ? 'grab' : ''
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (drag?.mode === 'translate') {
      const world = toWorldPoint(e)
      const dx = world ? Math.round(world.x - drag.startWorldX) : drag.dx
      const dy = world ? Math.round(world.y - drag.startWorldY) : drag.dy
      commitPaperOffsetDelta(dx, dy)
      return
    }
    if (drag?.mode === 'tool') {
      const ctx = makeContext(toMaskPoint(e))
      if (ctx) {
        offscreenMetaRef.current = null
        tool?.onPointerUp?.(ctx)
      }
      draw()
    }
  }

  const handlePointerCancel = (e: React.PointerEvent) => {
    const drag = dragRef.current
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (drag?.mode === 'translate') {
      const world = toWorldPoint(e)
      const dx = world ? Math.round(world.x - drag.startWorldX) : drag.dx
      const dy = world ? Math.round(world.y - drag.startWorldY) : drag.dy
      commitPaperOffsetDelta(dx, dy)
      return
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
        if (!tool?.onApply) return false
        const ctx = makeContext(null)
        if (!ctx) return false
        offscreenMetaRef.current = null
        const result = tool.onApply(ctx)
        draw()
        return result !== false
      },
      commitStamp: (draft: StampDraft) => {
        const buf = bufferRef.current
        if (!buf) return false
        const currentFold = foldRef.current
        let changed = true
        if (currentFold.enabled) {
          changed = applyFoldSymmetryEdit(
            buf.mask,
            buf.width,
            buf.height,
            currentFold,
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
        commitPaperOffsetDelta(dx, dy)
      },
      resetTranslate: () => {
        const base = paperOffsetRef.current
        if (base.ox === 0 && base.oy === 0) return
        commitPaperOffsetDelta(-base.ox, -base.oy)
      },
      cancelTranslate: () => {
        if (!translatePreviewRef.current) return
        translatePreviewRef.current = null
        draw()
      },
      resetView: () => {
        if (surfaceRectRef.current && onSurfaceResetRef.current) {
          const nextRect = onSurfaceResetRef.current()
          if (nextRect) {
            surfaceRectRef.current = nextRect
            fitView()
            draw()
            return
          }
        }
        fitView()
        draw()
      },
      redraw: draw,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw, fitView, tool, toolParams, commitPaperOffsetDelta, onCommit, onMaskChange, onOp],
  )

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden ${
        glassBackground && !surfaceRect
          ? 'rounded-[14px] bg-gradient-to-b from-[#fff2df]/[0.08] via-transparent to-[#0b0705]/25 backdrop-blur-2xl'
          : ''
      }`}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="剪纸画布"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onContextMenu={(e) => e.preventDefault()}
        className="h-full w-full cursor-crosshair touch-none"
      />
    </div>
  )
})

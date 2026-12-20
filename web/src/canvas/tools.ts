/**
 * 工作台工具注册表。
 *
 * 新增工具 = 在 TOOLS 里追加一个对象，界面会自动出现按钮与参数面板。
 * 所有底层掩码算法已实现于 ./maskOps.ts。
 */

import {
  applyFoldSymmetryEdit,
  drawCapsule,
  drawDisc,
  drawPolyline,
  fillPolygon,
  foldStartAngleRad,
  foldTransformsAtPoint,
  isPointInFoldRegion,
  lineFoldClipPolygon,
  lineFoldNormal,
  mapPathToFoldTargets,
  mapPointToFoldTargets,
  normalizeAngleDeg,
  normalizeFoldN,
  punchHole,
  RotationOriginTracker,
  type MaskPoint,
  type PunchShape,
  type StampPattern,
} from './maskOps'
import { defaultFoldState, type FoldOp, type FoldState } from '../types/project'

export interface StampDraft {
  x: number
  y: number
  pattern: StampPattern
  size: number
  density: number
  angle: number
}

export interface ToolParam {
  key: string
  label: string
  type: 'number' | 'select'
  min?: number
  max?: number
  step?: number
  options?: { label: string; value: string }[]
  defaultValue: number | string
}

export interface ToolContext {
  /** 当前活动图层的掩码缓冲（255=纸）。工具直接原地修改它。 */
  mask: Uint8Array
  width: number
  height: number
  /** 当前掩码快照键（即 data URL），用于连续旋转的无损原图追踪。 */
  snapshotKey: string | null
  /** 当前折叠状态（开启时仅允许在可用主扇区内编辑，并实时镜像到其余半透明扇区）。 */
  fold: FoldState
  /** 更新项目的折叠状态（需与 commit 配合以纳入撤销栈）。 */
  setFold: (next: FoldState) => void
  /** 指针在掩码坐标系中的位置（可能超出边界）。 */
  point: { x: number; y: number } | null
  params: Record<string, unknown>
  /** 记录一条操作日志。 */
  log: (label: string, params?: Record<string, unknown>) => void
  /** 替换当前掩码缓冲尺寸（如旋转时为防截断动态扩展画布，保持 1:1 像素尺寸）。 */
  setMaskBuffer?: (next: { mask: Uint8Array; width: number; height: number }) => void
  /** 把当前缓冲写回项目（会进入撤销栈），并返回新快照的 data URL。 */
  commit: () => string
  /** 设置实时平移预览偏移（仅影响画布显示，不修改掩码且不进撤销栈）。 */
  setTranslatePreview: (dx: number, dy: number) => void
  /** 清除实时平移预览偏移。 */
  clearTranslatePreview: () => void
  redraw: () => void
}

export type ToolGroup = 'fold' | 'cut' | 'transform' | 'view'

export interface Tool {
  id: string
  label: string
  group: ToolGroup
  hint: string
  /** true = 占位实现，界面会显示"待实现"徽标。 */
  stubbed: boolean
  /** 覆盖默认的“应用”按钮文案。 */
  applyLabel?: string
  /** 给负责人的实现提示。 */
  todo?: string
  params?: ToolParam[]
  onPointerDown?: (ctx: ToolContext) => void
  onPointerMove?: (ctx: ToolContext) => void
  onPointerUp?: (ctx: ToolContext) => void
  onPointerCancel?: (ctx: ToolContext) => void
  /** 一次性动作（旋转/折叠/展开等），由参数面板的"应用"按钮或工具栏动作触发；返回 false 表示条件未满足。 */
  onApply?: (ctx: ToolContext) => boolean | void
  /** 可选：在掩码坐标系上绘制实时交互预览（折痕参考线、裁剪路径、连接桥、光标尺寸预览等）。 */
  renderOverlay?: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    params: Record<string, unknown>,
    viewScale: number,
    fold: FoldState,
    hoverPoint?: MaskPoint | null,
  ) => void
}

export const TOOL_GROUPS: { id: ToolGroup; label: string }[] = [
  { id: 'fold', label: '折叠与展开' },
  { id: 'cut', label: '裁剪与镂空' },
  { id: 'transform', label: '变换' },
  { id: 'view', label: '视图' },
]

const FOLD_OPTIONS = [
  { label: '2 折', value: '2' },
  { label: '4 折', value: '4' },
  { label: '8 折', value: '8' },
  { label: '16 折', value: '16' },
]

// 交互中的临时手势状态（仅用于单次拖拽过程）
let lastBrushPoint: MaskPoint | null = null
let scissorsPath: MaskPoint[] = []
let bridgeDrag: { start: MaskPoint; end: MaskPoint } | null = null
// 直线折叠选点草稿：依次点击两个点确定折痕
let lineFoldDraft: { a: MaskPoint; b: MaskPoint | null } | null = null

/** 清除直线折叠尚未应用的选点草稿（切换工具时调用）。 */
export function resetLineFoldDraft(): void {
  lineFoldDraft = null
}

// 连续旋转的无损原图基准缓存（跨操作/撤销保留，避免重复重采样导致边缘锯齿）
const rotationOriginTracker = new RotationOriginTracker(40)

function numParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const v = Number(params[key])
  return Number.isFinite(v) ? v : fallback
}

function strParam(params: Record<string, unknown>, key: string, fallback: string): string {
  const v = params[key]
  return typeof v === 'string' && v.length > 0 ? v : fallback
}

/** 若当前画布全空，自动铺满一张圆形纸，兼容“空白画布直接折叠”的场景。 */
function ensurePaperOnEmptyMask(ctx: ToolContext): void {
  let hasPaper = false
  for (let i = 0; i < ctx.mask.length; i++) {
    if (ctx.mask[i] > 127) {
      hasPaper = true
      break
    }
  }
  if (hasPaper) return
  const cx = (ctx.width - 1) / 2
  const cy = (ctx.height - 1) / 2
  const maxR = Math.min(ctx.width, ctx.height) * 0.48
  drawDisc(ctx.mask, ctx.width, ctx.height, cx, cy, maxR, 255)
}

/** 判定当前指针是否允许启动裁剪/编辑（折叠态下仅主扇区内有效，其它扇区无反应）。 */
function canStartFoldedEdit(ctx: ToolContext): boolean {
  if (!ctx.point) return false
  if (!ctx.fold.enabled) return true
  return isPointInFoldRegion(ctx.point.x, ctx.point.y, ctx.width, ctx.height, ctx.fold)
}

/**
 * 统一执行画布掩码编辑：
 * - 非折叠态：直接写入 ctx.mask；
 * - 折叠态：将编辑足迹严格裁剪至可用主扇区，并实时对称同步到全部 n 个扇区。
 */
function applyToolMaskEdit(
  ctx: ToolContext,
  targetValue: 0 | 255,
  normalEdit: (mask: Uint8Array) => void,
  footprintEdit: (footprint: Uint8Array) => void,
): boolean {
  if (!ctx.fold.enabled) {
    normalEdit(ctx.mask)
    return true
  }
  return applyFoldSymmetryEdit(
    ctx.mask,
    ctx.width,
    ctx.height,
    ctx.fold,
    targetValue,
    footprintEdit,
  )
}

/** 将写入 0 的镂空原语（如 punchHole / stampPattern）转换为写入 255 的足迹回调。 */
function holeEditToFootprint(holeEdit: (mask: Uint8Array) => void): (footprint: Uint8Array) => void {
  return (fp) => {
    fp.fill(255)
    holeEdit(fp)
    for (let i = 0; i < fp.length; i++) {
      fp[i] = fp[i] === 0 ? 255 : 0
    }
  }
}

/** 按与 punchHole 完全一致的几何参数构建挖洞形状轮廓路径（圆 / 方 / 水滴 / 月牙）。 */
function tracePunchShapePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  shape: PunchShape,
  size: number,
): void {
  const r = Math.max(4, size) / 2
  ctx.beginPath()
  if (shape === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    return
  }
  if (shape === 'square') {
    ctx.rect(cx - r, cy - r, r * 2, r * 2)
    return
  }
  if (shape === 'drop') {
    const steps = 20
    ctx.moveTo(cx, cy - r)
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const halfW = 1.45 * Math.pow(t, 1.2) * Math.sqrt(Math.max(0, 1 - t * t)) * r
      ctx.lineTo(cx + halfW, cy + (2 * t - 1) * r)
    }
    for (let i = steps - 1; i >= 1; i--) {
      const t = i / steps
      const halfW = 1.45 * Math.pow(t, 1.2) * Math.sqrt(Math.max(0, 1 - t * t)) * r
      ctx.lineTo(cx - halfW, cy + (2 * t - 1) * r)
    }
    ctx.closePath()
    return
  }
  // crescent 月牙：外圆 (cx, cy, r) 减去内圆 (cx + 0.42r, cy - 0.08r, 0.82r) 的精确交弧
  const ox = 0.42 * r
  const oy = -0.08 * r
  const rIn = 0.82 * r
  const d = Math.hypot(ox, oy)
  const baseAngle = Math.atan2(oy, ox)
  const cosOut = Math.max(-1, Math.min(1, (r * r + d * d - rIn * rIn) / (2 * r * d)))
  const deltaOut = Math.acos(cosOut)
  const p1x = cx + r * Math.cos(baseAngle + deltaOut)
  const p1y = cy + r * Math.sin(baseAngle + deltaOut)
  const p2x = cx + r * Math.cos(baseAngle - deltaOut)
  const p2y = cy + r * Math.sin(baseAngle - deltaOut)
  const inCx = cx + ox
  const inCy = cy + oy
  const inA1 = Math.atan2(p1y - inCy, p1x - inCx)
  const inA2 = Math.atan2(p2y - inCy, p2x - inCx)
  ctx.arc(cx, cy, r, baseAngle + deltaOut, baseAngle + Math.PI * 2 - deltaOut, false)
  ctx.arc(inCx, inCy, rIn, inA2, inA1, true)
  ctx.closePath()
}

/** 绘制画笔 / 橡皮的实时半径圆环预览（折叠态下同步绘制全部物理对称落点）。 */
function drawBrushCursorPreview(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  radius: number,
  viewScale: number,
  fold: FoldState,
  hoverPoint: MaskPoint | null | undefined,
  mode: 'brush' | 'erase',
): void {
  if (!hoverPoint) return
  if (fold.enabled && !isPointInFoldRegion(hoverPoint.x, hoverPoint.y, width, height, fold)) return
  const targets = fold.enabled
    ? mapPointToFoldTargets(hoverPoint.x, hoverPoint.y, width, height, fold)
    : [hoverPoint]

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()

  for (let i = 0; i < targets.length; i++) {
    const p = targets[i]
    const primary = i === 0
    ctx.save()
    ctx.globalAlpha = primary ? 0.95 : 0.45
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = mode === 'brush' ? 'rgba(200, 16, 46, 0.16)' : 'rgba(18, 46, 36, 0.24)'
    ctx.fill()

    // 深色外描边 + 亮色内描边，红纸与绿垫上均清晰可见
    ctx.setLineDash(mode === 'erase' ? [5 / viewScale, 4 / viewScale] : [])
    ctx.strokeStyle = 'rgba(16, 12, 10, 0.85)'
    ctx.lineWidth = (primary ? 3.2 : 2.4) / viewScale
    ctx.stroke()

    ctx.strokeStyle = mode === 'brush' ? '#fff4d6' : '#ffd859'
    ctx.lineWidth = (primary ? 1.5 : 1.15) / viewScale
    ctx.stroke()
    ctx.restore()
  }
  ctx.restore()
}

/** 绘制高对比度选点大头针标记（深色外环 + 亮金填充 + 中心圆点），在红纸与绿垫上均清晰可见。 */
function drawFoldPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  viewScale: number,
  highlight = false,
): void {
  const r = (highlight ? 7 : 6) / viewScale
  if (highlight) {
    ctx.beginPath()
    ctx.arc(x, y, r * 1.65, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255, 212, 82, 0.28)'
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = '#fff7d6'
  ctx.fill()
  ctx.strokeStyle = 'rgba(20, 14, 10, 0.92)'
  ctx.lineWidth = 2.4 / viewScale
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(x, y, r * 0.42, 0, Math.PI * 2)
  ctx.fillStyle = '#c8102e'
  ctx.fill()
}

/** 绘制直线折叠的折痕、可编辑侧方向箭头与两个定位点。 */
export function drawLineFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  line: { x1: number; y1: number; x2: number; y2: number },
  side: number,
  viewScale: number,
  isPreview = false,
): void {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return
  const ux = dx / len
  const uy = dy / len
  const mx = (line.x1 + line.x2) / 2
  const my = (line.y1 + line.y2) / 2
  const reach = Math.hypot(width, height)

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()

  // 预览态下：半透明压暗非编辑侧、轻提亮可编辑侧，让保留方向一目了然
  if (isPreview) {
    const lockedPoly = lineFoldClipPolygon(width, height, line, side === 1 ? -1 : 1)
    if (lockedPoly.length >= 3) {
      ctx.beginPath()
      ctx.moveTo(lockedPoly[0].x, lockedPoly[0].y)
      for (let i = 1; i < lockedPoly.length; i++) ctx.lineTo(lockedPoly[i].x, lockedPoly[i].y)
      ctx.closePath()
      ctx.fillStyle = 'rgba(10, 14, 12, 0.24)'
      ctx.fill()
    }
    const activePoly = lineFoldClipPolygon(width, height, line, side === 1 ? 1 : -1)
    if (activePoly.length >= 3) {
      ctx.beginPath()
      ctx.moveTo(activePoly[0].x, activePoly[0].y)
      for (let i = 1; i < activePoly.length; i++) ctx.lineTo(activePoly[i].x, activePoly[i].y)
      ctx.closePath()
      ctx.fillStyle = 'rgba(255, 234, 168, 0.1)'
      ctx.fill()
    }
  }

  // 折痕虚线延伸至整个画布：深色描边打底 + 亮金虚线，红纸与绿垫上均有高对比度
  const xStart = mx - ux * reach
  const yStart = my - uy * reach
  const xEnd = mx + ux * reach
  const yEnd = my + uy * reach
  ctx.lineCap = 'round'

  ctx.strokeStyle = 'rgba(16, 12, 10, 0.85)'
  ctx.lineWidth = (isPreview ? 5.2 : 4.4) / viewScale
  ctx.setLineDash([10 / viewScale, 6 / viewScale])
  ctx.beginPath()
  ctx.moveTo(xStart, yStart)
  ctx.lineTo(xEnd, yEnd)
  ctx.stroke()

  ctx.strokeStyle = isPreview ? '#ffd859' : '#fff0b8'
  ctx.lineWidth = (isPreview ? 2.6 : 2.1) / viewScale
  ctx.beginPath()
  ctx.moveTo(xStart, yStart)
  ctx.lineTo(xEnd, yEnd)
  ctx.stroke()

  // 可编辑侧方向箭头（双层描边）
  const normal = lineFoldNormal(line, side)
  const arrowLen = Math.min(width, height) * 0.13
  const ax = mx + normal.x * arrowLen
  const ay = my + normal.y * arrowLen
  const head = 11 / viewScale
  const angle = Math.atan2(normal.y, normal.x)
  const drawArrowPath = () => {
    ctx.beginPath()
    ctx.moveTo(mx, my)
    ctx.lineTo(ax, ay)
    ctx.moveTo(ax, ay)
    ctx.lineTo(ax - head * Math.cos(angle - 0.52), ay - head * Math.sin(angle - 0.52))
    ctx.moveTo(ax, ay)
    ctx.lineTo(ax - head * Math.cos(angle + 0.52), ay - head * Math.sin(angle + 0.52))
  }
  ctx.setLineDash([])
  ctx.strokeStyle = 'rgba(16, 12, 10, 0.88)'
  ctx.lineWidth = 4.6 / viewScale
  drawArrowPath()
  ctx.stroke()

  ctx.strokeStyle = '#ffd859'
  ctx.lineWidth = 2.3 / viewScale
  drawArrowPath()
  ctx.stroke()

  // 两个选点定位标记
  drawFoldPin(ctx, line.x1, line.y1, viewScale, isPreview)
  drawFoldPin(ctx, line.x2, line.y2, viewScale, isPreview)
  ctx.restore()
}

function drawRadialFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rawN: number,
  angleDeg: number,
  viewScale: number,
  isPreview = false,
): void {
  const n = normalizeFoldN(rawN)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const r = Math.hypot(cx, cy)
  const sectorAngle = (2 * Math.PI) / n
  const startAngle = foldStartAngleRad(angleDeg)
  const endAngle = startAngle + sectorAngle

  ctx.save()
  // 裁剪在画布边界内，避免折痕线溢出画布外框
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()

  // 预览态下压暗非主扇区、轻提亮可编辑主扇区
  if (isPreview) {
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, r, endAngle, startAngle + Math.PI * 2)
    ctx.closePath()
    ctx.fillStyle = 'rgba(10, 14, 12, 0.24)'
    ctx.fill()
  }

  ctx.fillStyle = isPreview ? 'rgba(255, 234, 168, 0.14)' : 'rgba(255, 234, 168, 0.08)'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, r, startAngle, endAngle)
  ctx.closePath()
  ctx.fill()

  // 所有折痕虚线：深色外描边 + 亮米白虚线，红纸上也能一眼看清
  ctx.lineCap = 'round'
  ctx.setLineDash([8 / viewScale, 5 / viewScale])
  const strokeAllRays = () => {
    ctx.beginPath()
    for (let k = 0; k < n; k++) {
      const a = startAngle + k * sectorAngle
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    }
    ctx.stroke()
  }
  ctx.strokeStyle = isPreview ? 'rgba(16, 12, 10, 0.78)' : 'rgba(16, 12, 10, 0.62)'
  ctx.lineWidth = (isPreview ? 3.8 : 3.0) / viewScale
  strokeAllRays()

  ctx.strokeStyle = isPreview ? 'rgba(255, 246, 214, 0.94)' : 'rgba(255, 246, 214, 0.78)'
  ctx.lineWidth = (isPreview ? 1.9 : 1.5) / viewScale
  strokeAllRays()

  // 可用主扇区高亮实线边界（深色打底 + 亮金色实线）
  ctx.setLineDash([])
  const strokeActiveRays = () => {
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(startAngle) * r, cy + Math.sin(startAngle) * r)
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(endAngle) * r, cy + Math.sin(endAngle) * r)
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(16, 12, 10, 0.9)'
  ctx.lineWidth = (isPreview ? 5.0 : 4.2) / viewScale
  strokeActiveRays()

  ctx.strokeStyle = '#ffd859'
  ctx.lineWidth = (isPreview ? 2.5 : 2.1) / viewScale
  strokeActiveRays()

  // 折叠中心定位点
  drawFoldPin(ctx, cx, cy, viewScale, isPreview)
  ctx.restore()
}

/** 按当前折叠栈绘制全部折痕参考线（每条放射/直线折叠各保留自己的折痕与可编辑方向提示）。 */
export function drawFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fold: FoldState,
  viewScale: number,
): void {
  if (!fold.enabled || fold.folds.length === 0) return
  for (const op of fold.folds) {
    if (op.kind === 'line') {
      drawLineFoldGuides(ctx, width, height, op.line, op.side, viewScale)
    } else {
      drawRadialFoldGuides(ctx, width, height, op.n, op.angleDeg, viewScale)
    }
  }
}

export const TOOLS: Tool[] = [
  {
    id: 'fold.fold',
    label: '对称折叠',
    group: 'fold',
    hint: '确定后叠加一次 n 折折叠：与已有折痕取交集，主扇区内操作会实时对称同步到全部折痕副本',
    stubbed: false,
    params: [{ key: 'n', label: '折叠数', type: 'select', options: FOLD_OPTIONS, defaultValue: '8' }],
    onApply: (ctx) => {
      const n = normalizeFoldN(numParam(ctx.params, 'n', 8))
      ensurePaperOnEmptyMask(ctx)
      ctx.commit()
      const existing = ctx.fold.folds ?? []
      ctx.setFold({
        enabled: true,
        folds: [...existing, { kind: 'radial', n, angleDeg: 0 }],
      })
      ctx.log(`进入 ${n} 折折叠状态（第 ${existing.length + 1} 次折叠）`, {
        n,
        foldCount: existing.length + 1,
      })
      return true
    },
    renderOverlay: (ctx, width, height, params, viewScale) => {
      const n = normalizeFoldN(numParam(params, 'n', 8))
      drawRadialFoldGuides(ctx, width, height, n, 0, viewScale, true)
    },
  },
  {
    id: 'fold.line',
    label: '直线折叠',
    group: 'fold',
    hint: '在画布依次点击两点确定折痕直线（可沿对角线），选定可编辑侧后点「确定直线折叠」；可多次叠加折痕，编辑时同步镜像到全部折痕副本',
    stubbed: false,
    applyLabel: '确定直线折叠',
    params: [
      {
        key: 'keepSide',
        label: '可编辑侧（保留侧）',
        type: 'select',
        options: [
          { label: 'A→B 右侧（默认）', value: '1' },
          { label: 'A→B 左侧', value: '-1' },
        ],
        defaultValue: '1',
      },
    ],
    onPointerDown: (ctx) => {
      if (!ctx.point) return
      if (!lineFoldDraft || lineFoldDraft.b) {
        lineFoldDraft = { a: { ...ctx.point }, b: null }
      } else {
        if (Math.hypot(ctx.point.x - lineFoldDraft.a.x, ctx.point.y - lineFoldDraft.a.y) < 8) {
          ctx.redraw()
          return
        }
        lineFoldDraft = { a: lineFoldDraft.a, b: { ...ctx.point } }
      }
      ctx.redraw()
    },
    onApply: (ctx) => {
      if (!lineFoldDraft || !lineFoldDraft.b) {
        ctx.redraw()
        return false
      }
      const a = lineFoldDraft.a
      const b = lineFoldDraft.b
      if (Math.hypot(b.x - a.x, b.y - a.y) < 8) {
        ctx.redraw()
        return false
      }
      const side = strParam(ctx.params, 'keepSide', '1') === '-1' ? -1 : 1
      const line = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
      ensurePaperOnEmptyMask(ctx)
      ctx.commit()
      const existing = ctx.fold.folds ?? []
      const next: FoldOp[] = [...existing, { kind: 'line', line, side }]
      ctx.setFold({ enabled: true, folds: next })
      lineFoldDraft = null
      ctx.log(`直线折叠（保留${side === 1 ? '右侧' : '左侧'}，第 ${next.length} 次折叠）`, {
        x1: Math.round(line.x1),
        y1: Math.round(line.y1),
        x2: Math.round(line.x2),
        y2: Math.round(line.y2),
        side,
        foldCount: next.length,
      })
      return true
    },
    renderOverlay: (ctx, width, height, params, viewScale) => {
      const side = strParam(params, 'keepSide', '1') === '-1' ? -1 : 1
      const draft = lineFoldDraft
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, width, height)
      ctx.clip()
      if (draft?.b) {
        drawLineFoldGuides(
          ctx,
          width,
          height,
          { x1: draft.a.x, y1: draft.a.y, x2: draft.b.x, y2: draft.b.y },
          side,
          viewScale,
          true,
        )
      } else if (draft) {
        drawFoldPin(ctx, draft.a.x, draft.a.y, viewScale, true)
      }
      const tip = !draft
        ? '直线折叠：在画布点击第 1 个点'
        : !draft.b
          ? '直线折叠：再点击第 2 个点确定折痕，随后点「确定直线折叠」'
          : '折痕已确定：可重新点击选点，或点「确定直线折叠」应用'
      const fontSize = 13 / viewScale
      ctx.font = `600 ${fontSize}px sans-serif`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      const padX = 10 / viewScale
      const padY = 6 / viewScale
      const tx = 10 / viewScale
      const ty = 10 / viewScale
      const textW = ctx.measureText(tip).width
      ctx.fillStyle = 'rgba(20, 15, 12, 0.82)'
      ctx.fillRect(tx - padX * 0.4, ty - padY * 0.4, textW + padX * 0.8, fontSize + padY * 1.1)
      ctx.strokeStyle = 'rgba(255, 216, 89, 0.55)'
      ctx.lineWidth = 1 / viewScale
      ctx.strokeRect(tx - padX * 0.4, ty - padY * 0.4, textW + padX * 0.8, fontSize + padY * 1.1)
      ctx.fillStyle = '#fff4d6'
      ctx.fillText(tip, tx, ty)
      ctx.restore()
    },
  },
  {
    id: 'fold.unfold',
    label: '展开',
    group: 'fold',
    hint: '逐层展开最近一次折叠；当展开最后一次折叠后退出折叠状态',
    stubbed: false,
    onApply: (ctx) => {
      const folds = ctx.fold.folds ?? []
      if (!ctx.fold.enabled || folds.length === 0) return false
      ctx.commit()
      const remaining = folds.slice(0, -1)
      if (remaining.length > 0) {
        ctx.setFold({ enabled: true, folds: remaining })
        ctx.log(`展开上一折（剩余 ${remaining.length} 次折叠）`, {
          remainingFolds: remaining.length,
        })
      } else {
        ctx.setFold(defaultFoldState())
        ctx.log('展开（退出折叠状态）', { remainingFolds: 0 })
      }
      return true
    },
  },
  {
    id: 'cut.scissors',
    label: '裁剪',
    group: 'cut',
    hint: '沿手绘路径剪开，闭合路径内部被剪掉，开放路径剪出细缝',
    stubbed: false,
    params: [
      {
        key: 'closed',
        label: '闭合路径',
        type: 'select',
        options: [
          { label: '是', value: 'true' },
          { label: '否', value: 'false' },
        ],
        defaultValue: 'true',
      },
    ],
    onPointerDown: (ctx) => {
      if (!canStartFoldedEdit(ctx) || !ctx.point) {
        scissorsPath = []
        return
      }
      scissorsPath = [{ ...ctx.point }]
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || scissorsPath.length === 0) return
      const prev = scissorsPath[scissorsPath.length - 1]
      if (Math.hypot(ctx.point.x - prev.x, ctx.point.y - prev.y) >= 2) {
        scissorsPath.push({ ...ctx.point })
      }
    },
    onPointerUp: (ctx) => {
      if (ctx.point && scissorsPath.length > 0) {
        scissorsPath.push({ ...ctx.point })
      }
      const path = scissorsPath
      scissorsPath = []
      if (path.length === 0) return

      const closed = strParam(ctx.params, 'closed', 'true') === 'true'
      const drawPath = (buf: Uint8Array, val: 0 | 255) => {
        if (closed && path.length >= 3) {
          fillPolygon(buf, ctx.width, ctx.height, path, val)
        } else {
          drawPolyline(buf, ctx.width, ctx.height, path, 2, val)
        }
      }
      const changed = applyToolMaskEdit(
        ctx,
        0,
        (m) => drawPath(m, 0),
        (fp) => drawPath(fp, 255),
      )
      if (!changed) return
      ctx.commit()
      ctx.log(closed ? '闭合路径裁剪' : '开放路径裁剪', { closed, points: path.length })
    },
    onPointerCancel: () => {
      scissorsPath = []
    },
    renderOverlay: (ctx, width, height, params, viewScale, fold) => {
      if (scissorsPath.length < 2) return
      const closed = strParam(params, 'closed', 'true') === 'true'

      const drawStrokePath = (pts: MaskPoint[], alpha: number) => {
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y)
        }
        if (closed) {
          ctx.closePath()
          ctx.fillStyle = 'rgba(20, 17, 15, 0.22)'
          ctx.fill()
        }
        ctx.strokeStyle = '#14110f'
        ctx.lineWidth = 2 / viewScale
        ctx.setLineDash([6 / viewScale, 4 / viewScale])
        ctx.stroke()
        ctx.restore()
      }

      if (!fold.enabled) {
        drawStrokePath(scissorsPath, 1)
        return
      }

      // 折叠状态下同步预览全部物理镜像位置（按折叠栈逆序展开）的裁剪虚线
      const mappedPaths = mapPathToFoldTargets(scissorsPath, width, height, fold)
      for (let k = 0; k < mappedPaths.length; k++) {
        if (mappedPaths[k].length < 2) continue
        drawStrokePath(mappedPaths[k], k === 0 ? 1 : 0.4)
      }
    },
  },
  {
    id: 'cut.punch',
    label: '挖洞',
    group: 'cut',
    hint: '在纸面上打一个形状孔（圆 / 方 / 水滴 / 月牙）',
    stubbed: false,
    params: [
      {
        key: 'shape',
        label: '形状',
        type: 'select',
        options: [
          { label: '圆', value: 'circle' },
          { label: '方', value: 'square' },
          { label: '水滴', value: 'drop' },
          { label: '月牙', value: 'crescent' },
        ],
        defaultValue: 'circle',
      },
      { key: 'size', label: '尺寸(px)', type: 'number', min: 4, max: 120, step: 1, defaultValue: 24 },
    ],
    onPointerDown: (ctx) => {
      if (!canStartFoldedEdit(ctx) || !ctx.point) return
      const shape = strParam(ctx.params, 'shape', 'circle') as PunchShape
      const size = Math.max(4, numParam(ctx.params, 'size', 24))
      const px = ctx.point.x
      const py = ctx.point.y
      const changed = applyToolMaskEdit(
        ctx,
        0,
        (m) => punchHole(m, ctx.width, ctx.height, px, py, shape, size),
        holeEditToFootprint((fp) => punchHole(fp, ctx.width, ctx.height, px, py, shape, size)),
      )
      if (!changed) return
      ctx.redraw()
      ctx.commit()
      ctx.log(`挖洞（${shape}）`, { shape, size, x: Math.round(px), y: Math.round(py) })
    },
    renderOverlay: (ctx, width, height, params, viewScale, fold, hoverPoint) => {
      if (!hoverPoint) return
      if (fold.enabled && !isPointInFoldRegion(hoverPoint.x, hoverPoint.y, width, height, fold)) return
      const shape = strParam(params, 'shape', 'circle') as PunchShape
      const size = Math.max(4, numParam(params, 'size', 24))
      const transforms = fold.enabled
        ? foldTransformsAtPoint(hoverPoint.x, hoverPoint.y, width, height, fold)
        : [{ m00: 1, m01: 0, m10: 0, m11: 1, tx: 0, ty: 0 }]

      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, width, height)
      ctx.clip()

      for (let i = 0; i < transforms.length; i++) {
        const t = transforms[i]
        const primary = i === 0
        ctx.save()
        ctx.globalAlpha = primary ? 0.95 : 0.45
        ctx.transform(t.m00, t.m10, t.m01, t.m11, t.tx, t.ty)
        tracePunchShapePath(ctx, hoverPoint.x, hoverPoint.y, shape, size)
        ctx.fillStyle = 'rgba(18, 46, 36, 0.24)'
        ctx.fill()
        ctx.setLineDash([5 / viewScale, 4 / viewScale])
        ctx.strokeStyle = 'rgba(16, 12, 10, 0.85)'
        ctx.lineWidth = (primary ? 3.2 : 2.4) / viewScale
        ctx.stroke()
        ctx.strokeStyle = '#ffd859'
        ctx.lineWidth = (primary ? 1.5 : 1.15) / viewScale
        ctx.stroke()
        ctx.restore()
      }
      ctx.restore()
    },
  },
  {
    id: 'cut.brush',
    label: '补纸',
    group: 'cut',
    hint: '画笔把镂空补回纸面',
    stubbed: false,
    params: [{ key: 'radius', label: '半径(px)', type: 'number', min: 1, max: 60, step: 1, defaultValue: 8 }],
    onPointerDown: (ctx) => {
      if (!canStartFoldedEdit(ctx) || !ctx.point) {
        lastBrushPoint = null
        return
      }
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      const px = ctx.point.x
      const py = ctx.point.y
      lastBrushPoint = { x: px, y: py }
      applyToolMaskEdit(
        ctx,
        255,
        (m) => drawDisc(m, ctx.width, ctx.height, px, py, radius, 255),
        (fp) => drawDisc(fp, ctx.width, ctx.height, px, py, radius, 255),
      )
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      const x1 = lastBrushPoint.x
      const y1 = lastBrushPoint.y
      const x2 = ctx.point.x
      const y2 = ctx.point.y
      applyToolMaskEdit(
        ctx,
        255,
        (m) => drawCapsule(m, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
        (fp) => drawCapsule(fp, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
      )
      lastBrushPoint = { x: x2, y: y2 }
    },
    onPointerUp: (ctx) => {
      if (!lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      if (ctx.point) {
        const x1 = lastBrushPoint.x
        const y1 = lastBrushPoint.y
        const x2 = ctx.point.x
        const y2 = ctx.point.y
        applyToolMaskEdit(
          ctx,
          255,
          (m) => drawCapsule(m, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
          (fp) => drawCapsule(fp, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
        )
      }
      lastBrushPoint = null
      ctx.commit()
      ctx.log('补纸画笔', { radius })
    },
    renderOverlay: (ctx, width, height, params, viewScale, fold, hoverPoint) => {
      const radius = Math.max(1, numParam(params, 'radius', 8))
      drawBrushCursorPreview(ctx, width, height, radius, viewScale, fold, hoverPoint, 'brush')
    },
  },
  {
    id: 'cut.erase',
    label: '擦除',
    group: 'cut',
    hint: '橡皮把纸面擦成镂空',
    stubbed: false,
    params: [{ key: 'radius', label: '半径(px)', type: 'number', min: 1, max: 60, step: 1, defaultValue: 8 }],
    onPointerDown: (ctx) => {
      if (!canStartFoldedEdit(ctx) || !ctx.point) {
        lastBrushPoint = null
        return
      }
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      const px = ctx.point.x
      const py = ctx.point.y
      lastBrushPoint = { x: px, y: py }
      applyToolMaskEdit(
        ctx,
        0,
        (m) => drawDisc(m, ctx.width, ctx.height, px, py, radius, 0),
        (fp) => drawDisc(fp, ctx.width, ctx.height, px, py, radius, 255),
      )
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      const x1 = lastBrushPoint.x
      const y1 = lastBrushPoint.y
      const x2 = ctx.point.x
      const y2 = ctx.point.y
      applyToolMaskEdit(
        ctx,
        0,
        (m) => drawCapsule(m, ctx.width, ctx.height, x1, y1, x2, y2, radius, 0),
        (fp) => drawCapsule(fp, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
      )
      lastBrushPoint = { x: x2, y: y2 }
    },
    onPointerUp: (ctx) => {
      if (!lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      if (ctx.point) {
        const x1 = lastBrushPoint.x
        const y1 = lastBrushPoint.y
        const x2 = ctx.point.x
        const y2 = ctx.point.y
        applyToolMaskEdit(
          ctx,
          0,
          (m) => drawCapsule(m, ctx.width, ctx.height, x1, y1, x2, y2, radius, 0),
          (fp) => drawCapsule(fp, ctx.width, ctx.height, x1, y1, x2, y2, radius, 255),
        )
      }
      lastBrushPoint = null
      ctx.commit()
      ctx.log('擦除镂空', { radius })
    },
    renderOverlay: (ctx, width, height, params, viewScale, fold, hoverPoint) => {
      const radius = Math.max(1, numParam(params, 'radius', 8))
      drawBrushCursorPreview(ctx, width, height, radius, viewScale, fold, hoverPoint, 'erase')
    },
  },
  {
    id: 'cut.bridge',
    label: '连接线',
    group: 'cut',
    hint: '在两处纸面之间手动拉一根连接桥',
    stubbed: false,
    params: [{ key: 'width', label: '线宽(px)', type: 'number', min: 2, max: 40, step: 1, defaultValue: 8 }],
    onPointerDown: (ctx) => {
      if (!canStartFoldedEdit(ctx) || !ctx.point) {
        bridgeDrag = null
        return
      }
      bridgeDrag = { start: { ...ctx.point }, end: { ...ctx.point } }
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !bridgeDrag) return
      bridgeDrag.end = { ...ctx.point }
    },
    onPointerUp: (ctx) => {
      if (!bridgeDrag) return
      const end = ctx.point ?? bridgeDrag.end
      const start = bridgeDrag.start
      bridgeDrag = null

      const width = Math.max(2, numParam(ctx.params, 'width', 8))
      const changed = applyToolMaskEdit(
        ctx,
        255,
        (m) => drawCapsule(m, ctx.width, ctx.height, start.x, start.y, end.x, end.y, width / 2, 255),
        (fp) => drawCapsule(fp, ctx.width, ctx.height, start.x, start.y, end.x, end.y, width / 2, 255),
      )
      if (!changed) return
      ctx.commit()
      ctx.log('手动连接桥', {
        x1: Math.round(start.x),
        y1: Math.round(start.y),
        x2: Math.round(end.x),
        y2: Math.round(end.y),
        width,
      })
    },
    onPointerCancel: () => {
      bridgeDrag = null
    },
    renderOverlay: (ctx, width, height, params, _viewScale, fold) => {
      if (!bridgeDrag) return
      const lineWidth = Math.max(2, numParam(params, 'width', 8))
      const drawSeg = (a: MaskPoint, b: MaskPoint, alpha: number) => {
        ctx.save()
        ctx.strokeStyle = `rgba(200, 16, 46, ${alpha})`
        ctx.lineWidth = lineWidth
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
        ctx.restore()
      }
      if (!fold.enabled) {
        drawSeg(bridgeDrag.start, bridgeDrag.end, 0.7)
        return
      }
      const segs = mapPathToFoldTargets([bridgeDrag.start, bridgeDrag.end], width, height, fold)
      for (let k = 0; k < segs.length; k++) {
        if (segs[k].length < 2) continue
        drawSeg(segs[k][0], segs[k][1], k === 0 ? 0.72 : 0.3)
      }
    },
  },
  {
    id: 'cut.stamp',
    label: '纹样印章',
    group: 'cut',
    hint: '点击画布放置印章贴纸，可拖动、四角缩放、顶部旋转，确认后正式盖章',
    stubbed: false,
    params: [
      {
        key: 'pattern',
        label: '纹样',
        type: 'select',
        options: [
          { label: '锯齿纹', value: 'sawtooth' },
          { label: '月牙纹', value: 'crescent' },
          { label: '圆点纹', value: 'dot' },
          { label: '云纹', value: 'cloud' },
        ],
        defaultValue: 'sawtooth',
      },
      { key: 'size', label: '尺寸(px)', type: 'number', min: 16, max: 260, step: 1, defaultValue: 84 },
      { key: 'angle', label: '旋转角度(°)', type: 'number', min: -180, max: 180, step: 1, defaultValue: 0 },
      { key: 'density', label: '密度', type: 'number', min: 1, max: 10, step: 1, defaultValue: 3 },
    ],
  },
  {
    id: 'transform.rotate',
    label: '旋转',
    group: 'transform',
    hint: '绕画布中心平滑旋转（折叠状态下可用扇区与直线折痕会同步旋转）',
    stubbed: false,
    params: [{ key: 'angle', label: '角度(°)', type: 'number', min: -180, max: 180, step: 1, defaultValue: 15 }],
    onApply: (ctx) => {
      const angle = numParam(ctx.params, 'angle', 15)
      if (angle === 0) return
      const oldW = ctx.width
      const oldH = ctx.height
      const { mask, width, height, origin } = rotationOriginTracker.applyIncrementalExpanded(
        ctx.mask,
        ctx.width,
        ctx.height,
        angle,
        ctx.snapshotKey,
      )
      if (ctx.setMaskBuffer) {
        ctx.setMaskBuffer({ mask, width, height })
      } else if (width === ctx.width && height === ctx.height) {
        ctx.mask.set(mask)
      }
      const nextKey = ctx.commit()
      rotationOriginTracker.record(nextKey, origin)
      if (ctx.fold.enabled && ctx.fold.folds.length > 0) {
        const oldCx = (oldW - 1) / 2
        const oldCy = (oldH - 1) / 2
        const newCx = (width - 1) / 2
        const newCy = (height - 1) / 2
        const rad = (angle * Math.PI) / 180
        const cos = Math.cos(rad)
        const sin = Math.sin(rad)
        const rot = (p: MaskPoint): MaskPoint => {
          const dx = p.x - oldCx
          const dy = p.y - oldCy
          return { x: newCx + dx * cos - dy * sin, y: newCy + dx * sin + dy * cos }
        }
        const nextFolds: FoldOp[] = ctx.fold.folds.map((op) => {
          if (op.kind === 'line') {
            const p1 = rot({ x: op.line.x1, y: op.line.y1 })
            const p2 = rot({ x: op.line.x2, y: op.line.y2 })
            return {
              kind: 'line',
              line: { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y },
              side: op.side,
            }
          }
          return {
            kind: 'radial',
            n: op.n,
            angleDeg: normalizeAngleDeg(op.angleDeg + angle),
          }
        })
        ctx.setFold({ ...ctx.fold, folds: nextFolds })
      }
      ctx.log(`旋转 ${angle}°`, { angle, totalAngle: origin.totalAngle })
    },
  },
  {
    id: 'transform.translate',
    label: '平移',
    group: 'transform',
    hint: '拖动下方圆形摇杆或直接在画布上拖动，整张纸将在切割垫上无损移动（松手生效）',
    stubbed: false,
  },
  {
    id: 'view.pan',
    label: '平移视图',
    group: 'view',
    hint: '拖动查看画布（不改变作品内容）',
    stubbed: false,
  },
]

export function getTool(id: string): Tool | null {
  return TOOLS.find((t) => t.id === id) ?? null
}

export function defaultParamsOf(tool: Tool): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const p of tool.params ?? []) out[p.key] = p.defaultValue
  return out
}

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
  isPointInFoldRegion,
  lineFoldNormal,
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
  /** 可选：在掩码坐标系上绘制实时交互预览（折痕参考线、裁剪路径、连接桥预览等）。 */
  renderOverlay?: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    params: Record<string, unknown>,
    viewScale: number,
    fold: FoldState,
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

/** 绘制直线折叠的折痕、可编辑侧方向箭头与两个定位点。 */
export function drawLineFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  line: { x1: number; y1: number; x2: number; y2: number },
  side: number,
  viewScale: number,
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

  // 折痕虚线延伸至整个画布
  ctx.strokeStyle = 'rgba(200, 16, 46, 0.82)'
  ctx.lineWidth = 1.75 / viewScale
  ctx.setLineDash([7 / viewScale, 4 / viewScale])
  ctx.beginPath()
  ctx.moveTo(mx - ux * reach, my - uy * reach)
  ctx.lineTo(mx + ux * reach, my + uy * reach)
  ctx.stroke()

  // 可编辑侧方向箭头
  const normal = lineFoldNormal(line, side)
  const arrowLen = Math.min(width, height) * 0.12
  const ax = mx + normal.x * arrowLen
  const ay = my + normal.y * arrowLen
  ctx.setLineDash([])
  ctx.strokeStyle = 'rgba(200, 16, 46, 0.92)'
  ctx.lineWidth = 1.6 / viewScale
  ctx.beginPath()
  ctx.moveTo(mx, my)
  ctx.lineTo(ax, ay)
  const head = 8 / viewScale
  const angle = Math.atan2(normal.y, normal.x)
  ctx.moveTo(ax, ay)
  ctx.lineTo(ax - head * Math.cos(angle - 0.5), ay - head * Math.sin(angle - 0.5))
  ctx.moveTo(ax, ay)
  ctx.lineTo(ax - head * Math.cos(angle + 0.5), ay - head * Math.sin(angle + 0.5))
  ctx.stroke()

  // 两个选点定位标记
  for (const p of [
    { x: line.x1, y: line.y1 },
    { x: line.x2, y: line.y2 },
  ]) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, 5 / viewScale, 0, Math.PI * 2)
    ctx.fillStyle = '#fff5e6'
    ctx.fill()
    ctx.strokeStyle = '#c8102e'
    ctx.lineWidth = 1.8 / viewScale
    ctx.stroke()
  }
  ctx.restore()
}

function drawRadialFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rawN: number,
  angleDeg: number,
  viewScale: number,
): void {
  const n = normalizeFoldN(rawN)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const r = Math.hypot(cx, cy)
  const sectorAngle = (2 * Math.PI) / n
  const startAngle = foldStartAngleRad(angleDeg)

  ctx.save()
  // 裁剪在画布边界内，避免折痕线溢出画布外框
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()

  // 所有折痕虚线
  ctx.strokeStyle = 'rgba(200, 16, 46, 0.35)'
  ctx.lineWidth = 1 / viewScale
  ctx.setLineDash([6 / viewScale, 4 / viewScale])
  for (let k = 0; k < n; k++) {
    const a = startAngle + k * sectorAngle
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    ctx.stroke()
  }

  // 可用主扇区高亮实线边界
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(200, 16, 46, 0.05)'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, r, startAngle, startAngle + sectorAngle)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = 'rgba(200, 16, 46, 0.9)'
  ctx.lineWidth = 1.75 / viewScale
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + Math.cos(startAngle) * r, cy + Math.sin(startAngle) * r)
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + Math.cos(startAngle + sectorAngle) * r, cy + Math.sin(startAngle + sectorAngle) * r)
  ctx.stroke()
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
      drawRadialFoldGuides(ctx, width, height, n, 0, viewScale)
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
        drawLineFoldGuides(ctx, width, height, { x1: draft.a.x, y1: draft.a.y, x2: draft.b.x, y2: draft.b.y }, side, viewScale)
      } else if (draft) {
        ctx.beginPath()
        ctx.arc(draft.a.x, draft.a.y, 5 / viewScale, 0, Math.PI * 2)
        ctx.fillStyle = '#fff5e6'
        ctx.fill()
        ctx.strokeStyle = '#c8102e'
        ctx.lineWidth = 1.8 / viewScale
        ctx.stroke()
      }
      const tip = !draft
        ? '直线折叠：在画布点击第 1 个点'
        : !draft.b
          ? '直线折叠：再点击第 2 个点确定折痕，随后点「确定直线折叠」'
          : '折痕已确定：可重新点击选点，或点「确定直线折叠」应用'
      ctx.font = `${13 / viewScale}px sans-serif`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.lineWidth = 3.5 / viewScale
      ctx.strokeStyle = 'rgba(245, 239, 230, 0.92)'
      ctx.fillStyle = '#7a1b25'
      const tx = 10 / viewScale
      const ty = 10 / viewScale
      ctx.strokeText(tip, tx, ty)
      ctx.fillText(tip, tx, ty)
      ctx.restore()
    },
  },
  {
    id: 'fold.unfold',
    label: '展开',
    group: 'fold',
    hint: '退出全部折叠状态，恢复整张剪纸的完整不透明显示与自由编辑（用撤销可逐次退回上一折）',
    stubbed: false,
    onApply: (ctx) => {
      const folds = ctx.fold.folds ?? []
      if (!ctx.fold.enabled || folds.length === 0) return false
      ctx.commit()
      ctx.setFold(defaultFoldState())
      ctx.log(`展开（退出全部 ${folds.length} 次折叠）`, { foldCount: folds.length })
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

      // 折叠状态下同步预览全部对称位置（放射折叠 n 个扇区 / 直线折叠镜像）的裁剪虚线
      const count = mapPointToFoldTargets(scissorsPath[0].x, scissorsPath[0].y, width, height, fold).length
      const perTarget: MaskPoint[][] = Array.from({ length: count }, () => [])
      for (const p of scissorsPath) {
        const mapped = mapPointToFoldTargets(p.x, p.y, width, height, fold)
        for (let k = 0; k < count; k++) perTarget[k].push(mapped[k])
      }
      for (let k = 0; k < count; k++) {
        drawStrokePath(perTarget[k], k === 0 ? 1 : 0.4)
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
      const starts = mapPointToFoldTargets(bridgeDrag.start.x, bridgeDrag.start.y, width, height, fold)
      const ends = mapPointToFoldTargets(bridgeDrag.end.x, bridgeDrag.end.y, width, height, fold)
      for (let k = 0; k < starts.length; k++) {
        drawSeg(starts[k], ends[k], k === 0 ? 0.72 : 0.3)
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
      const origin = rotationOriginTracker.applyIncremental(
        ctx.mask,
        ctx.width,
        ctx.height,
        angle,
        ctx.snapshotKey,
      )
      const nextKey = ctx.commit()
      rotationOriginTracker.record(nextKey, origin)
      if (ctx.fold.enabled && ctx.fold.folds.length > 0) {
        const cx = (ctx.width - 1) / 2
        const cy = (ctx.height - 1) / 2
        const rad = (angle * Math.PI) / 180
        const cos = Math.cos(rad)
        const sin = Math.sin(rad)
        const rot = (p: MaskPoint): MaskPoint => {
          const dx = p.x - cx
          const dy = p.y - cy
          return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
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

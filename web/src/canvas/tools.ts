/**
 * 工作台工具注册表。
 *
 * 新增工具 = 在 TOOLS 里追加一个对象，界面会自动出现按钮与参数面板。
 * 所有底层掩码算法已实现于 ./maskOps.ts。
 */

import {
  drawCapsule,
  drawDisc,
  drawPolyline,
  fillPolygon,
  foldToSector,
  normalizeFoldN,
  punchHole,
  RotationOriginTracker,
  stampPattern,
  translateMask,
  unfoldFromSector,
  type MaskPoint,
  type PunchShape,
  type StampPattern,
} from './maskOps'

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
  /** 给负责人的实现提示。 */
  todo?: string
  params?: ToolParam[]
  onPointerDown?: (ctx: ToolContext) => void
  onPointerMove?: (ctx: ToolContext) => void
  onPointerUp?: (ctx: ToolContext) => void
  onPointerCancel?: (ctx: ToolContext) => void
  /** 一次性动作（旋转/平移/展开等），由参数面板的"应用"按钮触发。 */
  onApply?: (ctx: ToolContext) => void
  /** 可选：在掩码坐标系上绘制实时交互预览（折痕参考线、裁剪路径、连接桥预览等）。 */
  renderOverlay?: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    params: Record<string, unknown>,
    viewScale: number,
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
let translateDrag: { start: MaskPoint; dx: number; dy: number } | null = null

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

/** 在画布上绘制 n 折对称参考线与主扇区高亮边界。 */
function drawFoldGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  params: Record<string, unknown>,
  viewScale: number,
): void {
  const n = normalizeFoldN(numParam(params, 'n', 8))
  const cx = width / 2
  const cy = height / 2
  const r = Math.hypot(cx, cy)
  const sectorAngle = (2 * Math.PI) / n
  const startAngle = -Math.PI / 2

  ctx.save()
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

  // 主扇区高亮填充与实线边界
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(200, 16, 46, 0.08)'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, Math.min(cx, cy) * 0.96, startAngle, startAngle + sectorAngle)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = 'rgba(200, 16, 46, 0.85)'
  ctx.lineWidth = 1.75 / viewScale
  ctx.stroke()
  ctx.restore()
}

export const TOOLS: Tool[] = [
  {
    id: 'fold.fold',
    label: '折叠',
    group: 'fold',
    hint: '把当前画布按 n 折收拢成一个扇区，之后只在扇区内裁剪',
    stubbed: false,
    params: [{ key: 'n', label: '折叠数', type: 'select', options: FOLD_OPTIONS, defaultValue: '8' }],
    onApply: (ctx) => {
      const n = normalizeFoldN(numParam(ctx.params, 'n', 8))
      foldToSector(ctx.mask, ctx.width, ctx.height, n)
      ctx.commit()
      ctx.log(`折叠为 ${n} 折扇区`, { n })
    },
    renderOverlay: drawFoldGuides,
  },
  {
    id: 'fold.unfold',
    label: '展开',
    group: 'fold',
    hint: '按 D_n 群把扇区旋转 + 镜像展开成完整团花',
    stubbed: false,
    params: [{ key: 'n', label: '折叠数', type: 'select', options: FOLD_OPTIONS, defaultValue: '8' }],
    onApply: (ctx) => {
      const n = normalizeFoldN(numParam(ctx.params, 'n', 8))
      unfoldFromSector(ctx.mask, ctx.width, ctx.height, n)
      ctx.commit()
      ctx.log(`展开为 ${n} 折团花`, { n })
    },
    renderOverlay: drawFoldGuides,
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
      scissorsPath = ctx.point ? [{ ...ctx.point }] : []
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
      if (closed && path.length >= 3) {
        fillPolygon(ctx.mask, ctx.width, ctx.height, path, 0)
      } else {
        drawPolyline(ctx.mask, ctx.width, ctx.height, path, 2, 0)
      }
      ctx.commit()
      ctx.log(closed ? '闭合路径裁剪' : '开放路径裁剪', { closed, points: path.length })
    },
    renderOverlay: (ctx, _w, _h, params, viewScale) => {
      if (scissorsPath.length < 2) return
      const closed = strParam(params, 'closed', 'true') === 'true'
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(scissorsPath[0].x, scissorsPath[0].y)
      for (let i = 1; i < scissorsPath.length; i++) {
        ctx.lineTo(scissorsPath[i].x, scissorsPath[i].y)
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
      if (!ctx.point) return
      const shape = strParam(ctx.params, 'shape', 'circle') as PunchShape
      const size = Math.max(4, numParam(ctx.params, 'size', 24))
      punchHole(ctx.mask, ctx.width, ctx.height, ctx.point.x, ctx.point.y, shape, size)
      ctx.redraw()
      ctx.commit()
      ctx.log(`挖洞（${shape}）`, { shape, size, x: Math.round(ctx.point.x), y: Math.round(ctx.point.y) })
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
      if (!ctx.point) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      lastBrushPoint = { ...ctx.point }
      drawDisc(ctx.mask, ctx.width, ctx.height, ctx.point.x, ctx.point.y, radius, 255)
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      drawCapsule(
        ctx.mask,
        ctx.width,
        ctx.height,
        lastBrushPoint.x,
        lastBrushPoint.y,
        ctx.point.x,
        ctx.point.y,
        radius,
        255,
      )
      lastBrushPoint = { ...ctx.point }
    },
    onPointerUp: (ctx) => {
      if (!lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      if (ctx.point) {
        drawCapsule(
          ctx.mask,
          ctx.width,
          ctx.height,
          lastBrushPoint.x,
          lastBrushPoint.y,
          ctx.point.x,
          ctx.point.y,
          radius,
          255,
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
      if (!ctx.point) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      lastBrushPoint = { ...ctx.point }
      drawDisc(ctx.mask, ctx.width, ctx.height, ctx.point.x, ctx.point.y, radius, 0)
      ctx.redraw()
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      drawCapsule(
        ctx.mask,
        ctx.width,
        ctx.height,
        lastBrushPoint.x,
        lastBrushPoint.y,
        ctx.point.x,
        ctx.point.y,
        radius,
        0,
      )
      lastBrushPoint = { ...ctx.point }
    },
    onPointerUp: (ctx) => {
      if (!lastBrushPoint) return
      const radius = Math.max(1, numParam(ctx.params, 'radius', 8))
      if (ctx.point) {
        drawCapsule(
          ctx.mask,
          ctx.width,
          ctx.height,
          lastBrushPoint.x,
          lastBrushPoint.y,
          ctx.point.x,
          ctx.point.y,
          radius,
          0,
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
      if (!ctx.point) return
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
      drawCapsule(ctx.mask, ctx.width, ctx.height, start.x, start.y, end.x, end.y, width / 2, 255)
      ctx.commit()
      ctx.log('手动连接桥', {
        x1: Math.round(start.x),
        y1: Math.round(start.y),
        x2: Math.round(end.x),
        y2: Math.round(end.y),
        width,
      })
    },
    renderOverlay: (ctx, _w, _h, params) => {
      if (!bridgeDrag) return
      const width = Math.max(2, numParam(params, 'width', 8))
      ctx.save()
      ctx.strokeStyle = 'rgba(200, 16, 46, 0.7)'
      ctx.lineWidth = width
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(bridgeDrag.start.x, bridgeDrag.start.y)
      ctx.lineTo(bridgeDrag.end.x, bridgeDrag.end.y)
      ctx.stroke()
      ctx.restore()
    },
  },
  {
    id: 'cut.stamp',
    label: '纹样印章',
    group: 'cut',
    hint: '盖一个传统纹样（锯齿纹 / 月牙纹 / 圆点纹 / 云纹）',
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
      { key: 'size', label: '尺寸(px)', type: 'number', min: 8, max: 200, step: 1, defaultValue: 48 },
      { key: 'density', label: '密度', type: 'number', min: 1, max: 10, step: 1, defaultValue: 3 },
    ],
    onPointerDown: (ctx) => {
      if (!ctx.point) return
      const pattern = strParam(ctx.params, 'pattern', 'sawtooth') as StampPattern
      const size = Math.max(8, numParam(ctx.params, 'size', 48))
      const density = numParam(ctx.params, 'density', 3)
      stampPattern(ctx.mask, ctx.width, ctx.height, ctx.point.x, ctx.point.y, pattern, size, density)
      ctx.redraw()
      ctx.commit()
      ctx.log(`纹样印章（${pattern}）`, {
        pattern,
        size,
        density,
        x: Math.round(ctx.point.x),
        y: Math.round(ctx.point.y),
      })
    },
  },
  {
    id: 'transform.rotate',
    label: '旋转',
    group: 'transform',
    hint: '绕画布中心平滑旋转（连续旋转基于原图无损累积）',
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
      ctx.log(`旋转 ${angle}°`, { angle, totalAngle: origin.totalAngle })
    },
  },
  {
    id: 'transform.translate',
    label: '平移',
    group: 'transform',
    hint: '拖动下方圆形摇杆或直接在画布上拖动实时预览，松手后生效',
    stubbed: false,
    onPointerDown: (ctx) => {
      if (!ctx.point) return
      translateDrag = { start: { ...ctx.point }, dx: 0, dy: 0 }
      ctx.setTranslatePreview(0, 0)
    },
    onPointerMove: (ctx) => {
      if (!ctx.point || !translateDrag) return
      translateDrag.dx = Math.round(ctx.point.x - translateDrag.start.x)
      translateDrag.dy = Math.round(ctx.point.y - translateDrag.start.y)
      ctx.setTranslatePreview(translateDrag.dx, translateDrag.dy)
    },
    onPointerUp: (ctx) => {
      if (!translateDrag) return
      const dx = ctx.point ? Math.round(ctx.point.x - translateDrag.start.x) : translateDrag.dx
      const dy = ctx.point ? Math.round(ctx.point.y - translateDrag.start.y) : translateDrag.dy
      translateDrag = null
      ctx.clearTranslatePreview()
      if (dx === 0 && dy === 0) return
      translateMask(ctx.mask, ctx.width, ctx.height, dx, dy)
      ctx.commit()
      ctx.log(`平移 (${dx}, ${dy})`, { dx, dy })
    },
    onPointerCancel: (ctx) => {
      translateDrag = null
      ctx.clearTranslatePreview()
    },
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

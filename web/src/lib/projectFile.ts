/**
 * 工程文件（.papercut.json）的序列化、校验与解析。
 * 与导出页导出的 Project JSON 一一对应，导入后可直接恢复到工作台继续编辑。
 */
import { parseArt } from './motifs'
import {
  createEmptyProject,
  DEFAULT_PAPER_COLOR,
  defaultFoldState,
  type AnimationSpec,
  type FoldLine,
  type FoldOp,
  type FoldState,
  type Layer,
  type OpEntry,
  type Point,
  type Project,
  type SourceKind,
  type SwingTarget,
} from '../types/project'

const SOURCE_KINDS: SourceKind[] = ['photo', 'text', 'glyph', 'scratch']
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function positiveInt(value: unknown, fallback: number): number {
  const n = finiteNumber(value, fallback)
  return n > 0 ? Math.round(n) : fallback
}

function normalizeLayer(raw: unknown, index: number, seen: Set<string>): Layer | null {
  if (!isRecord(raw) || typeof raw.maskDataUrl !== 'string' || !raw.maskDataUrl) return null
  let layerId = typeof raw.layerId === 'string' && raw.layerId ? raw.layerId : `layer_${index}`
  if (seen.has(layerId)) layerId = `layer_${index}_${seen.size}`
  seen.add(layerId)
  const paperColor =
    typeof raw.paperColor === 'string' && HEX_COLOR.test(raw.paperColor)
      ? raw.paperColor
      : DEFAULT_PAPER_COLOR
  const offsetX = typeof raw.offsetX === 'number' && Number.isFinite(raw.offsetX) ? raw.offsetX : undefined
  const offsetY = typeof raw.offsetY === 'number' && Number.isFinite(raw.offsetY) ? raw.offsetY : undefined
  return {
    layerId,
    artwork: parseArt(raw.artwork),
    name: typeof raw.name === 'string' ? raw.name : '',
    zDepth: finiteNumber(raw.zDepth, index),
    paperColor,
    lightIntensity: finiteNumber(raw.lightIntensity, 1),
    maskDataUrl: raw.maskDataUrl,
    visible: typeof raw.visible === 'boolean' ? raw.visible : true,
    ...(offsetX !== undefined ? { offsetX } : {}),
    ...(offsetY !== undefined ? { offsetY } : {}),
  }
}

function parseFoldLine(raw: unknown): FoldLine | null {
  if (!isRecord(raw)) return null
  const candidate: FoldLine = {
    x1: finiteNumber(raw.x1, 0),
    y1: finiteNumber(raw.y1, 0),
    x2: finiteNumber(raw.x2, 0),
    y2: finiteNumber(raw.y2, 0),
  }
  return Math.hypot(candidate.x2 - candidate.x1, candidate.y2 - candidate.y1) >= 1
    ? candidate
    : null
}

function parseFoldOp(raw: unknown): FoldOp | null {
  if (!isRecord(raw)) return null
  const isLine = raw.kind === 'line' || raw.mode === 'line' || isRecord(raw.line)
  if (isLine) {
    const line = parseFoldLine(raw.line)
    if (!line) return null
    return { kind: 'line', line, side: raw.side === -1 ? -1 : 1 }
  }
  if (raw.kind === 'radial' || raw.kind === undefined) {
    const n = Math.min(16, Math.max(2, Math.round(finiteNumber(raw.n, 8))))
    return { kind: 'radial', n, angleDeg: finiteNumber(raw.angleDeg, 0) }
  }
  return null
}

function normalizeFold(raw: unknown): FoldState {
  const fallback = defaultFoldState()
  if (!isRecord(raw)) return fallback
  const rawEnabled = typeof raw.enabled === 'boolean' ? raw.enabled : null
  if (rawEnabled === false) return fallback
  const ops: FoldOp[] = []
  if (Array.isArray(raw.folds)) {
    for (const item of raw.folds.slice(0, 16)) {
      const op = parseFoldOp(item)
      if (op) ops.push(op)
    }
  } else {
    // 向后兼容旧版单次折叠 JSON（{enabled, n, angleDeg} 或 {enabled, mode:'line', line, side}）
    const op = parseFoldOp(raw)
    if (op) ops.push(op)
  }
  return ops.length > 0 ? { enabled: true, folds: ops } : fallback
}

function normalizeAnimation(raw: unknown, fallback: AnimationSpec): AnimationSpec {
  if (!isRecord(raw)) return fallback
  const pins: Point[] = Array.isArray(raw.pins)
    ? raw.pins.filter(isRecord).map((p) => ({ x: finiteNumber(p.x, 0), y: finiteNumber(p.y, 0) }))
    : fallback.pins
  const targets: SwingTarget[] = Array.isArray(raw.targets)
    ? raw.targets
        .filter(isRecord)
        .map((t) => ({
          point: isRecord(t.point)
            ? { x: finiteNumber(t.point.x, 0), y: finiteNumber(t.point.y, 0) }
            : { x: 0, y: 0 },
          amplitude: finiteNumber(t.amplitude, 8),
          phase: finiteNumber(t.phase, 0),
        }))
    : fallback.targets
  return {
    pins,
    targets,
    nFrames: Math.max(2, Math.round(finiteNumber(raw.nFrames, fallback.nFrames))),
    fps: Math.max(1, Math.round(finiteNumber(raw.fps, fallback.fps))),
  }
}

function normalizeOps(raw: unknown): OpEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(isRecord)
    .slice(0, 200)
    .map((op, index) => ({
      id: typeof op.id === 'string' ? op.id : `op_imported_${index}`,
      tool: typeof op.tool === 'string' ? op.tool : 'imported',
      label: typeof op.label === 'string' ? op.label : '导入操作',
      params: isRecord(op.params) ? op.params : {},
      at: finiteNumber(op.at, Date.now()),
      stubbed: typeof op.stubbed === 'boolean' ? op.stubbed : false,
    }))
}

export interface NormalizeProjectOptions {
  allowEmpty?: boolean
}

export function normalizeProject(raw: unknown, options: NormalizeProjectOptions = {}): Project {
  if (!isRecord(raw)) throw new Error('工程文件格式无效：根节点必须是对象')
  if (!Array.isArray(raw.layers)) throw new Error('工程文件格式无效：缺少图层列表')

  const seen = new Set<string>()
  const layers = raw.layers
    .map((layer, index) => normalizeLayer(layer, index, seen))
    .filter((layer): layer is Layer => layer !== null)
  if (layers.length === 0 && !options.allowEmpty) {
    throw new Error('工程文件中没有可用的剪纸图层')
  }

  const base = createEmptyProject()
  const metaRaw = isRecord(raw.meta) ? raw.meta : {}
  const sourceRaw = isRecord(metaRaw.source) ? metaRaw.source : {}
  const sourceKind = sourceRaw.kind === 'design' ? 'design' : SOURCE_KINDS.includes(sourceRaw.kind as SourceKind)
    ? (sourceRaw.kind as SourceKind)
    : base.meta.source.kind
  const canvasRaw = isRecord(raw.canvas) ? raw.canvas : {}
  const activeRaw = raw.activeLayerId
  const activeLayerId =
    typeof activeRaw === 'string' && layers.some((layer) => layer.layerId === activeRaw)
      ? activeRaw
      : layers[0]?.layerId ?? null

  return {
    version: 1,
    meta: {
      id: typeof metaRaw.id === 'string' && metaRaw.id ? metaRaw.id : base.meta.id,
      name: typeof metaRaw.name === 'string' ? metaRaw.name : base.meta.name,
      createdAt: finiteNumber(metaRaw.createdAt, base.meta.createdAt),
      updatedAt: finiteNumber(metaRaw.updatedAt, finiteNumber(metaRaw.createdAt, base.meta.createdAt)),
      source: {
        kind: sourceKind,
        value: typeof sourceRaw.value === 'string' ? sourceRaw.value : '',
      },
    },
    canvas: {
      width: positiveInt(canvasRaw.width, base.canvas.width),
      height: positiveInt(canvasRaw.height, base.canvas.height),
      pxPerMm: (() => {
        const value = finiteNumber(canvasRaw.pxPerMm, base.canvas.pxPerMm)
        return value > 0 ? value : base.canvas.pxPerMm
      })(),
    },
    fold: normalizeFold(raw.fold),
    layers,
    activeLayerId,
    report: null,
    animation: normalizeAnimation(raw.animation, base.animation),
    ops: normalizeOps(raw.ops),
  }
}

export function parseProjectJson(text: string): Project {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('无法解析工程 JSON：文件内容不是合法 JSON')
  }
  const project = normalizeProject(raw)
  return project
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2)
}

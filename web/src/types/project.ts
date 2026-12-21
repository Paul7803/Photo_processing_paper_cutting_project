/**
 * 数据契约。与 backend/app/schemas.py 一一对应，改动时两边必须同步。
 *
 * 掩码约定：PNG data URL，255 = 纸，0 = 镂空。
 */

import type { PaperShapeId } from '../canvas/paperShapes'

export const CANVAS_SIZE = 1024
export const DEFAULT_PAPER_COLOR = '#c8102e'

export type SourceKind = 'photo' | 'text' | 'glyph' | 'scratch'

export interface GlyphFontOption {
  id: string
  label: string
  hint: string
}

export type GlyphFrame = 'none' | 'square' | 'circle' | 'diamond' | 'petal' | 'scallop'
export type GlyphPolarity = 'relief' | 'intaglio'
export type GlyphCarving = 'none' | 'hollow' | 'crescent' | 'dot'
export type GlyphPattern = 'none' | 'ice' | 'lattice' | 'rays'

export interface InputDraft {
  kind: SourceKind
  imageUrl: string
  imageName: string
  prompt: string
  glyph: string
  glyphFont: string
  scratchShape: PaperShapeId
  scratchScale: number
  scratchPaperColor: string
  scratchFanAngle: number
  scratchFanInnerRatio: number
  params: TransformParams
}

export function createInputDraft(): InputDraft {
  return {
    kind: 'photo',
    imageUrl: '',
    imageName: '',
    prompt: '',
    glyph: '福',
    glyphFont: 'kaiti',
    scratchShape: 'circle',
    scratchScale: 0.84,
    scratchPaperColor: DEFAULT_PAPER_COLOR,
    scratchFanAngle: 126,
    scratchFanInnerRatio: 0.34,
    params: defaultTransformParams(),
  }
}

export interface Layer {
  artwork?: import('../lib/motifs').Artwork
  layerId: string
  name: string
  zDepth: number
  paperColor: string
  lightIntensity: number
  maskDataUrl: string
  visible: boolean
  /** 纸张在切割垫上的无损摆放偏移（像素，默认 0）。 */
  offsetX?: number
  offsetY?: number
}

export interface PhotoGuide {
  x: number
  y: number
  kind: 'keep' | 'remove' | 'eye'
  radius?: number
  path?: [number, number][]
}

export interface TransformParams {
  frame: GlyphFrame
  glyphPolarity: GlyphPolarity
  glyphCarving: GlyphCarving
  glyphPattern: GlyphPattern
  glyphConnect: boolean
  mode: 'silhouette' | 'lineart' | 'traditional' | 'feather' | 'architecture'
  guides: PhotoGuide[]
  centerSubject: boolean
  extraction: 'auto' | 'center' | 'whole'
  ornament: number
  mirror: 'none' | 'left' | 'right'
  simplifyArchitecture: boolean
  joinNearby: boolean
  photoFrame: 'none' | 'circle' | 'double'
  crescents: boolean
  detail: number
  lineWidth: number
  backgroundTolerance: number
  fillHoles: boolean
  hollowRatio: number
  nLayers: number
}

export interface Region {
  x: number
  y: number
  w: number
  h: number
  area: number
}

export interface Bridge {
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
}

/** 可制造性报告 */
export interface Report {
  nComponents: number
  islands: Region[]
  bridges: Bridge[]
  minWidthPx: number
  riskMapDataUrl: string | null
  score: number
  stubbed?: boolean
  note?: string
}

export interface Point {
  x: number
  y: number
}

export interface SwingTarget {
  point: Point
  amplitude: number
  phase: number
}

export interface AnimationSpec {
  pins: Point[]
  targets: SwingTarget[]
  nFrames: number
  fps: number
}

/** 操作日志条目（撤销/重做与"待实现"提示都基于它） */
export interface OpEntry {
  id: string
  tool: string
  label: string
  params: Record<string, unknown>
  at: number
  stubbed: boolean
}

export interface FoldLine {
  x1: number
  y1: number
  x2: number
  y2: number
}

export type FoldOp =
  | { kind: 'radial'; n: number; angleDeg: number }
  | { kind: 'line'; line: FoldLine; side: 1 | -1 }

export interface FoldState {
  enabled: boolean
  /** 按应用顺序叠加的折叠列表：每条折痕都会收窄可编辑区域并生成对应的镜像副本。 */
  folds: FoldOp[]
}

export function defaultFoldState(): FoldState {
  return { enabled: false, folds: [] }
}

export interface Project {
  version: 1
  meta: {
    id: string
    name: string
    createdAt: number
    updatedAt?: number
    source: { kind: SourceKind | 'design'; value: string }
  }
  canvas: { width: number; height: number; pxPerMm: number }
  fold: FoldState
  layers: Layer[]
  activeLayerId: string | null
  report: Report | null
  animation: AnimationSpec
  ops: OpEntry[]
}

export function createEmptyProject(name = '未命名剪纸'): Project {
  const now = Date.now()
  return {
    version: 1,
    meta: {
      id: `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: now,
      updatedAt: now,
      source: { kind: 'photo', value: '' },
    },
    canvas: { width: CANVAS_SIZE, height: CANVAS_SIZE, pxPerMm: 4 },
    fold: defaultFoldState(),
    layers: [],
    activeLayerId: null,
    report: null,
    animation: { pins: [], targets: [], nFrames: 6, fps: 6 },
    ops: [],
  }
}

export function defaultTransformParams(): TransformParams {
  return {
    mode: 'traditional', crescents: true, guides: [], centerSubject: true,
    extraction: 'auto', ornament: 0.55, mirror: 'none', simplifyArchitecture: true, joinNearby: true, photoFrame: 'none',
    backgroundTolerance: 0.3, fillHoles: true, frame: 'none',
    glyphPolarity: 'relief', glyphCarving: 'none', glyphPattern: 'none', glyphConnect: true,
    detail: 0.5, lineWidth: 1, hollowRatio: 0.3, nLayers: 1,
  }
}

// ---------- 后端响应 ----------

export interface StageInfo {
  name: string
  owner: string
  description: string
  implemented: boolean
}

export interface HealthResponse {
  status: string
  stages: StageInfo[]
  implemented: number
  total: number
}

export interface TransformResponse {
  layers: Layer[]
  stubbed: boolean
  note: string
}

export interface FoldUnfoldResponse {
  maskDataUrl: string
  stubbed: boolean
  note: string
}

export interface BridgeResponse {
  maskDataUrl: string
  report: Report
}

export interface SplitRequest {
  maskDataUrl?: string
  originalDataUrl?: string
  depthMapDataUrl?: string
  inputType: 'image' | 'paired' | 'papercut'
  mode: 'auto' | 'depth' | 'adaptive'
  preset?: 'balanced' | 'composition' | 'silhouette'
  nLayers: number
}

export interface SplitResponse {
  algorithm?: string
  elapsedMs?: number
  warnings?: string[]
  layers: Layer[]
  stubbed: boolean
  note: string
}

export interface AnimateResponse {
  frames: string[]
  fps: number
  stubbed: boolean
  note: string
}

export interface SvgExportResponse {
  svg: string
  filename: string
  stubbed: boolean
  note: string
}

export interface PngExportResponse {
  dataUrl: string
  filename: string
  stubbed: boolean
  note: string
}

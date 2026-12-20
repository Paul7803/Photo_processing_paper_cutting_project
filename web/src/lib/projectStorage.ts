/**
 * 浏览器本地会话持久化：自动保存当前工程与输入草稿，刷新后恢复。
 */
import type { PaperShapeId } from '../canvas/paperShapes'
import {
  createEmptyProject,
  createInputDraft,
  defaultTransformParams,
  type InputDraft,
  type PhotoGuide,
  type Project,
  type SourceKind,
  type TransformParams,
} from '../types/project'
import { normalizeProject } from './projectFile'

export const PROJECT_SESSION_KEY = 'papercut.session.v1'

export type SessionStep = 'input' | 'showcase' | 'export'

export interface ProjectSession {
  version: 1
  project: Project
  inputDraft: InputDraft
  step: SessionStep
  savedAt: number
}

const SOURCE_KINDS: SourceKind[] = ['photo', 'text', 'glyph', 'scratch']
const SHAPE_IDS: PaperShapeId[] = ['circle', 'fan', 'square', 'diamond', 'octagon', 'plum', 'lantern', 'oval']
const SESSION_STEPS: SessionStep[] = ['input', 'showcase', 'export']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeParams(raw: unknown): TransformParams {
  const base = defaultTransformParams()
  if (!isRecord(raw)) return base
  const guides: PhotoGuide[] = Array.isArray(raw.guides)
    ? raw.guides
        .filter(isRecord)
        .filter((g) => g.kind === 'keep' || g.kind === 'remove' || g.kind === 'eye')
        .map((g) => ({
          x: finiteNumber(g.x, 0),
          y: finiteNumber(g.y, 0),
          kind: g.kind as PhotoGuide['kind'],
        }))
    : base.guides
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback
  return {
    frame: pick(
      raw.frame,
      ['none', 'square', 'circle', 'diamond', 'petal', 'scallop'] as const,
      base.frame,
    ),
    glyphPolarity: pick(raw.glyphPolarity, ['relief', 'intaglio'] as const, base.glyphPolarity),
    glyphCarving: pick(
      raw.glyphCarving,
      ['none', 'hollow', 'crescent', 'dot'] as const,
      base.glyphCarving,
    ),
    glyphPattern: pick(
      raw.glyphPattern,
      ['none', 'ice', 'lattice', 'rays'] as const,
      base.glyphPattern,
    ),
    glyphConnect: typeof raw.glyphConnect === 'boolean' ? raw.glyphConnect : base.glyphConnect,
    mode: pick(
      raw.mode,
      ['silhouette', 'lineart', 'traditional', 'feather', 'architecture'] as const,
      base.mode,
    ),
    guides,
    centerSubject: typeof raw.centerSubject === 'boolean' ? raw.centerSubject : base.centerSubject,
    extraction: pick(raw.extraction, ['auto', 'center', 'whole'] as const, base.extraction),
    ornament: finiteNumber(raw.ornament, base.ornament),
    mirror: pick(raw.mirror, ['none', 'left', 'right'] as const, base.mirror),
    joinNearby: typeof raw.joinNearby === 'boolean' ? raw.joinNearby : base.joinNearby,
    photoFrame: pick(raw.photoFrame, ['none', 'circle', 'double'] as const, base.photoFrame),
    crescents: typeof raw.crescents === 'boolean' ? raw.crescents : base.crescents,
    detail: finiteNumber(raw.detail, base.detail),
    lineWidth: finiteNumber(raw.lineWidth, base.lineWidth),
    backgroundTolerance: finiteNumber(raw.backgroundTolerance, base.backgroundTolerance),
    fillHoles: typeof raw.fillHoles === 'boolean' ? raw.fillHoles : base.fillHoles,
    hollowRatio: finiteNumber(raw.hollowRatio, base.hollowRatio),
    nLayers: Math.max(1, Math.round(finiteNumber(raw.nLayers, base.nLayers))),
  }
}

function normalizeInputDraft(raw: unknown): InputDraft {
  const base = createInputDraft()
  if (!isRecord(raw)) return base
  return {
    ...base,
    kind: SOURCE_KINDS.includes(raw.kind as SourceKind) ? (raw.kind as SourceKind) : base.kind,
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : base.imageUrl,
    imageName: typeof raw.imageName === 'string' ? raw.imageName : base.imageName,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : base.prompt,
    glyph: typeof raw.glyph === 'string' ? raw.glyph : base.glyph,
    glyphFont: typeof raw.glyphFont === 'string' && raw.glyphFont ? raw.glyphFont : base.glyphFont,
    scratchShape: SHAPE_IDS.includes(raw.scratchShape as PaperShapeId)
      ? (raw.scratchShape as PaperShapeId)
      : base.scratchShape,
    scratchScale: finiteNumber(raw.scratchScale, base.scratchScale),
    scratchPaperColor:
      typeof raw.scratchPaperColor === 'string' ? raw.scratchPaperColor : base.scratchPaperColor,
    scratchFanAngle: finiteNumber(raw.scratchFanAngle, base.scratchFanAngle),
    scratchFanInnerRatio: finiteNumber(raw.scratchFanInnerRatio, base.scratchFanInnerRatio),
    params: normalizeParams(raw.params),
  }
}

export function loadProjectSession(): ProjectSession | null {
  if (typeof window === 'undefined') return null
  let text: string | null
  try {
    text = window.localStorage.getItem(PROJECT_SESSION_KEY)
  } catch {
    return null
  }
  if (!text) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    clearProjectSession()
    return null
  }
  if (!isRecord(raw) || raw.version !== 1) return null

  let project: Project
  try {
    project = normalizeProject(raw.project, { allowEmpty: true })
  } catch {
    return null
  }
  const inputDraft = normalizeInputDraft(raw.inputDraft)
  let step: SessionStep =
    raw.step === 'workbench'
      ? 'showcase'
      : SESSION_STEPS.includes(raw.step as SessionStep)
        ? (raw.step as SessionStep)
        : 'input'
  if (project.layers.length === 0 && step !== 'input') step = 'input'
  return {
    version: 1,
    project,
    inputDraft,
    step,
    savedAt: finiteNumber(raw.savedAt, Date.now()),
  }
}

export function saveProjectSession(session: Omit<ProjectSession, 'version' | 'savedAt'>): boolean {
  if (typeof window === 'undefined') return false
  const payload: ProjectSession = { ...session, version: 1, savedAt: Date.now() }
  const write = (value: ProjectSession): boolean => {
    try {
      window.localStorage.setItem(PROJECT_SESSION_KEY, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  }
  if (write(payload)) return true
  // 超出存储配额时优先保留工程本体，丢弃体积较大的输入原图。
  return write({
    ...payload,
    inputDraft: { ...payload.inputDraft, imageUrl: '' },
  })
}

export function clearProjectSession(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(PROJECT_SESSION_KEY)
  } catch {
    // Ignore storage access errors (e.g. private browsing restrictions).
  }
}

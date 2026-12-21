/**
 * 浏览器本地会话持久化（支持工作台多张处理中剪纸）：
 * - localStorage 提供同步首屏零闪烁恢复（超出配额时渐进裁剪大体积原图）；
 * - IndexedDB 异步保存完整无损的多作品会话，支撑大量处理中剪纸长期留存；
 * - 完全向后兼容旧版 v1 单工程会话结构，自动无感迁移。
 */
import type { PaperShapeId } from '../canvas/paperShapes'
import {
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
const IDB_NAME = 'papercut.workbench.db'
const IDB_VERSION = 1
const IDB_STORE = 'session'
const IDB_KEY = 'current'

export type SessionStep = 'input' | 'showcase' | 'export'

export interface ProjectSession {
  version: 2
  projects: Project[]
  activeProjectId: string | null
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
          ...(typeof g.radius === 'number' && g.radius > 0 && g.radius <= .1 ? {
            radius: g.radius,
            path: Array.isArray(g.path) ? g.path.slice(0, 512).filter(
              (p): p is [number, number] => Array.isArray(p) && p.length === 2 &&
                p.every(v => Number.isFinite(v) && v >= 0 && v <= 1),
            ) : [],
          } : {}),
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
    simplifyArchitecture: typeof raw.simplifyArchitecture === 'boolean' ? raw.simplifyArchitecture : base.simplifyArchitecture,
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

function parseSessionRaw(raw: unknown): ProjectSession | null {
  if (!isRecord(raw)) return null
  const inputDraft = normalizeInputDraft(raw.inputDraft)
  let step: SessionStep =
    raw.step === 'workbench'
      ? 'showcase'
      : SESSION_STEPS.includes(raw.step as SessionStep)
        ? (raw.step as SessionStep)
        : 'input'

  let projects: Project[] = []
  let activeProjectId: string | null = null

  if (raw.version === 2 && Array.isArray(raw.projects)) {
    const seen = new Set<string>()
    for (const item of raw.projects) {
      try {
        const normalized = normalizeProject(item, { allowEmpty: false })
        if (seen.has(normalized.meta.id)) {
          normalized.meta.id = `${normalized.meta.id}_${seen.size}`
        }
        seen.add(normalized.meta.id)
        projects.push(normalized)
      } catch {
        // Skip invalid entries while preserving other works
      }
    }
    if (typeof raw.activeProjectId === 'string' && projects.some((p) => p.meta.id === raw.activeProjectId)) {
      activeProjectId = raw.activeProjectId
    } else {
      activeProjectId = projects[0]?.meta.id ?? null
    }
  } else if (raw.version === 1) {
    try {
      const legacy = normalizeProject(raw.project, { allowEmpty: true })
      if (legacy.layers.length > 0) {
        projects = [legacy]
        activeProjectId = legacy.meta.id
      }
    } catch {
      return null
    }
  } else {
    return null
  }

  if (projects.length === 0 && step === 'export') {
    step = 'input'
  }

  return {
    version: 2,
    projects,
    activeProjectId,
    inputDraft,
    step,
    savedAt: finiteNumber(raw.savedAt, Date.now()),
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
  return parseSessionRaw(raw)
}

function openSessionDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function saveProjectSessionToIdb(payload: ProjectSession): Promise<void> {
  const db = await openSessionDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } catch {
    // Ignore IDB write errors (private browsing / quota)
  } finally {
    db.close()
  }
}

export async function loadProjectSessionFromIdb(): Promise<ProjectSession | null> {
  const db = await openSessionDb()
  if (!db) return null
  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    })
    return parseSessionRaw(raw)
  } catch {
    return null
  } finally {
    db.close()
  }
}

function stripLargePhotoSources(projects: Project[]): Project[] {
  return projects.map((p) => {
    if (p.meta.source.kind === 'photo' && p.meta.source.value.length > 4096) {
      return {
        ...p,
        meta: {
          ...p.meta,
          source: { ...p.meta.source, value: '' },
        },
      }
    }
    return p
  })
}

export function saveProjectSession(session: Omit<ProjectSession, 'version' | 'savedAt'>): boolean {
  if (typeof window === 'undefined') return false
  const payload: ProjectSession = { ...session, version: 2, savedAt: Date.now() }

  // 1) 异步写入 IndexedDB，完整保留全部处理中剪纸与原图
  void saveProjectSessionToIdb(payload)

  // 2) 同步写入 localStorage，超出配额时渐进裁剪体积较大的原图与历史作品
  const write = (value: ProjectSession): boolean => {
    try {
      window.localStorage.setItem(PROJECT_SESSION_KEY, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  }

  if (write(payload)) return true

  const withoutDraftImage: ProjectSession = {
    ...payload,
    inputDraft: { ...payload.inputDraft, imageUrl: '' },
  }
  if (write(withoutDraftImage)) return true

  const slimProjects = stripLargePhotoSources(payload.projects)
  if (write({ ...withoutDraftImage, projects: slimProjects })) return true

  // 极端配额下优先保留当前活动作品（完整数据仍在 IndexedDB）
  const activeOnly = slimProjects.filter((p) => p.meta.id === payload.activeProjectId)
  return write({
    ...withoutDraftImage,
    projects: activeOnly,
    activeProjectId: activeOnly[0]?.meta.id ?? null,
  })
}

export function clearProjectSession(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(PROJECT_SESSION_KEY)
  } catch {
    // Ignore storage access errors (e.g. private browsing restrictions).
  }
  void openSessionDb().then((db) => {
    if (!db) return
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).delete(IDB_KEY)
    } catch {
      // Ignore
    } finally {
      db.close()
    }
  })
}

/**
 * 全局项目状态（支持工作台同时保留多张处理中的剪纸作品）+ 独立撤销/重做栈。
 *
 * 约定：
 * - `projects` 保存工作台中所有处理中的剪纸作品（每张作品拥有独立的图层、折叠态、操作日志与撤销/重做栈）；
 * - `project` / `past` / `future` 始终镜像当前活动作品，确保既有画布与导出组件零摩擦衔接；
 * - 任何会改变作品内容的操作都要先 commit() 再修改，这样撤销栈里才有可回退的快照。
 */

import { create } from 'zustand'
import {
  loadProjectSession,
  loadProjectSessionFromIdb,
  saveProjectSession,
  type ProjectSession,
} from '../lib/projectStorage'
import {
  createEmptyProject,
  createInputDraft,
  defaultFoldState,
  type FoldState,
  type InputDraft,
  type Layer,
  type OpEntry,
  type Project,
  type SourceKind,
} from '../types/project'

export type StepId = 'input' | 'showcase' | 'export'

export const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'input', label: '① 输入', hint: '照片 / 文字描述 / 汉字 / 从零开始' },
  {
    id: 'showcase',
    label: '② 展示 · 桌面剪纸',
    hint: '3D 剪纸工作室 · 桌面剪纸 · 纸雕灯 · 展览墙 · 动态展板',
  },
  { id: 'export', label: '③ 导出', hint: 'SVG 切割稿 / PNG / 工程文件' },
]

/** 下游应用点击「从 0 开始剪一张新纸稿」时的返回锚点 */
export type WorkbenchReturnTarget =
  | { kind: 'gallery'; label: string }
  | { kind: 'lamp'; lampKind: 'shadowbox' | 'lantern'; editingLampId: string | null; label: string }
  | { kind: 'outdoor-panel'; panelIndex: number; label: string }
  | { kind: 'outdoor-actor'; actorId: string | null; label: string }

export interface NewWorkPayload {
  name: string
  source: Project['meta']['source']
  layers: Layer[]
  fold?: FoldState
  op?: Omit<OpEntry, 'id' | 'at'>
}

interface ProjectHistory {
  past: Project[]
  future: Project[]
}

const MAX_HISTORY = 30

export function getPrimaryLayer(project: Project): Layer | null {
  return project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null
}

export function makeUniqueProjectName(
  rawName: string,
  existing: Project[],
  excludeId?: string,
): string {
  const base = rawName.trim() || '未命名剪纸'
  const taken = new Set(
    existing.filter((p) => p.meta.id !== excludeId).map((p) => p.meta.name.trim()),
  )
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}

function resolveActive(
  projects: Project[],
  preferredId: string | null,
  histories: Record<string, ProjectHistory>,
): {
  projects: Project[]
  activeProjectId: string | null
  project: Project
  past: Project[]
  future: Project[]
  histories: Record<string, ProjectHistory>
} {
  const activeProjectId =
    preferredId && projects.some((p) => p.meta.id === preferredId)
      ? preferredId
      : (projects[0]?.meta.id ?? null)
  const project = activeProjectId
    ? projects.find((p) => p.meta.id === activeProjectId)!
    : createEmptyProject()
  const hist = activeProjectId ? histories[activeProjectId] : undefined
  return {
    projects,
    activeProjectId,
    project,
    past: hist?.past ?? [],
    future: hist?.future ?? [],
    histories,
  }
}

function makeOpEntry(entry: Omit<OpEntry, 'id' | 'at'>, index: number): OpEntry {
  return {
    ...entry,
    id: `op_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    at: Date.now(),
  }
}

interface ProjectState {
  inputDraft: InputDraft
  setInputDraft: (patch: Partial<InputDraft>) => void
  inputMode: 'new' | 'replace'
  setInputMode: (mode: 'new' | 'replace') => void
  returnTarget: WorkbenchReturnTarget | null
  setReturnTarget: (target: WorkbenchReturnTarget | null) => void

  step: StepId
  projects: Project[]
  activeProjectId: string | null
  project: Project
  histories: Record<string, ProjectHistory>
  past: Project[]
  future: Project[]
  busy: string | null
  error: string | null

  setStep: (step: StepId) => void
  update: (fn: (p: Project) => void) => void
  commit: () => void
  undo: () => void
  redo: () => void
  pushOp: (entry: Omit<OpEntry, 'id' | 'at'>) => void
  setLayers: (layers: Layer[]) => void

  /** 多作品工作台操作 */
  addWork: (payload: NewWorkPayload) => Project
  replaceActiveWork: (payload: NewWorkPayload) => Project
  selectProject: (id: string) => void
  renameProject: (id: string, name: string) => void
  duplicateProject: (id: string) => Project | null
  removeProject: (id: string) => void
  startNewWork: (options?: {
    kind?: SourceKind
    returnTarget?: WorkbenchReturnTarget | null
  }) => void
  clearAllProjects: () => void

  importProject: (project: Project) => void
  setBusy: (msg: string | null) => void
  setError: (msg: string | null) => void
  /** @deprecated 等价于 startNewWork()，保留兼容以免清空已有处理中作品 */
  reset: () => void
}

const restoredSession = loadProjectSession()
const initialProjects = restoredSession?.projects ?? []
const initialActiveId = restoredSession?.activeProjectId ?? initialProjects[0]?.meta.id ?? null
const initialSynced = resolveActive(initialProjects, initialActiveId, {})
let hasLocalMutation = false

export const useProject = create<ProjectState>((set, get) => ({
  inputDraft: restoredSession?.inputDraft ?? createInputDraft(),
  setInputDraft: (patch) => {
    hasLocalMutation = true
    set((s) => ({ inputDraft: { ...s.inputDraft, ...patch } }))
  },
  inputMode: 'new',
  setInputMode: (inputMode) => set({ inputMode }),
  returnTarget: null,
  setReturnTarget: (returnTarget) => set({ returnTarget }),

  step: restoredSession?.step ?? 'input',
  ...initialSynced,
  busy: null,
  error: null,

  setStep: (step) => {
    hasLocalMutation = true
    set({ step })
  },

  update: (fn) => {
    hasLocalMutation = true
    set((s) => {
      const next = structuredClone(s.project)
      fn(next)
      next.meta.updatedAt = Date.now()
      const idx = s.activeProjectId
        ? s.projects.findIndex((p) => p.meta.id === s.activeProjectId)
        : -1
      if (idx >= 0) {
        const projects = s.projects.map((p, i) => (i === idx ? next : p))
        return { project: next, projects }
      }
      if (next.layers.length > 0) {
        const projects = [...s.projects, next]
        return { project: next, projects, activeProjectId: next.meta.id }
      }
      return { project: next }
    })
  },

  commit: () => {
    hasLocalMutation = true
    set((s) => {
      const id = s.activeProjectId ?? s.project.meta.id
      const prevHist = s.histories[id] ?? { past: [], future: [] }
      const past = [...prevHist.past.slice(-(MAX_HISTORY - 1)), structuredClone(s.project)]
      const future: Project[] = []
      return {
        past,
        future,
        histories: { ...s.histories, [id]: { past, future } },
      }
    })
  },

  undo: () => {
    hasLocalMutation = true
    set((s) => {
      if (s.past.length === 0) return s
      const id = s.activeProjectId ?? s.project.meta.id
      const previous = s.past[s.past.length - 1]
      const past = s.past.slice(0, -1)
      const future = [structuredClone(s.project), ...s.future]
      const projects = s.activeProjectId
        ? s.projects.map((p) => (p.meta.id === s.activeProjectId ? previous : p))
        : s.projects
      return {
        project: previous,
        projects,
        past,
        future,
        histories: { ...s.histories, [id]: { past, future } },
      }
    })
  },

  redo: () => {
    hasLocalMutation = true
    set((s) => {
      if (s.future.length === 0) return s
      const id = s.activeProjectId ?? s.project.meta.id
      const [next, ...rest] = s.future
      const past = [...s.past, structuredClone(s.project)]
      const future = rest
      const projects = s.activeProjectId
        ? s.projects.map((p) => (p.meta.id === s.activeProjectId ? next : p))
        : s.projects
      return {
        project: next,
        projects,
        past,
        future,
        histories: { ...s.histories, [id]: { past, future } },
      }
    })
  },

  pushOp: (entry) => {
    hasLocalMutation = true
    set((s) => {
      const next: Project = {
        ...s.project,
        meta: { ...s.project.meta, updatedAt: Date.now() },
        ops: [makeOpEntry(entry, s.project.ops.length), ...s.project.ops].slice(0, 200),
      }
      const projects = s.activeProjectId
        ? s.projects.map((p) => (p.meta.id === s.activeProjectId ? next : p))
        : s.projects
      return { project: next, projects }
    })
  },

  setLayers: (layers) => {
    hasLocalMutation = true
    set((s) => {
      const next: Project = {
        ...s.project,
        meta: { ...s.project.meta, updatedAt: Date.now() },
        layers,
        activeLayerId: layers[0]?.layerId ?? null,
      }
      const idx = s.activeProjectId
        ? s.projects.findIndex((p) => p.meta.id === s.activeProjectId)
        : -1
      if (idx >= 0) {
        const projects = s.projects.map((p, i) => (i === idx ? next : p))
        return { project: next, projects }
      }
      if (layers.length > 0) {
        const projects = [...s.projects, next]
        return { project: next, projects, activeProjectId: next.meta.id }
      }
      return { project: next }
    })
  },

  addWork: (payload) => {
    hasLocalMutation = true
    const current = get()
    const uniqueName = makeUniqueProjectName(payload.name, current.projects)
    const created = createEmptyProject(uniqueName)
    created.meta.source = payload.source
    created.fold = payload.fold ?? defaultFoldState()
    created.layers = payload.layers
    created.activeLayerId = payload.layers[0]?.layerId ?? null
    if (payload.op) {
      created.ops = [makeOpEntry(payload.op, 0)]
    }
    set((s) => {
      const projects = [...s.projects, created]
      const histories = { ...s.histories, [created.meta.id]: { past: [], future: [] } }
      return {
        ...resolveActive(projects, created.meta.id, histories),
        inputMode: 'new',
        error: null,
      }
    })
    return created
  },

  replaceActiveWork: (payload) => {
    hasLocalMutation = true
    const current = get()
    if (!current.activeProjectId || current.projects.length === 0) {
      return current.addWork(payload)
    }
    current.commit()
    const afterCommit = get()
    const updated = structuredClone(afterCommit.project)
    updated.meta.name = makeUniqueProjectName(payload.name, afterCommit.projects, updated.meta.id)
    updated.meta.updatedAt = Date.now()
    updated.meta.source = payload.source
    updated.report = null
    updated.fold = payload.fold ?? defaultFoldState()
    updated.layers = payload.layers
    updated.activeLayerId = payload.layers[0]?.layerId ?? null
    if (payload.op) {
      updated.ops = [makeOpEntry(payload.op, updated.ops.length), ...updated.ops].slice(0, 200)
    }
    set((s) => {
      const projects = s.projects.map((p) => (p.meta.id === updated.meta.id ? updated : p))
      return {
        project: updated,
        projects,
        inputMode: 'new',
        error: null,
      }
    })
    return updated
  },

  selectProject: (id) => {
    hasLocalMutation = true
    set((s) => {
      if (!s.projects.some((p) => p.meta.id === id)) return s
      if (s.activeProjectId === id) return s
      return resolveActive(s.projects, id, s.histories)
    })
  },

  renameProject: (id, name) => {
    hasLocalMutation = true
    const trimmed = name.trim()
    if (!trimmed) return
    set((s) => {
      const projects = s.projects.map((p) =>
        p.meta.id === id
          ? { ...p, meta: { ...p.meta, name: trimmed, updatedAt: Date.now() } }
          : p,
      )
      const project =
        s.activeProjectId === id
          ? projects.find((p) => p.meta.id === id) ?? s.project
          : s.project
      return { projects, project }
    })
  },

  duplicateProject: (id) => {
    hasLocalMutation = true
    const s = get()
    const source = s.projects.find((p) => p.meta.id === id)
    if (!source) return null
    const copy = structuredClone(source)
    const now = Date.now()
    copy.meta.id = `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    copy.meta.name = makeUniqueProjectName(`${source.meta.name} 副本`, s.projects)
    copy.meta.createdAt = now
    copy.meta.updatedAt = now
    copy.ops = [
      makeOpEntry({ tool: 'workbench.duplicate', label: `复制自「${source.meta.name}」`, params: {}, stubbed: false }, copy.ops.length),
      ...copy.ops,
    ].slice(0, 200)
    set((state) => {
      const idx = state.projects.findIndex((p) => p.meta.id === id)
      const projects =
        idx >= 0
          ? [...state.projects.slice(0, idx + 1), copy, ...state.projects.slice(idx + 1)]
          : [...state.projects, copy]
      const histories = { ...state.histories, [copy.meta.id]: { past: [], future: [] } }
      return resolveActive(projects, copy.meta.id, histories)
    })
    return copy
  },

  removeProject: (id) => {
    hasLocalMutation = true
    set((s) => {
      const idx = s.projects.findIndex((p) => p.meta.id === id)
      if (idx < 0) return s
      const projects = s.projects.filter((p) => p.meta.id !== id)
      const histories = { ...s.histories }
      delete histories[id]
      let nextActive = s.activeProjectId
      if (nextActive === id) {
        nextActive = projects[idx]?.meta.id ?? projects[idx - 1]?.meta.id ?? null
      }
      return resolveActive(projects, nextActive, histories)
    })
  },

  startNewWork: (options) => {
    hasLocalMutation = true
    set((s) => ({
      step: 'input',
      inputMode: 'new',
      returnTarget: options?.returnTarget !== undefined ? options.returnTarget : s.returnTarget,
      inputDraft: options?.kind ? { ...s.inputDraft, kind: options.kind } : s.inputDraft,
      error: null,
    }))
  },

  clearAllProjects: () => {
    hasLocalMutation = true
    set({
      inputDraft: createInputDraft(),
      inputMode: 'new',
      returnTarget: null,
      step: 'input',
      ...resolveActive([], null, {}),
      error: null,
      busy: null,
    })
  },

  importProject: (project) => {
    hasLocalMutation = true
    const source = project.meta.source
    const draft = createInputDraft()
    if (source.kind !== 'design') draft.kind = source.kind
    if (source.kind === 'photo') draft.imageUrl = source.value
    else if (source.kind === 'text') draft.prompt = source.value
    else if (source.kind === 'glyph' && source.value) draft.glyph = source.value

    set((s) => {
      const cloned = structuredClone(project)
      if (s.projects.some((p) => p.meta.id === cloned.meta.id)) {
        cloned.meta.id = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      }
      cloned.meta.name = makeUniqueProjectName(cloned.meta.name, s.projects)
      cloned.meta.updatedAt = Date.now()
      const imported = makeOpEntry(
        {
          tool: 'import.project',
          label: '导入工程 JSON',
          params: { name: cloned.meta.name },
          stubbed: false,
        },
        cloned.ops.length,
      )
      cloned.ops = [imported, ...cloned.ops].slice(0, 200)
      const projects = [...s.projects, cloned]
      const histories = { ...s.histories, [cloned.meta.id]: { past: [], future: [] } }
      return {
        ...resolveActive(projects, cloned.meta.id, histories),
        inputDraft: draft,
        inputMode: 'new',
        step: 'showcase',
        error: null,
        busy: null,
      }
    })
  },

  setBusy: (busy) => set({ busy }),
  setError: (error) => set({ error }),

  reset: () => {
    get().startNewWork({ returnTarget: null })
  },
}))

// 启动后异步核对 IndexedDB：若 localStorage 因配额裁剪过，自动无损恢复完整多作品列表
if (typeof window !== 'undefined') {
  void loadProjectSessionFromIdb().then((idbSession) => {
    if (!idbSession || hasLocalMutation) return
    const current = useProject.getState()
    const localSavedAt = restoredSession?.savedAt ?? 0
    const idbIsRicher =
      idbSession.projects.length > current.projects.length ||
      (idbSession.savedAt > localSavedAt && idbSession.projects.length > 0)
    if (!idbIsRicher) return
    useProject.setState((s) => ({
      ...resolveActive(idbSession.projects, idbSession.activeProjectId, s.histories),
      inputDraft: idbSession.inputDraft,
      step: idbSession.step,
    }))
  })
}

let pendingSession: Omit<ProjectSession, 'version' | 'savedAt'> | null = null
let saveTimer: number | null = null

const flushSession = () => {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!pendingSession) return
  saveProjectSession(pendingSession)
  pendingSession = null
}

if (typeof window !== 'undefined') {
  useProject.subscribe((state, prev) => {
    if (
      state.projects === prev.projects &&
      state.activeProjectId === prev.activeProjectId &&
      state.inputDraft === prev.inputDraft &&
      state.step === prev.step
    ) {
      return
    }
    pendingSession = {
      projects: state.projects,
      activeProjectId: state.activeProjectId,
      inputDraft: state.inputDraft,
      step: state.step,
    }
    if (saveTimer !== null) window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(flushSession, 250)
  })
  window.addEventListener('pagehide', flushSession)
  window.addEventListener('beforeunload', flushSession)
}

/** 取当前活动图层（没有图层时返回 null）。 */
export function useActiveLayer(): Layer | null {
  const project = useProject((s) => s.project)
  return getPrimaryLayer(project)
}

/** 取工作台中所有正在处理的剪纸作品列表。 */
export function useWorkbenchProjects(): Project[] {
  return useProject((s) => s.projects)
}

export function useCanUndo(): boolean {
  return useProject((s) => s.past.length > 0)
}

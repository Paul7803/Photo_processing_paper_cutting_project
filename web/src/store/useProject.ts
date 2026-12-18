/**
 * 全局项目状态 + 撤销/重做栈。
 *
 * 约定：任何会改变作品内容的操作都要先 commit() 再修改，
 * 这样撤销栈里才有可回退的快照。
 */

import { create } from 'zustand'
import { loadProjectSession, saveProjectSession, type ProjectSession } from '../lib/projectStorage'
import {
  createEmptyProject,
  createInputDraft,
  type InputDraft,
  type Layer,
  type OpEntry,
  type Project,
} from '../types/project'

export type StepId = 'input' | 'workbench' | 'showcase' | 'export'

export const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'input', label: '① 输入', hint: '照片 / 文字描述 / 汉字 / 从零开始' },
  { id: 'workbench', label: '② 工作台', hint: '折叠 · 裁剪 · 展开 · 旋转 · 平移 · 挖洞 · 可制造性检查' },
  { id: 'showcase', label: '③ 展示', hint: '3D 分层灯箱 + 循环动画' },
  { id: 'export', label: '④ 导出', hint: 'SVG 切割稿 / PNG / 工程文件' },
]

const MAX_HISTORY = 30

interface ProjectState {
  inputDraft: InputDraft
  setInputDraft: (patch: Partial<InputDraft>) => void
  step: StepId
  project: Project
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
  importProject: (project: Project) => void
  setBusy: (msg: string | null) => void
  setError: (msg: string | null) => void
  reset: () => void
}

const restoredSession = loadProjectSession()

export const useProject = create<ProjectState>((set) => ({
  inputDraft: restoredSession?.inputDraft ?? createInputDraft(),
  setInputDraft: (patch) => set((s) => ({ inputDraft: { ...s.inputDraft, ...patch } })),
  step: restoredSession?.step ?? 'input',
  project: restoredSession?.project ?? createEmptyProject(),
  past: [],
  future: [],
  busy: null,
  error: null,

  setStep: (step) => set({ step }),

  update: (fn) =>
    set((s) => {
      // 深拷贝：避免改动污染撤销栈里的历史快照
      const next = structuredClone(s.project)
      fn(next)
      return { project: next }
    }),

  commit: () =>
    set((s) => ({
      past: [...s.past.slice(-(MAX_HISTORY - 1)), structuredClone(s.project)],
      future: [],
    })),

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return s
      const previous = s.past[s.past.length - 1]
      return {
        project: previous,
        past: s.past.slice(0, -1),
        future: [structuredClone(s.project), ...s.future],
      }
    }),

  redo: () =>
    set((s) => {
      if (s.future.length === 0) return s
      const [next, ...rest] = s.future
      return {
        project: next,
        past: [...s.past, structuredClone(s.project)],
        future: rest,
      }
    }),

  pushOp: (entry) =>
    set((s) => ({
      project: {
        ...s.project,
        ops: [
          { ...entry, id: `op_${Date.now().toString(36)}_${s.project.ops.length}`, at: Date.now() },
          ...s.project.ops,
        ].slice(0, 200),
      },
    })),

  setLayers: (layers) =>
    set((s) => ({
      project: {
        ...s.project,
        layers,
        activeLayerId: layers[0]?.layerId ?? null,
      },
    })),

  importProject: (project) => {
    const source = project.meta.source
    const draft = createInputDraft()
    draft.kind = source.kind
    if (source.kind === 'photo') draft.imageUrl = source.value
    else if (source.kind === 'text') draft.prompt = source.value
    else if (source.kind === 'glyph' && source.value) draft.glyph = source.value
    const imported: OpEntry = {
      id: `op_${Date.now().toString(36)}_import`,
      tool: 'import.project',
      label: '导入工程 JSON',
      params: { name: project.meta.name },
      at: Date.now(),
      stubbed: false,
    }
    set({
      project: { ...project, ops: [imported, ...project.ops].slice(0, 200) },
      inputDraft: draft,
      step: 'workbench',
      past: [],
      future: [],
      error: null,
      busy: null,
    })
  },

  setBusy: (busy) => set({ busy }),
  setError: (error) => set({ error }),

  reset: () => set({ inputDraft: createInputDraft(), project: createEmptyProject(), past: [], future: [], step: 'input' }),
}))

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
      state.project === prev.project &&
      state.inputDraft === prev.inputDraft &&
      state.step === prev.step
    ) {
      return
    }
    pendingSession = { project: state.project, inputDraft: state.inputDraft, step: state.step }
    if (saveTimer !== null) window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(flushSession, 250)
  })
  window.addEventListener('pagehide', flushSession)
  window.addEventListener('beforeunload', flushSession)
}

/** 取当前活动图层（没有图层时返回 null）。 */
export function useActiveLayer(): Layer | null {
  const project = useProject((s) => s.project)
  return project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null
}

export function useCanUndo(): boolean {
  return useProject((s) => s.past.length > 0)
}

/**
 * 全局项目状态 + 撤销/重做栈。
 *
 * 约定：任何会改变作品内容的操作都要先 commit() 再修改，
 * 这样撤销栈里才有可回退的快照。
 */

import { create } from 'zustand'
import type { PaperShapeId } from '../canvas/paperShapes'
import {
  createEmptyProject,
  DEFAULT_PAPER_COLOR,
  defaultTransformParams,
  type SourceKind,
  type TransformParams,
  type Layer,
  type OpEntry,
  type Project,
} from '../types/project'

export type StepId = 'input' | 'transform' | 'workbench' | 'showcase' | 'export'

export const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'input', label: '① 输入', hint: '照片 / 文字描述 / 汉字 / 从零开始' },
  { id: 'transform', label: '② 变换', hint: '生成剪纸掩码 + 可制造性检查' },
  { id: 'workbench', label: '③ 工作台', hint: '折叠 · 裁剪 · 展开 · 旋转 · 平移 · 挖洞' },
  { id: 'showcase', label: '④ 展示', hint: '3D 分层灯箱 + 循环动画' },
  { id: 'export', label: '⑤ 导出', hint: 'SVG 切割稿 / PNG / 工程文件' },
]

const MAX_HISTORY = 30

interface InputDraft {
  kind: SourceKind
  imageUrl: string
  imageName: string
  prompt: string
  glyph: string
  scratchShape: PaperShapeId
  scratchScale: number
  scratchPaperColor: string
  scratchFanAngle: number
  scratchFanInnerRatio: number
  params: TransformParams
}

const createInputDraft = (): InputDraft => ({
  kind: 'photo',
  imageUrl: '',
  imageName: '',
  prompt: '',
  glyph: '福',
  scratchShape: 'circle',
  scratchScale: 0.84,
  scratchPaperColor: DEFAULT_PAPER_COLOR,
  scratchFanAngle: 126,
  scratchFanInnerRatio: 0.34,
  params: defaultTransformParams(),
})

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
  setBusy: (msg: string | null) => void
  setError: (msg: string | null) => void
  reset: () => void
}

export const useProject = create<ProjectState>((set, get) => ({
  inputDraft: createInputDraft(),
  setInputDraft: (patch) => set((s) => ({ inputDraft: { ...s.inputDraft, ...patch } })),
  step: 'input',
  project: createEmptyProject(),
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

  setBusy: (busy) => set({ busy }),
  setError: (error) => set({ error }),

  reset: () => set({ inputDraft: createInputDraft(), project: createEmptyProject(), past: [], future: [], step: 'input' }),
}))

/** 取当前活动图层（没有图层时返回 null）。 */
export function useActiveLayer(): Layer | null {
  const project = useProject((s) => s.project)
  return project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null
}

export function useCanUndo(): boolean {
  return useProject((s) => s.past.length > 0)
}

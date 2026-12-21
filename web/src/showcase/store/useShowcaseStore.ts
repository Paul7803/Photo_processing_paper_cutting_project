/**
 * 结果展示工作坊状态管理（useShowcaseStore）。
 *
 * 集中管理三大核心功能区与全局昼夜时间状态：
 * 1. 纸雕灯工作台（lamps）：增删改、选中编辑；
 * 2. 窗花剪纸展览墙（exhibitions）：动态添置、移除、按原图比例自适应；
 * 3. 「剪纸动起来」展板（animations）：管理 GIF 动图集合；
 * 4. 24 小时时间系统（time）与视角状态（activeZone）；
 * 5. 展示工程快照（JSON 导入/导出）。
 */

import { initialGarden, readGarden, type Garden } from '../outdoor/layout'
import { create } from 'zustand'
import {
  createInitialAnimations,
  createInitialExhibitions,
  createInitialShowcaseLamps,
} from '../graphics/PaperCutPresets'
import type {
  AnimatedCutItem,
  ExhibitionArtwork,
  LampKind,
  PaperCutLamp,
  ShowcaseProjectSnapshot,
  StudioTimeState,
  StudioZone,
} from '../types'

export type PendingGardenEditor =
  | { kind: 'panel'; index: number }
  | { kind: 'actor'; id: string }
  | { kind: 'add' }

interface ShowcaseState {
  outdoor: Garden
  setOutdoor: (garden: Garden) => void
  pendingGardenEditor: PendingGardenEditor | null
  setPendingGardenEditor: (editor: PendingGardenEditor | null) => void
  activeZone: StudioZone
  time: StudioTimeState
  lamps: PaperCutLamp[]
  exhibitions: ExhibitionArtwork[]
  animations: AnimatedCutItem[]

  /** 当前正在弹窗中编辑的纸雕灯 ID（null 表示新建模式） */
  lampCreatorOpen: boolean
  editingLampId: string | null
  /** 新建纸雕灯时默认选中的形态（相框多层灯 vs 四面红纸灯笼） */
  creatingLampKind: LampKind
  /** 当前在展览墙上点击 Zoom In 选中的单个窗花作品 ID */
  selectedExhibitionId: string | null
  /** 截图预览图 Data URL */
  screenshotDataUrl: string | null
  /** 沉浸全屏模式 */
  immersive: boolean
  /** 轻量 Toast 提示 */
  toastMessage: string | null

  // ---- 视角与弹窗 ----
  setActiveZone: (zone: StudioZone) => void
  openLampCreator: (lampId?: string | null, initialKind?: LampKind) => void
  closeLampCreator: () => void
  setScreenshotDataUrl: (dataUrl: string | null) => void
  setImmersive: (immersive: boolean) => void
  showToast: (msg: string) => void

  // ---- 时间系统 ----
  setTimeEnabled: (enabled: boolean) => void
  setTimeAutoCycle: (autoCycle: boolean) => void
  setTimeMinutes: (minutes: number) => void
  setTimeSpeed: (minutesPerSecond: number) => void

  // ---- 纸雕灯 CRUD ----
  saveLamp: (lamp: PaperCutLamp) => void
  removeLamp: (id: string) => void

  // ---- 展览墙 CRUD 与单幅精修 ----
  addExhibition: (item: ExhibitionArtwork) => void
  updateExhibition: (
    id: string,
    patch: Partial<Pick<ExhibitionArtwork, 'name' | 'frameTone' | 'hasPaperBacking'>>,
  ) => void
  selectExhibition: (id: string | null) => void
  removeExhibition: (id: string) => void

  // ---- 剪纸动起来 CRUD ----
  addAnimation: (item: AnimatedCutItem) => void
  removeAnimation: (id: string) => void

  // ---- 工程序列化 ----
  exportSnapshot: () => ShowcaseProjectSnapshot
  importSnapshot: (snapshot: ShowcaseProjectSnapshot) => void
}

let toastTimer: number | null = null

export const useShowcaseStore = create<ShowcaseState>((set, get) => ({
  outdoor: initialGarden(),
  setOutdoor: (outdoor) => set({outdoor}),
  pendingGardenEditor: null,
  setPendingGardenEditor: (pendingGardenEditor) => set({ pendingGardenEditor }),
  activeZone: 'overview',
  time: {
    enabled: true,
    autoCycle: false,
    minutes: 6 * 60 + 38, // 06:38 经典晨光开场
    minutesPerSecond: 24,
  },
  lamps: createInitialShowcaseLamps(),
  exhibitions: createInitialExhibitions(),
  animations: createInitialAnimations(),

  lampCreatorOpen: false,
  editingLampId: null,
  creatingLampKind: 'shadowbox',
  selectedExhibitionId: null,
  screenshotDataUrl: null,
  immersive: false,
  toastMessage: null,

  setActiveZone: (zone) =>
    set((s) => ({
      activeZone: zone,
      selectedExhibitionId: zone === 'gallery' ? s.selectedExhibitionId : null,
    })),

  openLampCreator: (lampId = null, initialKind = 'shadowbox') =>
    set({
      lampCreatorOpen: true,
      editingLampId: lampId,
      creatingLampKind: initialKind,
      activeZone: 'workbench',
    }),

  closeLampCreator: () => set({ lampCreatorOpen: false, editingLampId: null }),

  setScreenshotDataUrl: (dataUrl) => set({ screenshotDataUrl: dataUrl }),

  setImmersive: (immersive) => set({ immersive }),

  showToast: (msg) => {
    set({ toastMessage: msg })
    if (toastTimer !== null) window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null })
      toastTimer = null
    }, 2600)
  },

  setTimeEnabled: (enabled) =>
    set((s) => ({
      time: { ...s.time, enabled, autoCycle: enabled ? s.time.autoCycle : false },
    })),

  setTimeAutoCycle: (autoCycle) =>
    set((s) => ({
      time: { ...s.time, enabled: autoCycle ? true : s.time.enabled, autoCycle },
    })),

  setTimeMinutes: (minutes) =>
    set((s) => ({
      time: { ...s.time, minutes: ((minutes % 1440) + 1440) % 1440 },
    })),

  setTimeSpeed: (minutesPerSecond) =>
    set((s) => ({ time: { ...s.time, minutesPerSecond } })),

  saveLamp: (lamp) =>
    set((s) => {
      const exists = s.lamps.some((l) => l.id === lamp.id)
      const lamps = exists ? s.lamps.map((l) => (l.id === lamp.id ? lamp : l)) : [...s.lamps, lamp]
      return { lamps }
    }),

  removeLamp: (id) =>
    set((s) => ({
      lamps: s.lamps.filter((l) => l.id !== id),
    })),

  addExhibition: (item) =>
    set((s) => ({
      exhibitions: [...s.exhibitions, item],
    })),

  updateExhibition: (id, patch) =>
    set((s) => ({
      exhibitions: s.exhibitions.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    })),

  selectExhibition: (id) => set({ selectedExhibitionId: id }),

  removeExhibition: (id) =>
    set((s) => ({
      exhibitions: s.exhibitions.filter((e) => e.id !== id),
      selectedExhibitionId: s.selectedExhibitionId === id ? null : s.selectedExhibitionId,
    })),

  addAnimation: (item) =>
    set((s) => ({
      animations: [...s.animations, item],
    })),

  removeAnimation: (id) =>
    set((s) => ({
      animations: s.animations.filter((a) => a.id !== id),
    })),

  exportSnapshot: () => {
    const s = get()
    return {
      version: 2,
      outdoor: s.outdoor,
      savedAt: Date.now(),
      time: s.time,
      activeZone: s.activeZone,
      lamps: s.lamps,
      exhibitions: s.exhibitions,
      animations: s.animations,
    }
  },

  importSnapshot: (snapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return
    set((s) => ({
      outdoor: readGarden(snapshot.outdoor),
      time: snapshot.time ? { ...s.time, ...snapshot.time } : s.time,
      activeZone: snapshot.activeZone ?? 'overview',
      lamps: Array.isArray(snapshot.lamps) ? snapshot.lamps : s.lamps,
      exhibitions: Array.isArray(snapshot.exhibitions) ? snapshot.exhibitions : s.exhibitions,
      animations: Array.isArray(snapshot.animations) ? snapshot.animations : s.animations,
    }))
  },
}))

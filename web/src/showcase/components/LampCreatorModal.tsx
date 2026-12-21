import { sceneSettings } from '../graphics/LampScenery'
/**
 * 纸雕灯制作工坊弹窗（LampCreatorModal）。
 *
 * 完整覆盖纸雕灯定制全链路：
 * 1. 导入素材：PNG / JPG / SVG / 01 二值矩阵 / 前序工作台作品 / 内置中式非遗范例；
 * 2. 选择分层模式：单层纸雕灯 / 根据深度图生成多层（默认 3 层）/ 自适应图片分层（默认 3 层）；
 * 3. 相框与构图：按原图比例自适应，曜石黑 / 胡桃棕 / 素雅白三色高级材质；
 * 4. 光源系统：面光源（纯色/渐变/颜色分层）+ 可共存的点光源（太阳/月亮，支持画布内自由拖拽定位）+
 *    可切换「背板主光 / 单层夹层发光」并自由选择发光纸层（散射至相邻层）；
 * 5. 背景层（星空 / 精致细烟花）与前景层（松枝 / 竹叶 / 繁枝拱门）；
 * 6. 物理微观细节：层间投影、切面边缘溢光、特种纸纤维肌理、前深后浅透光曲线；
 * 7. 一键展开 3D 层叠检视、保存并摆上工作台、导出纸雕灯独立交互 HTML 与高清预览图。
 */

import {
  Camera,
  Code2,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  Flame,
  Frame,
  Layers,
  Lightbulb,
  Moon,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { jumpToCreateFromScratch } from '../../lib/downstreamNav'
import { getPrimaryLayer, useWorkbenchProjects } from '../../store/useProject'
import type { Layer, Project } from '../../types/project'
import { WorkbenchPicker } from './WorkbenchPicker'
import { LampPreviewEngine } from '../engine/LampPreviewEngine'
import {
  downloadDataUrl,
  downloadTextFile,
  exportPaperCutLampHtml,
} from '../export/HtmlExporter'
import { FRAME_FINISH_PALETTE, renderLanternPanelCanvas } from '../graphics/LampCompositor'
import { vectorizeMaskToSvg } from '../graphics/MaskVectorizer'
import {
  buildDefaultLanternPanels,
  buildLanternPanelMask,
  buildPresetLampLayers,
  createDemoLanternLamp,
  LAMP_PRESETS,
  LANTERN_PANEL_PRESETS,
  renderMotifAsLanternMask,
  type LampPresetKey,
  type LanternPanelPresetKey,
  type PaperCutMotif,
} from '../graphics/PaperCutPresets'
import { layerSplitterService } from '../input/LayerSplitterService'
import { patternInputAdapter, readFileAsDataUrl } from '../input/PatternInputAdapter'
import { useShowcaseStore } from '../store/useShowcaseStore'
import {
  createDefaultLampLighting,
  createDefaultLanternConfig,
  getLampKind,
  LANTERN_PAPER_RED_HEX,
  STUDIO_INDOOR_LIGHT_COLOR,
  type AreaLightStyle,
  type LampBackgroundEffect,
  type LampForegroundEffect,
  type LampFrameColor,
  type LampKind,
  type LampLayerMode,
  type LampLightingConfig,
  type LanternConfig,
  type LanternPanel,
  type NormalizedPattern,
  type PaperCutLamp,
  type PointLightKind,
} from '../types'

type InspectorTab = 'layers' | 'lighting' | 'craft'
type LanternTab = 'panels' | 'glow'

const LANTERN_GLOW_PRESETS: Array<{ name: string; color: string; desc?: string }> = [
  { name: '室内暖光', color: STUDIO_INDOOR_LIGHT_COLOR, desc: '默认室内灯光色' },
  { name: '烛火琥珀', color: '#ff9438' },
  { name: '素雅暖白', color: '#fff0cf' },
  { name: '绯红灯影', color: '#ff6a45' },
  { name: '月白清辉', color: '#cde2ff' },
]

const LANTERN_TRADITIONAL_MOTIFS: Array<{ motif: PaperCutMotif; title: string }> = [
  { motif: 'mandala', title: '团花万字' },
  { motif: 'diamond-fu', title: '吉祥福字' },
  { motif: 'dragon', title: '祥龙瑞云' },
  { motif: 'peony', title: '花开富贵' },
]

const LIGHT_MOOD_PRESETS: Array<{
  name: string
  style: AreaLightStyle
  color: string
  top: string
  bottom: string
  bands: [string, string, string]
  pointKind: PointLightKind
  pointColor: string
}> = [
  {
    name: '盛世金阁',
    style: 'gradient',
    color: '#f2a442',
    top: '#542612',
    bottom: '#ffd26e',
    bands: ['#3b1a0c', '#c96b24', '#ffe598'],
    pointKind: 'sun',
    pointColor: '#fff6cc',
  },
  {
    name: '紫金灵鹿',
    style: 'gradient',
    color: '#e8a838',
    top: '#4c38a8',
    bottom: '#ffd038',
    bands: ['#3c2b8f', '#b46288', '#ffd84a'],
    pointKind: 'sun',
    pointColor: '#fff5c8',
  },
  {
    name: '青岚月白',
    style: 'gradient',
    color: '#6e90c8',
    top: '#0c1534',
    bottom: '#5680ad',
    bands: ['#0a1129', '#2b4a7a', '#b6d5f2'],
    pointKind: 'moon',
    pointColor: '#eaf4ff',
  },
  {
    name: '朱砂绛韵',
    style: 'bands',
    color: '#d94532',
    top: '#2b0d14',
    bottom: '#f08640',
    bands: ['#280e1a', '#b3342a', '#ffca75'],
    pointKind: 'sun',
    pointColor: '#ffe8b2',
  },
]

function buildBlankLanternPanelMask(width = 420, height = 630): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 22
  ctx.strokeRect(11, 11, width - 22, height - 22)
  return canvas.toDataURL('image/png')
}

function buildBlankLanternPanels(): [LanternPanel, LanternPanel, LanternPanel, LanternPanel] {
  const mask = buildBlankLanternPanelMask()
  const labels = ['面一（前）', '面二（右）', '面三（后）', '面四（左）'] as const
  return labels.map((label, idx) => ({
    id: `blank_panel_${idx}_${Date.now().toString(36)}`,
    label,
    title: '空白素框',
    maskDataUrl: mask,
    sourceDataUrl: mask,
  })) as [LanternPanel, LanternPanel, LanternPanel, LanternPanel]
}

function createInitialDraft(existing: PaperCutLamp | null, initialKind: LampKind = 'shadowbox'): PaperCutLamp {
  if (existing) {
    const cloned = structuredClone(existing)
    if (getLampKind(cloned) === 'lantern' && !cloned.lantern) {
      cloned.lantern = createDefaultLanternConfig(buildDefaultLanternPanels())
    }
    return cloned
  }
  if (initialKind === 'lantern') {
    return createDemoLanternLamp({
      id: `lantern_${Date.now().toString(36)}`,
      name: '未命名四面灯笼',
      createdAt: Date.now(),
    })
  }
  const preset = buildPresetLampLayers('palace-bridge')
  const lighting = createDefaultLampLighting()
  lighting.areaStyle = 'gradient'
  lighting.areaGradientTop = '#542612'
  lighting.areaGradientBottom = '#ffd26e'
  lighting.pointKind = 'sun'
  lighting.pointX = 0.54
  lighting.pointY = 0.42
  lighting.pointRadius = 0.24
  lighting.shadowDepth = 1.1
  lighting.rimLightIntensity = 0.95
  return {
    id: `lamp_${Date.now().toString(36)}`,
    name: '未命名纸雕灯',
    createdAt: Date.now(),
    kind: 'shadowbox',
    width: preset.width,
    height: preset.height,
    aspectRatio: preset.width / preset.height,
    sourceDataUrl: preset.sourceDataUrl,
    layerMode: 'single',
    frameColor: 'obsidian',
    lighting,
    background: 'none',
    foreground: 'canopy',
    layers: preset.layers,
    backendSplit: false,
    splitNote: '已加载精装四层纸雕示范，可上传任意图片替换',
  }
}

export function LampCreatorModal() {
  const open = useShowcaseStore((s) => s.lampCreatorOpen)
  const editingLampId = useShowcaseStore((s) => s.editingLampId)
  const creatingLampKind = useShowcaseStore((s) => s.creatingLampKind)
  const lamps = useShowcaseStore((s) => s.lamps)
  const closeLampCreator = useShowcaseStore((s) => s.closeLampCreator)
  const saveLamp = useShowcaseStore((s) => s.saveLamp)
  const showToast = useShowcaseStore((s) => s.showToast)
  const workbenchProjects = useWorkbenchProjects()

  const existingLamp = editingLampId ? lamps.find((l) => l.id === editingLampId) ?? null : null
  const [draft, setDraft] = useState<PaperCutLamp>(() => createInitialDraft(existingLamp, creatingLampKind))
  const splitVersion = useRef(0)
  const [sourcePattern, setSourcePattern] = useState<NormalizedPattern | null>(null)
  const [depthMapDataUrl, setDepthMapDataUrl] = useState<string | undefined>(undefined)
  const [targetLayerCount, setTargetLayerCount] = useState<number>(3)

  const [tab, setTab] = useState<InspectorTab>('layers')
  const [lanternTab, setLanternTab] = useState<LanternTab>('panels')
  const [activePanelIdx, setActivePanelIdx] = useState<number>(0)
  const [exploded, setExploded] = useState(false)
  const [swing, setSwing] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const [binaryDialogOpen, setBinaryDialogOpen] = useState(false)
  const [binaryInputText, setBinaryInputText] = useState('')

  const previewContainerRef = useRef<HTMLDivElement>(null)
  const previewEngineRef = useRef<LampPreviewEngine | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const depthInputRef = useRef<HTMLInputElement>(null)

  const isLantern = getLampKind(draft) === 'lantern'
  const lanternCfg: LanternConfig = draft.lantern ?? createDefaultLanternConfig(buildDefaultLanternPanels())

  // 每次打开弹窗时同步草稿
  useEffect(() => {
    if (!open) return
    const target = editingLampId ? lamps.find((l) => l.id === editingLampId) ?? null : null
    const next = createInitialDraft(target, creatingLampKind)
    setDraft(next)
    splitVersion.current++
    setSplitting(false)
    setSourcePattern(next.splitSource ?? null)
    setDepthMapDataUrl(next.customDepthUrl)
    setTargetLayerCount(target ? Math.min(5, Math.max(2, next.layers.length)) : 3)
    setExploded(false)
    setSwing(false)
    setTab('layers')
    setLanternTab('panels')
    setActivePanelIdx(0)
    setBinaryDialogOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingLampId, creatingLampKind])

  // 初始化与销毁 3D 纸雕灯预览引擎
  useEffect(() => {
    if (!open || !previewContainerRef.current) return
    const engine = new LampPreviewEngine(previewContainerRef.current)
    previewEngineRef.current = engine
    return () => {
      engine.dispose()
      previewEngineRef.current = null
    }
  }, [open])

  // 节流刷新 3D 纸雕灯物理图层
  useEffect(() => {
    if (!open || !previewEngineRef.current) return
    const timer = window.setTimeout(() => {
      void previewEngineRef.current?.updateLamp(draft)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [open, draft])

  useEffect(() => {
    previewEngineRef.current?.setExploded(exploded)
  }, [exploded])

  useEffect(() => {
    previewEngineRef.current?.setAutoSwing(swing)
  }, [swing])

  if (!open) return null

  const updateLighting = (patch: Partial<LampLightingConfig>) => {
    setDraft((prev) => ({
      ...prev,
      lighting: { ...prev.lighting, ...patch },
    }))
  }

  /** 更新四面灯笼专属配置（纸张颜色强制保持统一中国红） */
  const updateLantern = (patch: Partial<LanternConfig>) => {
    setDraft((prev) => {
      const base = prev.lantern ?? createDefaultLanternConfig(buildDefaultLanternPanels())
      const next: LanternConfig = {
        ...base,
        ...patch,
        paperRedHex: LANTERN_PAPER_RED_HEX,
      }
      return {
        ...prev,
        kind: 'lantern',
        layerMode: 'single',
        lantern: next,
        lighting: {
          ...prev.lighting,
          areaStyle: 'solid',
          areaColor: next.glowColor,
          areaIntensity: next.glowIntensity,
          pointKind: 'none',
        },
      }
    })
  }

  /** 更新四面灯笼中指定某一面的单层剪纸贴图 */
  const updateLanternPanel = (index: number, patch: Partial<LanternPanel>) => {
    setDraft((prev) => {
      const base = prev.lantern ?? createDefaultLanternConfig(buildDefaultLanternPanels())
      const nextPanels = base.panels.map((p, i) => (i === index ? { ...p, ...patch } : p)) as [
        LanternPanel,
        LanternPanel,
        LanternPanel,
        LanternPanel,
      ]
      return {
        ...prev,
        kind: 'lantern',
        layerMode: 'single',
        sourceDataUrl: index === 0 ? nextPanels[0].maskDataUrl : prev.sourceDataUrl,
        lantern: {
          ...base,
          paperRedHex: LANTERN_PAPER_RED_HEX,
          panels: nextPanels,
        },
      }
    })
  }

  /** 在「相框纸雕灯（偏相片）」与「四面灯笼纸雕灯（单层红纸）」之间切换 */
  const handleSwitchLampKind = (nextKind: LampKind) => {
    if (getLampKind(draft) === nextKind) return
    setExploded(false)
    setSwing(false)
    setBinaryDialogOpen(false)
    if (nextKind === 'lantern') {
      const nextLantern = draft.lantern ?? createDefaultLanternConfig(buildDefaultLanternPanels())
      setDraft((prev) => ({
        ...prev,
        kind: 'lantern',
        name:
          prev.name === '未命名纸雕灯' || !prev.name.trim()
            ? '未命名四面灯笼'
            : prev.name,
        width: 420,
        height: 630,
        aspectRatio: 420 / 630,
        layerMode: 'single',
        frameColor: prev.frameColor === 'obsidian' && !existingLamp ? 'walnut' : prev.frameColor,
        lantern: { ...nextLantern, paperRedHex: LANTERN_PAPER_RED_HEX },
        lighting: {
          ...prev.lighting,
          areaStyle: 'solid',
          areaColor: nextLantern.glowColor,
          areaIntensity: nextLantern.glowIntensity,
          pointKind: 'none',
        },
        background: 'none',
        foreground: 'none',
        splitNote: '四面灯笼模式 · 仅支持单层统一中国红剪纸',
      }))
      setLanternTab('panels')
      setActivePanelIdx(0)
    } else {
      const freshShadow = createInitialDraft(null, 'shadowbox')
      setDraft((prev) => ({
        ...freshShadow,
        id: prev.id,
        createdAt: prev.createdAt,
        name:
          prev.name === '未命名四面灯笼' || !prev.name.trim()
            ? '未命名纸雕灯'
            : prev.name,
      }))
      setTab('layers')
    }
  }

  /** 将归一化剪纸直接作为单层贴图应用到当前选中的灯笼面 */
  const applyPatternToLanternPanel = (pat: NormalizedPattern, panelIdx: number) => {
    updateLanternPanel(panelIdx, {
      title: pat.name || '自定义剪纸',
      maskDataUrl: pat.maskDataUrl,
      svgDataUrl: pat.svgDataUrl,
      sourceDataUrl: pat.originalDataUrl,
    })
    previewEngineRef.current?.focusLanternPanel(panelIdx)
  }

  const handleSelectLanternPanel = (idx: number) => {
    setActivePanelIdx(idx)
    previewEngineRef.current?.focusLanternPanel(idx)
  }

  const handleApplyPanelToAllFaces = () => {
    const src = lanternCfg.panels[activePanelIdx]
    if (!src) return
    const cloned = lanternCfg.panels.map((p) => ({
      ...p,
      title: src.title,
      maskDataUrl: src.maskDataUrl,
      svgDataUrl: src.svgDataUrl,
      sourceDataUrl: src.sourceDataUrl,
    })) as [LanternPanel, LanternPanel, LanternPanel, LanternPanel]
    updateLantern({ panels: cloned })
    showToast(`已将「${src.title}」同步贴至灯笼全部四面`)
  }

  const handleLoadLanternPanelPreset = (key: LanternPanelPresetKey) => {
    const meta = LANTERN_PANEL_PRESETS.find((p) => p.key === key)!
    const mask = buildLanternPanelMask(key, 420, 630)
    updateLanternPanel(activePanelIdx, {
      title: meta.title,
      maskDataUrl: mask,
      svgDataUrl: undefined,
      sourceDataUrl: mask,
    })
    previewEngineRef.current?.focusLanternPanel(activePanelIdx)
    showToast(`已将「${meta.title}」贴至${lanternCfg.panels[activePanelIdx].label}`)
  }

  const handleLoadLanternMotif = (motif: PaperCutMotif, title: string) => {
    const mask = renderMotifAsLanternMask(motif, 420, 630)
    updateLanternPanel(activePanelIdx, {
      title,
      maskDataUrl: mask,
      svgDataUrl: undefined,
      sourceDataUrl: mask,
    })
    previewEngineRef.current?.focusLanternPanel(activePanelIdx)
    showToast(`已将「${title}」贴至${lanternCfg.panels[activePanelIdx].label}`)
  }

  const handleRestoreClassicFourPanels = () => {
    updateLantern({ panels: buildDefaultLanternPanels() })
    showToast('已载入四面经典套图（楼阁山水 / 戏曲人物 / 松鹤延年 / 荷塘月色）')
  }

  const handleClearLanternFromZero = () => {
    updateLantern({ panels: buildBlankLanternPanels() })
    showToast('已清空灯笼四面为素框，可从 0 开始逐面贴入剪纸')
  }

  const handleStartBlankShadowbox = () => {
    splitVersion.current++
    setSplitting(false)
    setSourcePattern(null)
    setDepthMapDataUrl(undefined)
    const cleanLighting = createDefaultLampLighting()
    cleanLighting.areaStyle = 'gradient'
    cleanLighting.areaGradientTop = '#332018'
    cleanLighting.areaGradientBottom = '#f2b866'
    cleanLighting.pointKind = 'none'
    setDraft((prev) => ({
      ...prev,
      kind: 'shadowbox',
      name: existingLamp ? prev.name : '未命名纸雕灯',
      width: 640,
      height: 640,
      aspectRatio: 1,
      sourceDataUrl: '',
      splitSource: undefined,
      customDepthUrl: undefined,
      layerMode: 'single',
      subjectScale: 1,
      subjectOffset: 0,
      background: 'none',
      foreground: 'none',
      layers: [],
      backendSplit: false,
      splitNote: '空白纸雕灯（从 0 开始）：请从上方工作台选取处理中剪纸、上传本地图片，或在「相框与光源」中添加衬景。',
      lighting: cleanLighting,
    }))
    showToast('已切换为空白纸雕灯，可从 0 开始自由搭建')
  }

  const handleVectorizeLanternPanels = async () => {
    setSplitting(true)
    try {
      const nextPanels = (await Promise.all(
        lanternCfg.panels.map(async (panel) => {
          const res = await vectorizeMaskToSvg(panel.maskDataUrl, {
            traceMaxSide: 320,
            simplifyEpsilon: 1.15,
          })
          return { ...panel, svgDataUrl: res.svgDataUrl }
        }),
      )) as [LanternPanel, LanternPanel, LanternPanel, LanternPanel]
      updateLantern({ panels: nextPanels })
      showToast('已将四面单层剪纸全部转为平滑 SVG 矢量轮廓')
    } catch {
      showToast('SVG 矢量化处理失败')
    } finally {
      setSplitting(false)
    }
  }

  const handleDownloadLanternPanelSvg = async (panelIdx: number) => {
    const panel = lanternCfg.panels[panelIdx]
    if (!panel) return
    const res = await vectorizeMaskToSvg(panel.maskDataUrl, {
      traceMaxSide: 320,
      simplifyEpsilon: 1.15,
      fillColor: LANTERN_PAPER_RED_HEX,
      transparentBg: true,
    })
    downloadTextFile(
      res.svg,
      `${draft.name.trim() || '四面灯笼'}_${panel.label}_${panel.title}.svg`,
      'image/svg+xml;charset=utf-8',
    )
    showToast(`已导出${panel.label}「${panel.title}」红纸切割 SVG`)
  }

  /** 执行分层算法（单层 / 深度图分层 / 自适应分层） */
  const runSplitForPattern = async (
    pat: NormalizedPattern,
    mode: LampLayerMode,
    count: number,
    customDepthUrl?: string,
    preset = draft.splitPreset ?? 'balanced',
  ) => {
    const version = ++splitVersion.current
    setSplitting(true)
    try {
      const res = await layerSplitterService.split({
        pattern: pat,
        mode,
        layerCount: count,
        depthMapDataUrl: customDepthUrl,
        preset,
      })
      if (version !== splitVersion.current) return
      setSourcePattern(pat)
      setTargetLayerCount(count)
      setDepthMapDataUrl(customDepthUrl)
      setDraft((prev) => ({
        ...prev,
        foreground: !prev.splitSource && !editingLampId && prev.foreground === 'canopy' ? 'none' : prev.foreground,
        name: prev.name === '未命名纸雕灯' ? `${pat.name} · 纸雕灯` : prev.name,
        width: pat.width,
        height: pat.height,
        aspectRatio: pat.aspectRatio,
        sourceDataUrl: pat.originalDataUrl,
        splitSource: pat,
        customDepthUrl,
        splitPreset: preset,
        layerMode: mode,
        layers: res.layers,
        backendSplit: res.backendUsed,
        splitNote: res.note,
        lighting: {
          ...prev.lighting,
          activeInterLayerIndex: Math.min(prev.lighting.activeInterLayerIndex, Math.max(0, res.layers.length - 1)),
        },
      }))
    } catch (err) {
      if (version === splitVersion.current) showToast(err instanceof Error ? err.message : '纸雕分层失败')
    } finally {
      if (version === splitVersion.current) setSplitting(false)
    }
  }

  const handleUploadFile = async (file: File | undefined, kind: 'papercut' | 'image' | 'paired' = 'papercut') => {
    if (!file) return
    const version = ++splitVersion.current
    setSplitting(true)
    try {
      const pat = await patternInputAdapter.normalize({ kind: 'file', file })
      if (version !== splitVersion.current) return
      if (isLantern) {
        applyPatternToLanternPanel(pat, activePanelIdx)
      } else {
        const input = kind === 'paired' && sourcePattern
          ? { ...sourcePattern, inputType: kind, referenceUrl: pat.originalDataUrl }
          : { ...pat, inputType: kind }
        await runSplitForPattern(input, kind === 'image' && draft.layerMode === 'single' ? 'auto' : draft.layerMode, targetLayerCount)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '无法解析所选文件')
    } finally {
      if (version === splitVersion.current) setSplitting(false)
    }
  }

  const handleImportBinaryText = async () => {
    try {
      const pat = await patternInputAdapter.normalize({
        kind: 'binary-text',
        name: '01矩阵剪纸',
        text: binaryInputText,
      })
      setBinaryDialogOpen(false)
      setBinaryInputText('')
      if (isLantern) {
        applyPatternToLanternPanel(pat, activePanelIdx)
        showToast(`已将 0/1 二值矩阵单层贴至${lanternCfg.panels[activePanelIdx].label}`)
      } else {
        await runSplitForPattern(pat, draft.layerMode, targetLayerCount)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '0/1 二值编码格式不正确')
    }
  }

  const handleImportWorkbenchLayer = async (project: Project, layer: Layer) => {
    setSplitting(true)
    try {
      const displayName =
        project.layers.length > 1 && layer.name
          ? `${project.meta.name} · ${layer.name}`
          : project.meta.name || layer.name || '工作台剪纸'
      const pat = await patternInputAdapter.normalize({
        kind: 'project-layer',
        layer: { ...layer, name: displayName },
      })
      if (isLantern) {
        applyPatternToLanternPanel(pat, activePanelIdx)
        showToast(`已将「${displayName}」贴至${lanternCfg.panels[activePanelIdx].label}`)
      } else {
        await runSplitForPattern(pat, draft.layerMode, targetLayerCount)
        showToast(`已载入工作台剪纸「${displayName}」`)
      }
    } catch {
      showToast('导入工作台图层失败')
    } finally {
      setSplitting(false)
    }
  }

  const handleFillLanternFromWorkbench = async () => {
    if (workbenchProjects.length === 0) return
    setSplitting(true)
    try {
      const picks = [0, 1, 2, 3].map((i) => workbenchProjects[i % workbenchProjects.length])
      const normalized = await Promise.all(
        picks.map(async (proj) => {
          const layer = getPrimaryLayer(proj)
          if (!layer) return null
          const displayName = proj.meta.name || layer.name || '工作台剪纸'
          return patternInputAdapter.normalize({
            kind: 'project-layer',
            layer: { ...layer, name: displayName },
          })
        }),
      )
      const nextPanels = lanternCfg.panels.map((panel, idx) => {
        const pat = normalized[idx]
        if (!pat) return panel
        return {
          ...panel,
          title: pat.name || '工作台剪纸',
          maskDataUrl: pat.maskDataUrl,
          svgDataUrl: pat.svgDataUrl,
          sourceDataUrl: pat.originalDataUrl,
        }
      }) as [LanternPanel, LanternPanel, LanternPanel, LanternPanel]
      updateLantern({ panels: nextPanels })
      showToast(`已用工作台 ${Math.min(4, workbenchProjects.length)} 张剪纸依次填满四面灯笼`)
    } catch {
      showToast('批量填充工作台剪纸失败')
    } finally {
      setSplitting(false)
    }
  }

  const handleLoadPreset = (key: LampPresetKey) => {
    const meta = LAMP_PRESETS.find((p) => p.key === key)!
    const built = buildPresetLampLayers(key)
    splitVersion.current++
    setSplitting(false)
    setSourcePattern(null)
    setDepthMapDataUrl(undefined)
    setTargetLayerCount(built.layers.length)
    setDraft((prev) => {
      const nextLighting = {
        ...prev.lighting,
        activeInterLayerIndex: Math.min(prev.lighting.activeInterLayerIndex, built.layers.length - 1),
      }
      let nextFrame = prev.frameColor
      let nextFg = prev.foreground
      let nextBg = prev.background
      if (key === 'forest-deer') {
        // 匹配图3：紫蓝到暖金的深邃林鹿洞谷光影
        nextLighting.areaStyle = 'gradient'
        nextLighting.areaGradientTop = '#4c38a8'
        nextLighting.areaGradientBottom = '#ffd038'
        nextLighting.pointKind = 'sun'
        nextLighting.pointX = 0.5
        nextLighting.pointY = 0.68
        nextLighting.pointRadius = 0.26
        nextLighting.shadowDepth = 1.15
        nextFrame = 'obsidian'
        nextFg = 'none'
        nextBg = 'none'
      } else if (key === 'palace-bridge') {
        // 匹配图2：暖金宫殿廊桥精装效果
        nextLighting.areaStyle = 'gradient'
        nextLighting.areaGradientTop = '#542612'
        nextLighting.areaGradientBottom = '#ffd26e'
        nextLighting.pointKind = 'sun'
        nextLighting.pointX = 0.54
        nextLighting.pointY = 0.42
        nextLighting.pointRadius = 0.24
        nextLighting.shadowDepth = 1.1
        nextFrame = 'obsidian'
        nextFg = 'canopy'
        nextBg = 'none'
      }
      return {
        ...prev,
        name: `${meta.title} · 纸雕灯`,
        width: built.width,
        height: built.height,
        aspectRatio: built.width / built.height,
        sourceDataUrl: built.sourceDataUrl,
        layerMode: 'single',
        subjectScale: 1,
        subjectOffset: 0,
        frameColor: nextFrame,
        foreground: nextFg,
        background: nextBg,
        layers: built.layers,
        backendSplit: false,
        splitSource: undefined,
        customDepthUrl: undefined,
        splitNote: `已载入「${meta.title}」${built.layers.length} 层精装示范构图`,
        lighting: nextLighting,
      }
    })
  }

  const handleLayerModeChange = async (nextMode: LampLayerMode) => {
    if (!sourcePattern) setDraft((prev) => ({ ...prev, layerMode: nextMode }))
    if (sourcePattern) {
      await runSplitForPattern(sourcePattern, nextMode, targetLayerCount, depthMapDataUrl)
    } else if (!draft.sourceDataUrl && draft.layers.length === 0) {
      setDraft((prev) => ({ ...prev, layerMode: nextMode }))
    } else if (nextMode === 'single' && draft.layers.length > 1) {
      // 预设图切换为单层时保留中景主构图层
      const main = draft.layers[Math.floor(draft.layers.length / 2)] ?? draft.layers[0]
      setDraft((prev) => ({
        ...prev,
        layerMode: 'single',
        layers: [{ ...main, id: 'single_0', name: '单层主剪纸', depthIndex: 0 }],
        splitNote: '单层纸雕模式：保留核心主轮廓层',
        lighting: { ...prev.lighting, activeInterLayerIndex: 0 },
      }))
    } else if (nextMode !== 'single' && draft.layers.length <= 1 && draft.sourceDataUrl) {
      // 从单层切回多层时，基于当前源图自动拆分
      const pat = await patternInputAdapter.normalize({
        kind: 'data-url',
        name: draft.name,
        dataUrl: draft.sourceDataUrl,
      })
      setSourcePattern(pat)
      await runSplitForPattern(pat, nextMode, targetLayerCount, depthMapDataUrl)
    }
  }

  const handleDepthMapUpload = async (file: File | undefined) => {
    if (!file) return
    const url = await readFileAsDataUrl(file)
    const pat =
      sourcePattern ??
      (await patternInputAdapter.normalize({
        kind: 'data-url',
        name: draft.name,
        dataUrl: draft.sourceDataUrl,
      }))
    await runSplitForPattern(pat, 'depth', targetLayerCount, url)

  }

  /** 点光源位置拖拽交互（在微缩画幅面板上点击或拖拽定位太阳/月亮） */
  const handlePointPadPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height))
    updateLighting({ pointX: Number(nx.toFixed(3)), pointY: Number(ny.toFixed(3)) })
  }

  const handleSave = (asNew = false) => {
    const defaultName = isLantern ? '未命名四面灯笼' : '未命名纸雕灯'
    const finalLamp: PaperCutLamp = {
      ...draft,
      kind: isLantern ? 'lantern' : 'shadowbox',
      id: asNew ? `${isLantern ? 'lantern' : 'lamp'}_${Date.now().toString(36)}` : draft.id,
      name: draft.name.trim() || defaultName,
      createdAt: asNew ? Date.now() : draft.createdAt,
      ...(isLantern
        ? {
            layerMode: 'single' as const,
            lantern: { ...lanternCfg, paperRedHex: LANTERN_PAPER_RED_HEX },
          }
        : {}),
    }
    saveLamp(finalLamp)
    showToast(`已将「${finalLamp.name}」摆上纸雕灯工作台`)
    closeLampCreator()
  }

  const handleExportLampHtml = async () => {
    try {
      const html = await exportPaperCutLampHtml(draft)
      downloadTextFile(html, `${draft.name.trim() || '纸雕灯'}.html`)
      showToast('已导出纸雕灯独立交互 HTML')
    } catch {
      showToast('导出纸雕灯 HTML 失败')
    }
  }

  const handleCapturePreviewPng = () => {
    const png = previewEngineRef.current?.capturePng()
    if (!png) return
    downloadDataUrl(png, `${draft.name.trim() || '纸雕灯'}_3D预览.png`)
    showToast('已保存纸雕灯 3D 高清预览图')
  }

  const handleVectorizeAllLayers = async () => {
    setSplitting(true)
    try {
      const vectorized = await Promise.all(
        draft.layers.map(async (layer) => {
          const res = await vectorizeMaskToSvg(layer.maskDataUrl, {
            traceMaxSide: 640,
            simplifyEpsilon: 0.9,
          })
          return { ...layer, svgDataUrl: res.svgDataUrl }
        }),
      )
      setDraft((prev) => ({
        ...prev,
        layers: vectorized,
        splitNote: `全部 ${vectorized.length} 层已通过 Marching Squares + 保角贝塞尔拟合转为平滑 SVG 矢量渲染`,
      }))
      showToast('已将所有纸层转换为平滑 SVG 矢量轮廓')
    } catch {
      showToast('SVG 矢量化处理失败')
    } finally {
      setSplitting(false)
    }
  }

  const handleDownloadLayerSvg = async (layerIdx: number) => {
    const layer = draft.layers[layerIdx]
    if (!layer) return
    const res = await vectorizeMaskToSvg(layer.maskDataUrl, {
      traceMaxSide: 640,
      simplifyEpsilon: 0.9,
      fillColor: '#1a120e',
      transparentBg: true,
    })
    downloadTextFile(
      res.svg,
      `${draft.name.trim() || '纸雕灯'}_L${layerIdx + 1}.svg`,
      'image/svg+xml;charset=utf-8',
    )
    showToast(`已导出第 ${layerIdx + 1} 层平滑矢量切割 SVG`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.svg,.txt,.json"
        className="hidden"
        onChange={(e) => {
          void handleUploadFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={depthInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          void handleDepthMapUpload(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#ffe0c0]/20 bg-[#17110e] shadow-[0_30px_80px_rgba(0,0,0,0.8)]">
        {/* 顶栏 */}
        <header className="flex items-center justify-between border-b border-[#ffe0c0]/12 bg-[#1c1511] px-5 py-3">
          <div className="flex items-center gap-3">
            <Sparkles className="h-4 w-4 text-[#f5b95b]" />
            <h2 className="font-serif-cn m-0 text-base font-semibold tracking-[0.12em] text-[#ffeed8]">
              纸雕灯制作工坊
            </h2>
            <span className="hidden rounded-full border border-[#ffe0c0]/15 bg-white/5 px-2.5 py-0.5 text-[11px] text-[#e0cbb2]/75 sm:inline-block">
              {isLantern
                ? `四面灯笼 · 单层中国红纸 · 亮度 ${Math.round(lanternCfg.glowIntensity * 100)}% · ${FRAME_FINISH_PALETTE[draft.frameColor].label}木框`
                : `比例 ${draft.aspectRatio.toFixed(2)} · ${draft.layers.length} 层 · ${FRAME_FINISH_PALETTE[draft.frameColor].label}相框`}
            </span>
          </div>
          <button
            onClick={closeLampCreator}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[#f2e2ce] transition hover:bg-white/20"
            title="关闭制作工坊"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* 主体双栏：左侧 3D 实时交互灯箱 + 右侧精细参数面板 */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1.28fr_1fr]">
          {/* 左侧：3D 纸雕灯实时预览区 */}
          <div className="relative flex min-h-[300px] flex-col bg-[#120e0c]">
            <div ref={previewContainerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

            {/* 左上角状态提示 */}
            <div className="pointer-events-none absolute left-4 top-4 flex flex-col gap-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#ffe0c0]/15 bg-[#16100d]/80 px-3 py-1 text-[11px] text-[#f2e3d0] backdrop-blur-md">
                <span>
                  {isLantern
                    ? '拖拽 360° 观赏四面红纸雕灯笼 · 滚轮缩放'
                    : '拖拽 360° 检视厚度与阴影 · 滚轮缩放'}
                </span>
                {splitting && <span className="text-[#f5b95b]">正在处理…</span>}
              </div>
              {!isLantern && draft.lighting.mode === 'interlayer' && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#f5b95b]/35 bg-[#f5b95b]/15 px-3 py-1 text-[11px] text-[#ffe0a3] backdrop-blur-md">
                  <Lightbulb className="h-3.5 w-3.5" />
                  <span>
                    夹层发光中：光源位于「{draft.layers[draft.lighting.activeInterLayerIndex]?.name ?? '第 1 层'}」下方
                  </span>
                </div>
              )}
            </div>

            {/* 底部预览快捷栏 */}
            <div className="absolute inset-x-4 bottom-4 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#ffe0c0]/15 bg-[#16100d]/82 p-1 backdrop-blur-md">
                {isLantern ? (
                  <>
                    <button
                      onClick={() => setSwing((v) => !v)}
                      className={`rounded-full px-3 py-1 text-xs transition ${
                        swing
                          ? 'bg-[#df3f38] text-white'
                          : 'text-[#f0e0cc]/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {swing ? '停止旋转' : '360° 缓转'}
                    </button>
                    {lanternCfg.panels.map((p, idx) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setSwing(false)
                          handleSelectLanternPanel(idx)
                        }}
                        className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                          activePanelIdx === idx
                            ? 'bg-[#f5b95b]/25 text-[#ffe1a6]'
                            : 'text-[#f0e0cc]/75 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setExploded((v) => !v)}
                      className={`rounded-full px-3 py-1 text-xs transition ${
                        exploded
                          ? 'bg-[#df3f38] text-white'
                          : 'text-[#f0e0cc]/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {exploded ? '合拢灯箱' : '展开 Z 轴层叠'}
                    </button>
                    <button
                      onClick={() => setSwing((v) => !v)}
                      className={`rounded-full px-3 py-1 text-xs transition ${
                        swing
                          ? 'bg-[#f5b95b]/25 text-[#ffe1a6]'
                          : 'text-[#f0e0cc]/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {swing ? '停止摇曳' : '轻柔摇曳'}
                    </button>
                  </>
                )}
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#ffe0c0]/15 bg-[#16100d]/82 p-1 backdrop-blur-md">
                <button
                  onClick={handleCapturePreviewPng}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs text-[#f0e0cc]/85 hover:bg-white/10 hover:text-white"
                >
                  <Camera className="h-3.5 w-3.5" />
                  存预览图
                </button>
                <button
                  onClick={() => void handleExportLampHtml()}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs text-[#f0e0cc]/85 hover:bg-white/10 hover:text-white"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  导出独立 HTML
                </button>
              </div>
            </div>
          </div>

          {/* 右侧：灯型切换 + 专业定制器 */}
          <div className="flex min-h-0 flex-col border-l border-[#ffe0c0]/12 bg-[#1a130f]">
            {/* 纸雕灯款式切换器（偏相片相框灯 vs 四面红纸灯笼） */}
            <div className="border-b border-[#ffe0c0]/12 bg-[#19120e] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#e0cbb2]/70">
                <span>选择纸雕灯款式</span>
                <span>{isLantern ? '仅单层红纸 · 四面发光' : '支持单层/多层景深相框'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleSwitchLampKind('shadowbox')}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    !isLantern
                      ? 'border-[#f5b95b]/80 bg-[#f5b95b]/16 text-[#fff5e2] shadow-sm'
                      : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/70 hover:bg-white/8'
                  }`}
                >
                  <Frame className="h-4 w-4 shrink-0 text-[#f5b95b]" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium">相框纸雕灯</div>
                    <div className="text-[10px] opacity-70">偏相片 · 多层景深</div>
                  </div>
                </button>
                <button
                  onClick={() => handleSwitchLampKind('lantern')}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    isLantern
                      ? 'border-[#e85a52]/85 bg-[#d43831]/24 text-white shadow-sm'
                      : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/70 hover:bg-white/8'
                  }`}
                >
                  <Flame className="h-4 w-4 shrink-0 text-[#ff876b]" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium">四面灯笼灯</div>
                    <div className="text-[10px] opacity-75">单层红纸 · 宫灯造型</div>
                  </div>
                </button>
              </div>
            </div>

            {/* 选项卡 */}
            {isLantern ? (
              <div className="grid grid-cols-2 border-b border-[#ffe0c0]/12 bg-[#1e1612] p-1.5">
                {(
                  [
                    { id: 'panels', label: '① 四面单层剪纸', icon: Layers },
                    { id: 'glow', label: '② 内部灯光与木框', icon: Lightbulb },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => setLanternTab(id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                      lanternTab === id
                        ? 'bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-white shadow'
                        : 'text-[#e0cbb2]/70 hover:bg-white/5 hover:text-[#fff3e4]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 border-b border-[#ffe0c0]/12 bg-[#1e1612] p-1.5">
                {(
                  [
                    { id: 'layers', label: '① 导入与分层', icon: Layers },
                    { id: 'lighting', label: '② 相框与光源', icon: Lightbulb },
                    { id: 'craft', label: '③ 纸感与细节', icon: Sliders },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => setTab(id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                      tab === id
                        ? 'bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-white shadow'
                        : 'text-[#e0cbb2]/70 hover:bg-white/5 hover:text-[#fff3e4]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* 参数滚动区 */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {isLantern && lanternTab === 'panels' && (
                <>
                  {/* 1. 选择要贴剪纸的面（四面统一 2:3 竖幅，仅支持单层红纸） */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">第一步 · 选择灯笼贴纸面（共四面）</span>
                      <span className="rounded bg-[#b81d18]/35 px-1.5 py-0.5 text-[10px] text-[#ffd4cf]">
                        仅单层 · 统一红纸
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {lanternCfg.panels.map((panel, idx) => {
                        const active = activePanelIdx === idx
                        return (
                          <button
                            key={panel.id}
                            onClick={() => handleSelectLanternPanel(idx)}
                            className={`flex flex-col items-center gap-1.5 rounded-xl border p-1.5 text-center transition ${
                              active
                                ? 'border-[#e85a52] bg-[#d43831]/22 text-white shadow'
                                : 'border-[#ffe0c0]/12 bg-black/25 text-[#e0cbb2]/80 hover:border-[#f5b95b]/40 hover:bg-white/8'
                            }`}
                          >
                            <div
                              className="relative w-full overflow-hidden rounded-md border border-[#ffe0c0]/20 bg-[#180d0a]"
                              style={{ aspectRatio: '2 / 3' }}
                            >
                              <LanternPanelThumb
                                maskSource={panel.svgDataUrl ?? panel.maskDataUrl}
                                glowColor={lanternCfg.glowColor}
                                glowIntensity={lanternCfg.glowIntensity}
                                paperFiberStrength={lanternCfg.paperFiberStrength}
                              />
                            </div>
                            <div className="w-full truncate text-[10.5px] font-medium">{panel.label}</div>
                            <div className="w-full truncate text-[9.5px] opacity-65">{panel.title}</div>
                          </button>
                        )
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                      <button
                        onClick={handleApplyPanelToAllFaces}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#ffe0c0]/16 bg-white/8 px-2 py-1.5 text-[11px] text-[#f6e8d6] hover:bg-white/15"
                      >
                        <Copy className="h-3 w-3" />
                        同步到四面
                      </button>
                      <button
                        onClick={handleClearLanternFromZero}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#ffe0c0]/16 bg-white/8 px-2.5 py-1.5 text-[11px] text-[#f6e8d6] hover:bg-white/15"
                        title="将四面清空为素框，从 0 开始逐面贴图"
                      >
                        <Eraser className="h-3 w-3 text-[#f5b95b]" />
                        清空四面
                      </button>
                      <button
                        onClick={handleRestoreClassicFourPanels}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#f5b95b]/30 bg-[#f5b95b]/10 px-2.5 py-1.5 text-[11px] text-[#ffe1a6] hover:bg-[#f5b95b]/20"
                        title="一键恢复概念图四面主题"
                      >
                        <RotateCcw className="h-3 w-3" />
                        四面套图
                      </button>
                    </div>
                  </section>

                  {/* 2. 为当前选中面导入单层剪纸图 */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">
                        第二步 · 为「{lanternCfg.panels[activePanelIdx].label}」贴单层剪纸图
                      </span>
                      <span className="text-[10.5px] text-[#e0cbb2]/55">工作台 / 本地 / 01</span>
                    </div>

                    <WorkbenchPicker
                      variant="standard"
                      disabled={splitting}
                      title={`工作台剪纸 → 贴至${lanternCfg.panels[activePanelIdx].label}`}
                      onPick={(proj, layer) => void handleImportWorkbenchLayer(proj, layer)}
                      onCreateFromScratch={() =>
                        jumpToCreateFromScratch({
                          kind: 'lamp',
                          lampKind: 'lantern',
                          editingLampId,
                          label: '四面灯笼灯',
                        })
                      }
                      scratchLabel="去工作台从 0 剪一张新纸稿"
                      extraAction={
                        workbenchProjects.length >= 2 ? (
                          <button
                            type="button"
                            disabled={splitting}
                            onClick={() => void handleFillLanternFromWorkbench()}
                            className="inline-flex items-center gap-1 rounded-md border border-[#f5b95b]/35 bg-[#f5b95b]/12 px-2 py-0.5 text-[10.5px] text-[#ffe1a6] hover:bg-[#f5b95b]/22 disabled:opacity-50"
                          >
                            <Layers className="h-3 w-3" />
                            依次填入四面
                          </button>
                        ) : null
                      }
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#df3f38]/90 text-xs text-white hover:bg-[#e84b44]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        上传本地剪纸
                      </button>
                      <button
                        onClick={() => setBinaryDialogOpen((v) => !v)}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#ffe0c0]/18 bg-white/8 text-[#f6e8d6] hover:bg-white/15"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        粘贴 01 编码
                      </button>
                    </div>

                    {binaryDialogOpen && (
                      <div className="space-y-2 rounded-lg border border-[#ffe0c0]/15 bg-black/30 p-2.5">
                        <textarea
                          rows={4}
                          value={binaryInputText}
                          onChange={(e) => setBinaryInputText(e.target.value)}
                          placeholder="粘贴 0/1 二值矩阵（将自动转为单层红纸剪纸贴至当前面）…"
                          className="w-full rounded-md border border-white/10 bg-black/40 p-2 font-mono text-[11px] text-[#f5e7d5] outline-none focus:border-[#df3f38]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setBinaryDialogOpen(false)}
                            className="rounded px-2.5 py-1 text-[11px] text-[#d6c2ac] hover:bg-white/10"
                          >
                            取消
                          </button>
                          <button
                            onClick={() => void handleImportBinaryText()}
                            className="rounded bg-[#df3f38] px-3 py-1 text-[11px] text-white"
                          >
                            解析贴图
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 四面灯笼内置单层红纸主题 */}
                    <div className="pt-1">
                      <div className="mb-1.5 text-[11px] text-[#e0cbb2]/65">
                        内置灯笼单层红纸范例（点击替换{lanternCfg.panels[activePanelIdx].label}）：
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {LANTERN_PANEL_PRESETS.map((p) => (
                          <button
                            key={p.key}
                            onClick={() => handleLoadLanternPanelPreset(p.key)}
                            className="rounded-lg border border-[#ffe0c0]/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-[#f5b95b]/45 hover:bg-white/10"
                          >
                            <div className="font-medium text-[#fff1df]">{p.title}</div>
                            <div className="text-[10px] text-[#e0cbb2]/55">{p.subtitle}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-0.5">
                      <div className="mb-1.5 text-[11px] text-[#e0cbb2]/65">传统红窗花速选：</div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {LANTERN_TRADITIONAL_MOTIFS.map((m) => (
                          <button
                            key={m.motif}
                            onClick={() => handleLoadLanternMotif(m.motif, m.title)}
                            className="rounded-lg border border-[#ffe0c0]/12 bg-white/[0.03] py-1.5 text-center text-[11px] text-[#f2e2ce] transition hover:border-[#e85a52]/60 hover:bg-[#d43831]/18"
                          >
                            {m.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>

                  {/* 3. SVG 抗锯齿与导出单面切割图 */}
                  <section className="space-y-2 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#ffebd0]">矢量精细化与单面切割图</span>
                      <button
                        disabled={splitting}
                        onClick={() => void handleVectorizeLanternPanels()}
                        className="rounded-md border border-[#f5b95b]/35 bg-[#f5b95b]/12 px-2 py-0.5 text-[10.5px] text-[#ffe1a6] transition hover:bg-[#f5b95b]/22 disabled:opacity-50"
                      >
                        ✦ 四面 SVG 抗锯齿
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {lanternCfg.panels.map((p, idx) => (
                        <button
                          key={p.id}
                          onClick={() => void handleDownloadLanternPanelSvg(idx)}
                          className="flex items-center justify-between rounded-lg border border-[#ffe0c0]/10 bg-black/25 px-2.5 py-1.5 text-[11px] text-[#e8d6c0] hover:bg-white/10"
                        >
                          <span className="truncate">
                            {p.label} · {p.title}
                          </span>
                          <span className="shrink-0 text-[10px] text-[#ffd79e]">导出SVG</span>
                        </button>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {isLantern && lanternTab === 'glow' && (
                <>
                  {/* 统一红纸说明与纤维质感 */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">剪纸纸张颜色（统一红色）</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e85a52]/40 bg-[#b81d18]/25 px-2.5 py-0.5 text-[10.5px] text-[#ffd6d1]">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: LANTERN_PAPER_RED_HEX }}
                        />
                        传统中国红（固定）
                      </span>
                    </div>
                    <p className="m-0 text-[11px] leading-relaxed text-[#e0cbb2]/65">
                      四面灯笼纸雕灯统一采用中国红单层宣纸贴面，随内部灯芯颜色与亮度呈现自然的红纸背光透射与纤维质感。
                    </p>
                    <RangeControl
                      label="宣纸纤维肌理强度"
                      value={lanternCfg.paperFiberStrength}
                      min={0}
                      max={1}
                      step={0.04}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateLantern({ paperFiberStrength: v })}
                    />
                  </section>

                  {/* 内部发光颜色与亮度调节（默认与室内灯光同色） */}
                  <section className="space-y-3 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">内部灯芯发光颜色</span>
                      <button
                        onClick={() => updateLantern({ glowColor: STUDIO_INDOOR_LIGHT_COLOR })}
                        className="inline-flex items-center gap-1 rounded-md border border-[#f5b95b]/35 bg-[#f5b95b]/12 px-2 py-0.5 text-[10.5px] text-[#ffe1a6] transition hover:bg-[#f5b95b]/22"
                        title="恢复与工作室室内台灯一致的暖光颜色"
                      >
                        <RotateCcw className="h-3 w-3" />
                        默认室内灯光色
                      </button>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-black/25 px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-5 w-5 rounded-full border border-white/35 shadow-inner"
                          style={{
                            backgroundColor: lanternCfg.glowColor,
                            boxShadow: `0 0 12px ${lanternCfg.glowColor}88`,
                          }}
                        />
                        <div>
                          <div className="text-[11.5px] font-medium text-[#fff2e0]">自定义发光色</div>
                          <div className="font-mono text-[10px] uppercase text-[#e0cbb2]/60">
                            {lanternCfg.glowColor}
                            {lanternCfg.glowColor.toLowerCase() === STUDIO_INDOOR_LIGHT_COLOR
                              ? ' · 同室内灯光'
                              : ''}
                          </div>
                        </div>
                      </div>
                      <input
                        type="color"
                        value={lanternCfg.glowColor}
                        onChange={(e) => updateLantern({ glowColor: e.target.value })}
                        className="h-8 w-14 cursor-pointer rounded border border-white/20 bg-transparent"
                      />
                    </div>

                    <div className="grid grid-cols-5 gap-1.5">
                      {LANTERN_GLOW_PRESETS.map((preset) => {
                        const active =
                          lanternCfg.glowColor.toLowerCase() === preset.color.toLowerCase()
                        return (
                          <button
                            key={preset.name}
                            onClick={() => updateLantern({ glowColor: preset.color })}
                            className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-[10px] transition ${
                              active
                                ? 'border-[#f5b95b] bg-[#f5b95b]/18 text-white'
                                : 'border-[#ffe0c0]/12 bg-black/25 text-[#e0cbb2]/75 hover:bg-white/10'
                            }`}
                            title={preset.desc ?? preset.name}
                          >
                            <span
                              className="h-4 w-4 rounded-full border border-white/35"
                              style={{ backgroundColor: preset.color }}
                            />
                            <span className="truncate">{preset.name}</span>
                          </button>
                        )
                      })}
                    </div>

                    <RangeControl
                      label="内部发光亮度"
                      value={lanternCfg.glowIntensity}
                      min={0.2}
                      max={2.0}
                      step={0.05}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateLantern({ glowIntensity: v })}
                    />
                  </section>

                  {/* 木质灯架配色 */}
                  <section className="space-y-2 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">灯笼木框材质</span>
                      <span className="text-[10.5px] text-[#e0cbb2]/55">中式回纹镂空框</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['walnut', 'obsidian', 'ivory'] as LampFrameColor[]).map((c) => {
                        const finish = FRAME_FINISH_PALETTE[c]
                        const active = draft.frameColor === c
                        return (
                          <button
                            key={c}
                            onClick={() => setDraft((prev) => ({ ...prev, frameColor: c }))}
                            className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
                              active
                                ? 'border-[#f5b95b] bg-[#f5b95b]/15 text-white'
                                : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/80 hover:bg-white/10'
                            }`}
                          >
                            <span
                              className="h-4 w-4 shrink-0 rounded-full border border-white/30 shadow-inner"
                              style={{ backgroundColor: finish.baseHex }}
                            />
                            <span className="text-xs">{finish.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                </>
              )}

              {!isLantern && tab === 'layers' && (
                <>
                  {/* 1. 导入图片 */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">第一步 · 选取剪纸或从 0 开始</span>
                      <span className="text-[10.5px] text-[#e0cbb2]/55">工作台 / 本地 / 空白</span>
                    </div>

                    <WorkbenchPicker
                      variant="standard"
                      disabled={splitting}
                      title="工作台处理中的剪纸（点击直接载入）"
                      onPick={(proj, layer) => void handleImportWorkbenchLayer(proj, layer)}
                      onCreateFromScratch={() =>
                        jumpToCreateFromScratch({
                          kind: 'lamp',
                          lampKind: 'shadowbox',
                          editingLampId,
                          label: '相框纸雕灯',
                        })
                      }
                      scratchLabel="去工作台从 0 剪一张新纸稿"
                    />

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#df3f38]/90 text-xs text-white hover:bg-[#e84b44]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        上传剪纸
                      </button>
                      <button
                        onClick={() => setBinaryDialogOpen((v) => !v)}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#ffe0c0]/18 bg-white/8 text-[#f6e8d6] hover:bg-white/15"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        01 编码
                      </button>
                      <button
                        onClick={handleStartBlankShadowbox}
                        title="清空示范图层，从空白灯箱开始搭建"
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#f5b95b]/30 bg-[#f5b95b]/10 text-[#ffe1a6] hover:bg-[#f5b95b]/20"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        空白从 0 起步
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {(['image', 'paired'] as const).map(kind => {
                        const disabled = splitting || (kind === 'paired' && (!sourcePattern || sourcePattern.inputType === 'image'))
                        return (
                          <label key={kind} className={`rounded-lg border border-white/15 p-2 text-center text-xs ${disabled ? 'opacity-40' : 'cursor-pointer hover:bg-white/10'}`}>
                            {kind === 'image' ? '上传风景原图' : sourcePattern?.referenceUrl ? '更换配对原图' : '为剪纸配原图'}
                            <input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled}
                              onChange={e => { void handleUploadFile(e.target.files?.[0], kind); e.target.value = '' }} />
                          </label>
                        )
                      })}
                    </div>
                    <p className="text-[11px] text-[#e0cbb2]/70">
                      {splitting ? '正在分析画面与生成纸层…' : sourcePattern?.referenceUrl ? '已配对 · 选择智能或深度分层后使用原图引导' : '可先上传剪纸，再为它配原图。单独上传风景原图会启用多层分解（Beta 实验版）。'}
                    </p>
                    {binaryDialogOpen && (
                      <div className="space-y-2 rounded-lg border border-[#ffe0c0]/15 bg-black/30 p-2.5">
                        <textarea
                          rows={4}
                          value={binaryInputText}
                          onChange={(e) => setBinaryInputText(e.target.value)}
                          placeholder="粘贴 0/1 二值矩阵（如 JSON 二维数组或逐行 010110 文本）…"
                          className="w-full rounded-md border border-white/10 bg-black/40 p-2 font-mono text-[11px] text-[#f5e7d5] outline-none focus:border-[#df3f38]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setBinaryDialogOpen(false)}
                            className="rounded px-2.5 py-1 text-[11px] text-[#d6c2ac] hover:bg-white/10"
                          >
                            取消
                          </button>
                          <button
                            onClick={() => void handleImportBinaryText()}
                            className="rounded bg-[#df3f38] px-3 py-1 text-[11px] text-white"
                          >
                            解析生成
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 中式非遗范例速选 */}
                    <div className="pt-1">
                      <div className="mb-1.5 text-[11px] text-[#e0cbb2]/65">或选用内置中式多层范例：</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {LAMP_PRESETS.map((p) => (
                          <button
                            key={p.key}
                            onClick={() => handleLoadPreset(p.key)}
                            className="rounded-lg border border-[#ffe0c0]/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-[#f5b95b]/45 hover:bg-white/10"
                          >
                            <div className="font-medium text-[#fff1df]">{p.title}</div>
                            <div className="text-[10px] text-[#e0cbb2]/55">{p.subtitle}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>

                  {/* 2. 选择分层模式 */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <span className="block font-medium text-[#ffebd0]">第二步 · 选择纸雕分层模式</span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {(
                        [
                          {
                            id: 'single',
                            title: '保留完整剪纸',
                            desc: '适合单主体或细密纹样，可在光影面板添加独立衬景',
                          },
                          {
                            id: 'auto',
                            title: '智能自动分层',
                            desc: '根据原图、插画色块或剪纸结构选择算法',
                          },
                          {
                            id: 'depth',
                            title: '根据深度图生成多层纸雕灯',
                            desc: '从原图估计景深，或上传自定义灰度深度图',
                          },
                          {
                            id: 'adaptive',
                            title: '自适应图片分层',
                            desc: '默认 3 层，按画面明暗结构自动拆分远、中、近三层',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => void handleLayerModeChange(opt.id)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            draft.layerMode === opt.id
                              ? 'border-[#e85a52]/75 bg-[#d43831]/22 text-white'
                              : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e8d6c0]/80 hover:bg-white/8'
                          }`}
                        >
                          <div className="flex items-center gap-2 font-medium">
                            {opt.title}
                            {opt.id !== 'single' && (
                              <span className="rounded border border-amber-300/25 bg-amber-300/10 px-1.5 py-0.5 text-[10px] text-amber-200">Beta 实验版</span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[10.5px] opacity-70">{opt.desc}</div>
                        </button>
                      ))}
                    </div>

                    {draft.layerMode === 'adaptive' && sourcePattern?.inputType && sourcePattern.inputType !== 'papercut' && (
                      <div className="flex gap-2">
                        {(['balanced', 'silhouette', 'composition'] as const).map((key, i) => (
                          <button key={key} onClick={() => void runSplitForPattern(sourcePattern, 'adaptive', targetLayerCount, depthMapDataUrl, key)}
                            className={`rounded-md px-2 py-1 text-xs ${(draft.splitPreset ?? 'balanced') === key ? 'bg-[#d43831]/70' : 'bg-white/10'}`}>
                            {['均衡', '明暗剪影', '构图景深'][i]}
                          </button>
                        ))}
                      </div>
                    )}
                    {draft.layerMode !== 'single' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[#e0cbb2]/80">拆分纸层数（默认 3 层）</span>
                          <div className="flex items-center gap-1">
                            {[2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                onClick={async () => {
                                  if (!sourcePattern && !draft.sourceDataUrl) {
                                    setTargetLayerCount(n)
                                    return
                                  }
                                  const pat =
                                    sourcePattern ??
                                    (await patternInputAdapter.normalize({
                                      kind: 'data-url',
                                      name: draft.name,
                                      dataUrl: draft.sourceDataUrl,
                                    }))
                                  await runSplitForPattern(pat, draft.layerMode, n, depthMapDataUrl)
                                }}
                                className={`h-6 w-7 rounded-md text-[11px] ${
                                  targetLayerCount === n
                                    ? 'bg-[#df3f38] text-white'
                                    : 'bg-white/10 text-[#e0cbb2]/75 hover:bg-white/20'
                                }`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        </div>

                        {draft.layerMode === 'depth' && depthMapDataUrl && sourcePattern && (
                          <button className="text-xs text-orange-200" onClick={() => void runSplitForPattern(sourcePattern, 'depth', targetLayerCount)}>
                            移除自定义深度图
                          </button>
                        )}
                        {draft.layerMode === 'depth' && (
                          <button
                            onClick={() => depthInputRef.current?.click()}
                            className="w-full rounded-lg border border-dashed border-[#f5b95b]/35 bg-[#f5b95b]/10 py-1.5 text-[11px] text-[#ffe1a6] hover:bg-[#f5b95b]/18"
                          >
                            {depthMapDataUrl ? '已加载自定义深度图 · 点击更换' : '可选：上传灰度深度图（亮近暗远）'}
                          </button>
                        )}
                      </div>
                    )}

                    {draft.splitNote && (
                      <div className="rounded-lg bg-black/25 px-2.5 py-1.5 text-[10.5px] text-[#e8cfa8]/80">
                        {draft.splitNote}
                      </div>
                    )}
                  </section>

                  {/* 3. 分层清单、SVG 矢量平滑与单层开关 */}
                  <section className="space-y-2 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#ffebd0]">剪纸图层栈（远 → 近）</span>
                      <button
                        disabled={splitting || draft.layers.length === 0}
                        onClick={() => void handleVectorizeAllLayers()}
                        className="rounded-md border border-[#f5b95b]/35 bg-[#f5b95b]/12 px-2 py-0.5 text-[10.5px] text-[#ffe1a6] transition hover:bg-[#f5b95b]/22 disabled:opacity-40"
                        title="将所有像素掩码转换为平滑贝塞尔 SVG 轮廓以消除锯齿"
                      >
                        ✦ SVG 矢量抗锯齿
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {draft.layers.length === 0 && (
                        <div className="rounded-lg border border-dashed border-[#ffe0c0]/15 bg-black/20 px-3 py-4 text-center text-[11px] text-[#d6c2ac]/65">
                          当前为空白灯箱，请在上方选取工作台剪纸、上传本地图片或选用范例
                        </div>
                      )}
                      {draft.layers.map((layer, idx) => (
                        <div
                          key={layer.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#ffe0c0]/10 bg-black/25 px-2.5 py-1.5"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/10 text-[10px] font-semibold text-[#ffd79e]">
                              L{idx + 1}
                            </span>
                            <img className="h-8 w-10 rounded bg-black/40 object-contain" src={layer.maskDataUrl} alt={layer.name + '掩码'} />
                            <span className="truncate text-[11.5px] text-[#f5e7d5]">{layer.name}</span>
                            {layer.svgDataUrl && (
                              <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] text-emerald-300">
                                SVG
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              onClick={() => void handleDownloadLayerSvg(idx)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-[#e0cbb2]/75 hover:bg-white/10 hover:text-white"
                              title="导出该层平滑矢量 SVG"
                            >
                              SVG
                            </button>
                            <button
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  layers: prev.layers.map((l) =>
                                    l.id === layer.id ? { ...l, visible: !l.visible } : l,
                                  ),
                                }))
                              }
                              className="rounded p-1 text-[#e0cbb2]/75 hover:bg-white/10 hover:text-white"
                              title={layer.visible ? '隐藏此层' : '显示此层'}
                            >
                              {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-45" />}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {!isLantern && tab === 'lighting' && (
                <>
                  {/* 相框材质（黑/棕/白高级感） */}
                  <section className="space-y-2 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">相框材质（自适应长宽比）</span>
                      <span className="text-[10.5px] text-[#e0cbb2]/55">{draft.width}×{draft.height}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['obsidian', 'walnut', 'ivory'] as LampFrameColor[]).map((c) => {
                        const finish = FRAME_FINISH_PALETTE[c]
                        const active = draft.frameColor === c
                        return (
                          <button
                            key={c}
                            onClick={() => setDraft((prev) => ({ ...prev, frameColor: c }))}
                            className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
                              active
                                ? 'border-[#f5b95b] bg-[#f5b95b]/15 text-white'
                                : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/80 hover:bg-white/10'
                            }`}
                          >
                            <span
                              className="h-4 w-4 shrink-0 rounded-full border border-white/30 shadow-inner"
                              style={{ backgroundColor: finish.baseHex }}
                            />
                            <span className="text-xs">{finish.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  {/* 光源布置模式：背板主光 vs 单层夹层发光 */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <span className="block font-medium text-[#ffebd0]">光源布置模式</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => updateLighting({ mode: 'backplate' })}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          draft.lighting.mode === 'backplate'
                            ? 'border-[#e85a52]/80 bg-[#d43831]/22 text-white'
                            : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/75'
                        }`}
                      >
                        <div className="font-medium">背板主光模式</div>
                        <div className="mt-0.5 text-[10px] opacity-70">整体后置透光 · 前深后浅</div>
                      </button>
                      <button
                        onClick={() => updateLighting({ mode: 'interlayer' })}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          draft.lighting.mode === 'interlayer'
                            ? 'border-[#f5b95b]/80 bg-[#f5b95b]/20 text-[#fff4dd]'
                            : 'border-[#ffe0c0]/12 bg-white/[0.03] text-[#e0cbb2]/75'
                        }`}
                      >
                        <div className="font-medium">单层夹层发光</div>
                        <div className="mt-0.5 text-[10px] opacity-70">指定纸层下方发光并向邻层散射</div>
                      </button>
                    </div>

                    {/* 夹层发光：可视化 Z 轴层位切换轨道 */}
                    {draft.lighting.mode === 'interlayer' && (
                      <div className="space-y-1.5 rounded-xl border border-[#f5b95b]/25 bg-[#f5b95b]/[0.07] p-2.5">
                        <div className="flex items-center justify-between text-[11px] text-[#ffe1a6]">
                          <span>点击选择发光片所在剪纸层（建议配合「展开层叠」观察）</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          {draft.layers.map((layer, idx) => {
                            const selected = draft.lighting.activeInterLayerIndex === idx
                            return (
                              <button
                                key={layer.id}
                                onClick={() => updateLighting({ activeInterLayerIndex: idx })}
                                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                                  selected
                                    ? 'bg-gradient-to-r from-[#f5b95b]/35 to-[#df6838]/30 font-medium text-[#fff6e0] ring-1 ring-[#f5b95b]/70'
                                    : 'bg-black/25 text-[#e0cbb2]/75 hover:bg-white/10'
                                }`}
                              >
                                <span>
                                  L{idx + 1} · {layer.name}
                                </span>
                                <span className="text-[10px]">
                                  {selected ? '✦ 光源置于此层下方' : '点击切换'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </section>

                  {/* 面光源配置（纯色 / 渐变 / 颜色分层） */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">面光源（氛围背光）</span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#e0cbb2]">
                        <input
                          type="checkbox"
                          checked={draft.lighting.areaEnabled}
                          onChange={(e) => updateLighting({ areaEnabled: e.target.checked })}
                          className="accent-[#df3f38]"
                        />
                        启用
                      </label>
                    </div>

                    {/* 快捷色温氛围方案 */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {LIGHT_MOOD_PRESETS.map((m) => (
                        <button
                          key={m.name}
                          onClick={() =>
                            updateLighting({
                              areaEnabled: true,
                              areaStyle: m.style,
                              areaColor: m.color,
                              areaGradientTop: m.top,
                              areaGradientBottom: m.bottom,
                              areaBandColors: m.bands,
                              pointKind: m.pointKind,
                              pointColor: m.pointColor,
                            })
                          }
                          className="rounded-lg border border-[#ffe0c0]/15 px-1.5 py-1.5 text-[11px] text-[#fff2e0] transition hover:border-[#f5b95b]/60"
                          style={{
                            background: `linear-gradient(180deg, ${m.top}, ${m.bottom})`,
                          }}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'solid', label: '纯色面光' },
                          { id: 'gradient', label: '冷暖渐变' },
                          { id: 'bands', label: '颜色分层' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          onClick={() => updateLighting({ areaStyle: st.id })}
                          className={`rounded-lg py-1.5 text-[11px] transition ${
                            draft.lighting.areaStyle === st.id
                              ? 'bg-[#df3f38] text-white'
                              : 'bg-white/8 text-[#e0cbb2]/75 hover:bg-white/15'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    {draft.lighting.areaStyle === 'solid' && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#e0cbb2]/80">面光源颜色</span>
                        <input
                          type="color"
                          value={draft.lighting.areaColor}
                          onChange={(e) => updateLighting({ areaColor: e.target.value })}
                          className="h-7 w-14 cursor-pointer rounded border border-white/20 bg-transparent"
                        />
                      </div>
                    )}

                    {draft.lighting.areaStyle === 'gradient' && (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-between rounded-lg bg-black/25 px-2.5 py-1.5">
                          <span className="text-[#e0cbb2]/80">顶部冷/暗色</span>
                          <input
                            type="color"
                            value={draft.lighting.areaGradientTop}
                            onChange={(e) => updateLighting({ areaGradientTop: e.target.value })}
                            className="h-6 w-10 cursor-pointer bg-transparent"
                          />
                        </label>
                        <label className="flex items-center justify-between rounded-lg bg-black/25 px-2.5 py-1.5">
                          <span className="text-[#e0cbb2]/80">底部暖/亮色</span>
                          <input
                            type="color"
                            value={draft.lighting.areaGradientBottom}
                            onChange={(e) => updateLighting({ areaGradientBottom: e.target.value })}
                            className="h-6 w-10 cursor-pointer bg-transparent"
                          />
                        </label>
                      </div>
                    )}

                    {draft.lighting.areaStyle === 'bands' && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['上层色带', '中层色带', '下层色带'] as const).map((lbl, idx) => (
                          <label
                            key={lbl}
                            className="flex flex-col items-center gap-1 rounded-lg bg-black/25 p-1.5 text-[10.5px] text-[#e0cbb2]/80"
                          >
                            <span>{lbl}</span>
                            <input
                              type="color"
                              value={draft.lighting.areaBandColors[idx]}
                              onChange={(e) => {
                                const next: [string, string, string] = [...draft.lighting.areaBandColors]
                                next[idx] = e.target.value
                                updateLighting({ areaBandColors: next })
                              }}
                              className="h-6 w-full cursor-pointer bg-transparent"
                            />
                          </label>
                        ))}
                      </div>
                    )}

                    <RangeControl
                      label="面光源亮度"
                      value={draft.lighting.areaIntensity}
                      min={0.2}
                      max={1.8}
                      step={0.05}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateLighting({ areaIntensity: v })}
                    />
                  </section>

                  {/* 点光源（太阳 / 月亮，可与面光源共存，支持自由拖拽位置） */}
                  <section className="space-y-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#ffebd0]">点光源（可与面光源共存）</span>
                      <div className="flex gap-1">
                        {(
                          [
                            { id: 'none', label: '关闭', icon: null },
                            { id: 'sun', label: '太阳', icon: Sun },
                            { id: 'moon', label: '月亮', icon: Moon },
                          ] as const
                        ).map(({ id, label, icon: Icon }) => (
                          <button
                            key={id}
                            onClick={() =>
                              updateLighting({
                                pointKind: id,
                                pointColor: id === 'moon' ? '#e8f3ff' : '#fff1bc',
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition ${
                              draft.lighting.pointKind === id
                                ? 'bg-[#f5b95b] font-medium text-[#1c120b]'
                                : 'bg-white/8 text-[#e0cbb2]/75 hover:bg-white/15'
                            }`}
                          >
                            {Icon && <Icon className="h-3 w-3" />}
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {draft.lighting.pointKind !== 'none' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-[#e0cbb2]/70">
                          <span>在下方画框中点击或拖拽确定{draft.lighting.pointKind === 'sun' ? '太阳' : '月亮'}位置</span>
                          <span className="tabular-nums">
                            ({Math.round(draft.lighting.pointX * 100)}%, {Math.round(draft.lighting.pointY * 100)}%)
                          </span>
                        </div>
                        <div
                          onPointerDown={handlePointPadPointer}
                          onPointerMove={handlePointPadPointer}
                          style={{
                            aspectRatio: `${Math.max(0.7, Math.min(1.8, draft.aspectRatio))}`,
                            background: `linear-gradient(180deg, ${draft.lighting.areaGradientTop}, ${draft.lighting.areaGradientBottom})`,
                          }}
                          className="relative mx-auto max-h-28 w-full cursor-crosshair overflow-hidden rounded-lg border border-[#ffe0c0]/25"
                        >
                          <div
                            style={{
                              left: `${draft.lighting.pointX * 100}%`,
                              top: `${draft.lighting.pointY * 100}%`,
                            }}
                            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                          >
                            <div
                              className={`h-6 w-6 rounded-full border-2 border-white ${
                                draft.lighting.pointKind === 'moon'
                                  ? 'bg-[#e6f3ff] shadow-[0_0_18px_#b7d8ff]'
                                  : 'bg-[#fff3b8] shadow-[0_0_20px_#ffad33]'
                              }`}
                            />
                          </div>
                        </div>

                        <RangeControl
                          label="发光核心大小"
                          value={draft.lighting.pointRadius}
                          min={0.08}
                          max={0.34}
                          step={0.01}
                          format={(v) => `${Math.round(v * 100)}%`}
                          onChange={(v) => updateLighting({ pointRadius: v })}
                        />
                        <RangeControl
                          label="点光源强度"
                          value={draft.lighting.pointIntensity}
                          min={0.3}
                          max={1.7}
                          step={0.05}
                          format={(v) => `${Math.round(v * 100)}%`}
                          onChange={(v) => updateLighting({ pointIntensity: v })}
                        />
                      </div>
                    )}
                  </section>

                  {/* 背景层 & 前景帧景装饰 */}
                  <section className="space-y-3 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-3.5">
                    <div>
                      <span className="mb-1.5 block font-medium text-[#ffebd0]">纸雕衬景 · 搭配灯光</span>
                      <div className="grid grid-cols-2 gap-2">
                        {(['moonLake', 'oldTown'] as const).map(scene => (
                          <button key={scene} className="rounded-lg border border-white/15 bg-white/5 py-2 text-xs hover:bg-white/10"
                            onClick={() => setDraft(prev => ({
                              ...prev, ...sceneSettings(scene),
                              subjectScale: .38, subjectOffset: .01,
                              lighting: { ...prev.lighting, ...sceneSettings(scene).lighting },
                              layers: !prev.splitSource && !editingLampId
                                ? prev.layers.map(layer => ({ ...layer, visible: false })) : prev.layers,
                            }))}>
                            {scene === 'moonLake' ? '月下同行' : '金陵灯火'}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[10.5px] text-[#e0cbb2]/70">套用时同步调整灯光和主体大小。未导入作品时隐藏示范图层，可在图层栈恢复。</p>
                    </div>
                    <button className="text-[11px] text-amber-200 hover:underline"
                      onClick={() => setDraft(prev => ({ ...prev, subjectScale: 1, subjectOffset: 0 }))}>
                      恢复主体原始大小与位置
                    </button>
                    <RangeControl label="主体大小" min={.2} max={1} step={.02}
                      value={draft.subjectScale ?? 1} format={v => Math.round(v*100)+'%'}
                      onChange={v => setDraft(prev => ({ ...prev, subjectScale: v }))} />
                    <RangeControl label="主体上下位置" min={-.35} max={.35} step={.01}
                      value={draft.subjectOffset ?? 0} format={v => Math.round(v*100)+'%'}
                      onChange={v => setDraft(prev => ({ ...prev, subjectOffset: v }))} />
                    <div>
                      <span className="mb-1.5 block font-medium text-[#ffebd0]">背景装饰层（可选）</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'none', label: '无装饰' },
                            { id: 'stars', label: '细碎星空' },
                            { id: 'fireworks', label: '精致微烟花' },
                            { id: 'peaks', label: '层峦古亭' },
                            { id: 'river', label: '江上归帆' },
                            { id: 'oldTown', label: '古城拱桥' },
                            { id: 'moonLake', label: '星河远山' },
                          ] as Array<{ id: LampBackgroundEffect; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => setDraft((prev) => ({ ...prev, background: opt.id }))}
                            className={`rounded-lg py-1.5 text-[11px] transition ${
                              draft.background === opt.id
                                ? 'bg-[#df3f38] text-white'
                                : 'bg-white/8 text-[#e0cbb2]/75 hover:bg-white/15'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1.5 block font-medium text-[#ffebd0]">
                        前景剪影（可选）
                      </span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: 'none', label: '无前景' },
                            { id: 'pine', label: '松枝' },
                            { id: 'bamboo', label: '竹叶' },
                            { id: 'canopy', label: '繁枝拱门' },
                            { id: 'walkers', label: '携手人影' },
                            { id: 'forest', label: '古木花径' },
                            { id: 'willows', label: '柳岸垂丝' },
                            { id: 'grove', label: '林间双人' },
                          ] as Array<{ id: LampForegroundEffect; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => setDraft((prev) => ({ ...prev, foreground: opt.id }))}
                            className={`rounded-lg py-1.5 text-[11px] transition ${
                              draft.foreground === opt.id
                                ? 'bg-[#df3f38] text-white'
                                : 'bg-white/8 text-[#e0cbb2]/75 hover:bg-white/15'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                </>
              )}

              {!isLantern && tab === 'craft' && (
                <section className="space-y-3.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.03] p-4">
                  <span className="block font-medium text-[#ffebd0]">物理光影与宣纸质感微调</span>

                  <RangeControl
                    label="特种纸纤维肌理（消除塑料感）"
                    value={draft.lighting.paperFiberStrength}
                    min={0}
                    max={1}
                    step={0.04}
                    format={(v) => `${Math.round(v * 100)}%`}
                    onChange={(v) => updateLighting({ paperFiberStrength: v })}
                  />
                  <RangeControl
                    label="层间投影深度（物理厚度感）"
                    value={draft.lighting.shadowDepth}
                    min={0}
                    max={1.5}
                    step={0.05}
                    format={(v) => `${Math.round(v * 100)}%`}
                    onChange={(v) => updateLighting({ shadowDepth: v })}
                  />
                  <RangeControl
                    label="激光切面边缘溢光（Rim Light）"
                    value={draft.lighting.rimLightIntensity}
                    min={0}
                    max={1.5}
                    step={0.05}
                    format={(v) => `${Math.round(v * 100)}%`}
                    onChange={(v) => updateLighting({ rimLightIntensity: v })}
                  />
                  <RangeControl
                    label="灯光漫反射与向邻层散射"
                    value={draft.lighting.scatterStrength}
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    format={(v) => `${Math.round(v * 100)}%`}
                    onChange={(v) => updateLighting({ scatterStrength: v })}
                  />
                  <RangeControl
                    label="前深后浅透光衰减曲率"
                    value={draft.lighting.translucencyCurve}
                    min={0.5}
                    max={1.6}
                    step={0.05}
                    format={(v) => v.toFixed(2)}
                    onChange={(v) => updateLighting({ translucencyCurve: v })}
                  />
                  <RangeControl
                    label="纸层 Z 轴间距"
                    value={draft.lighting.layerSpacing}
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    format={(v) => `${v.toFixed(2)}×`}
                    onChange={(v) => updateLighting({ layerSpacing: v })}
                  />

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[#e0cbb2]/85">纸张底色暖度</span>
                    <div className="flex items-center gap-2">
                      {['#f4e6d0', '#ffe3be', '#e8dfd5', '#d9e3ee'].map((tint) => (
                        <button
                          key={tint}
                          onClick={() => updateLighting({ paperTint: tint })}
                          style={{ backgroundColor: tint }}
                          className={`h-5 w-5 rounded-full border ${
                            draft.lighting.paperTint === tint ? 'scale-110 border-[#f5b95b] ring-2 ring-[#f5b95b]/50' : 'border-white/30'
                          }`}
                          title={tint}
                        />
                      ))}
                      <input
                        type="color"
                        value={draft.lighting.paperTint}
                        onChange={(e) => updateLighting({ paperTint: e.target.value })}
                        className="h-6 w-8 cursor-pointer bg-transparent"
                      />
                    </div>
                  </div>
                </section>
              )}
            </div>

            {/* 底部命名与保存栏 */}
            <footer className="flex flex-wrap items-center gap-2 border-t border-[#ffe0c0]/12 bg-[#1c1511] px-4 py-3">
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="给这盏纸雕灯起个雅致的名称…"
                className="min-w-0 flex-1 rounded-lg border border-[#ffe0c0]/15 bg-black/30 px-3 py-2 text-xs text-[#fff4e6] outline-none focus:border-[#df3f38]"
              />
              {existingLamp && (
                <button
                  onClick={() => handleSave(true)}
                  className="rounded-lg border border-[#ffe0c0]/20 bg-white/8 px-3 py-2 text-xs text-[#f6e8d6] hover:bg-white/15"
                >
                  另存新灯
                </button>
              )}
              <button
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#df3f38] to-[#c42d27] px-4 py-2 text-xs font-medium text-white shadow-lg shadow-[#c42d27]/35 hover:brightness-110"
              >
                <Save className="h-3.5 w-3.5" />
                保存并摆上工作台
              </button>
            </footer>
          </div>
        </div>
      </div>
    </div>
  )
}

function LanternPanelThumb({
  maskSource,
  glowColor,
  glowIntensity,
  paperFiberStrength,
}: {
  maskSource: string
  glowColor: string
  glowIntensity: number
  paperFiberStrength: number
}) {
  const [thumbUrl, setThumbUrl] = useState<string>('')

  useEffect(() => {
    let cancelled = false
    void renderLanternPanelCanvas(
      maskSource,
      {
        glowColor,
        glowIntensity,
        paperRedHex: LANTERN_PAPER_RED_HEX,
        paperFiberStrength,
      },
      96,
      144,
      1.0,
    ).then((c) => {
      if (!cancelled) setThumbUrl(c.toDataURL('image/png'))
    })
    return () => {
      cancelled = true
    }
  }, [maskSource, glowColor, glowIntensity, paperFiberStrength])

  if (!thumbUrl) return null
  return <img src={thumbUrl} alt="" className="h-full w-full object-cover" />
}

function RangeControl({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#e0cbb2]/85">{label}</span>
        <span className="tabular-nums text-[#ffe3b8]">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/12 accent-[#df3f38]"
      />
    </label>
  )
}

import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePlus2,
  Maximize2,
  Pencil,
  Plus,
  Redo2,
  Scissors,
  Undo2,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { MaskCanvas, type MaskCanvasHandle } from '../canvas/MaskCanvas'
import { foldActiveAnchor, type StampPattern } from '../canvas/maskOps'
import {
  createPaperShapeMask,
  getPaperShape,
  PAPER_SHAPES,
  type PaperShapeId,
} from '../canvas/paperShapes'
import {
  TOOL_GROUPS,
  TOOLS,
  defaultParamsOf,
  getTool,
  resetLineFoldDraft,
  type StampDraft,
  type ToolParam,
} from '../canvas/tools'
import { MotifEditor } from '../components/MotifEditor'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { StubBadge } from '../components/StubBadge'
import { TranslateJoystick } from '../components/TranslateJoystick'
import { WorkbenchThumb } from '../components/WorkbenchThumb'
import { downloadDataUrl } from '../lib/image'
import { maskFromDataUrl, maskToDataUrl, maskToImageData } from '../lib/mask'
import { getPrimaryLayer, useProject } from '../store/useProject'
import { CANVAS_SIZE, DEFAULT_PAPER_COLOR, defaultFoldState } from '../types/project'

function ParamField({
  param,
  value,
  onChange,
}: {
  param: ToolParam
  value: unknown
  onChange: (v: number | string) => void
}) {
  if (param.type === 'select') {
    return (
      <label className="block text-xs text-[#a3968a]">
        {param.label}
        <select
          value={String(value ?? param.defaultValue)}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
        >
          {param.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <Slider
      label={param.label}
      value={Number(value ?? param.defaultValue)}
      min={param.min ?? 0}
      max={param.max ?? 100}
      step={param.step ?? 1}
      onChange={onChange}
    />
  )
}

export function WorkbenchStage({
  onExit,
  surfaceRect = null,
  onSurfacePan,
  onSurfaceZoom,
  onSurfaceReset,
}: {
  onExit?: () => void
  /** 展示页 3D 切割垫投影到画布容器中的屏幕矩形 */
  surfaceRect?: { x: number; y: number; width: number; height: number } | null
  onSurfacePan?: (
    dx: number,
    dy: number,
  ) => { x: number; y: number; width: number; height: number } | null
  onSurfaceZoom?: (
    factor: number,
    cx: number,
    cy: number,
  ) => { x: number; y: number; width: number; height: number } | null
  onSurfaceReset?: () => { x: number; y: number; width: number; height: number } | null
} = {}) {
  const {
    projects,
    activeProjectId,
    project,
    past,
    future,
    busy,
    update,
    commit,
    undo,
    redo,
    pushOp,
    selectProject,
    renameProject,
    duplicateProject,
    removeProject,
    addWork,
    startNewWork,
    setBusy,
    setError,
  } = useProject()
  const canUndo = past.length > 0
  const canRedo = future.length > 0
  const canvasRef = useRef<MaskCanvasHandle>(null)

  const [toolId, setToolId] = useState<string>('view.pan')
  const [paramsByTool, setParamsByTool] = useState<Record<string, Record<string, unknown>>>({})
  const [stampDraft, setStampDraft] = useState<StampDraft | null>(null)
  const [editing, edit] = useState(false)
  const [minWidth, setMinWidth] = useState(6)
  const [dockExpanded, setDockExpanded] = useState(true)
  const [blankMenuOpen, setBlankMenuOpen] = useState(false)
  const [renamingActive, setRenamingActive] = useState(false)
  const [activeNameDraft, setActiveNameDraft] = useState('')
  const blankMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!blankMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (blankMenuRef.current && !blankMenuRef.current.contains(e.target as Node)) {
        setBlankMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBlankMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [blankMenuOpen])

  // 切换工作台作品时清理上一张作品的未提交草稿与编辑态
  useEffect(() => {
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    resetLineFoldDraft()
    edit(false)
    setRenamingActive(false)
  }, [activeProjectId])

  const quickAddBlankPaper = (shapeId: PaperShapeId = 'square') => {
    const shape = getPaperShape(shapeId)
    const buf = createPaperShapeMask(shapeId, CANVAS_SIZE, { scale: 0.84 })
    addWork({
      name: `${shape.label}纸稿`,
      source: { kind: 'scratch', value: shapeId },
      fold: defaultFoldState(),
      layers: [
        {
          layerId: 'layer_0',
          name: shape.label,
          zDepth: 0,
          paperColor: DEFAULT_PAPER_COLOR,
          lightIntensity: 1,
          maskDataUrl: maskToDataUrl(buf),
          visible: true,
        },
      ],
      op: {
        tool: 'input.scratch',
        label: `快捷新建空白${shape.label}纸`,
        params: { shape: shapeId },
        stubbed: false,
      },
    })
    setBlankMenuOpen(false)
  }

  const submitActiveRename = () => {
    if (activeProjectId && activeNameDraft.trim()) {
      renameProject(activeProjectId, activeNameDraft.trim())
    }
    setRenamingActive(false)
  }

  const tool = getTool(toolId)
  const toolParams = paramsByTool[toolId] ?? (tool ? defaultParamsOf(tool) : {})
  const fold = project.fold ?? defaultFoldState()
  const foldOps = fold.folds ?? []
  let lastLineFoldIndex = -1
  for (let i = 0; i < foldOps.length; i++) {
    if (foldOps[i].kind === 'line') lastLineFoldIndex = i
  }

  const handleUnfold = () => {
    if (!fold.enabled || foldOps.length === 0) return
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    resetLineFoldDraft()
    commit()
    const remaining = foldOps.slice(0, -1)
    if (remaining.length > 0) {
      update((p) => {
        p.fold = { enabled: true, folds: remaining }
      })
      pushOp({
        tool: 'fold.unfold',
        label: `展开上一折（剩余 ${remaining.length} 次折叠）`,
        params: { remainingFolds: remaining.length },
        stubbed: false,
      })
    } else {
      update((p) => {
        p.fold = defaultFoldState()
      })
      pushOp({
        tool: 'fold.unfold',
        label: '展开（退出折叠状态）',
        params: { remainingFolds: 0 },
        stubbed: false,
      })
      if (toolId === 'fold.unfold' || toolId === 'fold.line' || toolId === 'fold.fold') {
        setToolId('view.pan')
      }
    }
  }

  const handleUnfoldAll = () => {
    if (!fold.enabled || foldOps.length === 0) return
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    resetLineFoldDraft()
    commit()
    update((p) => {
      p.fold = defaultFoldState()
    })
    pushOp({
      tool: 'fold.unfoldAll',
      label: `全部展开（退出全部 ${foldOps.length} 次折叠）`,
      params: { foldCount: foldOps.length },
      stubbed: false,
    })
    if (toolId === 'fold.unfold' || toolId === 'fold.line' || toolId === 'fold.fold') {
      setToolId('view.pan')
    }
  }

  const flipLineFoldSide = () => {
    if (lastLineFoldIndex < 0) return
    const target = foldOps[lastLineFoldIndex]
    if (target.kind !== 'line') return
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    commit()
    const nextSide: 1 | -1 = target.side === 1 ? -1 : 1
    update((p) => {
      const current = p.fold ?? defaultFoldState()
      p.fold = {
        ...current,
        folds: current.folds.map((op, idx) =>
          idx === lastLineFoldIndex && op.kind === 'line' ? { ...op, side: nextSide } : op,
        ),
      }
      p.report = null
    })
    pushOp({
      tool: 'fold.flipSide',
      label: `第 ${lastLineFoldIndex + 1} 次直线折叠：切换可编辑侧到${nextSide === 1 ? '右侧' : '左侧'}`,
      params: { side: nextSide, foldIndex: lastLineFoldIndex + 1 },
      stubbed: false,
    })
  }

  const selectTool = (id: string) => {
    if (id !== 'fold.line') resetLineFoldDraft()
    if (id === 'fold.unfold') {
      handleUnfold()
      return
    }
    canvasRef.current?.cancelTranslate()
    if (id !== 'cut.stamp') setStampDraft(null)
    setToolId(id)
    const t = getTool(id)
    if (t && !paramsByTool[id]) {
      setParamsByTool((prev) => ({ ...prev, [id]: defaultParamsOf(t) }))
    }
  }

  const handleStampDraftChange = (next: StampDraft | null) => {
    setStampDraft(next)
    if (next) {
      setParamsByTool((prev) => ({
        ...prev,
        'cut.stamp': {
          ...(prev['cut.stamp'] ?? {}),
          pattern: next.pattern,
          size: next.size,
          angle: next.angle,
          density: next.density,
        },
      }))
    }
  }

  const placeDefaultStamp = () => {
    const buf = canvasRef.current?.getBuffer()
    if (!buf) return
    const cx = (buf.width - 1) / 2
    const cy = (buf.height - 1) / 2
    let x = Math.round(cx)
    let y = Math.round(cy)
    if (fold.enabled && foldOps.length > 0) {
      const anchor = foldActiveAnchor(buf.width, buf.height, fold)
      x = Math.round(anchor.x)
      y = Math.round(anchor.y)
    }
    const stampParams = paramsByTool['cut.stamp'] ?? (getTool('cut.stamp') ? defaultParamsOf(getTool('cut.stamp')!) : {})
    handleStampDraftChange({
      x,
      y,
      pattern: (typeof stampParams.pattern === 'string' ? stampParams.pattern : 'sawtooth') as StampPattern,
      size: Math.max(16, Math.min(260, Number(stampParams.size) || 84)),
      density: Math.max(1, Math.min(10, Math.round(Number(stampParams.density) || 3))),
      angle: Number(stampParams.angle) || 0,
    })
  }

  const confirmStamp = () => {
    if (!stampDraft) return
    canvasRef.current?.commitStamp(stampDraft)
    setStampDraft(null)
  }

  // 工作台全局快捷键：Ctrl/Cmd+Z 撤销，Ctrl/Cmd+Y 或 Ctrl/Cmd+Shift+Z 重做，0 复位视角
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches('input:not([type=range]),textarea,select')) {
        return
      }
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.altKey) {
        const key = e.key.toLowerCase()
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault()
          undo()
          return
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault()
          redo()
          return
        }
        if (key === '0') {
          e.preventDefault()
          canvasRef.current?.resetView()
          return
        }
      } else if (!e.altKey && !e.shiftKey && e.key === '0') {
        e.preventDefault()
        canvasRef.current?.resetView()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo])

  // 印章贴纸草稿状态下支持 Enter 确认盖章、Esc 取消
  useEffect(() => {
    if (toolId !== 'cut.stamp' || !stampDraft) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches('input:not([type=range]),textarea,select')) {
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        canvasRef.current?.commitStamp(stampDraft)
        setStampDraft(null)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        setStampDraft(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toolId, stampDraft])

  const applyCurrentTool = () => {
    if (!tool?.onApply) return
    canvasRef.current?.applyTool()
  }

  const setParam = (key: string, value: number | string) => {
    setParamsByTool((prev) => ({ ...prev, [toolId]: { ...toolParams, [key]: value } }))
    if (toolId === 'cut.stamp' && stampDraft) {
      setStampDraft((prev) => {
        if (!prev) return null
        if (key === 'pattern' && typeof value === 'string') {
          return { ...prev, pattern: value as StampPattern }
        }
        if (key === 'size') return { ...prev, size: Number(value) }
        if (key === 'angle') return { ...prev, angle: Number(value) }
        if (key === 'density') return { ...prev, density: Number(value) }
        return prev
      })
    }
  }

  const active =
    project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null

  const analyze = async () => {
    if (!active || busy) return
    setError(null)
    setBusy('正在做可制造性分析…')
    try {
      const res = await api.analyze(active.maskDataUrl, minWidth)
      update((p) => {
        p.report = res
      })
      pushOp({ tool: 'manufact.analyze', label: '可制造性分析', params: { minWidth }, stubbed: !!res.stubbed })
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  const bridge = async () => {
    if (!active || busy) return
    setError(null)
    setBusy('正在自动补桥…')
    try {
      const res = await api.bridge(active.maskDataUrl, minWidth)
      commit()
      update((p) => {
        const layer = p.layers.find((l) => l.layerId === active.layerId)
        if (layer) layer.maskDataUrl = res.maskDataUrl
        p.report = res.report
      })
      pushOp({
        tool: 'manufact.bridge',
        label: '自动补桥',
        params: { minWidth },
        stubbed: !!res.report.stubbed,
      })
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  const downloadCurrent = async () => {
    if (!active || busy) return
    setError(null)
    setBusy('正在准备当前图层 PNG…')
    try {
      const buffer = await maskFromDataUrl(active.maskDataUrl)
      const canvas = document.createElement('canvas')
      canvas.width = buffer.width
      canvas.height = buffer.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建图片画布')
      ctx.putImageData(maskToImageData(buffer, active.paperColor), 0, 0)
      const name = (active.name || active.layerId).replace(/[\\/:*?"<>|]/g, '_')
      downloadDataUrl(`剪纸初稿-${name}.png`, canvas.toDataURL('image/png'))
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  const selectLayer = (layerId: string) => {
    if (layerId === active?.layerId) return
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    update((p) => {
      p.activeLayerId = layerId
      p.report = null
    })
  }

  if (editing && active)
    return <MotifEditor key={`${project.meta.id}:${active.layerId}`} layer={active} close={() => edit(false)} />

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <div className="pointer-events-auto absolute left-3 top-3 z-30 flex max-w-[34vw] min-w-0 items-center gap-2 rounded-full border border-[#ffe0c0]/16 bg-[#18120f]/82 px-3 py-1.5 shadow-[0_8px_26px_rgba(0,0,0,0.36)] backdrop-blur-md">
        <Scissors className="h-4 w-4 shrink-0 text-[#f5b95b]" />
        <span className="font-serif-cn shrink-0 text-sm font-semibold tracking-wider text-[#ffebd0]">
          桌面剪纸
        </span>
        {activeProjectId && projects.length > 0 && (
          <>
            <span className="text-[#ffe0c0]/25">/</span>
            {renamingActive ? (
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  type="text"
                  maxLength={32}
                  value={activeNameDraft}
                  onChange={(e) => setActiveNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitActiveRename()
                    if (e.key === 'Escape') setRenamingActive(false)
                  }}
                  onBlur={submitActiveRename}
                  className="w-28 rounded border border-[#f5b95b]/60 bg-black/50 px-1.5 py-0.5 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={submitActiveRename}
                  className="rounded bg-[#c8102e] p-0.5 text-white"
                  title="确认命名"
                >
                  <Check className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveNameDraft(project.meta.name)
                  setRenamingActive(true)
                }}
                title="点击重命名当前剪纸作品"
                className="group inline-flex min-w-0 items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-[#ffebd0] transition hover:bg-white/[0.12]"
              >
                <span className="max-w-[140px] truncate">{project.meta.name}</span>
                <Pencil className="h-2.5 w-2.5 shrink-0 opacity-55 group-hover:opacity-100" />
              </button>
            )}
          </>
        )}
        {project.layers.length === 0 && (
          <div className="ml-1 flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => startNewWork({ returnTarget: null })}
              className="rounded-full bg-gradient-to-b from-[#df3f38] to-[#c22c26] px-2.5 py-1 text-[11px] font-medium text-white transition hover:brightness-110"
            >
              去 ① 输入生成纸稿
            </button>
            <button
              type="button"
              onClick={() => quickAddBlankPaper('square')}
              className="rounded-full border border-[#ffe0c0]/20 bg-white/10 px-2.5 py-1 text-[11px] text-[#ffebd0] transition hover:bg-white/16"
            >
              空白方纸
            </button>
            <button
              type="button"
              onClick={() => quickAddBlankPaper('circle')}
              className="rounded-full border border-[#ffe0c0]/20 bg-white/10 px-2.5 py-1 text-[11px] text-[#ffebd0] transition hover:bg-white/16"
            >
              空白圆纸
            </button>
          </div>
        )}
      </div>
      {onExit && (
        <button
          type="button"
          onClick={onExit}
          className="pointer-events-auto absolute right-3 top-3 z-30 inline-flex items-center gap-1 rounded-full border border-[#ffe0c0]/16 bg-[#18120f]/78 px-3 py-1.5 text-[11px] text-[#f2e9dc] shadow-[0_8px_26px_rgba(0,0,0,0.36)] backdrop-blur-md transition hover:bg-[#241a14]/90"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回全景
        </button>
      )}
      <div className="contents">
      {/* 工具栏 */}
      <div className="pointer-events-auto absolute bottom-3 left-3 top-16 z-20 flex w-[150px] min-h-0 min-w-0 flex-col gap-3 overflow-auto sm:w-[170px] lg:w-[190px]">
        <button className="rounded-lg border border-amber-200/30 bg-[#301d17] p-3 text-sm text-amber-100 disabled:opacity-50"
          disabled={!active || !!busy || fold.enabled} onClick={()=>{selectTool('view.pan');edit(true)}}>
          {fold.enabled?'展开后编辑素材':'素材编辑'}
        </button>
        {TOOL_GROUPS.map((group) => (
          <Panel key={group.id} title={group.label}>
            <div className="flex flex-col gap-1">
              {TOOLS.filter((t) => t.group === group.id).map((t) => {
                const disabled = t.id === 'fold.unfold' && !fold.enabled
                const title =
                  t.id === 'fold.unfold' && !fold.enabled
                    ? '请先使用「对称折叠」或「直线折叠」进入折叠状态'
                    : t.id === 'fold.unfold' && foldOps.length > 1
                      ? `逐层展开最近一次折叠（当前共 ${foldOps.length} 次折叠）`
                      : t.hint
                return (
                  <button
                    key={t.id}
                    disabled={disabled}
                    onClick={() => selectTool(t.id)}
                    title={title}
                    className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                      disabled
                        ? 'cursor-not-allowed text-[#6b6058] opacity-45'
                        : t.id === 'fold.unfold' && fold.enabled
                          ? 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                          : t.id === toolId
                            ? 'bg-[#c8102e]/25 text-[#ffd9d9]'
                            : 'text-[#a3968a] hover:bg-white/5'
                    }`}
                  >
                    <span>
                      {t.id === 'fold.unfold' && foldOps.length > 1
                        ? `展开上一折 (${foldOps.length})`
                        : t.label}
                    </span>
                    <StubBadge show={t.stubbed} label="待实现" />
                  </button>
                )
              })}
            </div>
          </Panel>
        ))}
      </div>

      {/* 画布 */}
      <div className="contents">
        <div className="pointer-events-auto absolute left-1/2 top-3 z-30 flex w-max max-w-[calc(100vw-360px)] -translate-x-1/2 flex-wrap items-center justify-between gap-1.5 rounded-full border border-[#ffe0c0]/16 bg-[#18120f]/78 px-3 py-1.5 text-xs text-[#d6c2ac] shadow-[0_8px_26px_rgba(0,0,0,0.36)] backdrop-blur-md">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-[#a3968a]">
            <span className="shrink-0">工具：{tool?.label ?? '无'}</span>
            {fold.enabled && foldOps.length > 0 && (
              <>
                <span
                  className="rounded bg-[#c8102e]/20 px-2 py-0.5 text-[11px] text-[#ffd9d9]"
                  title={foldOps
                    .map((op, idx) =>
                      op.kind === 'line'
                        ? `${idx + 1}. 直线折叠（可编辑${op.side === 1 ? '右' : '左'}侧）`
                        : `${idx + 1}. ${op.n} 折对称${op.angleDeg !== 0 ? ` ${op.angleDeg}°` : ''}`,
                    )
                    .join(' → ')}
                >
                  {foldOps.length === 1
                    ? (() => {
                        const op = foldOps[0]
                        return op.kind === 'line'
                          ? `已直线折叠 · 可编辑${op.side === 1 ? '右侧' : '左侧'}`
                          : `已折叠 · ${op.n} 折${op.angleDeg !== 0 ? ` · ${op.angleDeg}°` : ''}`
                      })()
                    : `已折叠 · ${foldOps.length} 次（可继续折叠）`}
                </span>
                {lastLineFoldIndex >= 0 && (
                  <button
                    onClick={flipLineFoldSide}
                    title={
                      foldOps.length === 1
                        ? '切换直线折叠的可编辑/保留侧'
                        : `切换第 ${lastLineFoldIndex + 1} 次直线折叠的可编辑/保留侧`
                    }
                    className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-[#f2e9dc] hover:bg-white/15"
                  >
                    切换编辑侧
                  </button>
                )}
                {foldOps.length > 1 && (
                  <button
                    onClick={handleUnfoldAll}
                    title={`一次退出全部 ${foldOps.length} 次折叠`}
                    className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/25"
                  >
                    全部展开
                  </button>
                )}
              </>
            )}
            <StubBadge show={!!tool?.stubbed} label="待实现" />
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={undo}
              disabled={!canUndo}
              className="rounded bg-white/10 p-1.5 text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
              title={canUndo ? '撤销 (Ctrl+Z)' : '已回到初始状态'}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={redo}
              disabled={!canRedo}
              className="rounded bg-white/10 p-1.5 text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
              title={canRedo ? '重做 (Ctrl+Y)' : '没有可重做的操作'}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.resetView()}
              className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[11px] text-[#f2e9dc] hover:bg-white/15"
              title="将切割垫一键居中并恢复默认缩放 (快捷键 0)"
            >
              <Maximize2 className="h-3 w-3" />
              <span className="hidden sm:inline">重置视角</span>
            </button>
          </div>
        </div>

        <div
          className={`absolute inset-0 z-0 overflow-hidden transition-opacity duration-200 ${
            surfaceRect ? 'pointer-events-auto' : 'pointer-events-none opacity-0'
          }`}
        >
          <MaskCanvas
            ref={canvasRef}
            glassBackground={false}
            surfaceRect={surfaceRect}
            onSurfacePan={onSurfacePan}
            onSurfaceZoom={onSurfaceZoom}
            onSurfaceReset={onSurfaceReset}
            layers={project.layers}
            activeLayerId={project.activeLayerId}
            tool={tool}
            toolParams={toolParams}
            fold={fold}
            onFoldChange={(next) =>
              update((p) => {
                p.fold = next
              })
            }
            stampDraft={toolId === 'cut.stamp' ? stampDraft : null}
            onStampDraftChange={handleStampDraftChange}
            onOffsetChange={(layerId, offsetX, offsetY) =>
              update((p) => {
                const layer = p.layers.find((l) => l.layerId === layerId)
                if (layer) {
                  layer.offsetX = offsetX
                  layer.offsetY = offsetY
                }
              })
            }
            onCommit={commit}
            onMaskChange={(layerId, maskDataUrl) =>
              update((p) => {
                const layer = p.layers.find((l) => l.layerId === layerId)
                if (layer) layer.maskDataUrl = maskDataUrl
                p.report = null
              })
            }
            onOp={(label, params) =>
              pushOp({ tool: toolId, label, params: params ?? {}, stubbed: tool?.stubbed ?? true })
            }
          />
        </div>

        {/* 底部中央：多张处理中剪纸托盘（可折叠，位于左右侧栏之间，不遮挡操作） */}
        <div className="pointer-events-none absolute bottom-2 left-[168px] right-[248px] z-20 flex flex-col items-center gap-1 sm:left-[188px] sm:right-[278px] lg:left-[208px] lg:right-[318px]">
          {dockExpanded ? (
            <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-1.5 rounded-2xl border border-[#ffe0c0]/18 bg-[#18120f]/86 px-3 py-2 shadow-[0_14px_34px_rgba(0,0,0,0.5)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#ffebd0]">
                    处理中的剪纸
                  </span>
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
                    {projects.length} 张
                  </span>
                  <span className="hidden text-[10.5px] text-[#a3968a] md:inline">
                    点击切换 · 各自保留独立撤销栈与折叠态
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => quickAddBlankPaper('square')}
                    title="直接在桌面新建一张空白正方形红纸"
                    className="inline-flex items-center gap-1 rounded-md border border-[#ffe0c0]/15 bg-white/8 px-2 py-0.5 text-[10.5px] text-[#f2e9dc] hover:bg-white/15"
                  >
                    <FilePlus2 className="h-3 w-3 text-[#f5b95b]" />
                    空白方纸
                  </button>
                  <div ref={blankMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setBlankMenuOpen((v) => !v)}
                      title="选择更多基础纸型（圆形、菱形斗方、折扇、梅花等）"
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] transition ${
                        blankMenuOpen
                          ? 'border-[#f5b95b]/60 bg-[#f5b95b]/16 text-[#ffe7b8]'
                          : 'border-[#ffe0c0]/15 bg-white/8 text-[#f2e9dc] hover:bg-white/15'
                      }`}
                    >
                      更多纸型
                      <ChevronUp className={`h-3 w-3 transition ${blankMenuOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {blankMenuOpen && (
                      <div className="absolute bottom-7 right-0 z-40 w-64 rounded-xl border border-[#ffe0c0]/20 bg-[#18120f]/96 p-2 shadow-[0_16px_42px_rgba(0,0,0,0.72)] backdrop-blur-xl">
                        <div className="mb-1.5 px-1 text-[10.5px] text-[#c9b7a3]">
                          一键添加空白红纸到工作台：
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {PAPER_SHAPES.map((shape) => (
                            <button
                              key={shape.id}
                              type="button"
                              onClick={() => quickAddBlankPaper(shape.id)}
                              className="flex items-center gap-2 rounded-lg border border-[#ffe0c0]/12 bg-white/[0.04] px-2 py-1.5 text-left transition hover:border-[#f5b95b]/55 hover:bg-white/[0.1]"
                            >
                              <svg
                                viewBox="0 0 100 100"
                                className="h-6 w-6 shrink-0 rounded bg-[#f5efe6] p-0.5"
                                aria-hidden="true"
                              >
                                <path d={shape.iconPath} fill={DEFAULT_PAPER_COLOR} />
                              </svg>
                              <span className="truncate text-[11px] text-[#fff2e2]">
                                {shape.label}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => startNewWork({ returnTarget: null })}
                    title="前往 ① 输入创建一张新剪纸（保留已有作品）"
                    className="inline-flex items-center gap-1 rounded-md bg-[#c8102e]/90 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#df3f38]"
                  >
                    <Plus className="h-3 w-3" />
                    新建剪纸
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockExpanded(false)}
                    title="收起多图托盘"
                    className="flex h-5 w-5 items-center justify-center rounded-md bg-white/8 text-[#d6c2ac] hover:bg-white/15"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
                {projects.map((item) => {
                  const layer = getPrimaryLayer(item)
                  const isActive = item.meta.id === activeProjectId
                  return (
                    <div
                      key={item.meta.id}
                      onClick={() => selectProject(item.meta.id)}
                      className={`group relative flex w-36 shrink-0 cursor-pointer items-center gap-2 rounded-xl border p-1.5 transition ${
                        isActive
                          ? 'border-[#f5b95b] bg-[#c8102e]/22 shadow-[0_0_16px_rgba(245,185,91,0.16)]'
                          : 'border-[#ffe0c0]/12 bg-white/[0.04] hover:border-[#ffe0c0]/30 hover:bg-white/[0.09]'
                      }`}
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-black/15 bg-[#f5efe6]">
                        {layer && (
                          <WorkbenchThumb
                            maskDataUrl={layer.maskDataUrl}
                            paperColor={layer.paperColor}
                            alt={item.meta.name}
                            className="h-full w-full p-0.5"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 pr-3">
                        <div className="truncate text-[11.5px] font-medium text-[#fff2e2]">
                          {item.meta.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] text-[#c9b7a3]/75">
                          {isActive ? (
                            <span className="text-[#ffe1a6]">编辑中</span>
                          ) : (
                            <span>点击切换</span>
                          )}
                          {item.fold.enabled && (
                            <span className="rounded bg-[#c8102e]/30 px-1 text-[9px] text-[#ffd9d9]">
                              折
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className="absolute right-1 top-1 flex flex-col gap-0.5 opacity-0 transition group-hover:opacity-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => duplicateProject(item.meta.id)}
                          title="复制一份"
                          className="flex h-4 w-4 items-center justify-center rounded bg-black/55 text-[#f2e9dc] hover:bg-[#f5b95b] hover:text-[#1a120d]"
                        >
                          <Copy className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeProject(item.meta.id)}
                          title="关闭并移除"
                          className="flex h-4 w-4 items-center justify-center rounded bg-black/55 text-[#f2b8b5] hover:bg-red-600 hover:text-white"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}

                {projects.length === 0 && (
                  <div className="flex w-full items-center justify-center rounded-xl border border-dashed border-[#ffe0c0]/15 py-2.5 text-[11px] text-[#a3968a]">
                    尚无处理中剪纸，可点击上方「空白方纸」「更多纸型」或「新建剪纸」开始创作
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#ffe0c0]/16 bg-[#18120f]/78 px-3 py-1 text-[11px] text-[#f0dfcb] shadow backdrop-blur-md">
              <button
                type="button"
                onClick={() => setDockExpanded(true)}
                className="inline-flex items-center gap-1 font-medium text-[#ffe1a6] hover:text-white"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                处理中剪纸（{projects.length} 张）
              </button>
              <span className="hidden text-[#ffe0c0]/25 xl:inline">|</span>
              <span className="hidden text-[#f0dfcb]/75 xl:inline">
                滚轮缩放 · 左键工具 · Space/右键平移 · Ctrl+Z 撤销 · 0 重置视角
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 参数与日志 */}
      <div className="pointer-events-auto absolute bottom-3 right-3 top-16 z-20 flex w-[230px] min-h-0 min-w-0 flex-col gap-3 overflow-auto sm:w-[260px] lg:w-[300px]">
        <Panel title="工具参数" right={<StubBadge show={!!tool?.stubbed} label="待实现" />}>
          {tool ? (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-[#a3968a]">{tool.hint}</p>
              {tool.id === 'transform.translate' && (
                <div className="flex flex-col gap-2.5">
                  <TranslateJoystick
                    disabled={!active}
                    onPreview={(dx, dy) => canvasRef.current?.previewTranslate(dx, dy)}
                    onCommit={(dx, dy) => canvasRef.current?.commitTranslate(dx, dy)}
                    onCancel={() => canvasRef.current?.cancelTranslate()}
                  />
                  {active && ((active.offsetX ?? 0) !== 0 || (active.offsetY ?? 0) !== 0) && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#ffe0c0]/12 bg-[#14110f] px-2.5 py-1.5 text-[11px]">
                      <span className="font-mono tabular-nums text-[#a3968a]">
                        当前偏移 ({active.offsetX ?? 0}, {active.offsetY ?? 0})
                      </span>
                      <button
                        type="button"
                        onClick={() => canvasRef.current?.resetTranslate()}
                        className="rounded bg-white/10 px-2 py-0.5 text-[#ffebd0] transition hover:bg-white/15"
                      >
                        复位居中
                      </button>
                    </div>
                  )}
                </div>
              )}
              {tool.params?.map((p) => (
                <ParamField
                  key={p.key}
                  param={p}
                  value={toolParams[p.key]}
                  onChange={(v) => setParam(p.key, v)}
                />
              ))}
              {tool.id === 'cut.stamp' && (
                <div className="flex flex-col gap-2 pt-1">
                  {stampDraft ? (
                    <>
                      <div className="flex items-center justify-between rounded bg-[#14110f] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-[#a3968a]">
                        <span>位置 ({stampDraft.x}, {stampDraft.y})</span>
                        <span>{stampDraft.size}px · {stampDraft.angle}°</span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={confirmStamp}
                          className="flex-1 rounded bg-[#c8102e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#a50e26]"
                        >
                          确定盖章
                        </button>
                        <button
                          type="button"
                          onClick={() => setStampDraft(null)}
                          className="rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
                        >
                          取消
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#7a6f66]">
                        可直接在画布拖动虚线框移动、拖拽四角缩放、拖拽顶部红点旋转；按 Enter 确定，Esc 取消。
                      </p>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={!active}
                      onClick={placeDefaultStamp}
                      className="rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      放置印章到画布
                    </button>
                  )}
                </div>
              )}
              {tool.onApply && (
                <button
                  onClick={applyCurrentTool}
                  className="rounded bg-[#c8102e] px-3 py-1.5 text-xs text-white hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {tool.applyLabel ?? (tool.id === 'fold.fold' ? '确定折叠' : '应用')}
                </button>
              )}
              {tool.todo && (
                <p className="rounded bg-amber-500/10 p-2 text-[11px] leading-relaxed text-amber-200/80">
                  实现提示：{tool.todo}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#7a6f66]">未选择工具</p>
          )}
        </Panel>

        <Panel title="可制造性" right={<StubBadge show={!!project.report?.stubbed} />}>
          <div className="flex flex-col gap-3">
            <Slider label="最小线宽(px)" value={minWidth} min={1} max={40} step={1} onChange={setMinWidth} />
            <div className="flex gap-2">
              <button
                onClick={analyze}
                disabled={!active || !!busy}
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                分析
              </button>
              <button
                onClick={bridge}
                disabled={!active || !!busy}
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                自动补桥
              </button>
            </div>
            {project.report ? (
              <>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-[#a3968a]">纸连通分量</dt>
                  <dd className={project.report.nComponents > 1 ? 'text-amber-300' : 'text-emerald-300'}>
                    {project.report.nComponents}（目标 1）
                  </dd>
                  <dt className="text-[#a3968a]">孤岛</dt>
                  <dd>{project.report.islands.length}</dd>
                  <dt className="text-[#a3968a]">最小线宽</dt>
                  <dd>{project.report.minWidthPx > 0 ? `${project.report.minWidthPx.toFixed(1)} px` : '尚未估计'}</dd>
                  <dt className="text-[#a3968a]">可剪性评分</dt>
                  <dd>{project.report.score > 0 ? project.report.score.toFixed(0) : '尚未评分'}</dd>
                </dl>
                {project.report.riskMapDataUrl && (
                  <img src={project.report.riskMapDataUrl} alt="孤岛与细部风险图" className="w-full rounded bg-white/10" />
                )}
                {project.report.note && <p className="text-[11px] leading-relaxed text-[#7a6f66]">{project.report.note}</p>}
              </>
            ) : (
              <p className="text-xs text-[#7a6f66]">尚未分析</p>
            )}
          </div>
        </Panel>

        <Panel
          title={`图层（${project.layers.length}）`}
          right={
            <button
              onClick={downloadCurrent}
              disabled={!active || !!busy}
              title="保存当前选中图层，保留纸色和透明镂空，使用原始分辨率"
              className="rounded bg-white/10 px-2 py-1 text-[11px] text-[#f2e9dc] hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              下载当前层 PNG
            </button>
          }
        >
          <div className="flex flex-col gap-2">
            <p className="text-[11px] text-[#7a6f66]">点击切换活动图层；拆分后可在各层继续编辑。</p>
            <div className="flex flex-col gap-1">
              {project.layers.map((layer) => (
                <button
                  key={layer.layerId}
                  onClick={() => selectLayer(layer.layerId)}
                  className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                    layer.layerId === active?.layerId
                      ? 'bg-[#c8102e]/25 text-[#ffd9d9]'
                      : 'text-[#a3968a] hover:bg-white/5'
                  }`}
                >
                  <span className="truncate">{layer.name || layer.layerId}</span>
                  <span className="shrink-0 text-[11px] text-[#7a6f66]">z = {layer.zDepth}</span>
                </button>
              ))}
              {project.layers.length === 0 && <p className="text-xs text-[#7a6f66]">尚无图层</p>}
            </div>
          </div>
        </Panel>

        <Panel title={`操作日志（${project.ops.length}）`} className="flex-1">
          {project.ops.length === 0 ? (
            <p className="text-xs text-[#7a6f66]">暂无操作</p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-auto text-xs">
              {project.ops.map((op) => (
                <li key={op.id} className="flex items-start justify-between gap-2 text-[#a3968a]">
                  <span className="truncate" title={JSON.stringify(op.params)}>
                    {op.label}
                  </span>
                  <StubBadge show={op.stubbed} label="待实现" />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      </div>
    </div>
  )
}

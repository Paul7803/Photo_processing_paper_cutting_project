import { useEffect, useRef, useState } from 'react'
import { Redo2, Undo2 } from 'lucide-react'
import { api } from '../api/client'
import { MaskCanvas, type MaskCanvasHandle } from '../canvas/MaskCanvas'
import { foldStartAngleRad, normalizeFoldN, type StampPattern } from '../canvas/maskOps'
import { TOOL_GROUPS, TOOLS, defaultParamsOf, getTool, type StampDraft, type ToolParam } from '../canvas/tools'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { StubBadge } from '../components/StubBadge'
import { TranslateJoystick } from '../components/TranslateJoystick'
import { downloadDataUrl } from '../lib/image'
import { maskFromDataUrl, maskToImageData } from '../lib/mask'
import { useProject } from '../store/useProject'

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

export function WorkbenchStage() {
  const { project, busy, update, commit, undo, redo, pushOp, setBusy, setError } = useProject()
  const canvasRef = useRef<MaskCanvasHandle>(null)

  const [toolId, setToolId] = useState<string>('view.pan')
  const [paramsByTool, setParamsByTool] = useState<Record<string, Record<string, unknown>>>({})
  const [stampDraft, setStampDraft] = useState<StampDraft | null>(null)
  const [minWidth, setMinWidth] = useState(6)

  const tool = getTool(toolId)
  const toolParams = paramsByTool[toolId] ?? (tool ? defaultParamsOf(tool) : {})
  const fold = project.fold ?? { enabled: false, n: 8, angleDeg: 0 }

  const handleUnfold = () => {
    if (!fold.enabled) return
    canvasRef.current?.cancelTranslate()
    setStampDraft(null)
    commit()
    update((p) => {
      p.fold = { enabled: false, n: p.fold.n, angleDeg: 0 }
    })
    pushOp({
      tool: 'fold.unfold',
      label: `展开（退出 ${fold.n} 折折叠状态）`,
      params: { n: fold.n },
      stubbed: false,
    })
    if (toolId === 'fold.unfold') {
      setToolId('view.pan')
    }
  }

  const selectTool = (id: string) => {
    if (id === 'fold.fold' && fold.enabled) return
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
    if (fold.enabled) {
      // 折叠态下自动放置在当前可用主扇区中央位置，方便直接微调
      const n = normalizeFoldN(fold.n)
      const midAngle = foldStartAngleRad(fold.angleDeg) + Math.PI / n
      const dist = Math.min(buf.width, buf.height) * 0.24
      x = Math.round(cx + Math.cos(midAngle) * dist)
      y = Math.round(cy + Math.sin(midAngle) * dist)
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
    if (tool.id === 'fold.fold' && fold.enabled) return
    canvasRef.current?.applyTool()
    if (tool.id === 'fold.fold' && active) {
      // 进入折叠状态后「折叠」按钮变为不可用，自动切到裁剪工具方便直接操作
      setToolId('cut.scissors')
      const scissors = getTool('cut.scissors')
      if (scissors && !paramsByTool['cut.scissors']) {
        setParamsByTool((prev) => ({ ...prev, 'cut.scissors': defaultParamsOf(scissors) }))
      }
    }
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

  return (
    <div className="grid h-full grid-cols-[200px_1fr_320px] gap-3 p-3">
      {/* 工具栏 */}
      <div className="flex flex-col gap-3 overflow-auto">
        {TOOL_GROUPS.map((group) => (
          <Panel key={group.id} title={group.label}>
            <div className="flex flex-col gap-1">
              {TOOLS.filter((t) => t.group === group.id).map((t) => {
                const disabled =
                  (t.id === 'fold.fold' && fold.enabled) ||
                  (t.id === 'fold.unfold' && !fold.enabled)
                const title =
                  t.id === 'fold.fold' && fold.enabled
                    ? '当前已处于折叠状态，请先点击「展开」退出'
                    : t.id === 'fold.unfold' && !fold.enabled
                      ? '请先使用「折叠」进入折叠状态'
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
                    <span>{t.label}</span>
                    <StubBadge show={t.stubbed} label="待实现" />
                  </button>
                )
              })}
            </div>
          </Panel>
        ))}
      </div>

      {/* 画布 */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-[#a3968a]">
            <span>工具：{tool?.label ?? '无'}</span>
            {fold.enabled && (
              <span className="rounded bg-[#c8102e]/20 px-2 py-0.5 text-[11px] text-[#ffd9d9]">
                已折叠 · {fold.n} 折{fold.angleDeg !== 0 ? ` · ${fold.angleDeg}°` : ''}
              </span>
            )}
            <StubBadge show={!!tool?.stubbed} label="待实现" />
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={undo}
              className="rounded bg-white/10 p-1.5 text-[#f2e9dc] hover:bg-white/15"
              title="撤销"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={redo}
              className="rounded bg-white/10 p-1.5 text-[#f2e9dc] hover:bg-white/15"
              title="重做"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-hidden rounded-2xl border border-[#ffe0c0]/15 bg-[#140f0c] shadow-[0_14px_34px_rgba(0,0,0,0.45)]">
          <MaskCanvas
            ref={canvasRef}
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

        <p className="text-[11px] text-[#7a6f66]">
          滚轮缩放 · 左键使用当前工具 · 选中"平移视图"或按住中键/右键拖动可平移
        </p>
      </div>

      {/* 参数与日志 */}
      <div className="flex flex-col gap-3 overflow-auto">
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
                  disabled={tool.id === 'fold.fold' && fold.enabled}
                  onClick={applyCurrentTool}
                  className="rounded bg-[#c8102e] px-3 py-1.5 text-xs text-white hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {tool.id === 'fold.fold' ? '确定折叠' : '应用'}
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
  )
}

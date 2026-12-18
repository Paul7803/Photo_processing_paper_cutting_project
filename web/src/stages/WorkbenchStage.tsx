import { useRef, useState } from 'react'
import { Redo2, Undo2 } from 'lucide-react'
import { api } from '../api/client'
import { MaskCanvas, type MaskCanvasHandle } from '../canvas/MaskCanvas'
import { TOOL_GROUPS, TOOLS, defaultParamsOf, getTool, type ToolParam } from '../canvas/tools'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { StubBadge } from '../components/StubBadge'
import { TranslateJoystick } from '../components/TranslateJoystick'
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
  const { project, update, commit, undo, redo, pushOp, setBusy, setError } = useProject()
  const canvasRef = useRef<MaskCanvasHandle>(null)

  const [toolId, setToolId] = useState<string>('view.pan')
  const [paramsByTool, setParamsByTool] = useState<Record<string, Record<string, unknown>>>({})
  const [minWidth, setMinWidth] = useState(6)

  const tool = getTool(toolId)
  const toolParams = paramsByTool[toolId] ?? (tool ? defaultParamsOf(tool) : {})

  const selectTool = (id: string) => {
    canvasRef.current?.cancelTranslate()
    setToolId(id)
    const t = getTool(id)
    if (t && !paramsByTool[id]) {
      setParamsByTool((prev) => ({ ...prev, [id]: defaultParamsOf(t) }))
    }
  }

  const setParam = (key: string, value: number | string) =>
    setParamsByTool((prev) => ({ ...prev, [toolId]: { ...toolParams, [key]: value } }))

  const active =
    project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null

  const analyze = async () => {
    if (!active) return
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
    if (!active) return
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

  return (
    <div className="grid h-full grid-cols-[200px_1fr_320px] gap-3 p-3">
      {/* 工具栏 */}
      <div className="flex flex-col gap-3 overflow-auto">
        {TOOL_GROUPS.map((group) => (
          <Panel key={group.id} title={group.label}>
            <div className="flex flex-col gap-1">
              {TOOLS.filter((t) => t.group === group.id).map((t) => (
                <button
                  key={t.id}
                  onClick={() => selectTool(t.id)}
                  title={t.hint}
                  className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                    t.id === toolId
                      ? 'bg-[#c8102e]/25 text-[#ffd9d9]'
                      : 'text-[#a3968a] hover:bg-white/5'
                  }`}
                >
                  <span>{t.label}</span>
                  <StubBadge show={t.stubbed} label="待实现" />
                </button>
              ))}
            </div>
          </Panel>
        ))}
      </div>

      {/* 画布 */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-[#a3968a]">
            <span>工具：{tool?.label ?? '无'}</span>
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

        <div className="flex-1 overflow-hidden rounded-lg border border-white/10">
          <MaskCanvas
            ref={canvasRef}
            layers={project.layers}
            activeLayerId={project.activeLayerId}
            tool={tool}
            toolParams={toolParams}
            onCommit={commit}
            onMaskChange={(layerId, maskDataUrl) =>
              update((p) => {
                const layer = p.layers.find((l) => l.layerId === layerId)
                if (layer) layer.maskDataUrl = maskDataUrl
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
                <TranslateJoystick
                  disabled={!active}
                  onPreview={(dx, dy) => canvasRef.current?.previewTranslate(dx, dy)}
                  onCommit={(dx, dy) => canvasRef.current?.commitTranslate(dx, dy)}
                  onCancel={() => canvasRef.current?.cancelTranslate()}
                />
              )}
              {tool.params?.map((p) => (
                <ParamField
                  key={p.key}
                  param={p}
                  value={toolParams[p.key]}
                  onChange={(v) => setParam(p.key, v)}
                />
              ))}
              {tool.onApply && (
                <button
                  onClick={() => canvasRef.current?.applyTool()}
                  className="rounded bg-[#c8102e] px-3 py-1.5 text-xs text-white hover:bg-[#a50e26]"
                >
                  应用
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
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
              >
                分析
              </button>
              <button
                onClick={bridge}
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
              >
                自动补桥
              </button>
            </div>
            {project.report && (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-[#a3968a]">连通分量</dt>
                <dd>{project.report.nComponents}</dd>
                <dt className="text-[#a3968a]">孤岛</dt>
                <dd>{project.report.islands.length}</dd>
                <dt className="text-[#a3968a]">评分</dt>
                <dd>{project.report.score.toFixed(0)}</dd>
              </dl>
            )}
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

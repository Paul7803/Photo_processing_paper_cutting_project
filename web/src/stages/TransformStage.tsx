import { useState } from 'react'
import { api } from '../api/client'
import { downloadDataUrl } from '../lib/image'
import { maskFromDataUrl, maskToImageData } from '../lib/mask'
import { MaskPreview } from '../components/MaskPreview'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { StubBadge } from '../components/StubBadge'
import { useProject } from '../store/useProject'

export function TransformStage() {
  const { project, past, future, undo, redo, busy, update, commit, setLayers, setBusy, setError, pushOp, setStep } = useProject()
  const [minWidth, setMinWidth] = useState(6)
  const [nLayers, setNLayers] = useState(4)

  const active =
    project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null
  const report = project.report

  const historyControls = (
    <div className="flex items-center gap-2">
      <button onClick={undo} disabled={!!busy || past.length === 0}
        className="rounded bg-white/10 px-3 py-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed">撤销</button>
      <button onClick={redo} disabled={!!busy || future.length === 0}
        className="rounded bg-white/10 px-3 py-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed">重做</button>
      <span className="text-xs text-[#a3968a]">恢复上一次作品修改（与工作台共享历史）</span>
    </div>
  )

  if (!active) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-[#a3968a]">
        {historyControls}
        还没有图层。
        <button
          onClick={() => setStep('input')}
          className="rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc]"
        >
          回到 ① 输入
        </button>
      </div>
    )
  }

  const download = async () => {
    if (busy) return
    setError(null)
    setBusy('正在准备剪纸 PNG…')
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

  const analyze = async () => {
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

  const split = async () => {
    setError(null)
    setBusy('正在拆分图层…')
    try {
      const res = await api.splitLayers(active.maskDataUrl, nLayers)
      commit()
      setLayers(res.layers)
      update((p) => { p.report = null })
      pushOp({ tool: 'layers.split', label: `拆分为 ${nLayers} 层`, params: { nLayers }, stubbed: res.stubbed })
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid h-full grid-cols-[1fr_340px] gap-4 p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {historyControls}
          <button onClick={download} disabled={!!busy}
            title="保存当前选中图层，保留纸色和透明镂空，使用原始分辨率"
            className="rounded bg-white/10 px-3 py-2 text-xs hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40">
            下载当前图层 PNG
          </button>
        </div>
        <Panel
          title={`图层（${project.layers.length}）`}
          right={<span className="text-[11px] text-[#7a6f66]">点击切换活动图层</span>}
          className="flex-1"
        >
          <div className="grid h-full grid-cols-2 gap-3 overflow-auto">
            {project.layers.map((layer) => (
              <button
                key={layer.layerId}
                onClick={() =>
                  update((p) => {
                    p.activeLayerId = layer.layerId
                    p.report = null
                  })
                }
                className={`flex flex-col gap-2 rounded border p-2 text-left transition ${
                  layer.layerId === active.layerId
                    ? 'border-[#c8102e] bg-[#c8102e]/10'
                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <MaskPreview
                  dataUrl={layer.maskDataUrl}
                  color={layer.paperColor}
                  className="h-56 w-full"
                />
                <div className="flex items-center justify-between text-xs text-[#a3968a]">
                  <span>{layer.name || layer.layerId}</span>
                  <span>z = {layer.zDepth}</span>
                </div>
              </button>
            ))}
          </div>
        </Panel>

        <button
          onClick={() => setStep('workbench')}
          className="rounded-md bg-[#c8102e] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#a50e26]"
        >
          进入 ③ 工作台 →
        </button>
      </div>

      <div className="flex flex-col gap-3 overflow-auto">
        <Panel title="可制造性" right={<StubBadge show={!!report?.stubbed} />}>
          <div className="flex flex-col gap-3">
            <Slider
              label="最小线宽(px)"
              value={minWidth}
              min={1}
              max={40}
              step={1}
              onChange={setMinWidth}
            />
            <div className="flex gap-2">
              <button
                onClick={analyze}
                disabled={!!busy}
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
              >
                分析
              </button>
              <button
                onClick={bridge}
                disabled={!!busy}
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
              >
                自动补桥
              </button>
            </div>
            {report ? (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <dt className="text-[#a3968a]">纸连通分量</dt>
                <dd className={report.nComponents > 1 ? 'text-amber-300' : 'text-emerald-300'}>
                  {report.nComponents}（目标 1）
                </dd>
                <dt className="text-[#a3968a]">孤岛</dt>
                <dd>{report.islands.length}</dd>
                <dt className="text-[#a3968a]">最小线宽</dt>
                <dd>{report.minWidthPx > 0 ? `${report.minWidthPx.toFixed(1)} px` : '尚未估计'}</dd>
                <dt className="text-[#a3968a]">可剪性评分</dt>
                <dd>{report.score > 0 ? report.score.toFixed(0) : '尚未评分'}</dd>
              </dl>
            ) : (
              <p className="text-xs text-[#7a6f66]">尚未分析</p>
            )}
            {report?.riskMapDataUrl && <img src={report.riskMapDataUrl} alt="孤岛与细部风险图" className="w-full rounded bg-white/10" />}
            {report?.note && <p className="text-[11px] text-[#7a6f66]">{report.note}</p>}
          </div>
        </Panel>

        <Panel title="分层（3D 灯箱用）" right={<StubBadge />} >
          <div className="flex flex-col gap-3">
            <p className="text-xs text-[#a3968a]">当前按纸边缘距离分带，仅用于分层预览，不是真实场景深度。拆分会替换当前图层列表，可撤销恢复。</p>
            <Slider label="层数" value={nLayers} min={2} max={8} step={1} onChange={setNLayers} />
            <button
              onClick={split}
              disabled={!!busy}
              className="rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc] hover:bg-white/15"
            >
              拆分图层
            </button>
          </div>
        </Panel>
      </div>
    </div>
  )
}

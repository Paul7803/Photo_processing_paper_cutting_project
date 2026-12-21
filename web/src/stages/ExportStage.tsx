import { useEffect, useState, type CSSProperties } from 'react'
import { Download } from 'lucide-react'
import { Panel } from '../components/Panel'
import { WorkbenchThumb } from '../components/WorkbenchThumb'
import {
  exportPapercutPng,
  exportPapercutSvg,
  sanitizeExportName,
  type ExportedPng,
  type ExportedSvg,
  type PngBackground,
} from '../export/PapercutExporter'
import { downloadDataUrl, downloadText } from '../lib/image'
import { serializeProject } from '../lib/projectFile'
import { getPrimaryLayer, useProject } from '../store/useProject'
import { DEFAULT_PAPER_COLOR } from '../types/project'

const BACKGROUND_OPTIONS: { id: PngBackground; label: string }[] = [
  { id: 'white', label: '白色底（#ffffff）' },
  { id: 'warm', label: '暖米色底（#f5efe6）' },
  { id: 'transparent', label: '透明底' },
]

const BACKGROUND_LABEL: Record<PngBackground, string> = {
  white: '白色底',
  warm: '暖米色底',
  transparent: '透明底',
}

const CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: '#efe8dd',
  backgroundImage:
    'linear-gradient(45deg, #ddd3c5 25%, transparent 25%), linear-gradient(-45deg, #ddd3c5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ddd3c5 75%), linear-gradient(-45deg, transparent 75%, #ddd3c5 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
}

export function ExportStage() {
  const { projects, activeProjectId, selectProject, project, busy, setBusy, setError, pushOp } = useProject()
  const active =
    project.layers.find((l) => l.layerId === project.activeLayerId) ?? project.layers[0] ?? null
  const defaultName = active
    ? `${project.meta.name}-${active.name || active.layerId}`
    : project.meta.name
  const [exportName, setExportName] = useState(defaultName)
  const [svgResult, setSvgResult] = useState<ExportedSvg | null>(null)
  const [pngResult, setPngResult] = useState<ExportedPng | null>(null)
  const [previewKind, setPreviewKind] = useState<'svg' | 'png' | null>(null)
  const [note, setNote] = useState('')
  const [scale, setScale] = useState(2)
  const [background, setBackground] = useState<PngBackground>('white')

  useEffect(() => {
    setExportName(defaultName)
    setSvgResult(null)
    setPngResult(null)
    setPreviewKind(null)
    setNote('')
  }, [project.meta.id, active?.layerId, defaultName])

  const color = active?.paperColor ?? DEFAULT_PAPER_COLOR
  const baseName = sanitizeExportName(exportName)
  const displayName = exportName.trim() || defaultName
  const svgFilename = /\.svg$/i.test(baseName) ? baseName : `${baseName}.svg`
  const pngFilename = /\.png$/i.test(baseName) ? baseName : `${baseName}.png`

  const previewSvg = async () => {
    if (!active) return
    setError(null)
    setBusy('正在追踪轮廓并生成 SVG 预览…')
    try {
      const res = await exportPapercutSvg({
        maskDataUrl: active.maskDataUrl,
        pxPerMm: project.canvas.pxPerMm,
        paperColor: color,
        title: displayName,
        filename: baseName,
      })
      setSvgResult(res)
      setPreviewKind('svg')
      setNote(res.note)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const previewPng = async () => {
    if (!active) return
    setError(null)
    setBusy('正在渲染高清 PNG 预览…')
    try {
      const res = await exportPapercutPng({
        maskDataUrl: active.maskDataUrl,
        paperColor: color,
        scale,
        background,
        title: displayName,
        filename: baseName,
      })
      setPngResult(res)
      setPreviewKind('png')
      setNote(res.note)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const canDownload =
    previewKind === 'svg' ? !!svgResult : previewKind === 'png' ? !!pngResult : false

  const downloadLabel =
    previewKind === 'svg'
      ? '下载 SVG'
      : previewKind === 'png' && pngResult
        ? `下载 PNG（${pngResult.scale}×）`
        : '下载'

  const downloadCurrent = () => {
    if (previewKind === 'svg' && svgResult) {
      downloadText(svgFilename, svgResult.svg, 'image/svg+xml')
      pushOp({
        tool: 'export.svg',
        label: '导出 SVG',
        params: {
          filename: svgFilename,
          pxPerMm: project.canvas.pxPerMm,
          paperColor: color,
          pathCount: svgResult.pathCount,
          widthMm: svgResult.widthMm,
          heightMm: svgResult.heightMm,
        },
        stubbed: false,
      })
    } else if (previewKind === 'png' && pngResult) {
      downloadDataUrl(pngFilename, pngResult.dataUrl)
      pushOp({
        tool: 'export.png',
        label: '导出 PNG',
        params: {
          filename: pngFilename,
          scale: pngResult.scale,
          background: pngResult.background,
          width: pngResult.width,
          height: pngResult.height,
        },
        stubbed: false,
      })
    }
  }

  const exportProject = () => {
    const filename = `${baseName}.papercut.json`
    downloadText(filename, serializeProject(project), 'application/json')
    pushOp({ tool: 'export.project', label: '导出工程 JSON', params: { filename }, stubbed: false })
  }

  if (!active) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[#a3968a]">
        没有可导出的图层
      </div>
    )
  }

  const pngStale =
    previewKind === 'png' &&
    pngResult !== null &&
    (pngResult.scale !== scale || pngResult.background !== background)

  const formatButtonClass = (active: boolean) =>
    `rounded border px-3 py-2 text-left text-xs transition disabled:opacity-40 ${
      active
        ? 'border-[#c8102e] bg-[#c8102e]/20 text-[#ffd9d9]'
        : 'border-transparent bg-white/10 text-[#f2e9dc] hover:bg-white/15'
    }`

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      {projects.length > 1 && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto rounded-xl border border-[#ffe0c0]/12 bg-[#1a130f]/90 px-3 py-2">
          <span className="shrink-0 text-xs text-[#c9b7a3]">选择要导出的剪纸（{projects.length}）：</span>
          {projects.map((item) => {
            const layer = getPrimaryLayer(item)
            const selected = item.meta.id === activeProjectId
            return (
              <button
                key={item.meta.id}
                type="button"
                disabled={!!busy}
                onClick={() => selectProject(item.meta.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition ${
                  selected
                    ? 'border-[#f5b95b] bg-[#c8102e]/22 text-[#fff4e6]'
                    : 'border-white/10 bg-white/[0.04] text-[#cbb8a4] hover:border-white/25 hover:bg-white/[0.09]'
                }`}
              >
                {layer && (
                  <WorkbenchThumb
                    maskDataUrl={layer.maskDataUrl}
                    paperColor={layer.paperColor}
                    alt={item.meta.name}
                    className="h-6 w-6 rounded-sm p-0.5"
                  />
                )}
                <span className="max-w-[120px] truncate">{item.meta.name}</span>
              </button>
            )
          })}
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_360px] gap-4">
      <div className="flex flex-col gap-2">
        <Panel
          title="导出预览"
          className="flex-1"
          right={
            <button
              onClick={downloadCurrent}
              disabled={!canDownload || !!busy}
              className="flex items-center gap-1 rounded bg-[#c8102e] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Download className="h-3 w-3" />
              {downloadLabel}
            </button>
          }
        >
          <div
            className="flex h-full items-center justify-center rounded p-3"
            style={CHECKERBOARD_STYLE}
          >
            {previewKind === 'png' && pngResult ? (
              <img
                src={pngResult.dataUrl}
                alt="PNG 预览"
                className="max-h-[64vh] max-w-full object-contain shadow"
              />
            ) : previewKind === 'svg' && svgResult ? (
              <div className="flex max-h-[64vh] w-full flex-col items-center gap-2 overflow-auto">
                <img
                  src={svgResult.svgDataUrl}
                  alt="SVG 预览"
                  className="max-h-[52vh] max-w-full object-contain"
                />
                <details className="w-full rounded bg-black/5 p-2 text-[11px] text-[#5c5147]">
                  <summary className="cursor-pointer select-none">
                    SVG 源码 · {svgResult.pathCount} 条闭合轮廓 · {svgFilename}
                  </summary>
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all">
                    {svgResult.svg}
                  </pre>
                </details>
              </div>
            ) : (
              <span className="text-xs text-[#7a6f66]">先在右侧生成预览，再点击右上角下载</span>
            )}
          </div>
        </Panel>
        {pngStale && pngResult && (
          <p className="text-[11px] text-amber-300/90">
            当前预览为 {pngResult.scale}× · {BACKGROUND_LABEL[pngResult.background]}；参数已变更，点击「预览 PNG 海报」更新后再下载。
          </p>
        )}
        {note && <p className="text-[11px] text-[#7a6f66]">{note}</p>}
      </div>

      <div className="flex flex-col gap-3">
        <Panel title="导出格式">
          <div className="flex flex-col gap-2">
            <label className="block text-xs text-[#a3968a]">
              导出名称
              <input
                type="text"
                value={exportName}
                onChange={(e) => setExportName(e.target.value)}
                disabled={!!busy}
                maxLength={60}
                placeholder="输入作品名称（用于导出文件名）"
                className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc] outline-none focus:border-[#c8102e]"
              />
            </label>
            <p className="text-[11px] text-[#7a6f66]">
              文件名：{svgFilename} / {pngFilename}
            </p>
            <button
              onClick={previewSvg}
              disabled={!!busy}
              className={formatButtonClass(previewKind === 'svg')}
            >
              预览 SVG 矢量切割稿
              <span className="block text-[11px] opacity-80">
                物理尺寸 {project.canvas.width / project.canvas.pxPerMm} ×{' '}
                {project.canvas.height / project.canvas.pxPerMm} mm · evenodd 镂空
              </span>
            </button>
            <button
              onClick={previewPng}
              disabled={!!busy}
              className={formatButtonClass(previewKind === 'png')}
            >
              预览 PNG 海报
              <span className="block text-[11px] opacity-80">
                当前 {scale}× · {BACKGROUND_LABEL[background]} · 宣纸质感
              </span>
            </button>
            <button
              onClick={exportProject}
              disabled={!!busy}
              className="rounded border border-transparent bg-white/10 px-3 py-2 text-left text-xs text-[#f2e9dc] hover:bg-white/15 disabled:opacity-40"
            >
              下载工程 JSON
              <span className="block text-[11px] text-[#a3968a]">含图层、参数与操作日志</span>
            </button>
            <div className="rounded border border-dashed border-white/10 p-2 text-[11px] text-[#7a6f66]">
              仍待实现：GIF / WebM 循环动画导出、A4 排版 PDF、DXF、切割路径
            </div>
          </div>
        </Panel>

        <Panel title="参数">
          <div className="flex flex-col gap-3">
            <label className="block text-xs text-[#a3968a]">
              PNG 缩放
              <select
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
                disabled={!!busy}
                className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={4}>4×</option>
              </select>
            </label>
            <label className="block text-xs text-[#a3968a]">
              PNG 背景
              <select
                value={background}
                onChange={(e) => setBackground(e.target.value as PngBackground)}
                disabled={!!busy}
                className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
              >
                {BACKGROUND_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-[11px] leading-relaxed text-[#7a6f66]">
              SVG / PNG 先在上方生成预览，确认效果后再点预览区右上角按钮下载。白底与暖米色底为不透明背景，可直接在任意看图软件中显示；透明底在部分看图软件中可能显示为黑色。
            </p>
          </div>
        </Panel>
      </div>
      </div>
    </div>
  )
}

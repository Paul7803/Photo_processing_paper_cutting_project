/**
 * 窗花剪纸展览墙特写管理抽屉（ExhibitionPanel）。
 *
 * 清晰区分两大操作流，避免混淆：
 * 1. 【单幅展品特写编辑模式】：点击 3D 展墙上的任意剪纸或列表项，镜头自动 Zoom In 聚焦该作品，
 *    在此直接修改该作品的「画框材质」「衬底米白宣纸」与名称，3D 展墙即时生效；
 * 2. 【新增窗花与总览模式】：独立配置“新增窗花时的默认装裱样式”，支持上传 PNG/JPG/SVG/01编码
 *    或导入工作台作品，并支持一键导出展览墙独立 HTML。
 */

import { ArrowLeft, Code2, Frame, ImagePlus, Layers, PlusCircle, Sparkles, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { jumpToCreateFromScratch } from '../../lib/downstreamNav'
import { getPrimaryLayer, useWorkbenchProjects } from '../../store/useProject'
import type { Layer, Project } from '../../types/project'
import { downloadTextFile, exportExhibitionWallHtml } from '../export/HtmlExporter'
import { patternInputAdapter } from '../input/PatternInputAdapter'
import { useShowcaseStore } from '../store/useShowcaseStore'
import type { ExhibitionArtwork } from '../types'
import { WorkbenchPicker } from './WorkbenchPicker'

interface Props {
  onCloseToOverview: () => void
  onFocusArtwork: (id: string) => void
  onResetGalleryCamera: () => void
}

const FRAME_TONE_OPTIONS = [
  { id: 'walnut', label: '胡桃木' },
  { id: 'ebony', label: '乌木黑' },
  { id: 'gold', label: '鎏金边' },
] as const

export function ExhibitionPanel({
  onCloseToOverview,
  onFocusArtwork,
  onResetGalleryCamera,
}: Props) {
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const selectedExhibitionId = useShowcaseStore((s) => s.selectedExhibitionId)
  const addExhibition = useShowcaseStore((s) => s.addExhibition)
  const updateExhibition = useShowcaseStore((s) => s.updateExhibition)
  const selectExhibition = useShowcaseStore((s) => s.selectExhibition)
  const removeExhibition = useShowcaseStore((s) => s.removeExhibition)
  const showToast = useShowcaseStore((s) => s.showToast)
  const workbenchProjects = useWorkbenchProjects()

  // 仅用于「添加新窗花」时的默认装裱选项，与已上墙作品的编辑严格解耦
  const [showAddConfig, setShowAddConfig] = useState(false)
  const [showWorkbenchPicker, setShowWorkbenchPicker] = useState(() => workbenchProjects.length > 0)
  const [newPaperBacking, setNewPaperBacking] = useState(true)
  const [newFrameTone, setNewFrameTone] = useState<'walnut' | 'ebony' | 'gold'>('walnut')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const selectedArt = selectedExhibitionId
    ? exhibitions.find((e) => e.id === selectedExhibitionId) ?? null
    : null

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    try {
      let lastId: string | null = null
      let added = 0
      for (const file of Array.from(files)) {
        const pat = await patternInputAdapter.normalize({ kind: 'file', file })
        const id = `ex_${Date.now().toString(36)}_${added}`
        const item: ExhibitionArtwork = {
          id,
          name: pat.name,
          imageDataUrl: pat.originalDataUrl,
          width: pat.width,
          height: pat.height,
          aspectRatio: pat.aspectRatio,
          hasPaperBacking: newPaperBacking,
          frameTone: newFrameTone,
          createdAt: Date.now(),
        }
        addExhibition(item)
        lastId = id
        added++
      }
      setShowAddConfig(false)
      showToast(`已装裱 ${added} 件剪纸作品至展览墙`)
      if (lastId) {
        selectExhibition(lastId)
        // 等待 3D 展墙重建完后自动聚焦新作品
        window.setTimeout(() => onFocusArtwork(lastId!), 160)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入窗花图片失败')
    } finally {
      setBusy(false)
    }
  }

  const handleImportWorkbenchLayer = async (project: Project, layer: Layer) => {
    setBusy(true)
    try {
      const pat = await patternInputAdapter.normalize({
        kind: 'project-layer',
        layer,
      })
      const id = `ex_ws_${Date.now().toString(36)}`
      const displayName =
        project.layers.length > 1 && layer.name
          ? `${project.meta.name} · ${layer.name}`
          : project.meta.name || layer.name || '工作台剪纸'
      addExhibition({
        id,
        name: displayName,
        imageDataUrl: pat.originalDataUrl,
        width: pat.width,
        height: pat.height,
        aspectRatio: pat.aspectRatio,
        hasPaperBacking: newPaperBacking,
        frameTone: newFrameTone,
        createdAt: Date.now(),
      })
      setShowAddConfig(false)
      selectExhibition(id)
      window.setTimeout(() => onFocusArtwork(id), 160)
      showToast(`已将「${displayName}」装裱上墙`)
    } catch {
      showToast('导入工作台剪纸失败')
    } finally {
      setBusy(false)
    }
  }

  const handleImportAllWorkbench = async () => {
    if (workbenchProjects.length === 0) return
    setBusy(true)
    try {
      let lastId: string | null = null
      let added = 0
      for (const proj of workbenchProjects) {
        const layer = getPrimaryLayer(proj)
        if (!layer) continue
        const pat = await patternInputAdapter.normalize({
          kind: 'project-layer',
          layer,
        })
        const id = `ex_ws_${Date.now().toString(36)}_${added}`
        addExhibition({
          id,
          name: proj.meta.name || layer.name || '工作台剪纸',
          imageDataUrl: pat.originalDataUrl,
          width: pat.width,
          height: pat.height,
          aspectRatio: pat.aspectRatio,
          hasPaperBacking: newPaperBacking,
          frameTone: newFrameTone,
          createdAt: Date.now(),
        })
        lastId = id
        added++
      }
      setShowAddConfig(false)
      if (added > 0) {
        showToast(`已将工作台全部 ${added} 张剪纸装裱上墙`)
        if (lastId) {
          selectExhibition(lastId)
          window.setTimeout(() => onFocusArtwork(lastId!), 160)
        }
      }
    } catch {
      showToast('批量导入工作台剪纸失败')
    } finally {
      setBusy(false)
    }
  }

  const handleExportHtml = () => {
    const html = exportExhibitionWallHtml(exhibitions)
    downloadTextFile(html, '窗花剪纸展览墙.html')
    showToast('已导出窗花展览墙独立 HTML')
  }

  const handleBackToGalleryOverview = () => {
    selectExhibition(null)
    onResetGalleryCamera()
  }

  return (
    <aside className="pointer-events-auto flex max-h-full w-80 flex-col rounded-2xl border border-[#ffe0c0]/18 bg-[#16100d]/90 p-4 shadow-[0_18px_46px_rgba(0,0,0,0.6)] backdrop-blur-xl">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,.svg,.txt,.json"
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files)
          e.target.value = ''
        }}
      />

      {/* 标题栏 */}
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Frame className="h-4 w-4 text-[#f0b45c]" />
          <h3 className="font-serif-cn m-0 text-sm font-semibold tracking-wider text-[#ffebd0]">
            {selectedArt ? '单幅剪纸装裱精修' : '窗花剪纸展览墙'}
          </h3>
          {!selectedArt && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
              {exhibitions.length} 件
            </span>
          )}
        </div>
        <button
          onClick={onCloseToOverview}
          className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[#e6d4be] hover:bg-white/20"
          title="返回全景"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 模式 A：单幅已展示剪纸特写修改（点击 3D 展墙作品或列表项自动 Zoom In 进入） */}
      {selectedArt ? (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          <button
            onClick={handleBackToGalleryOverview}
            className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#ffe0c0]/18 bg-white/8 px-3 py-1 text-[11px] text-[#f5e6d3] transition hover:bg-white/15"
          >
            <ArrowLeft className="h-3 w-3" />
            返回整面展览墙
          </button>

          {/* 当前特写作品预览卡片 */}
          <div className="flex items-center gap-3 rounded-xl border border-[#f0b45c]/30 bg-[#f0b45c]/[0.07] p-2.5">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border-2"
              style={{
                backgroundColor: selectedArt.hasPaperBacking ? '#f3ead8' : '#261d17',
                borderColor:
                  selectedArt.frameTone === 'ebony'
                    ? '#1e1b1a'
                    : selectedArt.frameTone === 'gold'
                      ? '#c89e52'
                      : '#684129',
              }}
            >
              <img
                src={selectedArt.imageDataUrl}
                alt={selectedArt.name}
                className="max-h-full max-w-full object-contain p-0.5"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <input
                type="text"
                value={selectedArt.name}
                onChange={(e) => updateExhibition(selectedArt.id, { name: e.target.value })}
                className="w-full rounded-md border border-[#ffe0c0]/15 bg-black/30 px-2 py-1 text-xs font-medium text-[#fff4e6] outline-none focus:border-[#f0b45c]"
              />
              <div className="text-[10.5px] tabular-nums text-[#e0cbb2]/65">
                尺寸 {selectedArt.width}×{selectedArt.height} · 框体比例 {selectedArt.aspectRatio.toFixed(2)}
              </div>
            </div>
          </div>

          {/* 实时修改当前作品的画框与宣纸衬底 */}
          <div className="space-y-3 rounded-xl border border-[#ffe0c0]/12 bg-white/[0.04] p-3">
            <div className="space-y-1.5">
              <span className="block text-[11.5px] font-medium text-[#ffebd0]">修改此作品画框材质</span>
              <div className="grid grid-cols-3 gap-1.5">
                {FRAME_TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => updateExhibition(selectedArt.id, { frameTone: opt.id })}
                    className={`rounded-lg py-1.5 text-xs transition ${
                      selectedArt.frameTone === opt.id
                        ? 'bg-gradient-to-b from-[#df3f38] to-[#c42d27] font-medium text-white shadow'
                        : 'bg-white/8 text-[#e0cbb2]/80 hover:bg-white/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#ffe0c0]/10 bg-black/25 px-3 py-2 text-xs text-[#f2e2ce]">
              <div>
                <div className="font-medium">衬底米白宣纸</div>
                <div className="text-[10px] text-[#e0cbb2]/60">关闭后直接镂空透出软木展板</div>
              </div>
              <input
                type="checkbox"
                checked={selectedArt.hasPaperBacking}
                onChange={(e) =>
                  updateExhibition(selectedArt.id, { hasPaperBacking: e.target.checked })
                }
                className="h-4 w-4 accent-[#df3f38]"
              />
            </label>
          </div>

          <button
            onClick={() => {
              const name = selectedArt.name
              removeExhibition(selectedArt.id)
              onResetGalleryCamera()
              showToast(`已从展览墙取下「${name}」`)
            }}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/25 bg-red-500/12 text-xs text-red-200 transition hover:bg-red-500/25"
          >
            <Trash2 className="h-3.5 w-3.5" />
            从展览墙取下此作品
          </button>
        </div>
      ) : (
        /* 模式 B：整面展览墙总览 & 添加新窗花（与单幅修改清晰分离） */
        <>
          <p className="m-0 mb-2.5 text-[11.5px] leading-relaxed text-[#e8d6c0]/75">
            点击墙上任意已展示的剪纸（或下方条目），镜头将自动放大聚焦并可单独修改其画框与衬底。
          </p>

          {/* 折叠式「添加新窗花」配置区 */}
          <div className="mb-2.5 rounded-xl border border-[#ffe0c0]/12 bg-white/[0.04] p-2.5">
            <button
              onClick={() => setShowAddConfig((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-[#ffebd0]"
            >
              <span className="inline-flex items-center gap-1.5">
                <PlusCircle className="h-3.5 w-3.5 text-[#df3f38]" />
                添加新剪纸到展墙
              </span>
              <span className="text-[10.5px] text-[#e0cbb2]/60">{showAddConfig ? '收起' : '展开设置'}</span>
            </button>

            {showAddConfig && (
              <div className="mt-2.5 space-y-2 border-t border-[#ffe0c0]/10 pt-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#e8d6c0]/80">
                  <span>新图默认画框</span>
                  <div className="flex gap-1">
                    {FRAME_TONE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setNewFrameTone(opt.id)}
                        className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                          newFrameTone === opt.id
                            ? 'bg-[#df3f38] text-white'
                            : 'bg-white/8 text-[#e0cbb2]/75 hover:bg-white/15'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center justify-between text-[11px] text-[#e8d6c0]/80">
                  <span>新图默认衬底米白宣纸</span>
                  <input
                    type="checkbox"
                    checked={newPaperBacking}
                    onChange={(e) => setNewPaperBacking(e.target.checked)}
                    className="accent-[#df3f38]"
                  />
                </label>
              </div>
            )}

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                上传剪纸图
              </button>
              <button
                disabled={busy}
                onClick={() => setShowWorkbenchPicker((v) => !v)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs transition disabled:opacity-50 ${
                  showWorkbenchPicker
                    ? 'border-[#f5b95b]/55 bg-[#f5b95b]/16 text-[#ffe7b8]'
                    : 'border-[#ffe0c0]/18 bg-white/8 text-[#f6e8d6] hover:bg-white/15'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#f0b45c]" />
                <span>工作台选取 ({workbenchProjects.length})</span>
              </button>
            </div>

            {!showWorkbenchPicker && workbenchProjects.length === 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  jumpToCreateFromScratch({ kind: 'gallery', label: '窗花剪纸展览墙' })
                }
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#f5b95b]/40 bg-[#f5b95b]/[0.08] py-1.5 text-[11px] text-[#ffe2ac] transition hover:border-[#f5b95b] hover:bg-[#f5b95b]/16 disabled:opacity-50"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                工作台暂无作品 · 从 0 开始剪一张新纸稿
              </button>
            )}

            {showWorkbenchPicker && (
              <div className="mt-2.5">
                <WorkbenchPicker
                  variant="compact"
                  disabled={busy}
                  title="点击工作台剪纸直接装裱上墙"
                  onPick={(proj, layer) => void handleImportWorkbenchLayer(proj, layer)}
                  onCreateFromScratch={() =>
                    jumpToCreateFromScratch({ kind: 'gallery', label: '窗花剪纸展览墙' })
                  }
                  scratchLabel="从 0 开始剪一张新纸稿"
                  extraAction={
                    workbenchProjects.length > 1 ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleImportAllWorkbench()}
                        className="inline-flex items-center gap-1 rounded-md border border-[#f5b95b]/35 bg-[#f5b95b]/12 px-2 py-0.5 text-[10px] text-[#ffe1a6] hover:bg-[#f5b95b]/22 disabled:opacity-50"
                      >
                        <Layers className="h-3 w-3" />
                        全部上墙
                      </button>
                    ) : null
                  }
                />
              </div>
            )}
          </div>

          {/* 已展示剪纸清单（点击即 Zoom In 聚焦并修改该作品） */}
          <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {exhibitions.map((art) => (
              <div
                key={art.id}
                onClick={() => {
                  selectExhibition(art.id)
                  onFocusArtwork(art.id)
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.04] p-2 transition hover:border-[#f0b45c]/45 hover:bg-white/[0.09]"
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/15"
                  style={{ backgroundColor: art.hasPaperBacking ? '#f3ead8' : '#261d17' }}
                >
                  <img
                    src={art.imageDataUrl}
                    alt={art.name}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-[#fff2e2]">{art.name}</div>
                  <div className="text-[10.5px] text-[#e0cbb2]/60">
                    {FRAME_TONE_OPTIONS.find((f) => f.id === art.frameTone)?.label} ·{' '}
                    {art.hasPaperBacking ? '宣纸底' : '镂空直贴'} · 点击特写修改
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    removeExhibition(art.id)
                    showToast(`已取下「${art.name}」`)
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/5 text-[#e8b4ae] hover:bg-red-500/25 hover:text-red-200"
                  title="从展墙取下"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <button
            onClick={handleExportHtml}
            className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#ffe0c0]/18 bg-white/8 text-xs text-[#f6e8d6] transition hover:bg-white/15"
          >
            <Code2 className="h-3.5 w-3.5" />
            导出展览墙独立 HTML
          </button>
        </>
      )}
    </aside>
  )
}

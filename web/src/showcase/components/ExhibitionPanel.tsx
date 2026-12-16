/**
 * 窗花剪纸展览墙特写管理抽屉（ExhibitionPanel）。
 *
 * 定位：简洁、沉稳、高级感。
 * - 支持上传静态图片（PNG / JPG / SVG / 01 二值矩阵）或一键承接前序工作台作品；
 * - 每件展品装裱框严格按原图长宽比自适应；
 * - 支持导出展览墙独立离线 HTML。
 */

import { Code2, Frame, ImagePlus, Sparkles, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useActiveLayer } from '../../store/useProject'
import { downloadTextFile, exportExhibitionWallHtml } from '../export/HtmlExporter'
import { patternInputAdapter } from '../input/PatternInputAdapter'
import { useShowcaseStore } from '../store/useShowcaseStore'
import type { ExhibitionArtwork } from '../types'

interface Props {
  onCloseToOverview: () => void
}

export function ExhibitionPanel({ onCloseToOverview }: Props) {
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const addExhibition = useShowcaseStore((s) => s.addExhibition)
  const removeExhibition = useShowcaseStore((s) => s.removeExhibition)
  const showToast = useShowcaseStore((s) => s.showToast)
  const activeProjectLayer = useActiveLayer()

  const [hasPaperBacking, setHasPaperBacking] = useState(true)
  const [frameTone, setFrameTone] = useState<'walnut' | 'ebony' | 'gold'>('walnut')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    try {
      let added = 0
      for (const file of Array.from(files)) {
        const pat = await patternInputAdapter.normalize({ kind: 'file', file })
        const item: ExhibitionArtwork = {
          id: `ex_${Date.now().toString(36)}_${added}`,
          name: pat.name,
          imageDataUrl: pat.originalDataUrl,
          width: pat.width,
          height: pat.height,
          aspectRatio: pat.aspectRatio,
          hasPaperBacking,
          frameTone,
          createdAt: Date.now(),
        }
        addExhibition(item)
        added++
      }
      showToast(`已装裱 ${added} 件剪纸作品至展览墙`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入窗花图片失败')
    } finally {
      setBusy(false)
    }
  }

  const handleImportFromWorkspace = async () => {
    if (!activeProjectLayer) {
      showToast('前序工作台暂无剪纸图层，请先在「输入/变换/工作台」生成作品')
      return
    }
    setBusy(true)
    try {
      const pat = await patternInputAdapter.normalize({
        kind: 'project-layer',
        layer: activeProjectLayer,
      })
      addExhibition({
        id: `ex_ws_${Date.now().toString(36)}`,
        name: activeProjectLayer.name || '工作台剪纸',
        imageDataUrl: pat.originalDataUrl,
        width: pat.width,
        height: pat.height,
        aspectRatio: pat.aspectRatio,
        hasPaperBacking,
        frameTone,
        createdAt: Date.now(),
      })
      showToast('已将当前工作台剪纸装裱上墙')
    } catch {
      showToast('导入工作台剪纸失败')
    } finally {
      setBusy(false)
    }
  }

  const handleExportHtml = () => {
    const html = exportExhibitionWallHtml(exhibitions)
    downloadTextFile(html, '窗花剪纸展览墙.html')
    showToast('已导出窗花展览墙独立 HTML')
  }

  return (
    <aside className="pointer-events-auto absolute bottom-5 left-5 z-20 flex max-h-[72vh] w-80 flex-col rounded-2xl border border-[#ffe0c0]/18 bg-[#16100d]/88 p-4 shadow-[0_18px_46px_rgba(0,0,0,0.58)] backdrop-blur-xl">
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

      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Frame className="h-4 w-4 text-[#f0b45c]" />
          <h3 className="font-serif-cn m-0 text-sm font-semibold tracking-wider text-[#ffebd0]">
            窗花剪纸展览墙
          </h3>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
            {exhibitions.length} 件
          </span>
        </div>
        <button
          onClick={onCloseToOverview}
          className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[#e6d4be] hover:bg-white/20"
          title="返回全景"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="m-0 mb-3 text-[11.5px] leading-relaxed text-[#e8d6c0]/70">
        装裱框体自动匹配图片长宽比，顶置画廊射灯昼夜保持柔和恒定照度，不影响纸雕灯夜景。
      </p>

      {/* 装裱配置 */}
      <div className="mb-3 flex flex-col gap-2 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.04] p-2.5">
        <div className="flex items-center justify-between text-[11px] text-[#e8d6c0]/80">
          <span>画框材质</span>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'walnut', label: '胡桃木' },
                { id: 'ebony', label: '乌木黑' },
                { id: 'gold', label: '鎏金边' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setFrameTone(opt.id)}
                className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                  frameTone === opt.id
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
          <span>衬底米白宣纸</span>
          <input
            type="checkbox"
            checked={hasPaperBacking}
            onChange={(e) => setHasPaperBacking(e.target.checked)}
            className="accent-[#df3f38]"
          />
        </label>
      </div>

      {/* 添加入口 */}
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          添加剪纸图
        </button>
        <button
          disabled={busy}
          onClick={() => void handleImportFromWorkspace()}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#ffe0c0]/18 bg-white/8 text-xs text-[#f6e8d6] hover:bg-white/15 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#f0b45c]" />
          导入工作台
        </button>
      </div>

      {/* 已上墙作品清单 */}
      <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {exhibitions.map((art) => (
          <div
            key={art.id}
            className="flex items-center gap-2.5 rounded-xl border border-[#ffe0c0]/10 bg-white/[0.04] p-2"
          >
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/15"
              style={{ backgroundColor: art.hasPaperBacking ? '#f2e8d8' : '#261d17' }}
            >
              <img src={art.imageDataUrl} alt={art.name} className="max-h-full max-w-full object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-[#fff2e2]">{art.name}</div>
              <div className="text-[10.5px] tabular-nums text-[#e0cbb2]/55">
                {art.width}×{art.height} · 比例 {art.aspectRatio.toFixed(2)}
              </div>
            </div>
            <button
              onClick={() => {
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
    </aside>
  )
}

/**
 * 「剪纸动起来」自适应 GIF 动图展板抽屉（AnimateBoardPanel）。
 *
 * 定位：简洁克制、高级质感，专为剪纸二创 `.gif` 动图集合打造。
 * - 支持多选导入 `.gif` 文件，自动探测每张 GIF 的真实分辨率与宽高比；
 * - 展板排版（3D 墙面与特写画廊双端同步）严格按实际 GIF 比例自适应调节；
 * - 支持一键导出「剪纸动起来」独立离线 HTML。
 */

import { Code2, Film, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { downloadTextFile, exportAnimatedBoardHtml } from '../export/HtmlExporter'
import { GifFramePlayer } from '../graphics/GifFramePlayer'
import { loadHtmlImage, readFileAsDataUrl } from '../input/PatternInputAdapter'
import { useShowcaseStore } from '../store/useShowcaseStore'
import type { AnimatedCutItem } from '../types'

interface Props {
  onCloseToOverview: () => void
}

/** 为内置程序化剪纸微动示例提供流畅的 2D Canvas 预览 */
function ProceduralMiniPreview({ item }: { item: AnimatedCutItem }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const player = new GifFramePlayer(item, 220)
    canvas.width = player.canvas.width
    canvas.height = player.canvas.height
    const ctx = canvas.getContext('2d')!
    let raf = 0
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / 1000
      player.update(0.016, t)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(player.canvas, 0, 0)
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      player.dispose()
    }
  }, [item])

  return <canvas ref={canvasRef} className="h-full w-full object-contain" />
}

export function AnimateBoardPanel({ onCloseToOverview }: Props) {
  const animations = useShowcaseStore((s) => s.animations)
  const addAnimation = useShowcaseStore((s) => s.addAnimation)
  const removeAnimation = useShowcaseStore((s) => s.removeAnimation)
  const showToast = useShowcaseStore((s) => s.showToast)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleGifFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    let added = 0
    for (const file of Array.from(files)) {
      try {
        const dataUrl = await readFileAsDataUrl(file)
        const img = await loadHtmlImage(dataUrl)
        const w = img.naturalWidth || 400
        const h = img.naturalHeight || 400
        addAnimation({
          id: `gif_${Date.now().toString(36)}_${added}`,
          name: file.name.replace(/\.[^.]+$/, '') || '动态剪纸',
          gifDataUrl: dataUrl,
          width: w,
          height: h,
          aspectRatio: w / h,
          createdAt: Date.now(),
        })
        added++
      } catch {
        // 跳过无法解析的文件
      }
    }
    if (added > 0) {
      showToast(`已添加 ${added} 件 GIF 动态剪纸至展板`)
    } else {
      showToast('未检测到可读取的 GIF 图像')
    }
  }

  const handleExportHtml = () => {
    const html = exportAnimatedBoardHtml(animations)
    downloadTextFile(html, '剪纸动起来展板.html')
    showToast('已导出「剪纸动起来」独立 HTML')
  }

  return (
    <aside className="pointer-events-auto flex max-h-full w-[380px] max-w-[92vw] flex-col rounded-2xl border border-[#ffe0c0]/18 bg-[#16100d]/90 p-4 shadow-[0_18px_46px_rgba(0,0,0,0.6)] backdrop-blur-xl">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".gif,image/gif"
        className="hidden"
        onChange={(e) => {
          void handleGifFiles(e.target.files)
          e.target.value = ''
        }}
      />

      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-[#e04840]" />
          <h3 className="font-serif-cn m-0 text-sm font-semibold tracking-wider text-[#ffebd0]">
            剪纸动起来 · GIF 展板
          </h3>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
            {animations.length} 件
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
        添加剪纸二创生成的 <code className="text-[#ffd8a8]">.gif</code> 动图，画板将按每张动图的实际宽高比自适应排版，并同步在 3D 展板上播放。
      </p>

      {/* 自适应宽高比柔性流式展板 */}
      <div className="flex flex-1 flex-wrap content-start gap-2.5 overflow-y-auto pr-0.5">
        {animations.map((item) => {
          const clampedRatio = Math.max(0.6, Math.min(1.8, item.aspectRatio || 1))
          const basisPx = Math.round(126 * clampedRatio)
          return (
            <div
              key={item.id}
              style={{ flex: `${clampedRatio.toFixed(2)} 1 ${basisPx}px` }}
              className="group relative flex min-w-[110px] max-w-[196px] flex-col overflow-hidden rounded-xl border border-[#ffe0c0]/14 bg-[#221914] transition hover:border-[#f0b45c]/45"
            >
              <div
                style={{ aspectRatio: `${item.width} / ${item.height}` }}
                className="relative flex max-h-40 w-full items-center justify-center overflow-hidden bg-[#f3eadb]"
              >
                {item.gifDataUrl ? (
                  <img
                    src={item.gifDataUrl}
                    alt={item.name}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ProceduralMiniPreview item={item} />
                )}

                <button
                  onClick={() => {
                    removeAnimation(item.id)
                    showToast(`已移除动图「${item.name}」`)
                  }}
                  className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-red-200 opacity-0 backdrop-blur-sm transition hover:bg-red-600 group-hover:opacity-100"
                  title="移除此动图"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                <span className="truncate text-[#f5e7d5]">{item.name}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-[#e0cbb2]/50">
                  {item.width}×{item.height}
                </span>
              </div>
            </div>
          )
        })}

        {animations.length === 0 && (
          <div className="w-full rounded-xl border border-dashed border-[#ffe0c0]/15 bg-white/[0.03] px-4 py-8 text-center text-xs text-[#d6c2ac]/60">
            暂无 GIF 动态剪纸，点击下方添加按钮上传 .gif
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          onClick={() => fileRef.current?.click()}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-xs font-medium text-white shadow-[0_4px_14px_rgba(206,46,40,0.38)] hover:brightness-110"
        >
          <Plus className="h-4 w-4" />
          添加 .gif 动图
        </button>
        <button
          onClick={handleExportHtml}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#ffe0c0]/18 bg-white/8 text-xs text-[#f6e8d6] hover:bg-white/15"
        >
          <Code2 className="h-3.5 w-3.5" />
          导出展板 HTML
        </button>
      </div>
    </aside>
  )
}

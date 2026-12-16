/**
 * 截图相机预览与本地保存弹窗（ScreenshotModal）。
 *
 * 点击 HUD 中的「截图相机」触发快门闪光并截取全画幅 PNG，
 * 在此弹窗中检视构图、自定义文件名后一键保存到本地。
 */

import { Camera, Download, X } from 'lucide-react'
import { useState } from 'react'
import { downloadDataUrl } from '../export/HtmlExporter'

interface Props {
  dataUrl: string | null
  timeLabel: string
  onClose: () => void
  onSaved: () => void
}

export function ScreenshotModal({ dataUrl, timeLabel, onClose, onSaved }: Props) {
  const [filename, setFilename] = useState(() => `剪纸工作室_${timeLabel.replace(':', '')}`)

  if (!dataUrl) return null

  const handleSave = () => {
    const safeName = (filename.trim() || '剪纸工作室截图').replace(/\.png$/i, '')
    downloadDataUrl(dataUrl, `${safeName}.png`)
    onSaved()
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex w-full max-w-3xl flex-col gap-4 rounded-2xl border border-[#ffe0c0]/20 bg-[#1a130f]/95 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#fae8d0]">
            <Camera className="h-4 w-4 text-[#e04840]" />
            <h3 className="font-serif-cn text-base tracking-wider">截图相机 · 全画幅成片预览</h3>
          </div>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[#e8d6c0] transition hover:bg-white/20"
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#ffe0c0]/15 bg-black/40">
          <img
            src={dataUrl}
            alt="工作室全画幅截图预览"
            className="max-h-[60vh] w-full object-contain"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex flex-1 items-center gap-2 text-xs text-[#e0cbb2]">
            <span className="shrink-0">保存文件名</span>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full rounded-lg border border-[#ffe0c0]/15 bg-white/5 px-3 py-1.5 text-xs text-[#fff4e6] outline-none focus:border-[#e04840]"
            />
            <span className="text-[#9e8c78]">.png</span>
          </label>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="rounded-lg border border-[#ffe0c0]/15 bg-white/5 px-4 py-2 text-xs text-[#e8d6c0] hover:bg-white/10"
            >
              重新取景
            </button>
            <button
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#df3f38] to-[#c22c26] px-5 py-2 text-xs font-medium text-white shadow-lg shadow-[#c22c26]/30 hover:brightness-110"
            >
              <Download className="h-3.5 w-3.5" />
              保存到本地
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

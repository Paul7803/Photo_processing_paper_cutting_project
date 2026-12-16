/**
 * 纸雕灯工作台特写抽屉（WorkbenchDrawer）。
 *
 * 展示当前陈列在原木工作台上的所有纸雕灯（「做了几个就摆几个」），
 * 支持点击任意一盏重新编辑光影与分层、导出独立交互 HTML、移除或新建纸雕灯。
 */

import { Code2, LampDesk, Pencil, Plus, Trash2, X } from 'lucide-react'
import { downloadTextFile, exportPaperCutLampHtml } from '../export/HtmlExporter'
import { FRAME_FINISH_PALETTE } from '../graphics/LampCompositor'
import { useShowcaseStore } from '../store/useShowcaseStore'
import type { PaperCutLamp } from '../types'

interface Props {
  onCloseToOverview: () => void
}

export function WorkbenchDrawer({ onCloseToOverview }: Props) {
  const lamps = useShowcaseStore((s) => s.lamps)
  const openLampCreator = useShowcaseStore((s) => s.openLampCreator)
  const removeLamp = useShowcaseStore((s) => s.removeLamp)
  const showToast = useShowcaseStore((s) => s.showToast)

  const handleExportHtml = async (lamp: PaperCutLamp) => {
    try {
      const html = await exportPaperCutLampHtml(lamp)
      downloadTextFile(html, `${lamp.name}_纸雕灯.html`)
      showToast(`已导出「${lamp.name}」独立交互 HTML`)
    } catch {
      showToast('导出纸雕灯 HTML 失败')
    }
  }

  return (
    <aside className="pointer-events-auto absolute bottom-5 right-5 z-20 flex max-h-[72vh] w-80 flex-col rounded-2xl border border-[#ffe0c0]/18 bg-[#16100d]/88 p-4 shadow-[0_18px_46px_rgba(0,0,0,0.58)] backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LampDesk className="h-4 w-4 text-[#f5b95b]" />
          <h3 className="font-serif-cn m-0 text-sm font-semibold tracking-wider text-[#ffebd0]">
            纸雕灯工作台
          </h3>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
            {lamps.length} 盏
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
        已制作的纸雕灯会实时摆放在工作台上，点击桌面灯体或下方列表即可进入精修。
      </p>

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
        {lamps.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#ffe0c0]/15 bg-white/[0.03] px-4 py-6 text-center text-xs text-[#d6c2ac]/60">
            工作台尚空，点击下方按钮制作你的第一盏立体纸雕灯
          </div>
        ) : (
          lamps.map((lamp) => {
            const finish = FRAME_FINISH_PALETTE[lamp.frameColor]
            return (
              <div
                key={lamp.id}
                className="group flex items-center justify-between gap-2.5 rounded-xl border border-[#ffe0c0]/12 bg-[#fff4e4]/[0.05] p-2.5 transition hover:border-[#f5b95b]/35 hover:bg-[#fff4e4]/[0.09]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
                      style={{ backgroundColor: finish.baseHex }}
                      title={`相框：${finish.label}`}
                    />
                    <span className="truncate text-xs font-medium text-[#fff2e2]">{lamp.name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#e0cbb2]/60">
                    <span>{lamp.layers.length} 层</span>
                    <span>·</span>
                    <span>{lamp.lighting.mode === 'interlayer' ? '夹层发光' : '背板主光'}</span>
                    <span>·</span>
                    <span>{finish.label}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => openLampCreator(lamp.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-[#f5e6d3] transition hover:bg-[#df3f38] hover:text-white"
                    title="编辑纸雕灯"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void handleExportHtml(lamp)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-[#f5e6d3] transition hover:bg-white/20"
                    title="导出独立 HTML"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      removeLamp(lamp.id)
                      showToast(`已从工作台收起「${lamp.name}」`)
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-[#e8b4ae] transition hover:bg-red-500/30 hover:text-red-200"
                    title="移除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>

      <button
        onClick={() => openLampCreator(null)}
        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-xs font-medium tracking-[0.08em] text-white shadow-[0_4px_14px_rgba(206,46,40,0.42)] transition hover:brightness-110"
      >
        <Plus className="h-4 w-4" />
        做个纸雕灯
      </button>
    </aside>
  )
}

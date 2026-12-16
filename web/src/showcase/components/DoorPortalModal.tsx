/**
 * 门外空间入口预留弹窗（DoorPortalModal）。
 *
 * 对应需求：「最后留一个门，点击后可以前往门外空间，这部分你需要先规划好位置，但是不用开发代码，我后续会进一步提需求。」
 * 已在后墙右侧完整规划实木门、黄铜门把与门侧暖光壁灯位置，并预留好跳转回调钩子。
 */

import { DoorOpen, Sparkles, X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  onBackToOverview: () => void
}

export function DoorPortalModal({ open, onClose, onBackToOverview }: Props) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#ffe0c0]/20 bg-[#1a130f]/95 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#fae8d0]">
            <DoorOpen className="h-5 w-5 text-[#f0b45c]" />
            <h3 className="font-serif-cn text-base tracking-widest">门外空间 · 入口预留</h3>
          </div>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[#e8d6c0] hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#d9c7b2]">
          已为工作室后墙右侧的实木门规划好「前往门外空间」的场景传送位点与视角动画。待后续明确门外庭院/市集/夜灯展陈需求后，可直接接入独立外部场景模块，无需改动现有室内结构。
        </p>

        <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#f0b45c]/20 bg-[#f0b45c]/10 px-3.5 py-2.5 text-[11.5px] text-[#f5ce92]">
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>扩展接口：StudioSceneEngine.onDoorClick → DoorPortalRouter</span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={() => {
              onClose()
              onBackToOverview()
            }}
            className="rounded-lg bg-gradient-to-b from-[#df3f38] to-[#c22c26] px-4 py-2 text-xs font-medium text-white hover:brightness-110"
          >
            返回工作室全景
          </button>
        </div>
      </div>
    </div>
  )
}

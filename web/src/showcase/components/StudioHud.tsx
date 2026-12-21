/**
 * 剪纸工作室顶部与右下角暖色毛玻璃 HUD（StudioHud）。
 *
 * 视觉风格延续 `paper-cut-studio.offline.html` 与设计效果图：
 * - 左上角：品牌标题 + 功能区导航（全景 / 纸雕灯工作台 / 窗花剪纸展览墙 / 剪纸动起来 / 后墙长卷 / 门外）；
 * - 右上角：可开关的 24 小时「时间」控制条（总开关 + 自动流动播放/暂停 + 日月渐变滑块）+ 工程存取、截图相机、HTML 导出、全屏切换；
 * - 右下角：作品计数概览卡片与「做个纸雕灯」主按钮。
 */

import {
  Camera,
  Clock,
  Code2,
  FolderOpen,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Save,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useWorkbenchProjects } from '../../store/useProject'
import { formatTimeMinutes } from '../engine/DayNightController'
import { useShowcaseStore } from '../store/useShowcaseStore'
import type { ShowcaseProjectSnapshot, StudioZone } from '../types'

interface Props {
  onSelectZone: (zone: StudioZone) => void
  onCaptureScreenshot: () => void
  onExportSubsceneHtml: (target: 'lamp' | 'gallery' | 'animate') => void
}

const NAV_ITEMS: Array<{ id: StudioZone; label: string }> = [
  { id: 'overview', label: '全景' },
  { id: 'paper', label: '桌面剪纸' },
  { id: 'workbench', label: '纸雕灯工作台' },
  { id: 'gallery', label: '窗花剪纸展览墙' },
  { id: 'animate', label: '剪纸动起来' },
  { id: 'frieze', label: '后墙长卷' },
  { id: 'door', label: '门外' },
]

export function StudioHud({ onSelectZone, onCaptureScreenshot, onExportSubsceneHtml }: Props) {
  const activeZone = useShowcaseStore((s) => s.activeZone)
  const outside = activeZone === 'door'
  const time = useShowcaseStore((s) => s.time)
  const lamps = useShowcaseStore((s) => s.lamps)
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const animations = useShowcaseStore((s) => s.animations)
  const workbenchProjects = useWorkbenchProjects()
  const immersive = useShowcaseStore((s) => s.immersive)

  const setTimeEnabled = useShowcaseStore((s) => s.setTimeEnabled)
  const setTimeAutoCycle = useShowcaseStore((s) => s.setTimeAutoCycle)
  const setTimeMinutes = useShowcaseStore((s) => s.setTimeMinutes)
  const openLampCreator = useShowcaseStore((s) => s.openLampCreator)
  const setImmersive = useShowcaseStore((s) => s.setImmersive)
  const exportSnapshot = useShowcaseStore((s) => s.exportSnapshot)
  const importSnapshot = useShowcaseStore((s) => s.importSnapshot)
  const showToast = useShowcaseStore((s) => s.showToast)

  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const hour = time.minutes / 60
  const isNight = time.enabled && (hour < 5.5 || hour > 19.0)

  const handleSaveProject = () => {
    const snapshot = exportSnapshot()
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `剪纸工作室展示工程_${formatTimeMinutes(time.minutes).replace(':', '')}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    showToast('展示工程已导出为 .json 文件')
  }

  const handleOpenProject = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const data = JSON.parse(text) as ShowcaseProjectSnapshot
      importSnapshot(data)
      showToast('已恢复剪纸工作室展示工程')
    } catch {
      showToast('工程文件格式无效，无法打开')
    }
  }

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          void handleOpenProject(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {/* 顶部 HUD（置于 flex 容器顶部，永不被下方功能抽屉遮挡） */}
      <div className="pointer-events-none flex shrink-0 flex-wrap items-start justify-between gap-3">
        {/* 左上角：品牌与区域导航 */}
        <div className="pointer-events-none flex flex-col gap-2">
          <div className="flex items-baseline gap-2.5 pl-1 drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
            <h2 className="font-serif-cn m-0 text-lg font-semibold tracking-[0.18em] text-[#faf2e8]">
              {outside ? '剪纸庭院' : '剪纸工作室'}
            </h2>
            <span className="text-sm font-light text-[#ffe8ce]/40">|</span>
            <span className="text-xs tracking-[0.08em] text-[#f6e8d6]/80">结果展示</span>
          </div>

          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-0.5 rounded-full border border-[#ffe0c0]/15 bg-[#18120f]/75 p-1 shadow-[0_8px_26px_rgba(0,0,0,0.36)] backdrop-blur-md">
            {outside ? (
              <button
                onClick={() => onSelectZone('overview')}
                className="rounded-full px-3 py-1.5 text-xs text-[#ffdfad] hover:bg-white/10"
              >
                ← 返回工作室
              </button>
            ) : (
              NAV_ITEMS.map((item) => {
                const active = activeZone === item.id
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectZone(item.id)}
                    className={`rounded-full px-3 py-1.5 text-xs transition ${
                      active
                        ? 'bg-gradient-to-b from-[#df3f38] to-[#c22c26] font-medium text-white shadow-[0_2px_10px_rgba(208,52,45,0.45)]'
                        : 'text-[#f0e0cc]/75 hover:bg-[#ffe6c8]/10 hover:text-[#faf2e8]'
                    }`}
                  >
                    {item.label}
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* 右上角：可开关 24 小时时间条 + 操作栏 */}
        <div className="pointer-events-none flex flex-col items-end gap-2">
          {/* 24 小时时间控制条 */}
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-[#ffe0c0]/15 bg-[#18120f]/78 px-3.5 py-1.5 shadow-[0_8px_26px_rgba(0,0,0,0.36)] backdrop-blur-md">
            {/* 时间总开关 */}
            <button
              onClick={() => setTimeEnabled(!time.enabled)}
              title={time.enabled ? '关闭 24 小时昼夜时间系统' : '开启 24 小时昼夜时间系统'}
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] transition ${
                time.enabled
                  ? 'bg-[#f5b95b]/20 text-[#ffe3a8]'
                  : 'bg-white/5 text-[#d8c4ae]/55 hover:text-[#f0e0cc]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>时间</span>
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  time.enabled ? 'bg-[#f5b95b] shadow-[0_0_6px_#f5b95b]' : 'bg-white/25'
                }`}
              />
            </button>

            <span className="min-w-[38px] text-xs font-semibold tabular-nums text-[#fff3e0]">
              {time.enabled ? formatTimeMinutes(time.minutes) : '恒定'}
            </span>

            {/* 自动按 24 小时流动开关 */}
            <button
              disabled={!time.enabled}
              onClick={() => setTimeAutoCycle(!time.autoCycle)}
              title={time.autoCycle ? '暂停时间流动' : '按 24 小时自动流逝'}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[#ffe8c8] transition hover:bg-white/20 disabled:opacity-35"
            >
              {time.autoCycle ? (
                <Pause className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3 translate-x-[0.5px]" />
              )}
            </button>

            {/* 日月渐变时间滑块 */}
            <div className="flex w-28 items-center sm:w-32">
              <input
                type="range"
                min={0}
                max={1439}
                step={1}
                disabled={!time.enabled}
                value={Math.floor(time.minutes)}
                onChange={(e) => {
                  setTimeAutoCycle(false)
                  setTimeMinutes(Number(e.target.value))
                }}
                aria-label="24小时昼夜光影时间"
                className={`studio-time-slider h-1 w-full cursor-pointer appearance-none rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-40 ${
                  isNight ? 'night' : ''
                }`}
              />
            </div>
          </div>

          {/* 工程存取 / 截图相机 / HTML 导出 / 全屏 */}
          <div className="pointer-events-none flex flex-wrap items-center justify-end gap-2">
            <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-[#ffe0c0]/15 bg-[#18120f]/75 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.34)] backdrop-blur-md">
              <button
                onClick={handleSaveProject}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
              >
                <Save className="h-3.5 w-3.5" />
                保存工程
              </button>
              <span className="h-3.5 w-px bg-[#ffe4c6]/15" />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                打开工程
              </button>
            </div>

            <div className="pointer-events-auto relative inline-flex items-center gap-0.5 rounded-full border border-[#ffe0c0]/15 bg-[#18120f]/75 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.34)] backdrop-blur-md">
              {!outside && (
                <>
                  <button
                    onClick={() => onSelectZone('overview')}
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    全景
                  </button>
                  <span className="h-3.5 w-px bg-[#ffe4c6]/15" />
                </>
              )}
              <button
                onClick={onCaptureScreenshot}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
              >
                <Camera className="h-3.5 w-3.5" />
                截图相机
              </button>
              <span className="h-3.5 w-px bg-[#ffe4c6]/15" />
              {!outside && (
                <>
                  <button
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    导出HTML
                  </button>
                  <span className="h-3.5 w-px bg-[#ffe4c6]/15" />
                </>
              )}
              <button
                onClick={() => setImmersive(!immersive)}
                title={immersive ? '退出全屏展示' : '沉浸全屏展示'}
                className="inline-flex items-center rounded-full px-2 py-1 text-xs text-[#f0e0cc]/80 transition hover:bg-[#ffe6c8]/10 hover:text-white"
              >
                {immersive ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>

              {!outside && exportMenuOpen && (
                <div className="absolute right-0 top-10 z-30 flex w-48 flex-col gap-1 rounded-xl border border-[#ffe0c0]/20 bg-[#1a130f]/95 p-1.5 shadow-2xl backdrop-blur-lg">
                  <button
                    onClick={() => {
                      setExportMenuOpen(false)
                      onExportSubsceneHtml('lamp')
                    }}
                    className="rounded-lg px-3 py-2 text-left text-xs text-[#f5e7d4] hover:bg-white/10"
                  >
                    纸雕灯交互展示 (.html)
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false)
                      onExportSubsceneHtml('gallery')
                    }}
                    className="rounded-lg px-3 py-2 text-left text-xs text-[#f5e7d4] hover:bg-white/10"
                  >
                    窗花展览墙 (.html)
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false)
                      onExportSubsceneHtml('animate')
                    }}
                    className="rounded-lg px-3 py-2 text-left text-xs text-[#f5e7d4] hover:bg-white/10"
                  >
                    剪纸动起来展板 (.html)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 右下角：工作室摘要卡片（置于 flex 底部安全区，在全景与门视角下显示） */}
      {activeZone === 'overview' && (
        <div className="pointer-events-none mt-auto flex justify-end">
          <div className="pointer-events-auto w-72 rounded-2xl border border-[#ffe0c0]/15 bg-[#140f0c]/85 p-3.5 shadow-[0_14px_36px_rgba(0,0,0,0.48)] backdrop-blur-lg">
            <p className="m-0 mb-2.5 text-[11.5px] leading-relaxed text-[#f0e0cc]/75">
              滚轮缩放、拖拽环视中式剪纸工作室；点击桌面纸张区域即可俯视桌面直接剪纸，或点击纸雕灯、展览墙、动态展板与木门进入特写。
            </p>
            <div className="mb-3 grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => onSelectZone('paper')}
                title="进入桌面剪纸工作台"
                className="flex flex-col gap-0.5 rounded-xl border border-[#ffe0c0]/10 bg-[#fff5e8]/5 px-2 py-2 text-left transition hover:border-[#f5b95b]/45 hover:bg-[#fff5e8]/10"
              >
                <span className="text-base font-semibold leading-tight tabular-nums text-[#ffe3a8]">
                  {workbenchProjects.length}
                </span>
                <span className="text-[10.5px] text-[#e8d6c0]/65">处理中</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectZone('workbench')}
                title="进入纸雕灯工作台"
                className="flex flex-col gap-0.5 rounded-xl border border-[#ffe0c0]/10 bg-[#fff5e8]/5 px-2 py-2 text-left transition hover:border-[#f5b95b]/45 hover:bg-[#fff5e8]/10"
              >
                <span className="text-base font-semibold leading-tight tabular-nums text-[#fff6ea]">
                  {lamps.length}
                </span>
                <span className="text-[10.5px] text-[#e8d6c0]/55">纸雕灯</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectZone('gallery')}
                title="进入窗花剪纸展览墙"
                className="flex flex-col gap-0.5 rounded-xl border border-[#ffe0c0]/10 bg-[#fff5e8]/5 px-2 py-2 text-left transition hover:border-[#f5b95b]/45 hover:bg-[#fff5e8]/10"
              >
                <span className="text-base font-semibold leading-tight tabular-nums text-[#fff6ea]">
                  {exhibitions.length}
                </span>
                <span className="text-[10.5px] text-[#e8d6c0]/55">窗花</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectZone('animate')}
                title="进入剪纸动起来展板"
                className="flex flex-col gap-0.5 rounded-xl border border-[#ffe0c0]/10 bg-[#fff5e8]/5 px-2 py-2 text-left transition hover:border-[#f5b95b]/45 hover:bg-[#fff5e8]/10"
              >
                <span className="text-base font-semibold leading-tight tabular-nums text-[#fff6ea]">
                  {animations.length}
                </span>
                <span className="text-[10.5px] text-[#e8d6c0]/55">动图</span>
              </button>
            </div>
            <button
              onClick={() => openLampCreator(null)}
              className="h-9 w-full rounded-xl bg-gradient-to-b from-[#df3f38] to-[#c42d27] text-xs font-medium tracking-[0.08em] text-white shadow-[0_4px_14px_rgba(206,46,40,0.42)] transition hover:brightness-110 active:scale-[0.99]"
            >
              做个纸雕灯
            </button>
          </div>
        </div>
      )}
    </>
  )
}

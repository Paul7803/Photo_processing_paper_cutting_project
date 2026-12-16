/**
 * 第四阶段「结果展示 · 剪纸工作室」（ShowcaseStage）。
 *
 * 将原有的简易 3D 灯箱与帧播放器重构为完整的中式剪纸工作室展示系统：
 * - 挂载 `StudioSceneEngine` 原生 Three.js 室内光影工作坊；
 * - 协调三大功能区（纸雕灯工作台 / 窗花剪纸展览墙 / 剪纸动起来）与预留「门外」入口；
 * - 联动 24 小时平滑昼夜时间系统、全画幅截图相机、单场景独立 HTML 导出与沉浸全屏。
 */

import { useEffect, useRef, useState } from 'react'
import { AnimateBoardPanel } from '../showcase/components/AnimateBoardPanel'
import { DoorPortalModal } from '../showcase/components/DoorPortalModal'
import { ExhibitionPanel } from '../showcase/components/ExhibitionPanel'
import { LampCreatorModal } from '../showcase/components/LampCreatorModal'
import { ScreenshotModal } from '../showcase/components/ScreenshotModal'
import { StudioHud } from '../showcase/components/StudioHud'
import { WorkbenchDrawer } from '../showcase/components/WorkbenchDrawer'
import { formatTimeMinutes } from '../showcase/engine/DayNightController'
import { StudioSceneEngine } from '../showcase/engine/StudioSceneEngine'
import {
  downloadTextFile,
  exportAnimatedBoardHtml,
  exportExhibitionWallHtml,
  exportPaperCutLampHtml,
} from '../showcase/export/HtmlExporter'
import { useShowcaseStore } from '../showcase/store/useShowcaseStore'
import type { StudioZone } from '../showcase/types'

export function ShowcaseStage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<StudioSceneEngine | null>(null)

  const [bootReady, setBootReady] = useState(false)
  const [flashActive, setFlashActive] = useState(false)
  const [webglError, setWebglError] = useState<string | null>(null)

  const activeZone = useShowcaseStore((s) => s.activeZone)
  const time = useShowcaseStore((s) => s.time)
  const lamps = useShowcaseStore((s) => s.lamps)
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const selectedExhibitionId = useShowcaseStore((s) => s.selectedExhibitionId)
  const animations = useShowcaseStore((s) => s.animations)
  const lampCreatorOpen = useShowcaseStore((s) => s.lampCreatorOpen)
  const doorModalOpen = useShowcaseStore((s) => s.doorModalOpen)
  const screenshotDataUrl = useShowcaseStore((s) => s.screenshotDataUrl)
  const immersive = useShowcaseStore((s) => s.immersive)
  const toastMessage = useShowcaseStore((s) => s.toastMessage)

  const setActiveZone = useShowcaseStore((s) => s.setActiveZone)
  const openLampCreator = useShowcaseStore((s) => s.openLampCreator)
  const selectExhibition = useShowcaseStore((s) => s.selectExhibition)
  const setDoorModalOpen = useShowcaseStore((s) => s.setDoorModalOpen)
  const setScreenshotDataUrl = useShowcaseStore((s) => s.setScreenshotDataUrl)
  const setTimeMinutes = useShowcaseStore((s) => s.setTimeMinutes)
  const showToast = useShowcaseStore((s) => s.showToast)

  // 初始化 3D 工作室引擎
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let engine: StudioSceneEngine
    try {
      engine = new StudioSceneEngine(container, {
        onZoneFocus: (zone) => setActiveZone(zone),
        onLampClick: (lampId) => openLampCreator(lampId),
        onExhibitionClick: (exId) => selectExhibition(exId),
        onDoorClick: () => setDoorModalOpen(true),
        onTimeAutoAdvance: (nextMinutes) => setTimeMinutes(nextMinutes),
        onReady: () => setBootReady(true),
      })
    } catch {
      setWebglError('当前浏览器环境无法初始化 WebGL 3D 工作室场景')
      return
    }

    engineRef.current = engine
    return () => {
      engine.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 打开纸雕灯独立 3D 工坊弹窗时暂停背景工作室渲染，避免双 WebGL 抢占主线程
  useEffect(() => {
    engineRef.current?.setPaused(lampCreatorOpen)
  }, [lampCreatorOpen])

  // 同步 24 小时时间系统到 3D 场景
  useEffect(() => {
    engineRef.current?.setTimeState(
      time.enabled,
      time.autoCycle,
      time.minutes,
      time.minutesPerSecond,
    )
  }, [time.enabled, time.autoCycle, time.minutes, time.minutesPerSecond])

  // 同步工作台纸雕灯陈列
  useEffect(() => {
    void engineRef.current?.syncLamps(lamps)
  }, [lamps])

  // 同步展览墙静态窗花与选中高亮
  useEffect(() => {
    void engineRef.current?.syncExhibitions(exhibitions)
  }, [exhibitions])

  useEffect(() => {
    engineRef.current?.setSelectedExhibition(selectedExhibitionId)
  }, [selectedExhibitionId])

  // 同步「剪纸动起来」GIF 展板
  useEffect(() => {
    engineRef.current?.syncAnimations(animations)
  }, [animations])

  const handleSelectZone = (zone: StudioZone) => {
    setActiveZone(zone)
    engineRef.current?.focusZone(zone)
    if (zone === 'door') {
      setDoorModalOpen(true)
    } else {
      setDoorModalOpen(false)
    }
  }

  const handleCaptureScreenshot = () => {
    const engine = engineRef.current
    if (!engine) return
    setFlashActive(true)
    window.setTimeout(() => setFlashActive(false), 140)
    const png = engine.captureScreenshot()
    setScreenshotDataUrl(png)
  }

  const handleExportSubsceneHtml = async (target: 'lamp' | 'gallery' | 'animate') => {
    if (target === 'lamp') {
      const lamp = lamps[0]
      if (!lamp) {
        showToast('请先制作并保存至少一盏纸雕灯再导出')
        return
      }
      const html = await exportPaperCutLampHtml(lamp)
      downloadTextFile(html, `${lamp.name}_纸雕灯.html`)
      showToast(`已导出「${lamp.name}」独立交互 HTML`)
    } else if (target === 'gallery') {
      const html = exportExhibitionWallHtml(exhibitions)
      downloadTextFile(html, '窗花剪纸展览墙.html')
      showToast('已导出窗花剪纸展览墙独立 HTML')
    } else {
      const html = exportAnimatedBoardHtml(animations)
      downloadTextFile(html, '剪纸动起来展板.html')
      showToast('已导出「剪纸动起来」动态展板独立 HTML')
    }
  }

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#18120e] text-sm text-[#e0cbb2]">
        {webglError}
      </div>
    )
  }

  return (
    <div
      className={
        immersive
          ? 'fixed inset-0 z-40 overflow-hidden bg-[#1a120d]'
          : 'relative h-full w-full overflow-hidden bg-[#1a120d]'
      }
    >
      {/* 3D 场景主画布 */}
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* 电影感微暗角 */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            'radial-gradient(115% 105% at 50% 50%, transparent 62%, rgba(12, 7, 4, 0.34) 100%)',
        }}
      />

      {/* 截图快门白闪 */}
      <div
        className={`pointer-events-none absolute inset-0 z-40 bg-[#fff9ee] transition-opacity ${
          flashActive ? 'opacity-70 duration-75' : 'opacity-0 duration-300'
        }`}
      />

      {/* 首次加载暖光过场 */}
      {!bootReady && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[#1a120d] text-xs tracking-widest text-[#efd9bc]">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#ffd4a0]/25 border-t-[#e4463f]" />
          <span>正在布置中式剪纸工作室光影场景…</span>
        </div>
      )}

      {/* 工作室毛玻璃 HUD 与三大功能区特写抽屉（采用纵向 Flex 布局，确保抽屉永不遮挡顶部 HUD） */}
      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-3 p-4 sm:p-5">
        <StudioHud
          onSelectZone={handleSelectZone}
          onCaptureScreenshot={handleCaptureScreenshot}
          onExportSubsceneHtml={(target) => void handleExportSubsceneHtml(target)}
        />

        {activeZone === 'workbench' && (
          <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-end">
            <WorkbenchDrawer onCloseToOverview={() => handleSelectZone('overview')} />
          </div>
        )}
        {activeZone === 'gallery' && (
          <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-start">
            <ExhibitionPanel
              onCloseToOverview={() => handleSelectZone('overview')}
              onFocusArtwork={(id) => engineRef.current?.focusExhibitionArtwork(id)}
              onResetGalleryCamera={() => engineRef.current?.focusZone('gallery')}
            />
          </div>
        )}
        {activeZone === 'animate' && (
          <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-end">
            <AnimateBoardPanel onCloseToOverview={() => handleSelectZone('overview')} />
          </div>
        )}
      </div>

      {/* 纸雕灯制作工坊模态框 */}
      <LampCreatorModal />

      {/* 截图相机预览与本地保存 */}
      <ScreenshotModal
        dataUrl={screenshotDataUrl}
        timeLabel={formatTimeMinutes(time.minutes)}
        onClose={() => setScreenshotDataUrl(null)}
        onSaved={() => showToast('高清全画幅截图已保存到本地')}
      />

      {/* 门外空间预留入口 */}
      <DoorPortalModal
        open={doorModalOpen}
        onClose={() => setDoorModalOpen(false)}
        onBackToOverview={() => handleSelectZone('overview')}
      />

      {/* 居中轻量 Toast */}
      <div
        className={`pointer-events-none absolute bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[#ffdab2]/25 bg-[#18110d]/90 px-4 py-2 text-xs text-[#fbead5] shadow-xl backdrop-blur-md transition-all duration-300 ${
          toastMessage ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
        }`}
      >
        {toastMessage}
      </div>
    </div>
  )
}

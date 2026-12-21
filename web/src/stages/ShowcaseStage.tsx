/**
 * 第四阶段「结果展示 · 剪纸工作室」（ShowcaseStage）。
 *
 * 将原有的简易 3D 灯箱与帧播放器重构为完整的中式剪纸工作室展示系统：
 * - 挂载 `StudioSceneEngine` 原生 Three.js 室内光影工作坊；
 * - 协调三大功能区（纸雕灯工作台 / 窗花剪纸展览墙 / 剪纸动起来）与可漫游的剪纸庭院；
 * - 联动 24 小时平滑昼夜时间系统、全画幅截图相机、单场景独立 HTML 导出与沉浸全屏。
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimateBoardPanel } from '../showcase/components/AnimateBoardPanel'
import { OutdoorHud, type GardenEditor } from '../showcase/outdoor/OutdoorHud'
import { ExhibitionPanel } from '../showcase/components/ExhibitionPanel'
import { LampCreatorModal } from '../showcase/components/LampCreatorModal'
import { ScreenshotModal } from '../showcase/components/ScreenshotModal'
import { StudioHud } from '../showcase/components/StudioHud'
import { WorkbenchDrawer } from '../showcase/components/WorkbenchDrawer'
import { WorkbenchStage } from './WorkbenchStage'
import { formatTimeMinutes } from '../showcase/engine/DayNightController'
import { StudioSceneEngine, type PaperSurfaceRect, type StudioBootProgress } from '../showcase/engine/StudioSceneEngine'
import {
  downloadTextFile,
  exportAnimatedBoardHtml,
  exportExhibitionWallHtml,
  exportPaperCutLampHtml,
} from '../showcase/export/HtmlExporter'
import { useShowcaseStore } from '../showcase/store/useShowcaseStore'
import type { StudioZone } from '../showcase/types'
import { useActiveLayer } from '../store/useProject'

export function ShowcaseStage({ active = true }: { active?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<StudioSceneEngine | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active

  const [editor, setEditor] = useState<GardenEditor>(null)
  const placement = useRef<Extract<GardenEditor, { kind: 'place' }> | null>(null)
  const garden = useShowcaseStore((s) => s.outdoor)
  const pendingGardenEditor = useShowcaseStore((s) => s.pendingGardenEditor)
  const setPendingGardenEditor = useShowcaseStore((s) => s.setPendingGardenEditor)
  const lastFocusedZoneRef = useRef<StudioZone | null>(null)
  const [bootReady, setBootReady] = useState(false)
  const [overlayVisible, setOverlayVisible] = useState(true)
  const [bootProgress, setBootProgress] = useState<StudioBootProgress>({
    percent: 5,
    stage: '正在初始化 3D 渲染画布…',
  })
  const bootReadyRef = useRef(false)
  bootReadyRef.current = bootReady

  useEffect(() => {
    if (!bootReady) return
    const timer = window.setTimeout(() => setOverlayVisible(false), 320)
    return () => window.clearTimeout(timer)
  }, [bootReady])
  const [flashActive, setFlashActive] = useState(false)
  const [webglError, setWebglError] = useState<string | null>(null)
  const [paperSurface, setPaperSurface] = useState<PaperSurfaceRect | null>(null)

  const activeLayer = useActiveLayer()
  const activeZone = useShowcaseStore((s) => s.activeZone)
  const time = useShowcaseStore((s) => s.time)
  const lamps = useShowcaseStore((s) => s.lamps)
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const selectedExhibitionId = useShowcaseStore((s) => s.selectedExhibitionId)
  const animations = useShowcaseStore((s) => s.animations)
  const lampCreatorOpen = useShowcaseStore((s) => s.lampCreatorOpen)
  const outside = activeZone === 'door'
  const paperMode = activeZone === 'paper'
  const screenshotDataUrl = useShowcaseStore((s) => s.screenshotDataUrl)
  const immersive = useShowcaseStore((s) => s.immersive)
  const toastMessage = useShowcaseStore((s) => s.toastMessage)

  const setActiveZone = useShowcaseStore((s) => s.setActiveZone)
  const openLampCreator = useShowcaseStore((s) => s.openLampCreator)
  const selectExhibition = useShowcaseStore((s) => s.selectExhibition)
  const setScreenshotDataUrl = useShowcaseStore((s) => s.setScreenshotDataUrl)
  const setTimeMinutes = useShowcaseStore((s) => s.setTimeMinutes)
  const showToast = useShowcaseStore((s) => s.showToast)

  // 异步分步初始化 3D 工作室引擎：先让浏览器绘制加载动画，再分阶段构建场景与着色器
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let cancelled = false
    let timerId = 0

    const rafId = requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return

        let engine: StudioSceneEngine
        try {
          engine = new StudioSceneEngine(container, {
            onZoneFocus: (zone) => {
              lastFocusedZoneRef.current = zone
              setActiveZone(zone)
            },
            onLampClick: (lampId) => openLampCreator(lampId),
            onExhibitionClick: (exId) => selectExhibition(exId),
            onGardenMessage: showToast,
            onGardenPick: (pick) => {
              if (pick.kind === 'door') {
                handleSelectZone('overview')
              } else if (pick.kind === 'ground') {
                const draft = placement.current?.draft
                if (!draft) return
                const state = useShowcaseStore.getState()
                const actors = state.outdoor.actors.filter((a) => a.id !== draft.id)
                state.setOutdoor({ ...state.outdoor, actors: [...actors, { ...draft, ...pick.at }] })
                setEditor(null)
              } else setEditor(pick)
            },
            onTimeAutoAdvance: (nextMinutes) => setTimeMinutes(nextMinutes),
            onProgress: (progress) => {
              if (!cancelled) setBootProgress(progress)
            },
            onPaperSurfaceChange: (rect) => {
              if (!cancelled) setPaperSurface(rect)
            },
            onReady: () => {
              if (!cancelled) {
                bootReadyRef.current = true
                setBootReady(true)
              }
            },
          })
        } catch (error) {
          console.error(error)
          if (!cancelled) setWebglError('当前浏览器环境无法初始化 WebGL 3D 工作室场景')
          return
        }

        engineRef.current = engine
        const state = useShowcaseStore.getState()
        lastFocusedZoneRef.current = state.activeZone
        engine.setPaused(!activeRef.current || state.lampCreatorOpen)
        void engine.boot({
          garden: state.outdoor,
          lamps: state.lamps,
          exhibitions: state.exhibitions,
          animations: state.animations,
          selectedExhibitionId: state.selectedExhibitionId,
          activeZone: state.activeZone,
          time: state.time,
          outdoor: {
            active: state.activeZone === 'door',
            blocked: !activeRef.current,
            placing: false,
          },
        })
      }, 0)
    })

    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
      window.clearTimeout(timerId)
      engineRef.current?.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 切离第 4 步或打开纸雕灯独立 3D 工坊弹窗时暂停主工作室渲染循环（后台 0 占用）
  useEffect(() => {
    engineRef.current?.setPaused(!active || lampCreatorOpen)
  }, [active, lampCreatorOpen, bootReady])

  useEffect(() => {
    if (!bootReadyRef.current) return
    engineRef.current?.syncGarden(garden)
    setEditor(null)
  }, [garden])

  useLayoutEffect(() => {
    placement.current = editor?.kind === 'place' ? editor : null
    engineRef.current?.setOutdoor(
      outside,
      !active || !!screenshotDataUrl || (!!editor && !placement.current),
      !!placement.current,
    )
  }, [active, outside, editor, screenshotDataUrl, bootReady])

  // 切换阶段、打开工程或从工作台返回下游场景时，自动将 3D 相机对焦到目标区域
  useEffect(() => {
    if (!active || !bootReadyRef.current) return
    if (activeZone !== 'paper') setPaperSurface(null)
    if (
      activeZone === 'frieze' ||
      activeZone === 'paper' ||
      lastFocusedZoneRef.current !== activeZone
    ) {
      lastFocusedZoneRef.current = activeZone
      engineRef.current?.focusZone(activeZone)
    }
  }, [activeZone, active, bootReady])

  // 从「从 0 开始剪纸」返回庭院时，自动重新打开对应的院墙或院中小人编辑面板
  useEffect(() => {
    if (!active || !outside || !pendingGardenEditor) return
    setEditor(pendingGardenEditor)
    setPendingGardenEditor(null)
  }, [active, outside, pendingGardenEditor, setPendingGardenEditor])

  // 同步 24 小时时间系统到 3D 场景
  useEffect(() => {
    if (!bootReadyRef.current) return
    engineRef.current?.setTimeState(time.enabled, time.autoCycle, time.minutes, time.minutesPerSecond)
  }, [time.enabled, time.autoCycle, time.minutes, time.minutesPerSecond])

  // 同步工作台纸雕灯陈列
  useEffect(() => {
    if (!bootReadyRef.current) return
    void engineRef.current?.syncLamps(lamps)
  }, [lamps])

  // 同步展览墙静态窗花与选中高亮
  useEffect(() => {
    if (!bootReadyRef.current) return
    void engineRef.current?.syncExhibitions(exhibitions)
  }, [exhibitions])

  useEffect(() => {
    if (!bootReadyRef.current) return
    engineRef.current?.setSelectedExhibition(selectedExhibitionId)
  }, [selectedExhibitionId])

  // 同步「剪纸动起来」GIF 展板
  useEffect(() => {
    if (!bootReadyRef.current) return
    engineRef.current?.syncAnimations(animations)
  }, [animations])

  // 将当前编辑的活动剪纸图层同步到 3D 工作室桌面切割垫（返回全景所见即所得）
  useEffect(() => {
    if (!bootReady) return
    void engineRef.current?.syncActivePaper(
      activeLayer
        ? {
            maskDataUrl: activeLayer.maskDataUrl,
            paperColor: activeLayer.paperColor,
            offsetX: activeLayer.offsetX,
            offsetY: activeLayer.offsetY,
          }
        : null,
    )
  }, [
    bootReady,
    activeLayer?.maskDataUrl,
    activeLayer?.paperColor,
    activeLayer?.offsetX,
    activeLayer?.offsetY,
  ])

  const handleSelectZone = (zone: StudioZone) => {
    setEditor(null)
    if (zone !== 'paper') setPaperSurface(null)
    lastFocusedZoneRef.current = zone
    setActiveZone(zone)
    engineRef.current?.focusZone(zone)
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
          background: 'radial-gradient(115% 105% at 50% 50%, transparent 62%, rgba(12, 7, 4, 0.34) 100%)',
        }}
      />

      {/* 截图快门白闪 */}
      <div
        className={`pointer-events-none absolute inset-0 z-40 bg-[#fff9ee] transition-opacity ${
          flashActive ? 'opacity-70 duration-75' : 'opacity-0 duration-300'
        }`}
      />

      {/* 首次加载暖光过场与分阶段进度条（淡出后彻底卸载，避免残留上层动画图层） */}
      {overlayVisible && (
        <div
          aria-hidden={bootReady}
          className={`absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#1a120d] px-6 transition-opacity duration-300 ${
            bootReady ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <div className="relative flex h-12 w-12 items-center justify-center">
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-[#ffd4a0]/20 border-t-[#e4463f]" />
            <div className="h-6 w-6 animate-pulse rounded-full bg-[#e4463f]/25" />
          </div>
          <div className="flex flex-col items-center gap-1.5 text-center">
            <span className="font-serif-cn text-sm tracking-[0.2em] text-[#fdebd3]">中式剪纸工作室</span>
            <span className="text-xs tracking-wider text-[#d9bfa1]">{bootProgress.stage}</span>
          </div>
          <div className="flex w-60 max-w-full flex-col gap-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#c8102e] to-[#f0a85b] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.min(100, Math.max(5, bootProgress.percent))}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#9c8876]">
              <span>首次载入后再次切换将即时响应</span>
              <span>{bootProgress.percent}%</span>
            </div>
          </div>
        </div>
      )}

      {/* 工作室毛玻璃 HUD 与三大功能区特写抽屉（采用纵向 Flex 布局，确保抽屉永不遮挡顶部 HUD） */}
      {!paperMode && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-3 p-4 sm:p-5">
          <StudioHud
            onSelectZone={handleSelectZone}
            onCaptureScreenshot={handleCaptureScreenshot}
            onExportSubsceneHtml={(target) => void handleExportSubsceneHtml(target)}
          />

          {outside && <OutdoorHud editor={editor} setEditor={setEditor} />}
          {!outside && activeZone === 'workbench' && (
            <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-end">
              <WorkbenchDrawer onCloseToOverview={() => handleSelectZone('overview')} />
            </div>
          )}
          {!outside && activeZone === 'gallery' && (
            <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-start">
              <ExhibitionPanel
                onCloseToOverview={() => handleSelectZone('overview')}
                onFocusArtwork={(id) => engineRef.current?.focusExhibitionArtwork(id)}
                onResetGalleryCamera={() => engineRef.current?.focusZone('gallery')}
              />
            </div>
          )}
          {!outside && activeZone === 'animate' && (
            <div className="pointer-events-none flex min-h-0 flex-1 items-end justify-end">
              <AnimateBoardPanel onCloseToOverview={() => handleSelectZone('overview')} />
            </div>
          )}
        </div>
      )}

      {/* 桌面剪纸：不使用独立卡片外框，2D 纸稿与工具直接贴合在 3D 桌面自带的切割垫上 */}
      {!outside && paperMode && (
        <WorkbenchStage
          surfaceRect={paperSurface}
          onSurfacePan={(dx, dy) => engineRef.current?.panPaperView(dx, dy) ?? null}
          onSurfaceZoom={(factor, cx, cy) => engineRef.current?.zoomPaperView(factor, cx, cy) ?? null}
          onSurfaceReset={() => engineRef.current?.resetPaperView() ?? null}
          onExit={() => handleSelectZone('overview')}
        />
      )}

      {/* 纸雕灯制作工坊模态框 */}
      <LampCreatorModal />

      {/* 截图相机预览与本地保存 */}
      <ScreenshotModal
        dataUrl={screenshotDataUrl}
        timeLabel={formatTimeMinutes(time.minutes)}
        onClose={() => setScreenshotDataUrl(null)}
        onSaved={() => showToast('高清全画幅截图已保存到本地')}
      />

      {bootReady && (
        <div key={String(outside)} className="garden-fade pointer-events-none absolute inset-0 z-30" />
      )}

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

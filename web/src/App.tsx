import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Copy, Layers, Pencil, Plus, Trash2, X } from 'lucide-react'
import { api } from './api/client'
import { Stepper } from './components/Stepper'
import { sourceKindLabel, WorkbenchThumb } from './components/WorkbenchThumb'
import { returnToDownstreamTarget } from './lib/downstreamNav'
import { parseProjectJson } from './lib/projectFile'
import { InputStage } from './stages/InputStage'
import { useShowcaseStore } from './showcase/store/useShowcaseStore'
import { getPrimaryLayer, useProject } from './store/useProject'
import type { HealthResponse } from './types/project'

const ShowcaseStage = lazy(() =>
  import('./stages/ShowcaseStage').then((m) => ({ default: m.ShowcaseStage })),
)
const ExportStage = lazy(() =>
  import('./stages/ExportStage').then((m) => ({ default: m.ExportStage })),
)

function StageFallback({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#140f0c] text-xs tracking-wider text-[#d6c2ac]">
      <div className="flex items-center gap-2.5 rounded-full border border-[#ffe0c0]/15 bg-[#1b1410]/90 px-4 py-2 shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#f5b95b]/30 border-t-[#f5b95b]" />
        <span>{label}</span>
      </div>
    </div>
  )
}

export default function App() {
  const step = useProject((s) => s.step)
  const projects = useProject((s) => s.projects)
  const activeProjectId = useProject((s) => s.activeProjectId)
  const activeProject = useProject((s) => s.project)
  const returnTarget = useProject((s) => s.returnTarget)
  const busy = useProject((s) => s.busy)
  const error = useProject((s) => s.error)
  const setError = useProject((s) => s.setError)
  const setReturnTarget = useProject((s) => s.setReturnTarget)
  const selectProject = useProject((s) => s.selectProject)
  const renameProject = useProject((s) => s.renameProject)
  const duplicateProject = useProject((s) => s.duplicateProject)
  const removeProject = useProject((s) => s.removeProject)
  const startNewWork = useProject((s) => s.startNewWork)
  const clearAllProjects = useProject((s) => s.clearAllProjects)
  const importProject = useProject((s) => s.importProject)

  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [showcaseMounted, setShowcaseMounted] = useState(step === 'showcase')
  const [trayOpen, setTrayOpen] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const importInputRef = useRef<HTMLInputElement>(null)
  const trayRef = useRef<HTMLDivElement>(null)

  if (step === 'showcase' && !showcaseMounted) {
    setShowcaseMounted(true)
  }

  useEffect(() => {
    api
      .health()
      .then(setHealth)
      .catch(() => setHealth(null))
  }, [])

  useEffect(() => {
    if (!trayOpen) {
      setConfirmClear(false)
      setRenamingId(null)
      return
    }
    const onPointerDown = (e: MouseEvent) => {
      if (trayRef.current && !trayRef.current.contains(e.target as Node)) {
        setTrayOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrayOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [trayOpen])

  const handleImportProjectFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    try {
      const project = parseProjectJson(await file.text())
      const showcase = useShowcaseStore.getState()
      showcase.closeLampCreator()
      showcase.setActiveZone('paper')
      importProject(project)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  const activeLayer = getPrimaryLayer(activeProject)

  const submitRename = () => {
    if (renamingId && renameText.trim()) {
      renameProject(renamingId, renameText.trim())
    }
    setRenamingId(null)
  }

  return (
    <div className="flex h-screen flex-col bg-[#140f0c] text-[#f5eadc]">
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#ffe0c0]/12 bg-[#17110e]/95 px-4 py-2 shadow-[0_6px_22px_rgba(0,0,0,0.38)] backdrop-blur-md">
        {/* 左侧品牌标题 */}
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-b from-[#df3f38] to-[#b5221d] font-serif-cn text-xs font-semibold text-[#fff5e6] shadow-[0_2px_8px_rgba(208,52,45,0.45)]"
          >
            剪
          </span>
          <h1 className="font-serif-cn text-base font-semibold tracking-[0.16em] text-[#faf2e8]">
            剪纸工作台
          </h1>
        </div>

        {/* 中央胶囊流程导航 */}
        <div className="flex items-center justify-center">
          <Stepper />
        </div>

        {/* 右侧：工作台作品栈、后端状态与导入/新建 */}
        <div className="flex items-center gap-2 text-xs">
          {/* 工作台多作品切换器 */}
          <div ref={trayRef} className="relative">
            <button
              type="button"
              onClick={() => setTrayOpen((v) => !v)}
              title="查看并切换工作台中所有正在处理的剪纸"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition ${
                trayOpen
                  ? 'border-[#f5b95b]/60 bg-[#f5b95b]/16 text-[#fff5e4]'
                  : 'border-[#ffe0c0]/16 bg-[#fff4e4]/[0.06] text-[#f0e0cc] hover:border-[#f5b95b]/40 hover:bg-[#fff4e4]/[0.11]'
              }`}
            >
              {activeLayer ? (
                <WorkbenchThumb
                  maskDataUrl={activeLayer.maskDataUrl}
                  paperColor={activeLayer.paperColor}
                  alt={activeProject.meta.name}
                  className="h-4 w-4 rounded-sm p-[1px]"
                />
              ) : (
                <Layers className="h-3.5 w-3.5 text-[#f5b95b]" />
              )}
              <span className="max-w-[112px] truncate">
                {projects.length > 0 ? activeProject.meta.name : '工作台作品'}
              </span>
              <span className="rounded-full bg-[#c8102e]/85 px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-white">
                {projects.length}
              </span>
            </button>

            {trayOpen && (
              <div className="absolute right-0 z-50 mt-2 flex w-80 max-w-[92vw] flex-col rounded-2xl border border-[#ffe0c0]/18 bg-[#18120f]/96 p-3 shadow-[0_20px_50px_rgba(0,0,0,0.72)] backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="font-serif-cn text-xs font-semibold tracking-wider text-[#ffebd0]">
                      处理中的剪纸
                    </span>
                    <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
                      {projects.length} 张
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTrayOpen(false)
                      startNewWork({ returnTarget: null })
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[#c8102e] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#a50e26]"
                  >
                    <Plus className="h-3 w-3" />
                    新建剪纸
                  </button>
                </div>

                {projects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#ffe0c0]/14 bg-white/[0.02] px-3 py-5 text-center text-[11.5px] text-[#b9a58f]">
                    当前工作台还没有处理中的剪纸，可在「① 输入」中上传照片、输入汉字或从零开始制作。
                  </div>
                ) : (
                  <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-0.5">
                    {projects.map((item) => {
                      const layer = getPrimaryLayer(item)
                      const isActive = item.meta.id === activeProjectId
                      const isRenaming = renamingId === item.meta.id
                      return (
                        <div
                          key={item.meta.id}
                          onClick={() => {
                            if (isRenaming) return
                            selectProject(item.meta.id)
                          }}
                          className={`group flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 transition ${
                            isActive
                              ? 'border-[#f5b95b]/70 bg-[#c8102e]/18'
                              : 'border-[#ffe0c0]/10 bg-white/[0.04] hover:border-[#ffe0c0]/28 hover:bg-white/[0.08]'
                          }`}
                        >
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-black/15 bg-[#f5efe6]">
                            {layer && (
                              <WorkbenchThumb
                                maskDataUrl={layer.maskDataUrl}
                                paperColor={layer.paperColor}
                                alt={item.meta.name}
                                className="h-full w-full p-0.5"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  autoFocus
                                  type="text"
                                  maxLength={32}
                                  value={renameText}
                                  onChange={(e) => setRenameText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') submitRename()
                                    if (e.key === 'Escape') setRenamingId(null)
                                  }}
                                  className="min-w-0 flex-1 rounded border border-[#f5b95b]/60 bg-black/50 px-1.5 py-0.5 text-xs text-white outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={submitRename}
                                  className="rounded bg-[#c8102e] p-1 text-white"
                                  title="确认命名"
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-[#fff2e2]">
                                    {item.meta.name}
                                  </span>
                                  {isActive && (
                                    <span className="shrink-0 rounded bg-[#f5b95b]/25 px-1.5 py-0.5 text-[9.5px] text-[#ffe1a6]">
                                      当前
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[10.5px] text-[#c9b7a3]/70">
                                  {sourceKindLabel(item.meta.source.kind)}
                                  {item.layers.length > 1 ? ` · ${item.layers.length} 层` : ''}
                                  {item.fold.enabled ? ' · 折叠中' : ''}
                                </div>
                              </>
                            )}
                          </div>
                          {!isRenaming && (
                            <div
                              className="flex shrink-0 items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(item.meta.id)
                                  setRenameText(item.meta.name)
                                }}
                                title="重命名"
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-white/6 text-[#e6d2bc] hover:bg-white/15 hover:text-white"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateProject(item.meta.id)}
                                title="复制副本"
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-white/6 text-[#e6d2bc] hover:bg-white/15 hover:text-white"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeProject(item.meta.id)}
                                title="从工作台移除"
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-white/6 text-[#e8b4ae] hover:bg-red-500/30 hover:text-red-200"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {projects.length > 0 && (
                  <div className="mt-2.5 flex items-center justify-between border-t border-[#ffe0c0]/10 pt-2 text-[11px]">
                    <span className="text-[#a3968a]">可在展览墙 / 庭院 / 纸雕灯直接选用</span>
                    {confirmClear ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            clearAllProjects()
                            setConfirmClear(false)
                            setTrayOpen(false)
                          }}
                          className="rounded bg-red-600 px-2 py-0.5 text-[11px] text-white hover:bg-red-500"
                        >
                          确认清空
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="text-[#c9b7a3] hover:text-white"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="text-[#d49a94] hover:text-red-200"
                      >
                        清空全部
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {health ? (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full border border-[#ffe0c0]/14 bg-[#fff4e4]/[0.05] px-3 py-1 text-[11.5px] text-[#e6d3bd]/85 transition hover:border-[#f5b95b]/35 hover:text-[#fff2e2]">
                后端 {health.implemented}/{health.total} 已实现
              </summary>
              <ul className="absolute right-0 z-40 mt-2 w-96 rounded-2xl border border-[#ffe0c0]/18 bg-[#18120f]/95 p-3 shadow-[0_18px_46px_rgba(0,0,0,0.65)] backdrop-blur-xl">
                {health.stages.map((s) => (
                  <li
                    key={s.name}
                    className="flex items-start justify-between gap-2 border-b border-[#ffe0c0]/8 py-1.5 last:border-b-0"
                  >
                    <span>
                      <code className="text-[#ffebd0]">{s.name}</code>
                      <span className="block text-[11px] text-[#b9a58f]">{s.description}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[11px] text-[#d6c2ac]">{s.owner}</span>
                      <span className={s.implemented ? 'text-emerald-300' : 'text-[#f5b95b]'}>
                        {s.implemented ? '已实现' : '待实现'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <span className="rounded-full border border-[#f5b95b]/30 bg-[#f5b95b]/12 px-3 py-1 text-[11.5px] text-[#ffe0a3]">
              后端未连接
            </span>
          )}
          <input
            ref={importInputRef}
            type="file"
            accept=".json,.papercut.json,application/json"
            className="hidden"
            onChange={(e) => void handleImportProjectFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            title="导入由导出页保存的 .papercut.json 工程文件（将作为新作品加入工作台）"
            className="rounded-full border border-[#ffe0c0]/14 bg-white/8 px-3 py-1 text-[11.5px] text-[#d6c2ac] transition hover:bg-white/14 hover:text-[#f2e9dc]"
          >
            导入工程
          </button>
          <button
            type="button"
            onClick={() => startNewWork({ returnTarget: null })}
            title="新建一张处理中的剪纸（保留已有作品）"
            className="inline-flex items-center gap-1 rounded-full border border-[#ffe0c0]/18 bg-[#fff4e4]/[0.07] px-3 py-1 text-xs text-[#f0e0cc] transition hover:border-[#f5b95b]/45 hover:bg-[#fff4e4]/[0.14] hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            新建剪纸
          </button>
        </div>
      </header>

      {/* 下游应用「从 0 开始新建剪纸」往返提示条 */}
      {returnTarget && (
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#f5b95b]/30 bg-gradient-to-r from-[#2c1910] via-[#341c13] to-[#2c1910] px-4 py-1.5 text-xs text-[#ffebd0]">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 rounded-full bg-[#f5b95b] shadow-[0_0_8px_#f5b95b]" />
            <span>
              正在为「<strong className="font-medium text-[#ffe1a6]">{returnTarget.label}</strong>
              」从 0 创作新剪纸 · 生成并精修完成后可一键返回直接选用
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={returnToDownstreamTarget}
              className="inline-flex items-center gap-1 rounded-full bg-gradient-to-b from-[#df3f38] to-[#c22c26] px-3 py-1 text-[11.5px] font-medium text-white shadow hover:brightness-110"
            >
              <span>完成，返回「{returnTarget.label}」</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setReturnTarget(null)}
              title="关闭返回提示"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[#e6d2bc] hover:bg-white/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between border-b border-red-400/20 bg-red-500/15 px-4 py-1.5 text-xs text-red-200">
          <span className="truncate">{error}</span>
          <button onClick={() => setError(null)} className="ml-3 shrink-0 underline">
            关闭
          </button>
        </div>
      )}

      <main className="relative flex-1 overflow-hidden">
        {step === 'input' && <InputStage />}
        {showcaseMounted && (
          <div className={step === 'showcase' ? 'h-full w-full' : 'hidden'}>
            <Suspense fallback={<StageFallback label="正在加载 3D 剪纸工作室…" />}>
              <ShowcaseStage active={step === 'showcase'} />
            </Suspense>
          </div>
        )}
        {step === 'export' && (
          <Suspense fallback={<StageFallback label="正在加载导出模块…" />}>
            <ExportStage />
          </Suspense>
        )}
      </main>

      <footer className="border-t border-[#ffe0c0]/10 bg-[#150f0c] px-4 py-1.5 text-[11px] text-[#9b8977]">
        {busy ??
          (projects.length > 0
            ? `就绪 · 工作台已同时保留 ${projects.length} 张处理中剪纸（当前：${activeProject.meta.name}）· 自动保存已开启`
            : '就绪 · 自动保存已开启，支持在工作台同时保留多张处理中剪纸')}
      </footer>
    </div>
  )
}

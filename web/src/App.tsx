import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { api } from './api/client'
import { Stepper } from './components/Stepper'
import { parseProjectJson } from './lib/projectFile'
import { InputStage } from './stages/InputStage'
import { useShowcaseStore } from './showcase/store/useShowcaseStore'
import { useProject } from './store/useProject'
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
  const busy = useProject((s) => s.busy)
  const error = useProject((s) => s.error)
  const setError = useProject((s) => s.setError)
  const importProject = useProject((s) => s.importProject)
  const reset = useProject((s) => s.reset)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [showcaseMounted, setShowcaseMounted] = useState(step === 'showcase')
  const importInputRef = useRef<HTMLInputElement>(null)

  if (step === 'showcase' && !showcaseMounted) {
    setShowcaseMounted(true)
  }

  useEffect(() => {
    api
      .health()
      .then(setHealth)
      .catch(() => setHealth(null))
  }, [])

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

        {/* 右侧后端状态与新建按钮 */}
        <div className="flex items-center gap-2.5 text-xs">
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
                      <span
                        className={s.implemented ? 'text-emerald-300' : 'text-[#f5b95b]'}
                      >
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
            onClick={() => importInputRef.current?.click()}
            title="导入由导出页保存的 .papercut.json 工程文件"
            className="rounded bg-white/10 px-2.5 py-1 text-[#a3968a] hover:bg-white/15 hover:text-[#f2e9dc]"
          >
            导入工程
          </button>
          <button
            type="button"
            onClick={reset}
            className="rounded-full border border-[#ffe0c0]/15 bg-[#fff4e4]/[0.06] px-3 py-1 text-xs text-[#f0e0cc] transition hover:border-[#f5b95b]/40 hover:bg-[#fff4e4]/[0.12] hover:text-white"
          >
            新建
          </button>
        </div>
      </header>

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
        {busy ?? '就绪 · 自动保存已开启，刷新后可恢复当前作品'}
      </footer>
    </div>
  )
}

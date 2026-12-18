import { useEffect, useRef, useState } from 'react'
import { api } from './api/client'
import { Stepper } from './components/Stepper'
import { parseProjectJson } from './lib/projectFile'
import { ExportStage } from './stages/ExportStage'
import { InputStage } from './stages/InputStage'
import { ShowcaseStage } from './stages/ShowcaseStage'
import { WorkbenchStage } from './stages/WorkbenchStage'
import { useProject } from './store/useProject'
import type { HealthResponse } from './types/project'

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
      importProject(project)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  return (
    <div className="flex h-screen flex-col bg-[#14110f] text-[#f2e9dc]">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <div className="flex items-baseline gap-3">
          <h1 className="font-serif-cn text-lg tracking-wide text-[#ffd9d9]">剪纸工作台</h1>
          <span className="text-xs text-[#7a6f66]">照片 / 文字 → 剪纸 → 工作台 → 3D 灯箱 → 导出</span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {health ? (
            <details className="relative">
              <summary className="cursor-pointer text-[#a3968a]">
                后端阶段 {health.implemented}/{health.total} 已实现
              </summary>
              <ul className="absolute right-0 z-10 mt-2 w-96 rounded border border-white/10 bg-[#1b1714] p-2 shadow-xl">
                {health.stages.map((s) => (
                  <li key={s.name} className="flex items-start justify-between gap-2 py-1">
                    <span>
                      <code className="text-[#f2e9dc]">{s.name}</code>
                      <span className="block text-[11px] text-[#7a6f66]">{s.description}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[11px] text-[#a3968a]">{s.owner}</span>
                      <span
                        className={s.implemented ? 'text-emerald-300' : 'text-amber-300'}
                      >
                        {s.implemented ? '已实现' : '待实现'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <span className="text-amber-300">后端未连接（先启动 backend）</span>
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
            title="导入由 ④ 导出页保存的 .papercut.json 工程文件"
            className="rounded bg-white/10 px-2.5 py-1 text-[#a3968a] hover:bg-white/15 hover:text-[#f2e9dc]"
          >
            导入工程
          </button>
          <button
            onClick={reset}
            className="rounded bg-white/10 px-2.5 py-1 text-[#a3968a] hover:bg-white/15 hover:text-[#f2e9dc]"
          >
            新建
          </button>
        </div>
      </header>

      <Stepper />

      {error && (
        <div className="flex items-center justify-between bg-red-500/15 px-4 py-1.5 text-xs text-red-200">
          <span className="truncate">{error}</span>
          <button onClick={() => setError(null)} className="ml-3 shrink-0 underline">
            关闭
          </button>
        </div>
      )}

      <main className="relative flex-1 overflow-hidden">
        {step === 'input' && <InputStage />}
        {step === 'workbench' && <WorkbenchStage />}
        {showcaseMounted && (
          <div className={step === 'showcase' ? 'h-full w-full' : 'hidden'}>
            <ShowcaseStage active={step === 'showcase'} />
          </div>
        )}
        {step === 'export' && <ExportStage />}
      </main>

      <footer className="border-t border-white/10 px-4 py-1.5 text-[11px] text-[#7a6f66]">
        {busy ?? '就绪 · 自动保存已开启，刷新后可恢复当前作品'}
      </footer>
    </div>
  )
}

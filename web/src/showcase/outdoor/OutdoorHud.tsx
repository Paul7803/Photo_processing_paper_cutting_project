import { useEffect, useRef, useState } from 'react'
import { Footprints, ImagePlus, Plus, X } from 'lucide-react'
import { jumpToCreateFromScratch } from '../../lib/downstreamNav'
import { useWorkbenchProjects } from '../../store/useProject'
import { WorkbenchPicker } from '../components/WorkbenchPicker'
import { patternInputAdapter, readFileAsDataUrl } from '../input/PatternInputAdapter'
import { useShowcaseStore } from '../store/useShowcaseStore'
import { costumes, motions, type Actor, type Cut, type Motion, type PickTarget } from './layout'
import { defaultPanel } from './PaperCutPavilion'
import { paperFrame, staticCut, type PaperFrame } from './paper'
import './garden.css'

export type GardenEditor =
  | Extract<PickTarget, { kind: 'panel' | 'actor' }>
  | { kind: 'add' }
  | { kind: 'place'; draft: Actor }
  | null
type Props = { editor: GardenEditor; setEditor: (editor: GardenEditor) => void }
const folk = Object.entries(costumes).map(([id, name]) => ({ url: 'folk:' + id, name }))

function Preview({ cut, ready }: { cut: Cut; ready?: (ok: boolean) => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const [error, fail] = useState(false)
  useEffect(() => {
    let stop = false,
      source: PaperFrame | undefined,
      raf = 0
    ready?.(false)
    fail(false)
    paperFrame(cut)
      .then((value) => {
        if (stop) {
          value.dispose?.()
          return
        }
        source = value
        frame.current?.replaceChildren(value.canvas)
        ready?.(true)
        if (!value.tick) return
        let last = performance.now()
        const run = (t: number) => {
          try {
            value.tick!(Math.min(0.1, (t - last) / 1000), t / 1000)
          } catch {
            frame.current?.replaceChildren()
            ready?.(false)
            fail(true)
            return
          }
          last = t
          raf = requestAnimationFrame(run)
        }
        raf = requestAnimationFrame(run)
      })
      .catch(() => {
        if (!stop) fail(true)
      })
    return () => {
      stop = true
      source?.dispose?.()
      cancelAnimationFrame(raf)
      frame.current?.replaceChildren()
    }
  }, [cut, ready])
  return (
    <div ref={frame} className="garden-preview">
      {error ? '无法解码，请更换素材' : null}
    </div>
  )
}

export function OutdoorHud({ editor, setEditor }: Props) {
  const [tips, hint] = useState(true)
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditor(null)
    }
    window.addEventListener('keydown', cancel)
    const timer = setTimeout(() => hint(false), 9000)
    return () => {
      window.removeEventListener('keydown', cancel)
      clearTimeout(timer)
    }
  }, [setEditor])
  if (!editor)
    return (
      <div className="garden-actions flex flex-wrap items-end justify-between gap-2">
        <button aria-label="操作提示" onClick={() => hint(!tips)} className="flex items-center gap-2">
          <Footprints size={16} />
          {tips ? 'WASD 移动 · 空格小跳 · 鼠标转向 · 按住 Alt 固定视角 · 滚轮缩放 · 点击展位换画' : '操作提示'}
        </button>
        <button className="primary flex items-center gap-1" onClick={() => setEditor({ kind: 'add' })}>
          <Plus size={17} />
          添加剪纸小人
        </button>
      </div>
    )
  if (editor.kind === 'place')
    return (
      <div className="garden-actions self-center">
        <button onClick={() => setEditor(null)}>点击空地放置「{editor.draft.cut.name}」 · Esc 取消</button>
      </div>
    )
  return <Editor key={JSON.stringify(editor)} editor={editor} setEditor={setEditor} />
}

function Editor({
  editor,
  setEditor,
}: {
  editor: Exclude<GardenEditor, null | { kind: 'place' }>
  setEditor: Props['setEditor']
}) {
  const garden = useShowcaseStore((s) => s.outdoor)
  const save = useShowcaseStore((s) => s.setOutdoor)
  const exhibitions = useShowcaseStore((s) => s.exhibitions)
  const animations = useShowcaseStore((s) => s.animations)
  const toast = useShowcaseStore((s) => s.showToast)
  const workbenchProjects = useWorkbenchProjects()
  const slot = editor.kind === 'panel' ? editor.index : null
  const actor = editor.kind === 'actor' ? garden.actors.find((a) => a.id === editor.id) : undefined
  const [cut, choose] = useState<Cut | null>(
    slot === null ? (actor?.cut ?? folk[0]) : (garden.panels[slot] ?? null),
  )
  const [ok, ready] = useState(false)
  const [motion, move] = useState<Motion>(actor?.motion ?? 'wander')
  const [height, size] = useState(actor?.height ?? 0.88)
  const [speed, pace] = useState(actor?.speed ?? 0.65)
  const [range, reach] = useState(actor?.range ?? 1.5)
  const current = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (slot !== null && garden.panels[slot] === undefined) void select(defaultPanel(slot))
    return () => {
      current.current++
    }
  }, [])
  async function select(source: Cut | Promise<Cut>) {
    const id = ++current.current
    ready(false)
    try {
      const value = await source
      if (id === current.current) choose({ ...value })
    } catch {
      if (id === current.current) {
        toast('素材读取失败，请检查文件格式')
        choose(null)
      }
    }
  }
  async function fileCut(file: File): Promise<Cut> {
    if (/\.gif$/i.test(file.name) || file.type === 'image/gif')
      return { name: file.name, url: await readFileAsDataUrl(file), gif: true }
    const pat = await patternInputAdapter.normalize({ kind: 'file', file })
    return { name: pat.name, url: await patternInputAdapter.tintMaskAsPaperCut(pat.maskDataUrl) }
  }
  function apply(reposition = false) {
    if (!cut || !ok) return
    if (slot !== null) {
      save({ ...garden, panels: { ...garden.panels, [slot]: cut } })
    } else {
      const draft = {
        id: actor?.id ?? crypto.randomUUID?.() ?? 'actor_' + Date.now(),
        x: actor?.x ?? 0,
        z: actor?.z ?? 0,
        cut,
        motion,
        speed,
        height,
        range,
      }
      if (!actor || reposition) {
        setEditor({ kind: 'place', draft })
        return
      }
      save({ ...garden, actors: garden.actors.map((a) => (a === actor ? draft : a)) })
    }
    setEditor(null)
  }
  function remove(reset = false) {
    if (slot !== null) {
      const panels = { ...garden.panels }
      if (reset) delete panels[slot]
      else panels[slot] = null
      save({ ...garden, panels })
    } else save({ ...garden, actors: garden.actors.filter((a) => a !== actor) })
    setEditor(null)
  }
  return (
    <aside className="garden-editor pointer-events-auto min-h-0 self-end" aria-label="庭院作品编辑">
      <header>
        <h3 className="font-serif-cn">
          {slot !== null ? '围廊 · 第 ' + (slot + 1) + ' 扇' : actor ? '编辑剪纸小人' : '添加剪纸小人'}
        </h3>
        <button aria-label="关闭编辑" onClick={() => setEditor(null)}>
          <X size={16} />
        </button>
      </header>
      <section>
        <div className="flex gap-3 items-center">
          {cut ? <Preview cut={cut} ready={ready} /> : <div className="garden-preview">空展位</div>}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="truncate text-[#ffe2ac]">{cut?.name ?? '请选择剪纸作品'}</p>
            {cut?.gif && (
              <label>
                <input
                  type="checkbox"
                  checked={!!cut.original}
                  onChange={(e) => select({ ...cut, original: e.target.checked })}
                />{' '}
                保留 GIF 原色
              </label>
            )}
            <button className="flex gap-1 items-center" onClick={() => input.current?.click()}>
              <ImagePlus size={14} />
              {slot === null ? '从本地导入图片 / GIF' : '从本地导入剪纸'}
            </button>
            <input
              hidden
              type="file"
              ref={input}
              accept={'.png,.jpg,.jpeg,.webp,.svg,.json,.csv,.txt' + (slot === null ? ',.gif' : '')}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void select(fileCut(f))
                e.target.value = ''
              }}
            />
            <p className="text-[11px] leading-snug text-[#d8c4ae]/75">
              支持从下方工作台多张剪纸中任选、上传本地素材，或从 0 开始新建剪纸。
            </p>
          </div>
        </div>
        <details open>
          <summary>工作台处理中剪纸 · {workbenchProjects.length} 张</summary>
          <WorkbenchPicker
            variant="compact"
            title={slot !== null ? '选取剪纸挂上围廊' : '选取剪纸作为小人形象'}
            onPick={(proj, layer) =>
              void select(
                patternInputAdapter
                  .tintMaskAsPaperCut(layer.maskDataUrl, layer.paperColor)
                  .then((url) => ({
                    name:
                      proj.layers.length > 1 && layer.name
                        ? `${proj.meta.name} · ${layer.name}`
                        : proj.meta.name || layer.name || '工作台剪纸',
                    url,
                  })),
              )
            }
            onCreateFromScratch={() =>
              jumpToCreateFromScratch(
                slot !== null
                  ? { kind: 'outdoor-panel', panelIndex: slot, label: `院墙 · 第 ${slot + 1} 扇` }
                  : {
                      kind: 'outdoor-actor',
                      actorId: actor?.id ?? null,
                      label: actor ? '编辑剪纸小人' : '添加剪纸小人',
                    },
              )
            }
            scratchLabel="从 0 开始剪一张新纸稿"
          />
        </details>
        {slot === null && (
          <div className="garden-choices">
            {folk.map((item) => (
              <button key={item.url} title={item.name} aria-label={item.name} onClick={() => select(item)}>
                <Preview cut={item} />
              </button>
            ))}
          </div>
        )}
        {slot !== null && (
          <div className="flex gap-1 flex-wrap">
            {['楼阁山水', '戏曲人物', '松鹤延年', '荷塘月色'].map((name, i) => (
              <button key={name} onClick={() => select(defaultPanel(i))}>
                {name}
              </button>
            ))}
          </div>
        )}
        <details open={slot !== null}>
          <summary>窗花展览墙 · {exhibitions.length}</summary>
          <div className="garden-choices">
            {exhibitions.map((a) => (
              <button key={a.id} title={a.name} onClick={() => select(staticCut(a.imageDataUrl, a.name))}>
                <img alt={a.name} src={a.imageDataUrl} />
              </button>
            ))}
          </div>
        </details>
        {slot === null && (
          <>
            <details>
              <summary>剪纸动起来 · {animations.length}</summary>
              <div className="flex flex-wrap gap-1">
                {animations.map((a) => (
                  <button
                    key={a.id}
                    onClick={() =>
                      select({
                        name: a.name,
                        url: a.gifDataUrl,
                        gif: !a.proceduralPreset,
                        preset: a.proceduralPreset,
                      })
                    }
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            </details>
            <div className="flex justify-between">
              {Object.entries(motions).map(([id, label]) => (
                <button key={id} aria-pressed={id === motion} onClick={() => move(id as Motion)}>
                  {label}
                </button>
              ))}
            </div>
            <Slider label="大小" max={2} value={height} set={size} />
            {motion !== 'idle' && (
              <>
                <Slider label="速度" max={2.5} value={speed} set={pace} />
                <Slider label="范围" max={5} value={range} set={reach} />
              </>
            )}
          </>
        )}
      </section>
      <footer>
        {(actor || slot !== null) && <button onClick={() => remove()}>移除</button>}
        {slot !== null && <button onClick={() => remove(true)}>恢复默认</button>}
        {actor && (
          <button disabled={!ok} onClick={() => apply(true)}>
            移动位置
          </button>
        )}
        <button className="primary ml-auto" disabled={!ok} onClick={() => apply()}>
          {slot !== null ? '挂上围廊' : actor ? '保存修改' : '选择放置位置'}
        </button>
      </footer>
    </aside>
  )
}
function Slider({
  label,
  value,
  max,
  set,
}: {
  label: string
  value: number
  max: number
  set: (x: number) => void
}) {
  return (
    <label className="flex gap-3">
      {label}
      <input
        className="flex-1"
        type="range"
        min=".15"
        max={max}
        value={value}
        step=".01"
        onChange={(e) => set(+e.target.value)}
      />
      {value.toFixed(2)}
    </label>
  )
}

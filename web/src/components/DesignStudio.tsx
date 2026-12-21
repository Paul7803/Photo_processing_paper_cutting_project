import { part, type Artwork } from '../lib/motifs'
import { chip, type Actions } from './designControls'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { maskToDataUrl } from '../lib/mask'
import { CANVAS_SIZE } from '../types/project'
import { Panel } from './Panel'
import { Gallery, type Composition } from './Gallery'
import { Undo2, Download } from 'lucide-react'

export type StudioMode = 'studio' | 'gallery'
type Field = 'letter' | 'cut' | 'sun' | 'edge' | 'flower'
type Glyph = Record<Field, number> & { zhuan?: boolean; seal: boolean; link: boolean; inlay: boolean }
type Renderer = {
  draw(g: Glyph): { before: number; after: number }
  bridge(width: number, color: string): { before: number; after: number }
  svg(): string
}
declare global {
  interface Window {
    paperGlyph: {
      create(canvas: HTMLCanvasElement): Renderer
      options: Record<Field, string[]>
      sets: [string, number, number, number, number?][][]
    }
  }
}

// Both offline editors draw red on transparency. The desktop reads white paper on black.
function readMask(source: HTMLCanvasElement) {
  const out = document.createElement('canvas')
  out.width = out.height = CANVAS_SIZE
  const ctx = out.getContext('2d')!
  ctx.drawImage(source, 0, 0, CANVAS_SIZE, CANVAS_SIZE)
  const rgba = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data
  const mask = new Uint8Array(CANVAS_SIZE ** 2)
  for (let i = 0; i < mask.length; i++) mask[i] = rgba[i * 4 + 3] >= 128 ? 255 : 0
  if (!mask.includes(255)) throw new Error('请至少选择一个图案')
  return maskToDataUrl({ mask, width: CANVAS_SIZE, height: CANVAS_SIZE })
}

const initial: Glyph = { letter: 0, cut: 1, flower: 0, edge: 1, sun: 0, seal: false, link: true, inlay: true }
const storageKey = 'paper.glyph.v2'
function lastGlyph(): Glyph {
  try {
    const data = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (data && Object.keys(initial).every(k => {
      const field = k as keyof Glyph
      return typeof initial[field] === 'boolean' ? typeof data[k] === 'boolean'
        : Number.isInteger(data[k]) && window.paperGlyph.options[k as Field][data[k]] !== undefined
    })) return data
  } catch { /* Storage is optional. */ }
  return initial
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export function DesignStudio({ mode, tabs, onUse, disabled, onEdit, submitLabel = '送入工作台 →', banner }: {
  mode: StudioMode
  tabs: ReactNode
  onUse: (name: string, mask: string, artwork: Artwork) => void
  disabled: boolean
  onEdit: () => void
  submitLabel?: string
  banner?: ReactNode
}) {
  const [glyph, setGlyph] = useState(lastGlyph)
  const [history, setHistory] = useState<Glyph[]>([])
  const [composition, setComposition] = useState<Composition | null>(null)
  const [error, setError] = useState('')
  const { options, sets } = window.paperGlyph
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<Renderer | null>(null)
  const [report, setReport] = useState({ before: 0, after: 0 })

  useEffect(() => {
    setError('')
    if (!canvas.current || mode !== 'studio') {
      renderer.current = null
      return
    }
    const engine = renderer.current ??= window.paperGlyph.create(canvas.current)
    setReport(engine.draw(glyph))
    try { sessionStorage.setItem(storageKey, JSON.stringify(glyph)) } catch { /* Optional. */ }
  }, [mode, glyph])

  function update(patch: Partial<Glyph>) {
    setHistory(h => [...h.slice(-79), glyph])
    setGlyph({ ...glyph, ...patch })
  }
  function preset(letter: number, index: number) {
    const [, cut, flower, edge, sun = 0] = sets[letter][index]
    update({ letter, cut, flower, edge, sun, seal: false, inlay: true })
  }

  const actions: Actions = (drawing, name, svg, parts) => (
    <div className="space-y-2">
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      <div className="flex gap-2">
        <button className={chip} disabled={!drawing} onClick={() => drawing?.toBlob(blob => {
          if (blob) save(blob, name + '.png')
        })}><Download className="mr-1 inline" size={13}/>PNG</button>
        {svg && <button className={chip} onClick={() => save(new Blob([svg()], { type: 'image/svg+xml' }), name + '.svg')}>SVG</button>}
        <button disabled={!drawing || disabled} className="flex-1 rounded-md bg-[#c8102e] py-2.5 text-sm text-white hover:bg-[#a50e26] disabled:opacity-40"
          onClick={() => {
            if (!drawing) return
            try {
              const rendered = readMask(drawing)
              const artwork: Artwork = { parts: parts ?? [part(0,50,50,100)], rendered }
              if (!parts) artwork.glyph = drawing.toDataURL()
              onUse(name, rendered, artwork)
            } catch (e) { setError(String(e)) }
          }}>{submitLabel}</button>
      </div>
      {banner}
      <p className="text-xs text-[#a3968a]">送入后可在「素材编辑」中调整图案。</p>
    </div>
  )

  if (mode === 'gallery') return <Gallery tabs={tabs} actions={actions}
    composition={composition} onChange={setComposition} onEdit={id => {
      preset(Math.floor((id - 113) / 3), (id - 113) % 3)
      onEdit()
    }} />

  const { letter, cut, edge, flower, sun, inlay, link, seal } = glyph
  const hasSeal = letter === 0 || letter === 2
  const sealName = letter === 0 ? '弧顶篆意福' : '团寿纹'
  const active = sets[letter].findIndex(([, c, f, e, s]) =>
    inlay && !(hasSeal && seal) && c === cut && f === flower && e === edge && (s === undefined || s === sun))
  const glyphName = hasSeal && seal ? sealName : options.letter[letter]
  const decoration = options.flower[flower] + options.edge[edge]
  const title = glyph.zhuan
    ? `圆韵 · ${glyphName} · ${decoration}`
    : sets[letter][active]?.[0] ?? `${glyphName} · ${decoration}`
  const choices = (field: Field, label: string) => (
    <fieldset>
      <legend className="mb-1.5 text-xs text-[#d6c2ac]">{label}</legend>
      <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(' + (field === 'flower' ? 2 : options[field].length) + ',1fr)' }}>
        {options[field].map((text, i) => <button key={text} aria-pressed={glyph[field] === i}
          onClick={() => update({ [field]: i })} className={chip}>
          {field === 'letter' ? <span className="font-serif-cn text-xl">{text}</span> : text}
        </button>)}
      </div>
    </fieldset>
  )
  const toggle = (field: 'link' | 'inlay', label: string) =>
    <label className="flex items-center gap-2 text-xs text-[#e7d8c9]">
      <input type="checkbox" checked={glyph[field]} className="accent-[#c8102e]"
        onChange={e => update({ [field]: e.target.checked })}/>{label}
    </label>

  return <div className="grid h-full grid-cols-1 gap-4 overflow-auto p-4 md:grid-cols-[minmax(0,1fr)_306px]">
    <div className="flex min-w-0 flex-col gap-4">
      {tabs}
      <Panel title={title} className="flex flex-1 flex-col" right={
        <button disabled={!history.length} className={chip} onClick={() => {
          setGlyph(history[history.length-1]); setHistory(history.slice(0,-1))
        }}><Undo2 size={13} className="mr-1 inline"/>撤销</button>}>
        <div className="relative min-h-[260px] flex-1 rounded-lg bg-[#f5efe6]">
          <canvas ref={canvas} width={2048} height={2048} aria-label="吉字预览"
            className="absolute inset-0 h-full w-full object-contain p-2"/>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {sets[letter].map(([name], i) => <button key={name} className={chip} aria-pressed={i === active}
            onClick={() => preset(letter, i)}>{name}</button>)}
          <span role="status" className="ml-auto text-xs text-[#d6c2ac]">
            {link && '补桥前 ' + report.before + ' 块 · '}{report.after === 1 ? '已连通' : '当前 ' + report.after + ' 块'}
          </span>
        </div>
      </Panel>
      {actions(canvas.current, '吉字工坊 · ' + title + '-' + options.cut[cut], () => renderer.current!.svg())}
    </div>
    <Panel title="吉字参数" className="self-start">
      <div className="space-y-4">
        {choices('letter', '选字')}
        <fieldset>
          <legend className="mb-1.5 text-xs text-[#d6c2ac]">字形</legend>
          <div className="flex gap-1">
            <button className={chip} aria-pressed={!glyph.zhuan && !(hasSeal && seal)}
              onClick={() => update({ zhuan: false, seal: false })}>原版</button>
            <button className={chip} aria-pressed={!!glyph.zhuan}
              onClick={() => update({ zhuan: true, seal: false })}>圆韵</button>
            {hasSeal && <button className={chip} aria-pressed={!glyph.zhuan && seal}
              onClick={() => update({ zhuan: false, seal: true })}>{sealName}</button>}
          </div>
        </fieldset>
        {(!glyph.zhuan || letter === 4) && !(hasSeal && seal) && toggle('inlay', ['梅花作点，田中生叶','双心入囍','长撇挂桃','心形喜窗','日字开窗'][letter])}
        {letter === 4 && inlay && choices('sun', '日字窗心')}
        {choices('cut', '笔画内刻')}
        {choices('flower', '围花')}
        {choices('edge', '外沿')}
        {toggle('link', '自动连接悬空部件')}
        <p className="text-xs leading-relaxed text-[#a3968a]">{letter === 1 || letter === 3 ? '喜字沿中轴左右对称补桥。' : '连通检查仅供参考，实剪前请检查细线和接点。'}</p>
      </div>
    </Panel>
  </div>
}

import { arrange } from '../lib/arrange'
import { part, paint, sheet } from '../lib/motifs'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import { chip, type Actions } from './designControls'
import { Panel } from './Panel'
import { Slider } from './Slider'

type Motif = {
  id: number; name: string; file: string; source: number | string
  group: string; role: '主图' | '边框' | '配饰'; scale?: number; cy?: number
}
export type Composition = { main: number; side: number; frame: number; scale: number; count?: number }
const slots = { 主图: 'main', 配饰: 'side', 边框: 'frame' } as const
const recipes: [string, number, number, number][] = [
  ['花扇栖鸟',5,0,106], ['宫灯迎春',67,0,107], ['窗格游鱼',29,0,108], ['花鸟双喜',82,0,110],
  ['喜上眉梢',5,0,89], ['年年有余',29,0,92], ['双喜临门',82,38,95], ['祥云纳福',84,101,90],
  ['童趣',48,0,91], ['凤舞扇面',13,102,97],
]
const aliases: Record<number,string> = {1:'喜鹊',2:'喜鹊',5:'喜鹊登梅',7:'喜鹊 双喜',8:'公鸡',9:'公鸡',10:'公鸡',13:'凤',29:'鱼 年年有余',38:'花开富贵'}
const root = import.meta.env.BASE_URL
const storageKey = 'paper.gallery.v1'
const selectStyle = 'min-w-0 rounded-md border border-white/10 bg-[#2b231e] px-2 py-2 text-xs text-[#f5eadc]'

function fit(f?: Motif) {
  return f?.scale ?? (f?.name.includes('扇') ? 36 : f?.name.includes('菱') ? 40 : f?.name.includes('方') ? 60 : 51)
}

function restore(items: Motif[]): Composition {
  try {
    const [main, side, frame, scale, count=2] = JSON.parse(sessionStorage.getItem(storageKey) || 'null').map(Number)
    if ([main,side,frame].every(id => id === 0 || items.some(m => m.id === id)) && scale >= 12 && scale <= 90)
      return { main, side, frame, scale, count: [1,2,4,8,16].includes(count)?count:2 }
  } catch { /* Use the first recipe. */ }
  return { main: 5, side: 0, frame: 106, scale: fit(items.find(m => m.id === 106)) }
}

// Preserve the offline album's frame-specific positions and mirrored pair.
function layoutParts(items: Motif[], design: Composition) {
  const frame = items.find(m => m.id === design.frame)
  const fan = frame?.name.includes('扇')
  const layout: Record<number, number[]> = {
    106:[21,41,10],109:[10,50,5],110:[22,50,11],111:[20,50,9],112:[26,50,12],
  }
  const [dx, y, size] = layout[design.frame] ?? (fan ? [22,41,12] : [32,50,15])
  return [
    part(design.frame,50,50,100),
    part(design.main,50,frame?.cy ?? (fan ? 51 : 50),design.scale),
    ...(design.count===1 ? [part(design.side,50-dx,y,size)] :
      arrange(part(design.side,50,50,size),design.count??2,dx,false,50,y)),
  ].filter(p => p.motif)
}

async function compose(items: Motif[], design: Composition) {
  const out = sheet(1600)
  for(const p of layoutParts(items, design)) {
    const img = new Image()
    img.src = root + items.find(m => m.id === p.motif)!.file
    await img.decode()
    paint(out.getContext('2d')!,img,p)
  }
  return out
}

export function Gallery({ tabs, actions, composition, onChange, onEdit }: {
  tabs: ReactNode; actions: Actions; composition: Composition | null
  onChange: (next: Composition) => void; onEdit: (id: number) => void
}) {
  const [items, setItems] = useState<Motif[]>([])
  const [group, setGroup] = useState('全部')
  const [term, setTerm] = useState('')
  const [error, setError] = useState('')
  const [ready, setReady] = useState<Composition | null>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(root + '索引.json', { signal: controller.signal }).then(res => res.json()).then((list: Motif[]) => {
      if (controller.signal.aborted) return
      setItems(list)
      if (!composition) onChange(restore(list))
    }).catch(() => { if (!controller.signal.aborted) setError('素材索引加载失败，请刷新页面') })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!composition || !items.length) return
    let current = true
    setError('')
    const { main, side, frame, scale } = composition
    try { sessionStorage.setItem(storageKey, JSON.stringify([main,side,frame,scale,composition.count??2])) } catch { /* Optional. */ }
    compose(items, composition).then(out => {
      if (!current || !preview.current) return
      const ctx = preview.current.getContext('2d')!
      ctx.clearRect(0,0,1600,1600)
      ctx.drawImage(out,0,0)
      setReady(composition)
    }).catch(() => { if (current) setError('图案加载失败，请重选素材') })
    return () => { current = false }
  }, [composition, items])
  useEffect(() => { grid.current?.scrollTo(0,0) }, [group,term])
  if (!composition || !items.length) return <div className="space-y-4 p-4">{tabs}<p>{error || '正在加载花样簿…'}</p></div>

  const { main, side, frame, scale } = composition
  const byId = (id: number) => items.find(m => m.id === id)
  const title = byId(main)?.name ?? byId(side)?.name ?? byId(frame)?.name ?? '请选择图案'
  const query = term.trim()
  const results = items.filter(m => (group === '全部' || m.group === group) &&
    (!query || (/^\d+$/.test(query) ? String(m.source) === query :
      [m.name,m.group,m.role,aliases[m.id],m.id >= 48 && m.id <= 52 ? '小孩 儿童' : ''].join(' ').includes(query))))
  function choose(slot: keyof typeof slots, id: number) {
    if (slot === '主图' && byId(id)?.group === '吉字母版') onChange({ main:id, side:0, frame:0, scale:90 })
    else onChange({ ...composition, main, side, frame, scale: slot === '边框' ? fit(byId(id)) : scale, [slots[slot]]: id })
  }
  return <div className="grid h-full grid-cols-1 gap-4 overflow-auto p-4 md:grid-cols-[minmax(0,1fr)_306px]">
    <div className="flex min-w-0 flex-col gap-4 md:min-h-[500px]">
      {tabs}
      <Panel title={'花样簿 · ' + results.length + ' 款'} className="flex min-h-0 flex-1 flex-col" right={
        <input type="search" value={term} onChange={e => setTerm(e.target.value)} aria-label="搜索素材"
          className={selectStyle + ' w-48'} placeholder="搜索名称、关键词或原图编号"/>}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {['全部',...new Set(items.map(m => m.group))].map(g =>
            <button key={g} className={chip} aria-pressed={group === g} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
        <div ref={grid} className="grid max-h-[52vh] auto-rows-max grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2 overflow-y-auto pr-1 md:max-h-none md:h-0 md:flex-1">
          {!results.length && <p className="col-span-full text-sm text-[#c9bcae]">没有匹配的图案，试试其他关键词或分类。</p>}
          {results.map(m => <div key={m.id} className="min-w-0">
            <button className={chip + ' w-full'} aria-pressed={[main,side,frame].includes(m.id)} onClick={() => choose(m.role,m.id)}>
              <img loading="lazy" className="mb-1 aspect-square w-full rounded bg-[#f5efe6] object-contain p-1" alt="" src={root+m.file}/>
              <span className="block truncate">{m.name}</span>
            </button>
            <div className="flex justify-between px-1 py-1 text-[11px] text-[#b8a696]">
              {m.group === '吉字母版' ? <button onClick={() => onEdit(m.id)}>改样 ↗</button> : <span>{m.role} {typeof m.source === 'number' && '· '+m.source}</span>}
              <a download href={root+m.file}>SVG ↓</a>
            </div>
          </div>)}
        </div>
      </Panel>
    </div>
    <Panel title="组合预览" className="self-start">
      <canvas ref={preview} width={1600} height={1600} aria-label="花样组合预览"
        className="mx-auto aspect-square w-full max-w-[min(275px,32vh)] rounded-lg bg-[#f5efe6] p-1"/>
      <div className="mt-3 space-y-3">
        <select aria-label="预设搭配" className={selectStyle+' w-full'} value={recipes.findIndex(([,a,b,c]) => a===main && b===side && c===frame)}
          onChange={e => {
            const [,a,b,c] = recipes[Number(e.target.value)]
            onChange({ main:a,side:b,frame:c,scale:fit(byId(c)) })
          }}>
          <option disabled value={-1}>自定义搭配</option>
          {recipes.map(([name],i) => <option key={name} value={i}>预设 · {name}</option>)}
        </select>
        {(Object.keys(slots) as (keyof typeof slots)[]).map(slot =>
          <label key={slot} className="grid grid-cols-[40px_1fr] items-center text-xs text-[#d6c2ac]">{slot}
            <select className={selectStyle} value={composition[slots[slot]]} onChange={e => choose(slot,Number(e.target.value))}>
              <option value={0}>无</option>
              {items.filter(m => (m.role==='边框') === (slot==='边框')).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>)}
        {!!side && <div className="grid grid-cols-5 gap-1">{[1,2,4,8,16].map(n=>
          <button key={n} className={chip} aria-pressed={(composition.count??2)===n}
            onClick={()=>onChange({...composition,count:n})}>{n} 件</button>)}</div>}
        <Slider label="主图大小" value={scale} min={12} max={90} step={1} format={n => n+'%'} onChange={scale => onChange({...composition,scale})}/>
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        {actions(ready === composition && (main || side || frame) ? preview.current : null, '花样簿 · '+title, undefined, layoutParts(items,composition))}
      </div>
    </Panel>
  </div>
}

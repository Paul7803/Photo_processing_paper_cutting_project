import { arrange, members, transform, objectId } from '../lib/arrange'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { type Part, part, prepare, encodePaper } from '../lib/motifs'
import { useProject } from '../store/useProject'
import type { Layer } from '../types/project'
import { chip } from './designControls'
import { Slider } from './Slider'

const clamp=(v:number,min=0,max=100)=>Math.max(min,Math.min(max,v))
type Drag = { start: Part[]; x:number; y:number; kind:string; item:Part }
export function MotifEditor({layer,close}:{layer:Layer;close:()=>void}) {
  const [kit,setKit]=useState<Awaited<ReturnType<typeof prepare>>>()
  const [parts,setParts]=useState<Part[]>(layer.artwork?.parts ?? [])
  const [selected,select]=useState(parts.at(-1)?.id)
  const [past,setPast]=useState<Part[][]>([])
  const [future,setFuture]=useState<Part[][]>([])
  const [error,fail]=useState('')
  const [bridge,setBridge]=useState(layer.artwork?.bridge??0)
  const [stats,report]=useState('')
  const [loading,wait]=useState(false)
  const [search,query]=useState('')
  const [category,filter]=useState('全部')
  const [picked,pick]=useState<string[]>([])
  const [count,quantity]=useState(4)
  const [radius,setRadius]=useState(32)
  const [radial,orient]=useState(false)
  const [replace,toggle]=useState(false)
  const drag=useRef<Drag|null>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const current=parts.find(p=>p.id===selected)
  const group=current?members(parts,current):[]
  const rangeStart=useRef<Part[] | null>(null)
  const checked=parts.filter(p=>picked.includes(p.id) && !p.locked)
  function layout(n:number){
    if(!current)return
    if(group.some(p=>p.motif!==current.motif))return fail('不同图案已编组，请先取消编组再排列')
    if(parts.length-group.length+n>256)return fail('最多 256 个对象')
    const seed={...current,size:Math.max(...group.map(p=>p.size))}
    const ring=arrange(seed,n,radius,radial)
    const first=parts.findIndex(p=>group.includes(p))
    change([...parts.slice(0,first),...ring,...parts.slice(first).filter(p=>!group.includes(p))])
    quantity(n);pick([])
  }
  useEffect(()=>{
    let live=true
    prepare(layer).then(k=>{if(live)setKit(k)}).catch(e=>fail(String(e)))
    return ()=>{live=false}
  },[])
  useLayoutEffect(()=>{
    if(!kit || !canvas.current)return
    const result=kit.draw(parts,canvas.current,bridge)
    report(result?'素材补桥 '+result.before+' → '+result.after+' 块':'')
  },[kit,parts,bridge])
  function change(next:Part[], previous=parts) {
    fail('')
    setPast(h=>[...h.slice(-59),previous]);setFuture([]);setParts(next)
  }
  function patch(values:Partial<Part>){
    if(!current)return
    const next=transform(parts,current,values)
    if(rangeStart.current)setParts(next)
    else change(next)
  }
  async function add(motif:number){
    if (!kit || loading) return
    if (!replace && parts.length>=256) return fail('已达到 256 个对象上限')
    wait(true);fail('')
    try{
      await kit.load(motif)
      if(replace && current && !current.locked){patch({motif});toggle(false)}
      else {const next=part(motif,50,50,kit.list.find(m=>m.id===motif)?.group==='边框'?94:28)
        change([...parts,next]);select(next.id)}
    }catch(e){fail(String(e))}finally{wait(false)}
  }
  function point(e:PointerEvent){
    const rect=canvas.current!.getBoundingClientRect()
    return {x:(e.clientX-rect.left)*100/rect.width,y:(e.clientY-rect.top)*100/rect.height}
  }
  function start(e:PointerEvent<HTMLDivElement>){
    if(!kit||loading)return
    const pos=point(e)
    const kind=(e.target as HTMLElement).dataset.handle || 'move'
    const priority=current?[current,...parts.filter(p=>p!==current).reverse()]:[...parts].reverse()
    const candidates=priority.filter(p=>{
      if(p.locked)return false
      const r=-p.angle*Math.PI/180,dx=pos.x-p.x,dy=pos.y-p.y
      const img=kit.images.get(p.motif)!
      const k=p.size/Math.max(img.width,img.height)/2
      return Math.abs(dx*Math.cos(r)-dy*Math.sin(r))<=k*img.width &&
        Math.abs(dx*Math.sin(r)+dy*Math.cos(r))<=k*img.height
    })
    // Let taps pass through the transparent centre of a frame.
    const item=kind!=='move'?current:candidates.find(p=>kit.hit(p,pos.x,pos.y))??candidates[0]
    if(!item||item.locked)return
    e.currentTarget.setPointerCapture(e.pointerId)
    select(item.id);toggle(false)
    drag.current={...pos,item,kind,start:parts}
  }
  function move(e:PointerEvent){
    const d=drag.current;if(!d)return
    const {x,y}=point(e),p=d.item
    const angle=(a:number,b:number)=>Math.atan2(b-p.y,a-p.x)
    const values=d.kind==='rotate'?{angle:(p.angle+(angle(x,y)-angle(d.x,d.y))*180/Math.PI+720)%360}
      :d.kind==='size'?{size:clamp(p.size*Math.hypot(x-p.x,y-p.y)/Math.max(.1,Math.hypot(d.x-p.x,d.y-p.y)),2,150)}
      :{x:clamp(p.x+x-d.x),y:clamp(p.y+y-d.y)}
    setParts(transform(d.start,p,values))
  }
  function end(){
    const d=drag.current;drag.current=null
    if(d && d.start!==parts)change(parts,d.start)
  }
  function apply(){
    if(!kit||!canvas.current)return
    const store=useProject.getState()
    const mask=encodePaper(canvas.current)
    if(!canvas.current.getContext('2d')!.getImageData(0,0,1024,1024).data.some((v,i)=>i%4===3&&v>=128)){
      fail('画布没有纸张，请添加图案或撤销');return
    }
    const artwork={bridge,base:kit.baseUrl,rendered:encodePaper(kit.raw),parts,glyph:layer.artwork?.glyph}
    store.commit()
    store.update(p=>{
      const target=p.layers.find(l=>l.layerId===layer.layerId)!
      target.maskDataUrl=mask;target.artwork=artwork;p.report=null
    })
    store.pushOp({tool:'motifs.edit',label:'编辑素材',params:{count:parts.length},stubbed:false})
    close()
  }
  const name=(p:Part)=>p.motif===0?'自制吉字':kit?.list.find(m=>m.id===p.motif)?.name??'加载中'
  return <div className="pointer-events-auto absolute inset-0 z-30 flex flex-col gap-3 bg-[#18120f]/95 p-3 text-xs text-[#ffe9d0]">
    <div className="flex items-center gap-2">
      <b className="mr-auto text-sm">素材编辑 · {parts.length} 个对象</b>
      <label className="flex items-center gap-1"><input type="checkbox" checked={!!bridge} onChange={e=>setBridge(e.target.checked?6:0)}/>智能补桥</label>
      {!!bridge && <><input aria-label="桥宽" type="range" min={2} max={20} value={bridge} onChange={e=>setBridge(+e.target.value)}/><span>{bridge}px · {stats}</span></>}
      <span role="alert" className="text-red-300">{error}</span>
      <button className={chip} disabled={!past.length||loading} onClick={()=>{setFuture([parts,...future]);setParts(past.at(-1)!);setPast(past.slice(0,-1))}}>撤销</button>
      <button className={chip} disabled={!future.length||loading} onClick={()=>{setPast([...past,parts]);setParts(future[0]);setFuture(future.slice(1))}}>重做</button>
      <button className={chip} onClick={close}>取消</button>
      <button className="rounded bg-[#c8102e] px-5 py-2 text-white" disabled={!kit||loading} onClick={apply}>应用到纸张</button>
    </div>
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(155px,21%)_minmax(250px,1fr)_238px] gap-3 overflow-auto">
      <aside className="flex min-h-0 flex-col gap-2">
        <input type="search" placeholder="搜索花样簿" value={search} onChange={e=>query(e.target.value)} className="rounded bg-white/10 p-2"/>
        <select aria-label="素材分类" className="rounded bg-[#382b25] p-2" value={category} onChange={e=>filter(e.target.value)}>
          {['全部',...new Set(kit?.list.map(m=>m.group))].map(g=><option key={g}>{g}</option>)}
        </select>
        <div>{replace?'点素材替换选中对象':'点素材添加至画布'}</div>
        <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-2 gap-2 overflow-auto">
          {kit?.list.filter(m=>(category==='全部'||m.group===category)&&(m.name+m.group).includes(search.trim())).map(m=>
            <button key={m.id} disabled={loading} className="truncate" onClick={()=>add(m.id)}>
              <img className="mb-1 aspect-square w-full rounded bg-[#fff5e8] object-contain p-1" loading="lazy" src={import.meta.env.BASE_URL+m.file} alt=""/>{m.name}
            </button>)}
        </div>
      </aside>
      <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-lg bg-black/20 [container-type:size]">
        <div onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
          className="relative aspect-square w-[min(94cqw,90cqh)] touch-none select-none">
          <canvas ref={canvas} width={1024} height={1024} aria-label="素材画布" className="w-full cursor-move bg-[#f8efdf]"/>
          {group.filter(p=>p!==current).map(p=><div key={p.id} className="pointer-events-none absolute aspect-square border border-dashed border-sky-600" style={{left:p.x+'%',top:p.y+'%',width:p.size+'%',transform:'translate(-50%,-50%) rotate('+p.angle+'deg)'}}/>)}
          {current && !current.locked && <div className="pointer-events-none absolute border border-sky-600" style={{left:current.x+'%',top:current.y+'%',width:current.size+'%',aspectRatio:1,transform:'translate(-50%,-50%) rotate('+current.angle+'deg)'}}>
            <button data-handle="rotate" aria-label="旋转手柄" className="pointer-events-auto absolute -top-5 left-1/2 size-5 -translate-x-1/2 cursor-grab rounded-full bg-sky-700 text-white">↻</button>
            {['top-0 left-0','top-0 left-full','top-full left-0','top-full left-full'].map(pos=>
              <span data-handle="size" key={pos} className={'pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize border border-sky-600 bg-white '+pos}/>)}
          </div>}
        </div>
      </div>
      <aside className="space-y-3 overflow-y-auto pr-1">
        <b>对象 · 点击选择</b>
        <div className="flex max-h-36 flex-col gap-1 overflow-auto">
          {parts.map((p,i)=><div key={p.id} className="flex gap-1">
            <input type="checkbox" aria-label={'编组选择 '+(i+1)} disabled={p.locked} checked={picked.includes(p.id)}
              onChange={e=>pick(e.target.checked?[...picked,p.id]:picked.filter(id=>id!==p.id))}/>
            <button className={chip+' flex-1 text-left'} aria-pressed={group.includes(p)} onClick={()=>{select(p.id);toggle(false)}}>
              {i+1}　{name(p)} {p.group?' · 组':''}{p.locked?' · 锁':''}
            </button>
          </div>)}
        </div>
        <div className="flex gap-1">
          <button className={chip} disabled={checked.length<2} onClick={()=>{
            const id=objectId()
            change(parts.map(p=>checked.includes(p)?{...p,group:id,linked:false}:p))
            select(checked[0].id);pick([])
          }}>编组</button>
          <button className={chip} disabled={!current?.group||current.locked} onClick={()=>{patch({group:undefined,linked:false});pick([])}}>取消编组</button>
        </div>
        {current && <>
          <button className={chip} onClick={()=>{toggle(false);patch({locked:!current.locked})}}>{current.locked?'解锁':'锁定位置'}</button>
          <fieldset disabled={current.locked||loading} className="space-y-3">
            {group.length===2 && <label className="block">
              <input type="checkbox" checked={!!current.linked} onChange={e=>patch({linked:e.target.checked})}/> 左右对称联动
            </label>}
            <div className="grid grid-cols-3 gap-1">
              {(['add','cut','fill'] as const).map((mode,i)=><button key={mode} className={chip}
                aria-pressed={(current.mode??'add')===mode}
                disabled={mode!=='add'&&!kit?.baseUrl&&group.includes(parts[0])}
                onClick={()=>patch({mode})}>{['添加','镂空','内填'][i]}</button>)}
            </div>
            <p className="text-stone-400">{current.mode==='fill'?'在下方纸张内保留纹样和轮廓边线，其余内部镂空。':current.mode==='cut'?'从下方纸张剪去当前图案。':'按列表从上到下依次叠加，先选底图，再添加纹样。'}</p>
            <div className="grid grid-cols-2 gap-1">
              <button className={chip} aria-pressed={replace} onClick={()=>toggle(!replace)}>{replace?'取消替换':'替换图案'}</button>
              <button className={chip} disabled={parts.length+group.length>256} onClick={()=>{
                const id=objectId()
                const copies=group.map(p=>({...p,group:p.group?id:undefined,id:objectId(),x:p.linked?p.x:clamp(p.x+5),y:clamp(p.y+5)}))
                change([...parts,...copies]);select(copies[0].id)
              }}>复制</button>
              <button className={chip} onClick={()=>patch({flipX:!current.flipX})}>水平翻转</button>
              <button className={chip} onClick={()=>patch({flipY:!current.flipY})}>垂直翻转</button>
              <button className={chip} onClick={()=>{change(parts.filter(p=>!group.includes(p)));toggle(false)}}>删除</button>
            </div>
            <div className="space-y-3" onPointerDown={e=>{
              if((e.target as HTMLElement).tagName==='INPUT'){
                rangeStart.current=parts
                ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
              }
            }} onLostPointerCapture={()=>{
              const start=rangeStart.current;rangeStart.current=null
              if(start && start!==parts)change(parts,start)
            }}>
            {(['x','y','size','angle'] as const).map((k,i)=><Slider key={k} label={['水平位置','垂直位置','大小','旋转'][i]} min={k==='size'?2:0} max={[100,100,150,360][i]} step={1} value={Math.round(current[k])} format={v=>v+(i===3?'°':'%')} onChange={v=>patch({[k]:v})}/>)}
            </div>
            <div className="space-y-2 border-t border-white/10 pt-2">
              <b>环形排列 · 以当前图案为样本</b>
              <div className="grid grid-cols-4 gap-1">{[2,4,8,16].map(n=>
                <button className={chip} key={n} onClick={()=>layout(n)}>{n} 向</button>)}</div>
              <Slider label="数量" min={2} max={32} step={1} value={count} onChange={quantity}/>
              <Slider label="半径" min={5} max={47} step={1} value={radius} onChange={setRadius}/>
              <label className="block"><input type="checkbox" checked={radial} onChange={e=>orient(e.target.checked)}/> 跟随圆周旋转</label>
              <button className={chip} onClick={()=>layout(count)}>按参数排列</button>
            </div>
          </fieldset>
        </>}
        <p className="leading-relaxed text-stone-400">拖动图案移动，拖四角缩放，顶部手柄旋转。重叠时从对象列表选择。应用后可继续裁剪。</p>
      </aside>
    </div>
  </div>
}

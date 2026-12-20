import { objectId } from './arrange'
import { loadImage, maskFromDataUrl, maskToDataUrl, maskToImageData } from './mask'
import { CANVAS_SIZE as N, type Layer } from '../types/project'

export type Part = {
  group?: string
  linked?: boolean
  mode?: 'add' | 'cut' | 'fill'
  id: string; motif: number; x: number; y: number; size: number; angle: number
  flipX: boolean; flipY: boolean; locked: boolean
}
export type Artwork = { bridge?: number; parts: Part[]; base?: string; rendered: string; glyph?: string }
export type Motif = { id: number; name: string; group: string; file: string }
export function part(motif: number, x=50, y=50, size=25, flipX=false): Part {
  return { id: objectId(), motif, x, y, size, angle:0, flipX, flipY:false, locked:false }
}
export function parseArt(value: unknown): Artwork | undefined {
  if (!value || typeof value !== 'object') return
  const a = value as Artwork
  const png = (s: unknown) => typeof s === 'string' && s.startsWith('data:image/png;base64,')
  if (!Array.isArray(a.parts) || a.parts.length > 256 || !png(a.rendered) ||
      (a.base && !png(a.base)) || (a.glyph && !png(a.glyph))) return
  if (!a.parts.every(p => p && typeof p.id === 'string' && Number.isInteger(p.motif) &&
      p.motif >= 0 && p.motif <= 127 && (p.motif || a.glyph) &&
      [p.x,p.y,p.size,p.angle].every(Number.isFinite) && p.size > 0 && p.size <= 200)) return
  if (a.bridge!==undefined && (!Number.isInteger(a.bridge)||a.bridge<0||a.bridge>20))return
  if (new Set(a.parts.map(p=>p.id)).size !== a.parts.length) return
  return a
}

export function sheet(n=N) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  return canvas
}
export function paint(ctx: CanvasRenderingContext2D, img: HTMLImageElement, p: Part) {
  const unit = ctx.canvas.width / 100
  const ratio = p.size * unit / Math.max(img.width,img.height)
  ctx.save()
  ctx.translate(p.x*unit,p.y*unit)
  ctx.rotate(p.angle*Math.PI/180)
  ctx.scale(p.flipX ? -ratio : ratio,p.flipY ? -ratio : ratio)
  ctx.drawImage(img,-img.width/2,-img.height/2)
  ctx.restore()
}
export function encodePaper(canvas: HTMLCanvasElement) {
  const data = canvas.getContext('2d')!.getImageData(0,0,N,N).data
  const mask = new Uint8Array(N*N)
  for(let i=0;i<mask.length;i++) mask[i] = data[i*4+3]>=128 ? 255 : 0
  return maskToDataUrl({width:N,height:N,mask})
}

export async function prepare(layer: Layer) {
  const list: Motif[] = await (await fetch(import.meta.env.BASE_URL+'索引.json')).json()
  const art = layer.artwork
  const images = new Map<number, HTMLImageElement>()
  async function load(id:number) {
    if (images.has(id)) return
    const file = list.find(m=>m.id===id)?.file
    const src = file ? import.meta.env.BASE_URL+file : id===0 ? art?.glyph : undefined
    if (!src) throw Error('素材不存在')
    images.set(id,await loadImage(src))
  }
  await Promise.all([...new Set(art?.parts.map(p=>p.motif))].map(load))
  const base = sheet(), add = sheet(), cut = sheet()
  const baseUrl = art ? art.base : layer.maskDataUrl
  if (baseUrl) base.getContext('2d')!.putImageData(maskToImageData(await maskFromDataUrl(baseUrl,N), layer.paperColor),0,0)
  // Retain subsequent workbench cuts and additions at their paper coordinates.
  if(art && art.rendered !== layer.maskDataUrl) {
    const old = await maskFromDataUrl(art.rendered,N)
    const now = await maskFromDataUrl(layer.maskDataUrl,N)
    for(let i=0;i<N*N;i++) if(old.mask[i]===now.mask[i]) old.mask[i]=now.mask[i]=0
    cut.getContext('2d')!.putImageData(maskToImageData(old,layer.paperColor),0,0)
    add.getContext('2d')!.putImageData(maskToImageData(now,layer.paperColor),0,0)
  }
  const probe=sheet()
  function hit(p:Part,x:number,y:number) {
    const c=probe.getContext('2d',{willReadFrequently:true})!
    c.clearRect(0,0,N,N)
    paint(c,images.get(p.motif)!,p)
    return c.getImageData(Math.floor(x*N/100)-2,Math.floor(y*N/100)-2,5,5).data.some((v,i)=>i%4===3&&v>=128)
  }
  const raw=sheet()
  const pattern=sheet(), interior=sheet()
  const engine=window.paperGlyph.create(raw)
  // Keep a narrow inner rim and intersect the pattern with the paper beneath it.
  function fillInside(ctx:CanvasRenderingContext2D, group:Part[]){
    const inner=interior.getContext('2d')!
    inner.clearRect(0,0,N,N)
    inner.drawImage(raw,0,0)
    inner.globalCompositeOperation='destination-in'
    for(const [x,y] of [[4,0],[-4,0],[0,4],[0,-4]])inner.drawImage(raw,x,y)
    inner.globalCompositeOperation='source-over'
    const ink=pattern.getContext('2d')!
    ink.clearRect(0,0,N,N)
    for(const p of group)paint(ink,images.get(p.motif)!,p)
    inner.globalCompositeOperation='destination-out'
    inner.drawImage(pattern,0,0)
    inner.globalCompositeOperation='source-over'
    ctx.globalCompositeOperation='destination-out'
    ctx.drawImage(interior,0,0)
    ctx.globalCompositeOperation='source-over'
  }
  function draw(parts: Part[], output: HTMLCanvasElement, width=0) {
    const c=raw.getContext('2d')!
    c.clearRect(0,0,N,N)
    c.drawImage(base,0,0)
    const filled=new Set<string>()
    for (const p of parts) {
      if(p.mode==='fill'){
        if(p.group&&filled.has(p.group))continue
        if(p.group)filled.add(p.group)
        fillInside(c,p.group?parts.filter(m=>m.group===p.group&&m.mode==='fill'):[p])
      }else{
        c.globalCompositeOperation=p.mode==='cut'?'destination-out':'source-over'
        paint(c,images.get(p.motif)!,p)
        c.globalCompositeOperation='source-over'
      }
    }
    const report=width?engine.bridge(width,layer.paperColor):null
    const ctx=output.getContext('2d')!
    ctx.clearRect(0,0,N,N)
    ctx.drawImage(raw,0,0)
    ctx.globalCompositeOperation='destination-out'
    ctx.drawImage(cut,0,0)
    ctx.globalCompositeOperation='source-over'
    ctx.drawImage(add,0,0)
    return report
  }
  return {list,images,load,baseUrl,draw,raw,hit}
}

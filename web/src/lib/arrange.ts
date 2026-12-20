import type { Part } from './motifs'

let serial = 0
export function objectId() {
  // Non-HTTPS LAN previews may not provide randomUUID.
  return crypto.randomUUID?.() ?? 'motif-' + Date.now() + '-' + (++serial)
}

export function members(list:Part[], item:Part) {
  return list.filter(p=>p.id===item.id || (item.group && p.group===item.group))
}
export function center(list:Part[]) {
  const x=list.map(p=>p.x),y=list.map(p=>p.y)
  return {x:(Math.max(...x)+Math.min(...x))/2,y:(Math.max(...y)+Math.min(...y))/2}
}
export function arrange(seed:Part,count:number,radius:number,radial:boolean,cx=50,cy=50) {
  const group=objectId()
  const size=Math.max(2,Math.min(seed.size,2*(50-radius),1.75*radius*Math.sin(Math.PI/count)))
  return Array.from({length:count},(_,i)=>{
    const a=i*2*Math.PI/count
    return {...seed,id:i?objectId():seed.id,group,size,linked:count===2,
      x:cx-radius*Math.cos(a),y:cy-radius*Math.sin(a),
      angle:count===2 && i===1 ? (360-seed.angle)%360 : (seed.angle+(radial?360*i/count:0))%360,
      flipX:count===2 && i===1?!seed.flipX:seed.flipX}
  })
}
export function transform(list:Part[], item:Part, values:Partial<Part>) {
  const selected=members(list,item)
  const pivot=center(selected)
  const turn=(values.angle??item.angle)-item.angle
  const scale=(values.size??item.size)/item.size
  const a=turn*Math.PI/180
  const dx=(values.x??item.x)-item.x,dy=(values.y??item.y)-item.y
  return list.map(p=>{
    if(!selected.includes(p))return p
    if(selected.length===2 && (values.linked??item.linked) && p!==item){
      return {...p,...values,x:100-(values.x??item.x),y:values.y??item.y,
        size:values.size??item.size,angle:(360-(values.angle??item.angle))%360,
        flipX:!(values.flipX??item.flipX),flipY:values.flipY??item.flipY}
    }
    if(selected.length===2 && (values.linked??item.linked))return {...p,...values}
    const x=(p.x-pivot.x)*scale,y=(p.y-pivot.y)*scale
    return {...p,...values,
      x:pivot.x+x*Math.cos(a)-y*Math.sin(a)+dx,
      y:pivot.y+x*Math.sin(a)+y*Math.cos(a)+dy,
      size:Math.min(150,Math.max(2,p.size*scale)),angle:(p.angle+turn+720)%360,
      flipX:values.flipX===undefined?p.flipX:!p.flipX,
      flipY:values.flipY===undefined?p.flipY:!p.flipY}
  })
}

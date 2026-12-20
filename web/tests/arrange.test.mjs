import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, transform, members } from '../src/lib/arrange.ts'

const seed={id:'original',x:50,y:50,motif:5,angle:0,size:50,flipX:false,flipY:false}
test('ring count, spacing, auto fit and paired mirror',()=>{
  for(const n of [2,4,8,16,31]){
    const ring=arrange(seed,n,32,false)
    assert.equal(new Set(ring.map(p=>p.id)).size,n)
    assert.equal(members(ring,ring[0]).length,n)
    for(const p of ring){
      assert.ok(Math.abs(Math.hypot(p.x-50,p.y-50)-32)<1e-6)
      assert.ok(p.size<64*Math.sin(Math.PI/n))
    }
    if(n===2)assert.equal(ring[1].flipX,true)
  }
})
test('translate and rotate selected group without touching outside objects',()=>{
  const ring=arrange(seed,4,20,false)
  const other={...seed,id:'outside'}
  const result=transform([...ring,other],ring[0],{angle:90,x:35})
  assert.equal(result[0].x,55)
  assert.equal(result[0].y,30)
  assert.equal(result[4],other)
  assert.equal(ring[0].angle,0)
})

test('paired edits mirror around paper centre and can detach',()=>{
  const pair=arrange(seed,2,30,false)
  const [a,b]=transform(pair,pair[1],{x:73,y:40,angle:25,size:13})
  assert.deepEqual([a.x,a.y,a.angle,a.size],[27,40,335,13])
  assert.equal(a.flipX,!b.flipX)
  const detached=transform([a,b],b,{linked:false,group:undefined})
  assert.equal(members(detached,detached[0]).length,1)
  assert.equal(transform(detached,detached[0],{x:15})[1].x,73)
})

test('scaling 4/8/16-way rings resizes each motif in place without shifting positions',()=>{
  for(const n of [4,8,16]){
    const ring=arrange(seed,n,32,false)
    const resized=transform(ring,ring[0],{size:45})
    for(let i=0;i<n;i++){
      assert.ok(Math.abs(resized[i].size-45)<1e-9,`n=${n} item ${i} size mismatch`)
      assert.ok(Math.abs(resized[i].x-ring[i].x)<1e-9,`n=${n} item ${i} x shifted`)
      assert.ok(Math.abs(resized[i].y-ring[i].y)<1e-9,`n=${n} item ${i} y shifted`)
    }
  }
})

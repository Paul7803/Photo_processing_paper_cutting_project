import type { LampForegroundEffect, LampPaperLayer, PaperCutLamp } from '../types'
import { createSeededRandom, makeOffscreenCanvas } from './ProceduralTextures'
import { loadHtmlImage } from '../input/PatternInputAdapter'

type Ink = CanvasRenderingContext2D
const shape = (c: Ink, path: string) => c.fill(new Path2D(path))
function oval(c: Ink, x: number, y: number, rx: number, ry: number, angle = 0) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2)
  c.fill()
}

// Draw in a common 1000-unit space. Local aspect correction keeps people and
// buildings upright on both portrait and landscape panels.
function sheet(w: number, h: number) {
  const { canvas, ctx } = makeOffscreenCanvas(w, h)
  ctx.scale(w/1000, h/1000)
  ctx.fillStyle = '#fff'
  return { canvas, ctx }
}

function ridge(c: Ink, heights: number[], seed: number, bottom = 1010) {
  const random = createSeededRandom(seed)
  c.beginPath()
  c.moveTo(0, bottom)
  const steps = 12
  for (let i = 1; i < heights.length; i++) {
    for (let j = 0; j < steps; j++) {
      const t = j/steps
      const h = heights[i-1]*(1-t) + heights[i]*t
      c.lineTo((i-1+t)*1000/(heights.length-1), h + (random()-.5)*12 + 5*Math.sin(i+j*.55))
    }
  }
  c.lineTo(1000, heights[heights.length-1])
  c.lineTo(1000, bottom)
  c.fill()
}

// Tapered cuts with a slightly asymmetric fold along the leaf.
function leaf(c: Ink, x: number, y: number, angle: number, length: number, width: number) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.beginPath()
  c.moveTo(0, 0)
  c.bezierCurveTo(length*.26, -width, length*.52, -width*.72, length, 0)
  c.quadraticCurveTo(length*.43, width, 0, 0)
  c.fill()
  c.restore()
}

function line(c: Ink, path: string, weight: number) {
  c.lineWidth = weight
  c.strokeStyle = '#fff'
  c.stroke(new Path2D(path))
}

// Small overlapping crowns break the skyline without filling the lake.
function woodland(c: Ink, ridgeY: number[], seed: number) {
  const rand = createSeededRandom(seed)
  for (let n = 0; n < 180; n++) {
    const u = rand()*(ridgeY.length-1)
    const k = Math.floor(u)
    const x = u*1000/(ridgeY.length-1)
    const y = ridgeY[k]+(ridgeY[k+1]-ridgeY[k])*(u-k)+9
    const h = (15+rand()*36)*(.72+.35*Math.sin(x*.057))
    c.save()
    c.translate(x,y)
    c.scale(h/100*c.canvas.height/c.canvas.width,h/100)
    c.rotate((rand()-.5)*.27)
    shape(c,'M-4 6 L-3 -30 L-32 -23 L-13 -48 L-25 -43 L-9 -68 L-16 -64 L0 -100 L18 -61 L10 -66 L24 -45 L14 -48 L33 -22 L3 -29 L5 6Z')
    c.restore()
  }
}

function pavilion(c: Ink, x: number, y: number, scale: number, floors: number) {
  c.save()
  c.translate(x, y)
  c.scale(scale*c.canvas.height/c.canvas.width, scale)
  for (let i = 0; i < floors; i++) {
    c.fillRect(-63, -52, 126, 56)
    c.fillRect(-77, -6, 154, 7)
    c.fillRect(-73, -13, 146, 3)
    for (let u = -72; u <= 72; u += 8) c.fillRect(u, -14, 2, 11)
    c.save()
    c.globalCompositeOperation = 'destination-out'
    for (let u = -54; u < 55; u += 18) {
      for (let k = -1; k <= 1; k++) {
        c.fillRect(u+4*k-1.5, -37, 3, 7)
        c.fillRect(u+4*k-1.5, -28, 3, 11)
      }
    }
    c.restore()
    shape(c, 'M-98 -65 Q-79 -49 -45 -69 L-24 -85 H24 L45 -69 Q79 -49 98 -65 Q91 -48 66 -44 H-66 Q-91 -48 -98 -65Z')
    // Fine bands of daylight between the roof tiles and the timber rail.
    c.save()
    c.globalCompositeOperation = 'destination-out'
    line(c, 'M-87 -57 Q-68 -49 -43 -62 H43 Q68 -49 87 -57', 2.8)
    for (let x = -54; x <= 54; x += 9) {
      line(c, 'M'+x+' -47 l'+(-x*.14)+' -10', 2.3)
    }
    for (let x = -66; x < 68; x += 8) c.fillRect(x,-10,4.7,4)
    c.restore()
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side,1)
      shape(c, 'M63 -43 H78 L68 -39 L64 -29Z M86 -56 Q98 -65 100 -73 Q103 -62 93 -55Z')
      if (i === 0) {
        c.fillRect(82,-53,2,35)
        oval(c,83,-33,7,9)
        c.save()
        c.globalCompositeOperation = 'destination-out'
        oval(c,83,-33,4,6)
        c.restore()
      }
      c.restore()
    }
    shape(c, 'M-38 -91 Q0 -79 38 -91 L30 -82 H-30Z')
    c.translate(0, -80)
    c.scale(.86, .86)
  }
  if (floors > 1) {
    shape(c, 'M-30 -3 L0 -38 L30 -3Z M-4 -25 L0 -76 L4 -25Z')
    for (let i = 0; i < 4; i++) oval(c, 0, -35-i*6, 8-i, 2)
  }
  c.restore()
}

function landscape(c: Ink, kind: PaperCutLamp['background'], plane: number) {
  const city = kind === 'oldTown'
  if (plane === 2) {
    if (city) {
      // Stagger waterfront buildings in front of the ends of the bridge.
      shape(c, 'M0 714 H265 V733 H194 L224 746 H0Z M1000 706 H752 V732 H824 L793 751 H1000Z')
      pavilion(c, 218, 714, .85, 2)
      pavilion(c, 789, 710, 1.12, 3)
    } else if (kind === 'peaks') {
      ridge(c, [718, 752, 801, 832, 846, 805, 790, 700, 706], 731)
    } else {
      shape(c, 'M0 694 Q106 750 205 774 L331 792 L130 805 L212 820 H0Z M1000 693 Q880 755 823 778 L713 804 L903 808 L776 825 H1000Z')
    }
    return
  }
  if (plane === 0) {
    if (!city) ridge(c, [514, 465, 516, 580, 527, 568, 535, 468, 500, 405, 492, 425, 390], 235, 727)
    if (city) {
      const shore = [590, 535, 580, 547, 528, 556, 518, 525, 501, 554, 534]
      ridge(c, shore, 849, 720)
      woodland(c, shore, 73)
      for (let i = 0; i < 10; i++) {
        const floor = [2,3,2,4,1,2,1,2,3,2][i]
        pavilion(c, 45+i*101, 607+18*Math.cos(i*4), .83, floor)
      }
    } else {
      pavilion(c, 746, 489, .39, 2)
      c.save()
      c.globalCompositeOperation = 'destination-out'
      shape(c, 'M87 490 L108 515 L103 507 L134 532 L105 501 L107 508Z M559 506 L521 556 L540 538 L535 548 L554 523 L548 528Z M916 452 L869 520 L902 486 L890 493Z')
      c.restore()
    }
    return
  }
  if (city) {
    shape(c, 'M0 702 H229 Q488 398 757 702 H1000 V741 H0Z')
    c.save()
    c.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 5; i++) {
      const x = 298+i*96
      const y = 699-98*Math.sin((i+.5)*Math.PI/5)
      c.fillRect(x-39, y+39, 78, 120)
      oval(c, x, y+39, 39, 39)
    }
    c.restore()
    c.strokeStyle = 'white'
    c.lineWidth = 5
    c.stroke(new Path2D('M229 686 Q488 382 757 686'))
    for (let i = 0; i <= 32; i++) {
      const t = i/32
      c.fillRect(229+518*t+10*t*t, 680-608*t*(1-t), 4, 25)
    }

  } else {
    const shore = [548, 602, 581, 653, 627, 666, 612, 634, 543, 579, 511]
    ridge(c, shore, 122, 736)
    woodland(c, shore, 41)
    shape(c, 'M0 634 Q90 650 156 729 L376 751 L121 765 L273 789 L0 812Z M1000 631 Q902 702 832 728 L639 757 L884 768 L720 802 L1000 821Z')
    if (kind === 'peaks') {
      ridge(c, [712, 702, 729, 689, 694, 707, 677, 624, 640], 492)
      return
    }
  }
  const rand = createSeededRandom(231)
  for (let i = 0; i < 86; i++) {
    const x = rand()*1000
    const y = 744+rand()*234
    if (Math.abs(x-500) > 58+rand()*128) oval(c, x, y, 6+rand()*54, .9+rand()*2)
  }
  for (let row = 0; row < 10; row++) {
    const y = 737+row*9
    const spread = 235-row*11
    for (const side of [-1,1]) {
      const x = 500+side*(spread+rand()*87)
      oval(c,x,y,24+rand()*85,1+rand()*2.4)
      oval(c,x-side*94,y+4,12+rand()*40,1.3)
    }
  }
  if (kind === 'river') {
    shape(c, 'M295 816 Q360 824 432 813 L416 828 H313Z M361 818 V739 Q389 768 404 804 L365 808Z M355 754 L351 807 H313Z')
  }
}

// Branches taper to ribbed clusters of leaves, with open space between crowns.
function tree(c: Ink, seed: number, mirror: boolean, willow: boolean) {
  const rand = createSeededRandom(seed)
  const detail = createSeededRandom(seed+611)
  c.save()
  if (mirror) { c.translate(1000, 0); c.scale(-1, 1) }
  shape(c, 'M0 965 Q110 843 55 723 Q19 603 77 476 Q112 393 66 281 Q37 195 0 179 V0 H80 Q36 117 115 253 Q165 352 108 507 Q68 598 118 715 Q160 821 242 880 L105 940Z')
  function branch(x: number, y: number, a: number, len: number, r: number, n: number) {
    const ex = x+Math.cos(a)*len, ey = y+Math.sin(a)*len
    const mx = (x+ex)/2+(rand()-.5)*len*.31, my = (y+ey)/2+(rand()-.5)*len*.34
    const dx = Math.sin(a)*r, dy = -Math.cos(a)*r
    c.beginPath()
    c.moveTo(x-dx, y-dy)
    c.quadraticCurveTo(mx-dx, my-dy, ex-dx*.54, ey-dy*.54)
    c.lineTo(ex+dx*.54, ey+dy*.54)
    c.quadraticCurveTo(mx+dx, my+dy, x+dx, y+dy)
    c.fill()
    oval(c, ex, ey, r*.61, r*.61)
    if (r > 5) {
      const bx = (x+2*mx+ex)*.25, by = (y+2*my+ey)*.25
      const turn = a + (detail()>.5 ? 1 : -1)*(.65+detail()*.65)
      const tx = bx+Math.cos(turn)*len*.42, ty = by+Math.sin(turn)*len*.42
      line(c, 'M'+bx+' '+by+' Q'+(bx+9)+' '+(ty+6)+' '+tx+' '+ty, r*.22)
      for (let j=0;j<8;j++) leaf(c,tx,ty,turn+(detail()-.5)*4,9+detail()*27,4+detail()*7)
    }
    if (n) {
      branch(ex, ey, a-.22-rand()*.55, len*.73, r*.65, n-1)
      branch(ex, ey, a+.22+rand()*.63, len*.67, r*.64, n-1)
    } else if (willow && ey < 400) {
      const drop = 60+rand()*154
      c.beginPath()
      c.moveTo(ex, ey)
      c.quadraticCurveTo(ex-25, ey+drop*.62, ex+4, ey+drop)
      c.lineWidth = 2.6
      c.strokeStyle = 'white'
      c.stroke()
      for (let k = 0; k < 13; k++) {
        const t = k/13
        leaf(c, ex-50*t*(1-t)+4*t*t, ey+drop*(1.24*t-.24*t*t), 1.57+(k%2 ? -.48 : .46), 17+detail()*23, 4+detail()*4)
      }
    } else {
      for (let i = 0; i < 15; i++) {
        const t = rand()*6.28, d = rand()*32
        leaf(c, ex+Math.cos(t)*d*.55, ey+Math.sin(t)*d*.38, t, 10+rand()*22, 5+rand()*8)
      }
    }
  }
  branch(84, 292, -.78, mirror ? 118 : 129, 22, 4)
  branch(42, 99, -.27, mirror ? 150 : 136, 30, 4)
  branch(36, 88, -.12, 124, 13, 3)
  branch(78, 330, -1.84, 99, 12, 3)
  branch(74, 543, mirror ? -1.27 : -.88, 105, 12, 3)
  if (!willow) branch(89, 751, -.59, 88, 13, 3)
  // Cluster the outer canopy without closing the central light opening.
  for (let i = 0; i < 120; i++) {
    const x = rand()*417
    const y = rand()*104*(1-x/500)
    for (let j = 0; j < 7; j++) oval(c, x+rand()*32, y+rand()*21-18, 7+rand()*12, 4+rand()*4, rand()*3)
  }
  c.globalCompositeOperation = 'destination-out'
  shape(c, 'M100 414 Q119 366 104 323 Q125 369 100 414Z M73 705 Q62 673 62 639 L65 663 L65 645 Q68 686 73 705Z M64 615 Q64 574 83 535 Q70 568 64 615Z M108 791 Q111 766 98 738 Q116 771 108 791Z')
  for (let i=0;i<115;i++) {
    const x = detail()*337
    leaf(c,x,detail()*72*(1-x/440),detail()*6,6+detail()*15,3+detail()*5)
  }
  c.restore()
}

function walkers(c: Ink) {
  c.save()
  c.translate(500, 844)
  const size = Math.min(1, c.canvas.width/c.canvas.height)
  c.scale(size*c.canvas.height/c.canvas.width, size)
  // Two distinct silhouettes sharing a hand, anchored to the bank.
  oval(c, -42, -155, 12, 15)
  shape(c, 'M-49 -145 L-50 -139 Q-64 -137 -65 -125 L-74 -84 L-69 -73 L-64 -74 L-65 -85 L-56 -114 L-56 -85 L-61 -67 L-56 -64 L-57 -8 L-62 1 H-46 L-44 -24 L-40 -65 L-36 -32 L-29 1 H-14 L-21 -8 L-23 -69 L-20 -73 L-28 -110 L-20 -94 L-2 -80 L4 -86 L-13 -103 L-22 -131 L-35 -139 L-36 -145Z')
  oval(c, 43, -141, 11, 14)
  oval(c, 45, -151, 21, 4, .12)
  oval(c, 45, -156, 12, 7)
  shape(c, 'M35 -139 Q29 -133 30 -125 L22 -119 L11 -98 L-3 -85 L2 -79 L18 -93 L27 -106 L28 -91 L14 -46 L27 -43 L30 -6 L25 1 H38 L39 -43 H45 L53 -5 L50 1 H65 L61 -6 L57 -45 L70 -49 L54 -89 L56 -109 L67 -81 L66 -72 L72 -74 L74 -83 L62 -118 L53 -126 L55 -136 L63 -121 Q67 -141 51 -147Z')
  c.restore()
}

export function scenicForeground(effect: LampForegroundEffect, w: number, h: number) {
  const { canvas, ctx } = sheet(w, h)
  if (effect !== 'walkers') {
    tree(ctx, 413, false, effect === 'willows')
    tree(ctx, 786, true, effect === 'willows')
  }
  shape(ctx, 'M0 763 Q112 816 188 849 C332 912 402 820 549 838 Q722 860 811 815 L1000 750 V1010 H0Z')
  if (effect === 'walkers' || effect === 'grove') walkers(ctx)
  const rand = createSeededRandom(38)
  for (let i = 0; i < 100; i++) {
    const x = rand()*1000
    if (x > 380 && x < 620) continue
    const y = 879-105*Math.pow(Math.abs(x-500)/500, 2)
    for (let j = 0; j < 4; j++) oval(ctx, x, y-rand()*22, 3, 12+rand()*24, rand()*1.9-.95)
  }
  ctx.globalCompositeOperation = 'destination-out'
  // Openwork tendrils and five-petal blossoms cut through the lower bank.
  for (const side of [0,1]) {
    ctx.save()
    if (side) { ctx.translate(1000,0); ctx.scale(-1,1) }
    const stemY = (x: number) => 932-27*Math.cos(x/49)+.05*(x-250)
    ctx.beginPath()
    ctx.moveTo(0,stemY(0))
    for (let x=2;x<=500;x+=2) ctx.lineTo(x,stemY(x))
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 3.4
    ctx.stroke()
    for (let i=0;i<21;i++) {
      const x = 12+22*i
      const y = stemY(x)
      for (const sign of [-1,1]) {
        leaf(ctx,x,y,Math.atan(.55*Math.sin(x/49)+.05)+sign*(.72+rand()*.39),16+rand()*15,5+rand()*6)
      }
    }
    for (const [x,y] of [[46,965],[159,902],[296,965],[435,907]]) {
      for (let i=0;i<5;i++) {
        const t = i*Math.PI*.4
        oval(ctx,x+Math.cos(t)*14,y+Math.sin(t)*14,9,5,t)
      }
      oval(ctx,x,y,3,3)
    }
    ctx.restore()
  }
  return canvas
}

const cached = new Map<string, LampPaperLayer[]>()
function scenery(lamp: PaperCutLamp, w: number, h: number) {
  const kind = lamp.background
  if (kind !== 'peaks' && kind !== 'river' && kind !== 'oldTown' && kind !== 'moonLake') return []
  const key = [kind,w,h].join('-')
  const previous = cached.get(key)
  if (previous) return previous
  const layers = [kind === 'oldTown' ? '远城' : '远山', kind === 'oldTown' ? '石拱桥' : '山麓', kind === 'oldTown' ? '临水楼阁' : '近岸'].map((name,i) => {
    const { canvas, ctx } = sheet(w,h)
    landscape(ctx,kind,i)
    return { id: key+i, name, maskDataUrl: canvas.toDataURL(), depthIndex: i,
      translucency: [.69, .97, .87][i], visible: true }
  })
  if (cached.size >= 12) cached.delete(cached.keys().next().value!)
  cached.set(key,layers)
  return layers
}

/** Transient render layers only. Never bake scenery into the editable artwork. */
export async function stageLamp(lamp: PaperCutLamp, w: number, h: number): Promise<PaperCutLamp> {
  const back = scenery(lamp,w,h)
  const scale = lamp.subjectScale ?? 1
  const offset = lamp.subjectOffset ?? 0
  if (!back.length && scale === 1 && !offset) return lamp
  const layers = scale === 1 && !offset ? lamp.layers : await Promise.all(lamp.layers.map(async layer => {
    const img = await loadHtmlImage(layer.svgDataUrl ?? layer.maskDataUrl)
    const { canvas, ctx } = makeOffscreenCanvas(w,h)
    ctx.drawImage(img, w*(1-scale)/2, h*((1-scale)/2+offset), w*scale, h*scale)
    return { ...layer, svgDataUrl: undefined, maskDataUrl: canvas.toDataURL() }
  }))
  return { ...lamp, layers: [...back,...layers], background: lamp.background === 'moonLake' ? 'moonLake' : back.length ? 'none' : lamp.background,
    lighting: { ...lamp.lighting, activeInterLayerIndex: lamp.lighting.activeInterLayerIndex + back.length } }
}

export function sceneSettings(scene: 'moonLake' | 'oldTown') {
  const night = scene === 'moonLake'
  return {
    background: scene,
    foreground: night ? 'grove' as const : 'willows' as const,
    lighting: {
      mode: 'backplate' as const, areaEnabled: true, areaStyle: 'bands' as const,
      areaBandColors: (night ? ['#292698', '#ba84c4', '#ffda48'] : ['#9e4211', '#ffad25', '#ffdc70']) as [string,string,string],
      pointKind: night ? 'moon' as const : 'sun' as const,
      pointX: night ? .48 : .56, pointY: night ? .31 : .29,
      pointRadius: night ? .23 : .17, pointIntensity: 1.28, areaIntensity: 1.15,
      paperFiberStrength: .88, rimLightIntensity: 1.12,
      shadowDepth: .46, translucencyCurve: 1.38, layerSpacing: 1,
    },
  }
}

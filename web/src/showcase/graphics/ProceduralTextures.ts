/**
 * 程序化材质与纹理工厂（ProceduralTextures）。
 *
 * 延续并升级概念版工作室的温润手工质感，全部在本地 Canvas 生成，无需外部网络贴图：
 * - 手工批荡肌理墙面（Plaster + Bump）
 * - 多木种实木纹理（地板拼花、木梁、胡桃木、桌面、红木）
 * - 麻布编织地毯（Rug + Bump）
 * - 软木展板纹理（Cork + Bump）
 * - 绿色自愈切割垫（Cutting Mat）
 * - 藤编篮纹理（Wicker）
 * - 特种宣纸纤维纹理（Xuan Paper Fiber —— 用于纸雕灯去塑料感）
 * - 窗外竹林晴空与星空夜幕贴图（Day Sky & Night Star Sky）
 */

import * as THREE from 'three'

/** 确定性伪随机数生成器（保证每次刷新木纹与肌理稳定一致） */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function makeOffscreenCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  return { canvas, ctx }
}

function asColorTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 6,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

function asLinearTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.needsUpdate = true
  return tex
}

export interface TexturePair {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
}

/** 暖米色手工批荡灰泥墙面纹理 */
export function createPlasterTextures(): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(101)

  ctx.fillStyle = '#ddd0bc'
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  for (let i = 0; i < 160; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const r = 28 + rand() * 88
    const warm = rand() > 0.5 ? 'rgba(202, 185, 160, 0.11)' : 'rgba(236, 226, 210, 0.12)'
    const g = ctx.createRadialGradient(x, y, 2, x, y, r)
    g.addColorStop(0, warm)
    g.addColorStop(1, 'rgba(221, 208, 188, 0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)

    const bVal = rand() > 0.5 ? 'rgba(155,155,155,0.16)' : 'rgba(100,100,100,0.16)'
    const bg = bctx.createRadialGradient(x, y, 2, x, y, r)
    bg.addColorStop(0, bVal)
    bg.addColorStop(1, 'rgba(128,128,128,0)')
    bctx.fillStyle = bg
    bctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  for (let i = 0; i < 90; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const r = 24 + rand() * 45
    const a0 = rand() * Math.PI * 2
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(176, 158, 132, 0.08)' : 'rgba(248, 240, 226, 0.08)'
    ctx.lineWidth = 2 + rand() * 4
    ctx.beginPath()
    ctx.arc(x, y, r, a0, a0 + 0.9 + rand() * 0.9)
    ctx.stroke()

    bctx.strokeStyle = rand() > 0.5 ? 'rgba(170,170,170,0.18)' : 'rgba(85,85,85,0.18)'
    bctx.lineWidth = 2 + rand() * 3
    bctx.beginPath()
    bctx.arc(x, y, r, a0, a0 + 0.9 + rand() * 0.9)
    bctx.stroke()
  }

  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512
    const y = rand() * 512
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(120,102,80,0.06)'
    ctx.fillRect(x, y, 2, 2)
  }

  return {
    map: asColorTexture(c, 2.5, 1.5),
    bumpMap: asLinearTexture(bc, 2.5, 1.5),
  }
}

export interface WoodPalette {
  base: string
  tones?: string[]
  dark: string
  light: string
}

/** 生成实木纹理（支持整板木纹与错缝拼接地板） */
export function createWoodTextures(
  palette: WoodPalette,
  seed: number,
  vertical = false,
  planks = 0,
): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(seed)

  ctx.fillStyle = palette.base
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  if (planks > 0 && palette.tones && palette.tones.length > 0) {
    const ph = 512 / planks
    for (let p = 0; p < planks; p++) {
      const y0 = p * ph
      ctx.fillStyle = palette.tones[Math.floor(rand() * palette.tones.length)]
      ctx.fillRect(0, y0, 512, ph)

      const splits = 1 + Math.floor(rand() * 2)
      for (let s = 0; s < splits; s++) {
        const sx = Math.floor((0.12 + rand() * 0.76) * 512)
        ctx.fillStyle = palette.tones[Math.floor(rand() * palette.tones.length)]
        ctx.fillRect(sx, y0, 512 - sx, ph)
        ctx.fillStyle = 'rgba(28, 15, 7, 0.55)'
        ctx.fillRect(sx - 1, y0, 2, ph)
        bctx.fillStyle = '#252525'
        bctx.fillRect(sx - 1, y0, 2, ph)
      }

      for (let g = 0; g < 36; g++) {
        const gy = y0 + rand() * ph
        ctx.strokeStyle = rand() > 0.45 ? palette.dark : palette.light
        ctx.lineWidth = 0.7 + rand() * 2.1
        ctx.beginPath()
        ctx.moveTo(0, gy)
        const amp = 1.2 + rand() * 3.5
        const freq = 0.008 + rand() * 0.015
        const phase = rand() * Math.PI * 2
        for (let x = 0; x <= 512; x += 32) {
          ctx.lineTo(x, gy + Math.sin(x * freq + phase) * amp)
        }
        ctx.stroke()

        bctx.strokeStyle = rand() > 0.5 ? 'rgba(155,155,155,0.28)' : 'rgba(95,95,95,0.28)'
        bctx.lineWidth = 1
        bctx.stroke()
      }

      ctx.fillStyle = 'rgba(22, 12, 6, 0.62)'
      ctx.fillRect(0, y0, 512, 2)
      ctx.fillStyle = 'rgba(255, 220, 175, 0.08)'
      ctx.fillRect(0, y0 + 2, 512, 1.5)
      bctx.fillStyle = '#202020'
      bctx.fillRect(0, y0, 512, 2.5)
    }
  } else {
    for (let i = 0; i < 220; i++) {
      const pos = rand() * 512
      ctx.strokeStyle = rand() > 0.45 ? palette.dark : palette.light
      ctx.lineWidth = 0.8 + rand() * 2.8
      ctx.beginPath()
      const amp = 2 + rand() * 6
      const freq = 0.006 + rand() * 0.016
      const phase = rand() * Math.PI * 2
      if (vertical) {
        ctx.moveTo(pos, 0)
        for (let y = 0; y <= 512; y += 32) ctx.lineTo(pos + Math.sin(y * freq + phase) * amp, y)
      } else {
        ctx.moveTo(0, pos)
        for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, pos + Math.sin(x * freq + phase) * amp)
      }
      ctx.stroke()

      bctx.strokeStyle = rand() > 0.5 ? 'rgba(165,165,165,0.25)' : 'rgba(90,90,90,0.25)'
      bctx.lineWidth = 1.2
      bctx.stroke()
    }
    for (let k = 0; k < 4; k++) {
      const kx = rand() * 512
      const ky = rand() * 512
      const kr = 6 + rand() * 14
      const g = ctx.createRadialGradient(kx, ky, 1, kx, ky, kr)
      g.addColorStop(0, 'rgba(28,16,8,0.42)')
      g.addColorStop(1, 'rgba(28,16,8,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(kx, ky, vertical ? kr * 0.5 : kr * 1.4, vertical ? kr * 1.4 : kr * 0.5, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  return { map: asColorTexture(c), bumpMap: asLinearTexture(bc) }
}

/** 亚麻粗编地毯纹理 */
export function createRugTextures(): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(303)

  ctx.fillStyle = '#c8b496'
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  for (let y = 0; y < 512; y += 4) {
    for (let x = 0; x < 512; x += 4) {
      const odd = ((x >> 2) + (y >> 2)) & 1
      const delta = (rand() - 0.5) * 18
      const r = Math.min(255, Math.max(0, (odd ? 204 : 186) + delta))
      const g = Math.min(255, Math.max(0, (odd ? 185 : 166) + delta))
      const b = Math.min(255, Math.max(0, (odd ? 156 : 138) + delta))
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`
      ctx.fillRect(x, y, 4, 4)

      const bv = odd ? 150 + delta : 102 + delta
      bctx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`
      bctx.fillRect(x, y, 4, 4)
    }
  }

  ctx.strokeStyle = 'rgba(130, 108, 82, 0.45)'
  ctx.lineWidth = 10
  ctx.strokeRect(12, 12, 488, 488)
  ctx.strokeStyle = 'rgba(235, 222, 198, 0.35)'
  ctx.lineWidth = 2
  ctx.strokeRect(18, 18, 476, 476)

  return { map: asColorTexture(c, 1, 1, 8), bumpMap: asLinearTexture(bc, 1, 1) }
}

/** 展览墙软木颗粒板纹理 */
export function createCorkTextures(): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(404)

  ctx.fillStyle = '#bc9468'
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  const colors = ['#c7a176', '#b1875a', '#9c7248', '#d0ae84', '#a47b50', '#8d653d']
  for (let i = 0; i < 6200; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const w = 1.5 + rand() * 5
    const h = 1.5 + rand() * 4
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)]
    ctx.globalAlpha = 0.45 + rand() * 0.45
    ctx.fillRect(x, y, w, h)

    const bv = 90 + Math.floor(rand() * 80)
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`
    bctx.fillRect(x, y, w, h)
  }
  ctx.globalAlpha = 1

  const g = ctx.createRadialGradient(256, 256, 140, 256, 256, 360)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, 'rgba(65, 38, 16, 0.22)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 512)

  return { map: asColorTexture(c, 1, 1), bumpMap: asLinearTexture(bc, 1, 1) }
}

/** 宣纸素绫展板纹理（用于「剪纸动起来」中式展框底布） */
export function createSilkBoardTextures(): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(612)

  ctx.fillStyle = '#2d231c'
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  for (let y = 0; y < 512; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(255, 226, 188, 0.035)' : 'rgba(0, 0, 0, 0.04)'
    ctx.fillRect(0, y, 512, 1.5)
  }
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 512
    const y = rand() * 512
    ctx.fillStyle = rand() > 0.5 ? 'rgba(244, 212, 168, 0.04)' : 'rgba(14, 9, 6, 0.08)'
    ctx.fillRect(x, y, 3, 1.5)
  }
  const g = ctx.createRadialGradient(256, 256, 80, 256, 256, 360)
  g.addColorStop(0, 'rgba(255, 220, 170, 0.05)')
  g.addColorStop(1, 'rgba(8, 5, 3, 0.35)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 512)

  return { map: asColorTexture(c, 1, 1), bumpMap: asLinearTexture(bc, 1, 1) }
}

/** 绿色刻度切割垫纹理 */
export function createCuttingMatTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(1024, 512)
  ctx.fillStyle = '#2d685c'
  ctx.fillRect(0, 0, 1024, 512)

  const grad = ctx.createLinearGradient(0, 0, 1024, 512)
  grad.addColorStop(0, 'rgba(255,255,255,0.04)')
  grad.addColorStop(0.5, 'rgba(0,0,0,0.03)')
  grad.addColorStop(1, 'rgba(255,255,255,0.03)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1024, 512)

  const pad = 34
  const gw = 1024 - pad * 2
  const gh = 512 - pad * 2

  ctx.strokeStyle = 'rgba(225, 245, 236, 0.28)'
  ctx.lineWidth = 1
  const cols = 24
  const rows = 12
  for (let i = 0; i <= cols; i++) {
    const x = pad + (gw / cols) * i
    ctx.beginPath()
    ctx.moveTo(x, pad)
    ctx.lineTo(x, pad + gh)
    ctx.stroke()
  }
  for (let j = 0; j <= rows; j++) {
    const y = pad + (gh / rows) * j
    ctx.beginPath()
    ctx.moveTo(pad, y)
    ctx.lineTo(pad + gw, y)
    ctx.stroke()
  }

  ctx.strokeStyle = 'rgba(235, 252, 244, 0.68)'
  ctx.lineWidth = 2
  ctx.strokeRect(pad, pad, gw, gh)
  for (let i = 0; i <= cols; i += 4) {
    const x = pad + (gw / cols) * i
    ctx.beginPath()
    ctx.moveTo(x, pad)
    ctx.lineTo(x, pad + gh)
    ctx.stroke()
  }
  for (let j = 0; j <= rows; j += 4) {
    const y = pad + (gh / rows) * j
    ctx.beginPath()
    ctx.moveTo(pad, y)
    ctx.lineTo(pad + gw, y)
    ctx.stroke()
  }

  ctx.strokeStyle = 'rgba(225, 245, 236, 0.25)'
  ctx.lineWidth = 1.2
  ctx.setLineDash([6, 6])
  ctx.beginPath()
  ctx.moveTo(pad, pad + gh)
  ctx.lineTo(pad + gh, pad)
  ctx.moveTo(pad + gw, pad + gh)
  ctx.lineTo(pad + gw - gh, pad)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.fillStyle = 'rgba(235, 252, 244, 0.72)'
  ctx.font = '600 13px monospace'
  ctx.textAlign = 'center'
  for (let i = 0; i <= cols; i += 2) {
    const x = pad + (gw / cols) * i
    ctx.fillText(String(i), x, pad - 10)
    ctx.fillText(String(i), x, pad + gh + 20)
  }

  return asColorTexture(c, 1, 1, 8)
}

/** 藤编收纳篮纹理 */
export function createWickerTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(256, 256)
  const rand = createSeededRandom(505)
  ctx.fillStyle = '#735133'
  ctx.fillRect(0, 0, 256, 256)
  for (let y = 0; y < 256; y += 10) {
    for (let x = 0; x < 256; x += 20) {
      const offset = ((y / 10) % 2) * 10
      const shade = 95 + Math.floor(rand() * 38)
      ctx.fillStyle = `rgb(${shade + 32}, ${shade}, ${shade - 32})`
      ctx.fillRect((x + offset) % 256, y + 1, 18, 7)
      ctx.fillStyle = 'rgba(30, 18, 8, 0.35)'
      ctx.fillRect((x + offset) % 256, y + 8, 18, 2)
    }
  }
  return asColorTexture(c, 2, 2)
}

/** 窗玻璃柔和散射薄雾纹理 */
export function createWindowGlazeTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 256)
  const g = ctx.createRadialGradient(240, 145, 18, 256, 128, 270)
  g.addColorStop(0, 'rgba(255, 251, 232, 0.62)')
  g.addColorStop(0.45, 'rgba(255, 240, 206, 0.36)')
  g.addColorStop(1, 'rgba(246, 224, 184, 0.18)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 256)
  return asColorTexture(c, 1, 1)
}

/** 窗外晨曦/晴日竹林背景贴图 */
export function createDaySkyBackdropTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(1024, 512)
  const g = ctx.createRadialGradient(480, 270, 30, 510, 270, 520)
  g.addColorStop(0, '#fffef6')
  g.addColorStop(0.28, '#fff1cf')
  g.addColorStop(0.62, '#edd5a6')
  g.addColorStop(1, '#cfb88e')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1024, 512)

  const rand = createSeededRandom(707)
  const clusters = [
    ...Array.from({ length: 14 }, () => 80 + rand() * 290),
    ...Array.from({ length: 14 }, () => 650 + rand() * 300),
    ...Array.from({ length: 6 }, () => 360 + rand() * 300),
  ]
  for (const x of clusters) {
    const tilt = (rand() - 0.5) * 110
    const w = 4 + rand() * 7
    const distAlpha = Math.abs(x - 500) < 170 ? 0.1 : 0.18 + rand() * 0.16
    ctx.strokeStyle = `rgba(148, 152, 102, ${distAlpha})`
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x, 512)
    ctx.quadraticCurveTo(x + tilt * 0.45, 250, x + tilt, 0)
    ctx.stroke()

    for (let l = 0; l < 16; l++) {
      const ly = 25 + rand() * 420
      const lx = x + tilt * (1 - ly / 512) + (rand() - 0.5) * 52
      const len = 28 + rand() * 32
      const ang = (rand() - 0.5) * 2.2
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(ang)
      ctx.fillStyle = `rgba(136, 146, 90, ${distAlpha * 1.15})`
      ctx.beginPath()
      ctx.moveTo(-len * 0.5, 0)
      ctx.quadraticCurveTo(0, -5.5, len * 0.5, 0)
      ctx.quadraticCurveTo(0, 5.5, -len * 0.5, 0)
      ctx.fill()
      ctx.restore()
    }
  }
  return asColorTexture(c, 1, 1)
}

/** 窗外静谧深邃蓝黑星空夜幕贴图（随时间平滑淡入，纯净蓝黑色调不发灰发绿） */
export function createNightSkyBackdropTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(1024, 512)
  const g = ctx.createLinearGradient(0, 0, 0, 512)
  g.addColorStop(0, '#040812')
  g.addColorStop(0.45, '#091426')
  g.addColorStop(0.82, '#10203a')
  g.addColorStop(1, '#162945')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1024, 512)

  // 柔和清冷的高空月晕（克制通透的靛蓝微光）
  const moonGlow = ctx.createRadialGradient(470, 148, 4, 470, 148, 210)
  moonGlow.addColorStop(0, 'rgba(195, 220, 255, 0.24)')
  moonGlow.addColorStop(0.32, 'rgba(92, 134, 198, 0.13)')
  moonGlow.addColorStop(1, 'rgba(9, 20, 38, 0)')
  ctx.fillStyle = moonGlow
  ctx.fillRect(0, 0, 1024, 512)

  // 细碎清澈的夜空星点
  const rand = createSeededRandom(913)
  for (let i = 0; i < 210; i++) {
    const sx = rand() * 1024
    const sy = rand() * 345
    const sr = 0.45 + Math.pow(rand(), 2.4) * 1.45
    ctx.fillStyle = `rgba(218, 234, 255, ${0.18 + rand() * 0.62})`
    ctx.beginPath()
    ctx.arc(sx, sy, sr, 0, Math.PI * 2)
    ctx.fill()
  }

  // 远山与庭院远树深蓝黑剪影
  ctx.fillStyle = 'rgba(5, 11, 22, 0.86)'
  ctx.beginPath()
  ctx.moveTo(0, 512)
  ctx.lineTo(0, 380)
  ctx.quadraticCurveTo(220, 318, 470, 372)
  ctx.quadraticCurveTo(750, 298, 1024, 362)
  ctx.lineTo(1024, 512)
  ctx.closePath()
  ctx.fill()

  return asColorTexture(c, 1, 1)
}

/** 3D 竹叶精灵贴图 */
export function createBambooLeafTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(128, 32)
  ctx.fillStyle = '#adb578'
  ctx.beginPath()
  ctx.moveTo(4, 16)
  ctx.quadraticCurveTo(64, 3, 124, 16)
  ctx.quadraticCurveTo(64, 29, 4, 16)
  ctx.fill()
  return asColorTexture(c, 1, 1)
}

/** 丁达尔光束贴图 */
export function createSunRayTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(256, 512)
  const g = ctx.createLinearGradient(0, 0, 0, 512)
  g.addColorStop(0, 'rgba(255, 232, 178, 0.22)')
  g.addColorStop(0.45, 'rgba(255, 224, 162, 0.10)')
  g.addColorStop(1, 'rgba(255, 214, 140, 0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 512)

  const mask = ctx.createLinearGradient(0, 0, 256, 0)
  mask.addColorStop(0, 'rgba(0,0,0,1)')
  mask.addColorStop(0.2, 'rgba(0,0,0,0)')
  mask.addColorStop(0.8, 'rgba(0,0,0,0)')
  mask.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, 256, 512)

  return asColorTexture(c, 1, 1)
}

/** 柔和光尘粒子贴图 */
export function createSoftCircleTexture(): THREE.CanvasTexture {
  const { canvas: c, ctx } = makeOffscreenCanvas(64, 64)
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30)
  g.addColorStop(0, 'rgba(255, 244, 210, 1)')
  g.addColorStop(0.4, 'rgba(255, 224, 155, 0.55)')
  g.addColorStop(1, 'rgba(255, 210, 130, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return asColorTexture(c, 1, 1)
}

let cachedPaperFiberCanvas: HTMLCanvasElement | null = null

/**
 * 获取缓存的特种手工宣纸纤维纹理画布（用于纸雕灯纸层叠加，彻底消除数码塑料感）。
 */
export function getSpecialtyPaperFiberCanvas(): HTMLCanvasElement {
  if (cachedPaperFiberCanvas) return cachedPaperFiberCanvas

  const size = 256
  const { canvas, ctx } = makeOffscreenCanvas(size, size)
  const rand = createSeededRandom(2026)

  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, size, size)

  // 细密纸浆颗粒底噪
  const img = ctx.getImageData(0, 0, size, size)
  for (let i = 0; i < size * size; i++) {
    const n = 128 + Math.round((rand() - 0.5) * 44)
    img.data[i * 4] = n
    img.data[i * 4 + 1] = n
    img.data[i * 4 + 2] = n
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)

  // 有机长短植物纤维丝（桑皮纸/宣纸特征）
  for (let i = 0; i < 420; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 5 + rand() * 18
    const ang = rand() * Math.PI * 2
    const bright = rand() > 0.45
    ctx.strokeStyle = bright ? 'rgba(220, 210, 195, 0.28)' : 'rgba(62, 54, 46, 0.24)'
    ctx.lineWidth = 0.5 + rand() * 0.9
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(
      x + Math.cos(ang + 0.35) * len * 0.5,
      y + Math.sin(ang + 0.35) * len * 0.5,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len,
    )
    ctx.stroke()
  }

  cachedPaperFiberCanvas = canvas
  return canvas
}

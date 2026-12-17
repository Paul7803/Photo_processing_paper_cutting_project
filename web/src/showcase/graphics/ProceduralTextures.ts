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

  ctx.fillStyle = '#e5dacc'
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

  // Mineral speckle, short trowel ridges and pores share the same relief.
  for (let i = 0; i < 26000; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const raised = rand() > 0.42
    ctx.fillStyle = raised ? 'rgba(255,252,241,0.24)' : 'rgba(92,68,50,0.094)'
    bctx.fillStyle = raised ? '#989898' : '#686868'
    const w = 0.4 + rand() * 1.1
    ctx.fillRect(x, y, w, 1)
    bctx.fillRect(x, y, w, 1)
    if (i % 350 === 0) {
      const dx = (rand() - 0.5) * 20
      const dy = (rand() - 0.5) * 24
      for (const brush of [ctx, bctx]) {
        brush.strokeStyle = brush.fillStyle
        brush.lineWidth = 0.66
        brush.beginPath()
        brush.moveTo(x, y)
        brush.quadraticCurveTo(x + dx * 0.68, y + dy * 0.35, x + dx, y + dy)
        brush.stroke()
      }
    }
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
  const size = planks ? 1024 : 512
  const { canvas: c, ctx } = makeOffscreenCanvas(size, size)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(size, size)
  const rand = createSeededRandom(seed)
  const color = ctx.createImageData(size, size)
  const height = bctx.createImageData(size, size)
  const count = Math.max(1, planks)
  const contrast = !planks && palette.tones ? 0.32 : 1
  const ph = size / count
  const tones = planks && palette.tones?.length ? palette.tones : [palette.base]
  const rgb = tones.map(hex => new THREE.Color(hex).convertLinearToSRGB().multiplyScalar(255))
  // Long fibres bend around knots. Each board gets an independent cut through the grain.
  const noise = Float32Array.from({ length: 4096 }, () => rand() - 0.5)
  const sample = (v: number) => {
    const i = Math.floor(v)
    const t = v - i
    return noise[i & 4095] * (1 - t) + noise[(i + 1) & 4095] * t
  }
  for (let row = 0; row < count; row++) {
    const split = planks ? Math.floor(size * (0.15 + rand() * 0.7)) : size
    for (const [start, end] of [[0, split], [split, size]]) {
      if (end <= start) continue
      const tone = rgb[Math.floor(rand() * rgb.length)]
      const origin = rand() * 4032
      const knotX = start + rand() * (end - start)
      const knotY = (row + rand()) * ph
      const width = planks ? 32 : 65
      for (let y = Math.floor(row * ph); y < Math.floor((row + 1) * ph); y++) {
        const dy = (y - knotY) / (width * 0.28)
        for (let x = start; x < end; x++) {
          const dx = (x - knotX) / width
          const ring = 1 / (1 + dx * dx + dy * dy)
          const grain = y + origin + 0.9 * sample(x * 0.042 + origin)
            + 8 * sample(x * 0.004 + y * 0.009 + origin) - dy * ring * width * 0.44
          const fibre = sample(grain * 1.17) * 0.13 + sample(grain * 0.28) * 0.12
            + sample(grain * 0.067) * 0.1 + (rand() - 0.5) * 0.082
          const seam = planks && (y === Math.floor(row * ph) || x === start)
          const value = seam ? 0.55 : 1 + contrast * (fibre - ring ** 4 * 0.34 + 0.035 * Math.sin(grain * 1.42))
          const i = (vertical ? x * size + y : y * size + x) * 4
          color.data[i] = tone.r * value
          color.data[i + 1] = tone.g * value
          color.data[i + 2] = tone.b * value
          height.data[i] = height.data[i + 1] = height.data[i + 2] = seam ? 48 : 128 + 160 * contrast * fibre
          height.data[i + 3] = color.data[i + 3] = 255
        }
      }
    }
  }
  ctx.putImageData(color, 0, 0)
  bctx.putImageData(height, 0, 0)
  for (let i = 0; i < size * 2; i++) {
    ctx.fillStyle = rand() < 0.55 ? palette.dark : palette.light
    const x = rand() * size
    const y = rand() * size
    const len = rand() * 22
    ctx.fillRect(x, y, vertical ? 0.6 : len, vertical ? len : 0.6)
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

  for (let y = 0; y < 512; y += 3) {
    for (let x = 0; x < 512; x += 2) {
      const warp = (x / 2 + y / 3) % 2 === 0
      const shade = Math.floor(rand() * 36)
      ctx.fillStyle = 'rgb(' + (157 + shade) + ',' + (139 + shade) + ',' + (113 + shade) + ')'
      ctx.fillRect(x, y, 2, 3)
      ctx.fillStyle = 'rgba(253,235,207,0.54)'
      bctx.fillStyle = '#a7a7a7'
      ctx.fillRect(x, y, warp ? 1 : 2, warp ? 3 : 1)
      bctx.fillRect(x, y, warp ? 1 : 2, warp ? 3 : 1)
    }
  }
  ctx.strokeStyle = 'rgba(94, 70, 54, 0.48)'
  ctx.lineWidth = 3
  ctx.strokeRect(1, 1, 510, 510)

  return { map: asColorTexture(c, 1, 1, 8), bumpMap: asLinearTexture(bc, 1, 1) }
}

/** 展览墙软木颗粒板纹理 */
export function createCorkTextures(): TexturePair {
  const { canvas: c, ctx } = makeOffscreenCanvas(512, 512)
  const { canvas: bc, ctx: bctx } = makeOffscreenCanvas(512, 512)
  const rand = createSeededRandom(404)

  ctx.fillStyle = '#b59069'
  ctx.fillRect(0, 0, 512, 512)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, 512, 512)

  const colors = ['#c7a176', '#b1875a', '#9c7248', '#d0ae84', '#a47b50', '#8d653d']
  for (let i = 0; i < 34000; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const w = 0.4 + rand() * 2.4
    const h = 0.5 + rand() * 1.7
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
  g.addColorStop(0, 'rgba(255, 251, 232, 0.8)')
  g.addColorStop(0.45, 'rgba(255, 240, 206, 0.52)')
  g.addColorStop(1, 'rgba(246, 224, 184, 0.22)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 256)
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

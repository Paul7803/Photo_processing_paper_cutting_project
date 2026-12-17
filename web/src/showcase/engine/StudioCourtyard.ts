import * as THREE from 'three'
import { createSeededRandom, makeOffscreenCanvas } from '../graphics/ProceduralTextures'

// One world space for the wall openings, threshold, courtyard floor and moving foliage.
// Y = 0 is finished floor level. Outdoors extends towards negative Z.
export const BACK_Z = -2.6
export const WALL_DEPTH = 0.22
export const FACADE_Z = BACK_Z - WALL_DEPTH
export const WINDOW = { left: -2.26, right: 0.86, sill: 0.96, top: 2.58 }
export const DOOR = { x: 2.02, width: 0.94, height: 2.18 }

export function horizon(night: boolean) {
  const { canvas, ctx } = makeOffscreenCanvas(3072, 896)
  const { width, height } = canvas
  const sky = ctx.createLinearGradient(0, 0, 0, height)
  sky.addColorStop(0, night ? '#050e20' : '#78a8c3')
  sky.addColorStop(0.55, night ? '#11223e' : '#eaf4fc')
  sky.addColorStop(0.8, night ? '#446289' : '#fffdf5')
  sky.addColorStop(1, night ? '#16293a' : '#ebd6aa')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)

  if (night) {
    const star = createSeededRandom(519)
    for (let i = 0; i < 1700; i++) {
      ctx.globalAlpha = 0.12 + star() * 0.64
      ctx.fillStyle = '#deeaff'
      const r = 0.52 + star() ** 4 * 1.75
      ctx.fillRect(star() * width, star() * height * 0.76, r, r)
    }
    ctx.globalAlpha = 1
  }

  // Identical ridges and tree crowns in both exposures. Only the palette changes.
  const rand = createSeededRandom(707)
  for (let layer = 0; layer < 3; layer++) {
    ctx.fillStyle = (night ? ['#314764', '#20364e', '#142a37'] : ['#ece5cc', '#d1d3ac', '#94a078'])[layer]
    for (let x = 0; x < width; x++) {
      const y = 689 + 44 * layer + 19 * Math.sin(x / 131 + layer) + 8 * Math.sin(x / 51) + 3 * rand()
      ctx.fillRect(x, y, 1, height - y)
    }
  }
  for (let i = 0; i < 150; i++) {
    const x = rand() * width
    const y = 713 + rand() * 95
    const size = 19 + rand() * 42
    const tone = Math.floor(rand() * 3)
    ctx.fillStyle = (night ? ['#112131', '#1a3040', '#102131'] : ['#91a16e', '#b3ba87', '#809164'])[tone]
    ctx.fillRect(x, y, 4, height - y)
    for (let j = 0; j < 22; j++) {
      const a = rand() * Math.PI * 2
      const r = size * Math.sqrt(rand())
      const cx = x + Math.sin(a) * r
      const cy = y + Math.cos(a) * r
      ctx.globalAlpha = 0.54 + rand() * 0.45
      ctx.beginPath()
      ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2)
      ctx.fill()
      for (let k = 0; k < 16; k++) {
        ctx.fillRect(cx + (rand() - 0.5) * size * 0.88, cy + (rand() - 0.5) * size * 0.84, 4, 3)
      }
    }
    ctx.globalAlpha = 1
  }
  // Defocus only the landscape, keeping pinpoints of light crisp.
  ctx.filter = 'blur(2px)'
  ctx.drawImage(canvas, 0, 580, width, height - 580, 0, 580, width, height - 580)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

const V = THREE.Vector3

/** A single indexed mesh per culm, including joints, branchlets and curved leaf blades. */
export function bamboo(seed: number, radius: number) {
  const random = createSeededRandom(seed)
  const points: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  function vertex(p: THREE.Vector3, light: number) {
    points.push(p.x, p.y, p.z)
    colors.push(light, light, light)
  }
  function shoot(a: THREE.Vector3, b: THREE.Vector3, r: number, end: number, light: number) {
    const axis = b.clone().sub(a).normalize()
    const u = new V(axis.y, -axis.x, 0).normalize()
    const v = new V().crossVectors(axis, u)
    const start = points.length / 3
    const sides = r > 0.01 ? 10 : 4
    for (let i = 0; i < sides; i++) {
      const t = i * 2 * Math.PI / sides
      const n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t))
      const f = light * (0.8 + 0.28 * n.x + 0.18 * n.z)
      vertex(a.clone().addScaledVector(n, r), f)
      vertex(b.clone().addScaledVector(n, end), f * 1.12)
      const p = start + 2 * i
      const q = start + 2 * ((i + 1) % sides)
      indices.push(p, q, p + 1, q, q + 1, p + 1)
    }
  }
  function leaf(base: THREE.Vector3, direction: number) {
    const length = 0.14 + random() * 0.23
    const width = length * (0.041 + random() * 0.039)
    const angle = random() * 1.9 - 1.17
    const bend = random() * 0.64 + 0.26
    const light = 0.54 + random() * 0.78
    const out = new V(Math.cos(direction), 0, Math.sin(direction))
    const across = new V(-out.z, 0, out.x).multiplyScalar(random() - 0.5)
    across.y = 0.95
    for (let i = 0; i <= 5; i++) {
      const t = i / 5
      const p = base.clone().addScaledVector(out, length * t * Math.cos(angle))
      p.y += length * (t * Math.sin(angle) - bend * t * t)
      const w = width * Math.sin(Math.PI * t) ** 0.78
      const index = points.length / 3
      vertex(p.clone().addScaledVector(across, -w), light * 0.77)
      vertex(p.addScaledVector(across, w), light * 1.15)
      if (i) indices.push(index - 2, index - 1, index, index, index - 1, index + 1)
    }
  }
  let y = 0
  for (let i = 0; y < 4.8; i++) {
    const h = 0.31 + random() * 0.21
    const r = radius * (1 - y * 0.09)
    shoot(new V(0, y, 0), new V(0, y + h, 0), r, r * 0.94, 0.74)
    y += h
    shoot(new V(0, y - 0.006, 0), new V(0, y + 0.007, 0), r * 1.16, r, 1.24)
    if (y < 0.65 || random() < 0.18) continue
    const angle = i * 2.4 + seed
    const root = new V(0, y, 0)
    const elbow = new V(Math.cos(angle) * 0.19, y + 0.17, Math.sin(angle) * 0.19)
    shoot(root, elbow, 0.005, 0.003, 0.62)
    for (let k = -1; k <= 1; k++) {
      const a = angle + k * 0.58
      const tip = elbow.clone().add(new V(0.26 * Math.cos(a), 0.19 * random(), 0.26 * Math.sin(a)))
      shoot(elbow, tip, 0.003, 0.0007, 0.8)
      for (let j = 0; j < 7; j++) {
        leaf(elbow.clone().lerp(tip, (j + 1) / 7), a + (j % 2 ? 1 : -1) * random() * 0.94)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

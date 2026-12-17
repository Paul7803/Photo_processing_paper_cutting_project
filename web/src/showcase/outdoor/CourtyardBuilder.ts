import * as T from 'three'
import { BACK_Z, DOOR, FACADE_Z, WINDOW, bamboo, horizon } from '../engine/StudioCourtyard'
import {
  createSoftCircleTexture,
  createPlasterTextures,
  createSeededRandom,
  createWoodTextures,
  makeOffscreenCanvas,
} from '../graphics/ProceduralTextures'
import { benches, trees, displays } from './layout'
import { renderPaperCutMotifCanvas } from '../graphics/PaperCutPresets'

export function contactShade(size: number) {
  const shadow = new T.Mesh(
    new T.PlaneGeometry(size, size * 0.62),
    new T.MeshBasicMaterial({
      map: createSoftCircleTexture(),
      color: 0x321c12,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  return shadow
}
export function texture(canvas: HTMLCanvasElement) {
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
export function solid(color: string, props: T.MeshStandardMaterialParameters = {}) {
  return new T.MeshStandardMaterial({ color, roughness: 0.84, ...props })
}
export function mesh<G extends T.BufferGeometry, M extends T.Material>(
  parent: T.Object3D,
  geo: G,
  mat: M,
  x: number,
  y: number,
  z: number,
) {
  const m = new T.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  parent.add(m)
  return m
}
const tau = Math.PI * 2
function paving() {
  const { canvas, ctx } = makeOffscreenCanvas(1024, 1024)
  const random = createSeededRandom(445)
  ctx.fillStyle = '#716557'
  ctx.fillRect(0, 0, 1024, 1024)
  for (let j = 0; j < 16; j++)
    for (let i = -1; i < 8; i++) {
      const x = i * 128 + 64 * (j % 2),
        y = j * 64
      const tone = 174 + random() * 31
      ctx.fillStyle = 'rgb(' + tone + ',' + (tone - 11) + ',' + (tone - 27) + ')'
      ctx.beginPath()
      ctx.roundRect(x + 1, y + 1, 126, 62, 1 + random() * 3)
      ctx.fill()
      ctx.fillStyle = '#fff6'
      ctx.fillRect(x + 3, y + 2, 122, 1)
      for (let k = 0; k < 40; k++) {
        ctx.fillStyle = random() < 0.5 ? '#41291209' : '#fff9dd18'
        ctx.beginPath()
        ctx.ellipse(x + random() * 128, y + random() * 64, random() * 22, random() * 4, random(), 0, tau)
        ctx.fill()
      }
    }
  const pixels = ctx.getImageData(0, 0, 1024, 1024)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const n = (random() - 0.5) * 22
    for (let c = 0; c < 3; c++) pixels.data[i + c] += n
  }
  ctx.putImageData(pixels, 0, 0)
  const map = texture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(5, 5)
  return solid('#fff', { map, bumpMap: map, bumpScale: 0.013 })
}

export class CourtyardBuilder {
  readonly fixed = new T.Group()
  readonly facade = new T.Group()
  readonly wood = solid('#fff', {
    ...createWoodTextures({ base: '#864733', dark: '#4b2316', light: '#bf8461' }, 836, true),
    bumpScale: 0.004,
  })
  readonly trim = solid('#522b1e')
  readonly gold = solid('#dcad60', { metalness: 0.38, roughness: 0.45 })
  readonly stone = solid('#a99e8b')
  readonly ground = paving()
  private readonly wall = solid('#fff', { ...createPlasterTextures(), bumpScale: 0.009 })
  private readonly tile = solid('#454340')
  private readonly cube = new T.BoxGeometry()
  private readonly rod = new T.CylinderGeometry(1, 1, 1, 12)
  readonly sky = new T.MeshBasicMaterial({
    map: horizon(false),
    side: T.BackSide,
    fog: false,
    toneMapped: false,
  })
  readonly night = new T.MeshBasicMaterial({
    map: horizon(true),
    side: T.BackSide,
    fog: false,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
  })
  readonly bamboo: T.Mesh[] = []
  readonly door: T.Mesh
  constructor(readonly scene: T.Scene) {
    scene.add(this.fixed, this.facade)
    const sphere = new T.SphereGeometry(37, 48, 24)
    for (const mat of [this.sky, this.night]) {
      const sky = new T.Mesh(sphere, mat)
      sky.position.set(0, 0, -16)
      sky.renderOrder = -10
      scene.add(sky)
    }
    this.box(scene, this.ground, 35, 0.1, 35, 0, -0.05, -18).castShadow = false
    this.door = this.studio()
    this.walls()
    this.plants()
    const sheets = ['peony', 'lotus', 'folk', 'mandala'] as const
    const cards = sheets.map((key) =>
      solid('#fff', {
        map: texture(renderPaperCutMotifCanvas(key, { paperBg: true })),
        side: T.DoubleSide,
      }),
    )
    const print = new T.PlaneGeometry(0.89, 0.89)
    for (const [x, z] of displays) {
      const g = new T.Group()
      this.fixed.add(g)
      g.position.set(x, 0, z)
      if (z > -10) g.rotation.y = Math.PI
      for (const s of [-1, 1]) {
        this.box(g, this.wood, 0.085, 2.66, 0.1, s, 1.33, 0)
        this.box(g, this.trim, 0.24, 0.11, 0.65, s, 0.055, 0)
        this.box(g, this.wood, 2.4, 0.095, 0.135, 0, 1.46 + s, 0)
        for (const v of [-1, 1]) mesh(g, print, cards[s + 1 + (v + 1) / 2], s * 0.47, 1.46 + v * 0.48, 0)
      }
    }
    for (const [x, z] of benches) {
      this.box(this.fixed, this.stone, 2.5, 0.12, 0.6, x, 0.43, z)
      for (const s of [-1, 1]) this.box(this.fixed, this.stone, 0.21, 0.42, 0.49, x + s * 0.91, 0.21, z)
    }
  }
  box(p: T.Object3D, m: T.Material, w: number, h: number, d: number, x: number, y: number, z: number) {
    const o = mesh(p, this.cube, m, x, y, z)
    o.scale.set(w, h, d)
    return o
  }
  pole(p: T.Object3D, m: T.Material, r: number, h: number, x: number, y: number, z: number) {
    const o = mesh(p, this.rod, m, x, y, z)
    o.scale.set(r, h, r)
    return o
  }
  // Batch repeated rafters, roof tiles, columns and lattice bars by shared geometry and finish.
  batch() {
    this.fixed.updateMatrixWorld()
    const batches = new Map<string, T.Mesh[]>()
    this.fixed.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const key = o.geometry.uuid + o.material.uuid
      if (!batches.has(key)) batches.set(key, [])
      batches.get(key)!.push(o)
    })
    for (const list of batches.values()) {
      if (list.length < 2) continue
      const obj = new T.InstancedMesh(list[0].geometry, list[0].material, list.length)
      obj.castShadow = obj.receiveShadow = true
      list.forEach((o, i) => {
        obj.setMatrixAt(i, o.matrixWorld)
        o.removeFromParent()
      })
      this.scene.add(obj)
    }
  }
  private roof(parent: T.Group, w: number, y: number, d: number, pitch: number) {
    const group = new T.Group()
    group.position.y = y
    group.rotation.x = pitch
    parent.add(group)
    this.box(group, this.trim, w, 0.18, d, 0, 0, 0)
    this.box(group, this.tile, w, 0.08, d, 0, 0.13, 0)
    for (let x = -w / 2; x < w / 2; x += 0.19) {
      this.pole(group, this.tile, 0.073, d + 0.07, x, 0.17, 0).rotation.x = Math.PI / 2
      this.box(group, this.wood, 0.075, 0.11, d - 0.04, x, -0.12, 0)
    }
  }
  private walls() {
    for (const [x, z, a, w] of [
      [-16, -17, -Math.PI / 2, 29],
      [16, -17, Math.PI / 2, 29],
      [0, -30.6, 0, 32],
      [0, BACK_Z, Math.PI, 32],
    ]) {
      const g = new T.Group()
      g.position.set(x, 0, z)
      g.rotation.y = a
      this.fixed.add(g)
      if (z === BACK_Z) {
        for (const side of [-1, 1]) this.box(g, this.wall, 11, 0.1 + 2.8, 0.32, side * 10.5, 1.45, 0)
        continue
      }
      if (z === -30.6) {
        const shape = new T.Shape()
        shape.moveTo(-16, 0)
        shape.lineTo(-16, 3.7)
        shape.lineTo(16, 3.7)
        shape.lineTo(16, 0)
        shape.closePath()
        const hole = new T.Path()
        hole.absarc(0, 1.65, 1.55, 0, tau, true)
        shape.holes.push(hole)
        mesh(g, new T.ExtrudeGeometry(shape, { depth: 0.32, bevelEnabled: false }), this.wall, 0, 0, 0)
        mesh(g, new T.TorusGeometry(1.58, 0.094, 8, 56), this.stone, 0, 1.65, 0.33)
        this.roof(g, 32, 3.85, 0.96, 0)
        this.box(g, this.wall, 12, 3, 0.5, 0, 1.5, -4)
      } else {
        this.box(g, this.wall, w, 3, 0.34, 0, 1.5, 0)
        this.roof(g, w, 3.1, 0.87, 0)
        for (let i = -10; i <= 10; i += 5) {
          const face = mesh(g, new T.CircleGeometry(0.75, 8), this.tile, i, 1.72, -0.18)
          face.rotation.y = Math.PI
          for (let j = -2; j <= 2; j++)
            this.box(g, this.stone, 0.036, 1.35 - Math.abs(j) * 0.15, 0.05, i + j * 0.24, 1.72, -0.21)
        }
      }
      this.box(g, this.stone, w, 0.31, 0.49, 0, 0.155, 0)
    }
  }
  private studio() {
    const fu = solid('#fff', { map: texture(renderPaperCutMotifCanvas('diamond-fu')), alphaTest: 0.42 })
    const placard = makeOffscreenCanvas(768, 172)
    const c = placard.ctx
    c.fillStyle = '#442318'
    c.fillRect(0, 0, 768, 172)
    c.strokeStyle = c.fillStyle = '#ecc77e'
    c.lineWidth = 5
    c.strokeRect(7, 7, 754, 158)
    c.font = 'bold 112px KaiTi, STKaiti, serif'
    c.textAlign = 'center'
    c.fillText('剪纸工作室', 384, 124)
    const sign = solid('#fff', { map: texture(placard.canvas) })
    const plane = new T.PlaneGeometry(1, 1)
    const couplets = ['巧手裁春春入户', '红纸纳福福临门'].map((text) => {
      const { canvas, ctx } = makeOffscreenCanvas(64, 768)
      ctx.fillStyle = '#bf3224'
      ctx.fillRect(0, 0, 64, 768)
      ctx.fillStyle = '#542114'
      ctx.font = 'bold 52px KaiTi,serif'
      ctx.textAlign = 'center'
      Array.from(text).forEach((ch, i) => ctx.fillText(ch, 32, 86 + i * 101))
      return solid('#fff', { map: texture(canvas) })
    })
    function hanging(g: T.Group, m: T.Material, x: number, y: number, w: number, h: number) {
      const panel = mesh(g, plane, m, x, y, 0.27)
      panel.scale.set(w, h, 1)
    }
    // This group faces the garden, so its local X axis is reversed.
    // Leave the aperture empty. The real indoor sash and glass sit inside the reveal.
    const g = this.facade
    g.position.z = FACADE_Z
    g.rotation.y = Math.PI
    const w = 10.4
    const doorX = -DOOR.x
    const left = -WINDOW.right
    const right = -WINDOW.left
    const mid = (left + right) / 2
    const width = right - left
    const height = WINDOW.top - WINDOW.sill
    const plaster = (from: number, to: number, bottom: number, top: number) =>
      this.box(g, this.wall, to - from, top - bottom, 0.04, (from + to) / 2, (bottom + top) / 2, -0.016)
    plaster(-w / 2, left, 0, 3.56)
    plaster(right, w / 2, 0, 3.56)
    plaster(left, right, 0, WINDOW.sill)
    plaster(left, right, WINDOW.top, 3.56)
    for (const x of [left - 0.04, right + 0.04])
      this.box(g, this.wood, 0.08, height + 0.16, 0.105, x, (WINDOW.sill + WINDOW.top) / 2, 0.04)
    this.box(g, this.wood, width + 0.22, 0.08, 0.12, mid, WINDOW.top + 0.04, 0.04)
    this.box(g, this.wood, width + 0.28, 0.08, 0.21, mid, WINDOW.sill - 0.04, 0.08)
    this.box(g, this.stone, w, 0.26, 0.33, 0, 0.13, -0.1)
    this.roof(g, w + 0.66, 3.85, 2.68, 0.34)
    this.box(g, this.trim, w, 0.2, 0.26, 0, 2.82, 0.01)
    for (const x of [-w / 2, doorX - 0.7, doorX + 0.7, w / 2]) {
      this.pole(g, this.wood, 0.128, 3.52, x, 1.76, 0.1)
      this.pole(g, this.stone, 0.19, 0.3, x, 0.15, 0.1)
    }
    const door = this.box(g, this.wood, DOOR.width, DOOR.height, 0.12, doorX, DOOR.height / 2, 0.09)
    door.userData.pick = { kind: 'door' }
    for (const s of [-1, 1]) {
      this.box(g, this.trim, 0.055, DOOR.height, 0.09, doorX + s * 0.45, DOOR.height / 2, 0.13)
      hanging(g, couplets[s === 1 ? 1 : 0], doorX + s * 0.65, 1.23, 0.155, 1.86)
    }
    hanging(g, fu, doorX, 1.43, 0.66, 0.66)
    hanging(g, sign, doorX, 2.54, 2.38, 0.55)
    this.exhibitionWing()
    return door
  }
  // A separate covered exhibition wall, with no second copy of the studio entrance.
  private exhibitionWing() {
    const wing = new T.Group()
    wing.position.set(-10.4, 0, -11.25)
    wing.rotation.y = Math.PI / 2
    this.fixed.add(wing)
    const w = 16.7
    this.box(wing, this.wall, w, 3.56, 0.25, 0, 1.78, -0.14)
    this.box(wing, this.stone, w, 0.26, 0.33, 0, 0.13, -0.1)
    this.roof(wing, w + 0.66, 3.85, 2.68, 0.34)
    this.box(wing, this.trim, w, 0.2, 0.26, 0, 2.82, 0.01)
    this.box(wing, this.trim, w, 3.78, 2.7, 0, 1.83, -1.57)
    const motifs = ['mandala', 'peony', 'dragon', 'lotus', 'folk', 'diamond-chun'] as const
    const span = w / motifs.length
    for (let i = 0; i <= motifs.length; i++) {
      const x = span * i - w / 2
      this.pole(wing, this.wood, 0.128, 3.52, x, 1.76, 0.1)
      this.pole(wing, this.stone, 0.19, 0.3, x, 0.15, 0.1)
      if (i === motifs.length) break
      const image = renderPaperCutMotifCanvas(motifs[i], { paperBg: true })
      this.box(wing, this.wood, 1.82, 1.82, 0.12, x + span / 2, 1.59, 0.04)
      mesh(
        wing,
        new T.PlaneGeometry(1.65, 1.65),
        solid('#fff', { map: texture(image) }),
        x + span / 2,
        1.59,
        0.11,
      )
    }
  }
  private plants() {
    const rand = createSeededRandom(299)
    const leaves = solid('#65803c', { vertexColors: true, side: T.DoubleSide })
    const stems = Array.from({ length: 5 }, (_, i) => {
      const geo = bamboo(i + 10, 0.026 + rand() * 0.017)
      geo.computeVertexNormals()
      return geo
    })
    const rock = new T.DodecahedronGeometry(1, 0)
    const bush = solid('#5e722f')
    // Layer leaf clusters above the garden walls. Crossed, cut-out cards
    // keep the crowns open against the sky without thousands of draw calls.
    const leavesMap = makeOffscreenCanvas(256, 256)
    const c = leavesMap.ctx
    for (let i = 0; i < 540; i++) {
      const a = rand() * tau,
        r = rand() ** 0.62 * 118
      c.fillStyle = ['#85953d', '#606c24', '#b5b74a', '#3e5a1f', '#828333'][i % 5]
      c.beginPath()
      c.ellipse(
        128 + r * Math.cos(a),
        128 + r * Math.sin(a),
        3 + rand() * 5,
        2 + rand() * 2,
        rand() * tau,
        0,
        tau,
      )
      c.fill()
    }
    const crown = solid('#fff', { map: texture(leavesMap.canvas), alphaTest: 0.42, side: T.DoubleSide })
    const card = new T.PlaneGeometry(1, 1)
    for (const [tx, tz] of [
      [-14, -20],
      [-12, -24],
      [-7, -32],
      [4, -33],
      [15, -26],
      [17, -12],
      [10, -3],
      [-7, -3],
      [-17, -6],
    ]) {
      const h = 5.8 + rand() * 3
      this.pole(this.fixed, this.trim, 0.145, h, tx, h / 2, tz)
      for (let i = 0; i < 34; i++) {
        const a = rand() * tau,
          r = rand() * 3
        const branch = mesh(
          this.fixed,
          card,
          crown,
          tx + Math.sin(a) * r,
          h + rand() * 2 - r * 0.44,
          tz + Math.cos(a) * r,
        )
        branch.rotation.set(-rand() * 1.4, rand() * tau, rand())
        branch.scale.setScalar(rand() * 1.8 + 2)
      }
    }
    for (const [x, z] of trees) {
      const near = z > -5
      // Keep the planting bed below the sill where it overlaps the four sashes.
      const belowWindow = near && x >= WINDOW.left && x <= WINDOW.right
      const culms = belowWindow ? 0 : near ? 4 : 10
      for (let i = 0; i < culms; i++) {
        const stem = mesh(this.scene, stems[i % 5], leaves, x + rand() * 1.4 - 0.7, 0, z + rand() - 0.5)
        stem.scale.setScalar(near ? 0.85 : 1 + rand() * 0.8)
        stem.rotation.y = rand() * tau
        stem.userData.lean = rand() * 0.26 - 0.13
        stem.castShadow = i < 4
        this.bamboo.push(stem)
      }
      for (let i = 0; i < 20; i++) {
        const shrub = mesh(
          this.fixed,
          rock,
          i % 7 ? bush : this.stone,
          x + (rand() - 0.5) * (belowWindow ? 1.1 : 1.65),
          0.14,
          z + rand() - 0.5,
        )
        shrub.scale.set(0.18 + rand() * 0.32, 0.15 + rand() * 0.45, 0.33)
        shrub.rotation.y = rand() * tau
      }
    }
  }
}

import * as T from 'three'
import {
  buildLanternPanelMask,
  LANTERN_PANEL_PRESETS,
  renderPaperCutMotifCanvas,
} from '../graphics/PaperCutPresets'
import { makeOffscreenCanvas } from '../graphics/ProceduralTextures'
import { patternInputAdapter } from '../input/PatternInputAdapter'
import { CourtyardBuilder, mesh, solid, texture } from './CourtyardBuilder'
import { bays, center, span, type Cut, type Garden } from './layout'
import { paperFrame } from './paper'

const tau = 2 * Math.PI
const defaults = new Map<number, Promise<Cut>>()
export function defaultPanel(i: number) {
  const num = i % 4
  if (!defaults.has(num)) {
    const item = LANTERN_PANEL_PRESETS[num]
    defaults.set(
      num,
      patternInputAdapter
        .tintMaskAsPaperCut(buildLanternPanelMask(item.key, 560, 840), '#b51912')
        .then((url) => ({ url, name: item.title })),
    )
  }
  return defaults.get(num)!
}

function lintel() {
  const { canvas, ctx } = makeOffscreenCanvas(1024, 320)
  const glyph = renderPaperCutMotifCanvas('diamond-fu', { color: '#b81813' })
  const dragon = renderPaperCutMotifCanvas('dragon', { color: '#b81813' })
  ctx.drawImage(glyph, 352, 0, 320, 320)
  for (let i = 0; i < 2; i++) {
    ctx.save()
    if (i) {
      ctx.translate(1024, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(dragon, 0, 5, 377, 310)
    ctx.strokeStyle = '#b81813'
    ctx.lineWidth = 9
    for (let j = 0; j < 4; j++) {
      ctx.beginPath()
      ctx.arc(325 + j * 29, 42, 27, Math.PI, 2 * Math.PI)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(325 + j * 29, 278, 27, 0, Math.PI)
      ctx.stroke()
    }
    ctx.restore()
  }
  return texture(canvas)
}

function lanternSilk() {
  const { canvas, ctx } = makeOffscreenCanvas(512, 256)
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#7b1712')
  grad.addColorStop(0.2, '#d62a17')
  grad.addColorStop(0.5, '#ff863c')
  grad.addColorStop(0.8, '#dd2d18')
  grad.addColorStop(1, '#75140f')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 256)
  ctx.fillStyle = '#64101077'
  for (let i = 0; i < 16; i++) ctx.fillRect(i * 32, 0, 2, 256)
  for (let i = 0; i < 256; i += 4) ctx.fillRect(0, i, 512, 0.3)
  const stamp = renderPaperCutMotifCanvas('mandala', { width: 112, height: 112, color: '#ab2419' })
  for (let i = 0; i < 4; i++) ctx.drawImage(stamp, 8 + i * 128, 72)
  const map = texture(canvas)
  return solid('#fff', { map, emissiveMap: map, emissive: '#ffc18e' })
}
export class PaperCutPavilion {
  private panels: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial>[] = []
  private pending: (Cut | null | undefined)[] = []
  private lanterns: T.Group[] = []
  private silk = lanternSilk()
  private destroyed = false
  readonly picks: T.Mesh[] = []
  constructor(b: CourtyardBuilder) {
    const { x, z } = center
    const frieze = solid('#fff', { map: lintel(), alphaTest: 0.4, side: T.DoubleSide })
    const disk = b.pole(b.fixed, b.stone, 6.96, 0.085, x, 0.04, z)
    disk.geometry = new T.CylinderGeometry(1, 1, 1, 96)
    const floor = mesh(b.scene, new T.CircleGeometry(6.91, 96), b.ground, x, 0.095, z)
    floor.rotation.x = -Math.PI / 2
    const uv = floor.geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.395, uv.getY(i) * 0.395)
    floor.castShadow = false
    b.pole(b.fixed, b.trim, 1.02, 0.22, x, 0.2, z)
    b.pole(b.fixed, b.gold, 1.03, 0.036, x, 0.28, z)
    const emblem = solid('#fff', {
      map: texture(renderPaperCutMotifCanvas('diamond-fu')),
      side: T.DoubleSide,
      alphaTest: 0.4,
    })
    for (const a of [0.24, 0.24 + Math.PI / 2]) {
      mesh(b.fixed, new T.PlaneGeometry(2.28, 2.28), emblem, x, 1.43, z).rotation.y = a
    }
    // Continuous annular cornice, with an open sky over the central display.
    const profile = [
      [5.89, 4.14],
      [5.89, 4.32],
      [6.46, 4.41],
      [7.14, 4.34],
      [7.14, 4.17],
      [5.89, 4.14],
    ]
    mesh(
      b.fixed,
      new T.LatheGeometry(
        profile.map(([r, y]) => new T.Vector2(r, y)),
        96,
      ),
      b.wood,
      x,
      0,
      z,
    )
    for (const y of [4.18, 4.31]) {
      mesh(b.fixed, new T.TorusGeometry(7.14, 0.029, 6, 96), b.gold, x, y, z).rotation.x = Math.PI / 2
    }
    const flower = solid('#fff', {
      map: texture(renderPaperCutMotifCanvas('mandala')),
      side: T.DoubleSide,
      alphaTest: 0.4,
    })
    const decor = new T.PlaneGeometry(0.42, 0.42)
    for (let i = 0; i < 96; i++) {
      const angle = (i * tau) / 96
      mesh(
        b.fixed,
        decor,
        flower,
        x + Math.sin(angle) * 7.08,
        4.03,
        z + Math.cos(angle) * 7.08,
      ).rotation.y = angle
    }
    const lanternGeo = new T.LatheGeometry(
      [
        [0.06, -0.34],
        [0.18, -0.32],
        [0.237, -0.25],
        [0.27, 0],
        [0.237, 0.25],
        [0.18, 0.32],
        [0.06, 0.34],
      ].map(([r, y]) => new T.Vector2(r, y)),
      16,
    )
    const topPanel = new T.PlaneGeometry(span, 0.92)
    const tassel = solid('#a12212')
    for (const bay of bays) {
      const frame = new T.Group()
      frame.position.set(bay.x, 0, bay.z)
      frame.rotation.y = bay.angle
      b.fixed.add(frame)
      const postX = -span / 2
      b.pole(frame, b.wood, 0.113, 4.18, postX, 2.09, 0)
      b.pole(frame, b.stone, 0.17, 0.26, postX, 0.18, 0)
      for (const y of [0.33, 2.99, 4.09]) b.pole(frame, b.gold, 0.124, 0.045, postX, y, 0)
      for (const y of [3.07, 4.08]) b.box(frame, b.wood, span, 0.12, 0.16, 0, y, 0)
      mesh(frame, topPanel, frieze, 0, 3.575, 0)
      const lamp = new T.Group()
      lamp.rotation.y = bay.angle
      lamp.position
        .copy(new T.Vector3(postX, 4.13, 0.44).applyAxisAngle(new T.Vector3(0, 1, 0), bay.angle))
        .add(frame.position)
      b.scene.add(lamp)
      this.lanterns.push(lamp)
      mesh(lamp, lanternGeo, this.silk, 0, -0.62, 0)
      for (const h of [-0.29, -0.96]) b.pole(lamp, b.gold, 0.155, 0.078, 0, h, 0)
      b.pole(lamp, b.trim, 0.018, 0.3, 0, -0.14, 0)
      b.pole(lamp, tassel, 0.033, 0.4, 0, -1.21, 0)
      if (bay.open) continue
      b.box(frame, b.wood, span, 0.115, 0.16, 0, 0.21, 0)
      for (const side of [-1, 1]) {
        b.box(frame, b.trim, 0.06, 2.8, 0.085, side * 0.97, 1.63, 0)
        for (let j = 0; j < 14; j++)
          b.box(frame, b.wood, 0.18, 0.032, 0.064, side * 1.075, 0.32 + 0.2 * j, 0)
      }
      const screen = mesh(
        b.scene,
        new T.PlaneGeometry(1, 1),
        solid('#fff', { side: T.DoubleSide, alphaTest: 0.39 }),
        bay.x,
        1.635,
        bay.z,
      )
      screen.visible = false
      screen.rotation.y = bay.angle
      const hit = mesh(
        b.scene,
        new T.PlaneGeometry(span - 0.17, 2.75),
        new T.MeshBasicMaterial({ visible: false, side: T.DoubleSide }),
        bay.x,
        1.635,
        bay.z,
      )
      hit.rotation.y = bay.angle
      hit.castShadow = false
      hit.userData.pick = { kind: 'panel', index: this.panels.length }
      this.panels.push(screen)
      this.picks.push(hit)
    }
  }
  sync(garden: Garden, report: (text: string) => void) {
    this.panels.forEach(async (m, i) => {
      const cut = garden.panels[i]
      if (i in this.pending && this.pending[i] === cut) return
      this.pending[i] = cut
      m.visible = false
      m.material.map?.dispose()
      m.material.map = null
      if (cut === null) return
      try {
        const { canvas } = await paperFrame(cut ?? (await defaultPanel(i)))
        if (this.destroyed || this.pending[i] !== cut) return
        const ratio = canvas.width / canvas.height
        m.scale.set(Math.min(1.94, 2.76 * ratio), Math.min(2.76, 1.94 / ratio), 1)
        m.material.map = texture(canvas)
        m.material.needsUpdate = true
        m.visible = true
      } catch {
        report('无法显示第 ' + (i + 1) + ' 个展位的作品')
      }
    })
  }
  update(t: number, night: number) {
    this.silk.emissiveIntensity = 0.21 + night * 2.15
    this.lanterns.forEach((lamp, i) => (lamp.rotation.z = 0.047 * Math.sin(1.6 * t + i * 0.72)))
  }
  dispose() {
    this.destroyed = true
  }
}

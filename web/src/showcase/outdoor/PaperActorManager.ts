import * as T from 'three'
import { floorAt, free, type Actor, type Garden } from './layout'
import { contactShade, mesh, solid, texture } from './CourtyardBuilder'
import { paperFrame, type PaperFrame } from './paper'

class PaperActor {
  readonly plane: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial>
  private shade = contactShade(1)
  private frame?: PaperFrame
  private elapsed = 0
  private heading = Math.random() * Math.PI * 2
  private turnIn = 1
  private x: number
  private z: number
  private impact = new T.Vector2()
  private offset = new T.Vector2()
  private disposed = false
  constructor(
    readonly actor: Actor,
    scene: T.Scene,
    private report: (text: string) => void,
  ) {
    scene.add(this.shade)
    this.x = actor.x
    this.z = actor.z
    this.plane = mesh(
      scene,
      new T.PlaneGeometry(1, 1),
      solid('#fff', { side: T.DoubleSide, alphaTest: 0.37 }),
      actor.x,
      0,
      actor.z,
    )
    this.plane.userData.pick = { kind: 'actor', id: actor.id }
    this.plane.visible = false
    paperFrame(actor.cut)
      .then((frame) => {
        if (this.disposed) {
          frame.dispose?.()
          return
        }
        this.frame = frame
        this.plane.material.map = texture(frame.canvas)
        this.plane.material.needsUpdate = true
        this.plane.visible = true
        const w = frame.canvas.width / frame.canvas.height
        const h = actor.height / Math.max(1, w / 2.4)
        this.plane.scale.set(h * w, h, 1)
      })
      .catch(() => report('无法读取剪纸「' + actor.cut.name + '」'))
  }
  private move(dx: number, dz: number) {
    if (!free(this.x + dx, this.z + dz, 0.18)) return false
    this.x += dx
    this.z += dz
    return true
  }
  private idle() {
    return 0
  }
  private wander(dt: number) {
    this.turnIn -= dt
    if (this.turnIn <= 0) {
      this.heading += (Math.random() - 0.5) * Math.PI
      this.turnIn = 1.5 + 2 * Math.random()
    }
    if (this.turnIn < 0.46) return 0
    const a = this.actor,
      dx = Math.cos(this.heading) * dt * a.speed,
      dz = Math.sin(this.heading) * dt * a.speed
    if (Math.hypot(this.x + dx - a.x, this.z + dz - a.z) > a.range || !this.move(dx, dz)) {
      this.heading = Math.atan2(a.z - this.z, a.x - this.x) + Math.random() - 0.5
    }
    return 0
  }
  private hop(dt: number) {
    this.wander(dt)
    return this.turnIn < 0.46 ? 0 : Math.abs(Math.sin(this.elapsed * 7)) * 0.16
  }
  private patrol(dt: number) {
    return this.track(dt, false)
  }
  private circle(dt: number) {
    return this.track(dt, true)
  }
  private track(dt: number, round: boolean) {
    const a = this.actor,
      r = Math.max(0.1, a.range)
    const phase = (this.elapsed * a.speed) / r
    const dx = a.x + r * Math.sin(phase) - this.x,
      dz = a.z + (round ? r * Math.cos(phase) : 0) - this.z
    const s = Math.min(1, (dt * a.speed) / Math.max(0.001, Math.hypot(dx, dz)))
    this.move(dx * s, dz * s)
    return 0
  }
  // Keep the reaction separate from the saved anchor and the motion path.
  private bump(dt: number, player?: T.Vector3) {
    const impact = this.impact
    if (player && this.plane.visible) {
      const dx = this.x - player.x
      const dz = this.z - player.z
      const distance = Math.hypot(dx, dz)
      const radius = 0.26 + T.MathUtils.clamp(this.plane.scale.x * 0.4, 0.18, 0.55)
      // Hold the initial direction until separation, even if Steve walks through.
      if (distance > radius + 0.08) impact.set(0, 0)
      else if (distance < radius && impact.lengthSq() === 0) {
        if (distance > 0.001) impact.set(dx, dz).setLength(0.28)
        else impact.set(0.28, 0)
      }
    } else {
      impact.set(0, 0)
    }
    if (!impact.lengthSq() && this.offset.lengthSq() < 1e-6) {
      this.offset.set(0, 0)
      return
    }
    const rate = impact.lengthSq() ? 18 : 7
    const ox = T.MathUtils.damp(this.offset.x, impact.x, rate, dt)
    const oz = T.MathUtils.damp(this.offset.y, impact.y, rate, dt)
    if (free(this.x + ox, this.z + oz, 0.18)) this.offset.set(ox, oz)
    else this.offset.set(0, 0)
  }
  update(dt: number, time: number, camera: T.Camera, player?: T.Vector3) {
    this.elapsed += dt
    const jump = this[this.actor.motion](dt)
    const p = this.plane
    this.bump(dt, player)
    const x = this.x + this.offset.x
    const z = this.z + this.offset.y
    const ground = floorAt(x, z)
    p.position.set(x, ground + p.scale.y / 2 + jump + 0.01, z)
    this.shade.visible = p.visible
    this.shade.scale.setScalar(p.scale.x * 0.95)
    this.shade.position.set(x, ground + 0.007, z)
    this.shade.material.opacity = 0.41 - jump
    p.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z)
    try {
      if (this.frame?.tick?.(dt, time) && p.material.map) p.material.map.needsUpdate = true
    } catch {
      this.frame?.dispose?.()
      this.frame = undefined
      this.report('动图帧损坏，已停止播放「' + this.actor.cut.name + '」')
    }
  }
  dispose() {
    this.disposed = true
    this.shade.removeFromParent()
    this.shade.geometry.dispose()
    this.shade.material.map?.dispose()
    this.shade.material.dispose()
    this.frame?.dispose?.()
    this.plane.removeFromParent()
    this.plane.material.map?.dispose()
    this.plane.material.dispose()
    this.plane.geometry.dispose()
  }
}

export class PaperActorManager {
  private items = new Map<Actor, PaperActor>()
  picks: T.Mesh[] = []
  sync(scene: T.Scene, garden: Garden, report: (text: string) => void) {
    const current = new Set(garden.actors)
    for (const [a, obj] of this.items)
      if (!current.has(a)) {
        obj.dispose()
        this.items.delete(a)
      }
    for (const a of current) if (!this.items.has(a)) this.items.set(a, new PaperActor(a, scene, report))
    this.picks = Array.from(this.items.values(), (a) => a.plane)
  }
  update(dt: number, t: number, camera: T.Camera, player?: T.Vector3) {
    for (const a of this.items.values()) a.update(dt, t, camera, player)
  }
  dispose() {
    this.items.forEach((a) => a.dispose())
    this.items.clear()
  }
}

import * as T from 'three'
import type { LightingSnapshot } from '../engine/DayNightController'
import { BACK_Z, FACADE_Z, WINDOW } from '../engine/StudioCourtyard'
import { center, floorAt, free, type Garden, type PickTarget } from './layout'
import { CourtyardBuilder } from './CourtyardBuilder'
import { PaperCutPavilion } from './PaperCutPavilion'
import { PaperActorManager } from './PaperActorManager'
import { ThirdPersonController } from './ThirdPersonController'

export class CourtyardWorld {
  private scene = new T.Scene()
  private builder = new CourtyardBuilder(this.scene)
  private pavilion = new PaperCutPavilion(this.builder)
  private actors = new PaperActorManager()
  private control = new ThirdPersonController(this.scene)
  private sun = new T.DirectionalLight()
  private skyLight = new T.HemisphereLight()
  private warmBounce = new T.HemisphereLight('#ffcca3', '#ffbb88', 0)
  private lanternFill = new T.PointLight('#ff963c', 0, 14, 1.5)
  private night = 0
  private shadowAge = 1
  private ray = new T.Raycaster()
  private ground = new T.Plane(new T.Vector3(0, 1, 0), 0)
  private drag?: { x: number; y: number; distance: number }
  private events = new AbortController()
  private marker = new T.Mesh(
    new T.RingGeometry(0.21, 0.25, 36),
    new T.MeshBasicMaterial({ color: '#fff5a9', side: T.DoubleSide, toneMapped: false }),
  )
  private outline = new T.LineSegments(
    new T.EdgesGeometry(new T.PlaneGeometry(1, 1)),
    new T.LineBasicMaterial({ color: 0xffdc88, toneMapped: false }),
  )
  private blocked = false
  private placing = false
  active = false

  constructor(
    private canvas: HTMLCanvasElement,
    private onPick: (pick: PickTarget) => void,
    private report: (msg: string) => void,
  ) {
    this.builder.batch()
    this.marker.rotation.x = -Math.PI / 2
    this.marker.visible = false
    this.scene.add(this.marker)
    this.outline.visible = false
    this.scene.add(
      this.sun,
      this.sun.target,
      this.skyLight,
      this.warmBounce,
      this.lanternFill,
      this.outline,
    )
    this.scene.fog = new T.FogExp2('#fae6c5', 0.014)
    this.sun.target.position.set(center.x, 0, center.z)
    this.lanternFill.position.set(center.x, 3, center.z + 4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    Object.assign(this.sun.shadow.camera, {
      left: -18,
      right: 18,
      top: 16,
      bottom: -16,
      near: 0.5,
      far: 74,
    })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.00027
    this.sun.shadow.normalBias = 0.02
    this.sun.shadow.radius = 2.2
    this.bind()
  }
  sync(garden: Garden) {
    this.pavilion.sync(garden, this.report)
    this.actors.sync(this.scene, garden, this.report)
  }
  setMode(active: boolean, blocked: boolean, placing: boolean) {
    if (active !== this.active && active) this.control.enter()
    this.sun.shadow.needsUpdate = true
    this.active = active
    this.blocked = blocked
    this.placing = placing
    this.reset()
    this.canvas.style.cursor = placing ? 'crosshair' : ''
  }
  updateLight(s: LightingSnapshot) {
    this.night = s.nightFactor
    this.builder.sky.color.copy(s.daySkyTint)
    this.builder.night.opacity = s.nightSkyOpacity
    this.sun.color.copy(s.sunColor)
    this.sun.position
      .subVectors(s.sunPos, s.sunTarget)
      .normalize()
      .multiplyScalar(36)
      .add(this.sun.target.position)
    this.sun.intensity = Math.min(4.2, s.sunIntensity) * 0.88 + this.night * 0.54
    this.sun.shadow.needsUpdate = true
    this.skyLight.color.set('#fff6e2').lerp(new T.Color('#779dda'), this.night)
    this.skyLight.groundColor.set('#eac8aa').lerp(new T.Color('#484577'), this.night)
    this.skyLight.intensity = 1.7 - 0.5 * this.night
    this.warmBounce.intensity = 0.62 * this.night
    this.lanternFill.intensity = 22 * this.night
    this.scene.fog!.color.set('#fff1d8').lerp(new T.Color('#182644'), this.night)
  }
  update(dt: number, t: number, indoor: T.PerspectiveCamera) {
    if (this.active) {
      this.control.camera.aspect = indoor.aspect
      this.control.update(dt)
    }
    this.actors.update(
      dt,
      t,
      this.active ? this.control.camera : indoor,
      this.active ? this.control.player.body.position : undefined,
    )
    if (this.hover) {
      this.control.camera.updateMatrixWorld()
      this.pick(this.hover, false)
      this.hover = undefined
    }
    // At window scale the courtyard shadow map only needs occasional updates.
    this.shadowAge += dt
    this.sun.shadow.autoUpdate = this.active
    if (!this.active && this.shadowAge > 0.5) {
      this.sun.shadow.needsUpdate = true
      this.shadowAge = 0
    }
    this.pavilion.update(t, this.night)
    this.builder.bamboo.forEach((m, i) => (m.rotation.z = m.userData.lean + 0.013 * Math.sin(0.83 * t + i)))
  }
  // Both passes share a camera and a depth buffer. Only the room owns the sash,
  // glazing and wall reveal. The near scene hides everything outside the opening.
  render(renderer: T.WebGLRenderer, indoor: T.PerspectiveCamera, room: T.Scene) {
    const camera = this.active ? this.control.camera : indoor
    this.builder.facade.visible = this.active
    if (!this.active) this.control.player.body.visible = false
    const exposure = renderer.toneMappingExposure
    const autoClear = renderer.autoClear
    const bounds = this.windowBounds(camera, this.active ? FACADE_Z : BACK_Z)
    try {
      renderer.clear()
      renderer.autoClear = false
      if (bounds) {
        const size = renderer.getSize(new T.Vector2()).multiplyScalar(0.5)
        renderer.setScissor(
          (bounds.min.x + 1) * size.x - 2,
          (bounds.min.y + 1) * size.y - 2,
          (bounds.max.x - bounds.min.x) * size.x + 4,
          (bounds.max.y - bounds.min.y) * size.y + 4,
        )
        renderer.setScissorTest(true)
        renderer.toneMappingExposure = this.active ? exposure : 1.06
        renderer.render(this.active ? room : this.scene, camera)
        renderer.setScissorTest(false)
        // The outdoor paving extends beneath the room; keep the original indoor floor unobstructed.
        if (!this.active) renderer.clearDepth()
      }
      renderer.toneMappingExposure = this.active ? 1.06 : exposure
      renderer.render(this.active ? this.scene : room, camera)
    } finally {
      renderer.setScissorTest(false)
      renderer.autoClear = autoClear
      renderer.toneMappingExposure = exposure
    }
  }

  private windowBounds(camera: T.PerspectiveCamera, z: number) {
    camera.updateMatrixWorld()
    const bounds = new T.Box2()
    let behind = 0
    for (const x of [WINDOW.left, WINDOW.right])
      for (const y of [WINDOW.sill, WINDOW.top]) {
        const v = new T.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse)
        if (v.z >= -camera.near) {
          behind++
          continue
        }
        v.applyMatrix4(camera.projectionMatrix)
        bounds.expandByPoint(new T.Vector2(v.x, v.y))
      }
    if (behind === 4) return null
    const screen = new T.Box2(new T.Vector2(-1, -1), new T.Vector2(1, 1))
    if (behind) return screen
    return bounds.intersectsBox(screen) ? bounds.intersect(screen) : null
  }
  private hover?: PointerEvent
  private reset = () => {
    this.hover = undefined
    this.control.keys.clear()
    this.marker.visible = false
    this.drag = undefined
    this.outline.visible = false
  }
  private pick(e: PointerEvent, click: boolean) {
    const rect = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      ),
      this.control.camera,
    )
    const at = this.ray.ray.intersectPlane(this.ground, new T.Vector3())
    const hit = this.ray
      .intersectObjects([...this.actors.picks, ...this.pavilion.picks, this.builder.door], false)
      .find((h) => h.object.visible && (!at || h.distance < at.distanceTo(this.ray.ray.origin)))
    this.outline.visible = false
    if (this.placing) {
      const valid = at && !hit && free(at.x, at.z, 0.18)
      this.marker.visible = !!at && Math.abs(at.x) < 16 && at.z > -30.6 && at.z < BACK_Z
      if (at) this.marker.position.set(at.x, floorAt(at.x, at.z) + 0.014, at.z)
      this.marker.material.color.set(valid ? '#fff5a9' : '#ec2f21')
      this.canvas.style.cursor = valid ? 'crosshair' : 'not-allowed'
      if (click) {
        if (valid) this.onPick({ kind: 'ground', at: { x: at.x, z: at.z } })
        else this.report('请点选无遮挡的空地')
      }
      return
    }
    this.canvas.style.cursor = hit ? 'pointer' : 'default'
    if (!hit) return
    const target = hit.object.userData.pick as PickTarget
    if (click) {
      this.onPick(target)
      return
    }
    if (target.kind !== 'door') {
      this.outline.visible = true
      this.outline.position.copy(hit.object.position).addScaledVector(this.ray.ray.direction, -0.025)
      this.outline.quaternion.copy(hit.object.quaternion)
      this.outline.scale.copy(hit.object.scale)
      if (target.kind === 'panel') this.outline.scale.set(2.39, 2.75, 1)
    }
  }
  private look(dx: number, dy: number) {
    this.outline.visible = false
    this.marker.visible = false
    this.control.yaw -= dx * 0.005
    this.control.pitch = T.MathUtils.clamp(this.control.pitch + dy * 0.004, -0.11, 1.03)
  }
  private bind() {
    const options = { signal: this.events.signal }
    const canMove = () => this.active && !this.blocked
    window.addEventListener('blur', this.reset, options)
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          !canMove() ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          (e.code !== 'Space' && !/^Key[WASD]$/.test(e.code)) ||
          (e.target instanceof HTMLElement &&
            e.target.matches('input:not([type=range]),textarea,select,[contenteditable]'))
        )
          return
        if (e.code === 'Space') {
          if (e.target instanceof HTMLElement && e.target.matches('button,input,[role=button]')) return
          e.preventDefault()
          if (!e.repeat) this.control.jump()
          return
        }
        e.preventDefault()
        this.control.keys.add(e.code)
      },
      options,
    )
    window.addEventListener('keyup', (e) => this.control.keys.delete(e.code), options)
    this.canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!canMove() || e.button !== 0) return
        this.hover = undefined
        this.canvas.setPointerCapture(e.pointerId)
        this.drag = { x: e.clientX, y: e.clientY, distance: 0 }
      },
      options,
    )
    this.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!canMove()) return
        const last = this.drag
        if (!last) {
          if (e.pointerType === 'mouse' && !this.placing && !e.altKey) {
            this.look(e.movementX, e.movementY)
          }
          this.hover = e
          return
        }
        const dx = e.clientX - last.x,
          dy = e.clientY - last.y
        last.distance += Math.hypot(dx, dy)
        last.x = e.clientX
        last.y = e.clientY
        if (!e.altKey && last.distance >= 6) this.look(dx, dy)
      },
      options,
    )
    this.canvas.addEventListener('pointercancel', this.reset, options)
    this.canvas.addEventListener(
      'pointerup',
      (e) => {
        if (canMove() && this.drag && this.drag.distance < 6) this.pick(e, true)
        this.drag = undefined
      },
      options,
    )
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!canMove()) return
        e.preventDefault()
        this.control.distance = T.MathUtils.clamp(this.control.distance + e.deltaY * 0.004, 1.75, 6.5)
      },
      { ...options, passive: false },
    )
  }
  dispose() {
    this.events.abort()
    this.actors.dispose()
    this.pavilion.dispose()
    this.sun.shadow.dispose()
    const materials = new Set<T.Material>(),
      geometries = new Set<T.BufferGeometry>()
    this.scene.traverse((o) => {
      if (o instanceof T.InstancedMesh) o.dispose()
      if (o instanceof T.Mesh || o instanceof T.Line) {
        geometries.add(o.geometry)
        for (const m of [o.material].flat()) materials.add(m)
      }
    })
    materials.forEach((m) => {
      for (const v of Object.values(m)) if (v instanceof T.Texture) v.dispose()
      m.dispose()
    })
    geometries.forEach((g) => g.dispose())
  }
}

import * as T from 'three'
import { createSeededRandom, makeOffscreenCanvas } from '../graphics/ProceduralTextures'
import { DOOR } from '../engine/StudioCourtyard'
import { contactShade, mesh, solid, texture } from './CourtyardBuilder'
import { floorAt, free } from './layout'

// Each texel is one unit of the articulated 32-unit figure.
function skin(colors: string[], pattern?: string[]) {
  const { canvas, ctx } = makeOffscreenCanvas(8, pattern?.length ?? 12)
  const rng = createSeededRandom(41)
  for (let y = 0; y < canvas.height; y++)
    for (let x = 0; x < 8; x++) {
      const pixel = pattern?.[y]?.[x] ?? '.'
      ctx.fillStyle = colors[pixel === '.' ? Math.floor(rng() * 3) : Number(pixel)]
      ctx.fillRect(x, y, 1, 1)
    }
  const map = texture(canvas)
  map.magFilter = map.minFilter = T.NearestFilter
  return solid('#fff', { map })
}
function avatar() {
  const body = new T.Group()
  body.scale.setScalar(0.055)
  const hair = [
    '#392619',
    '#432b1d',
    '#4a3121',
    '#ba845f',
    '#dfa876',
    '#ffebd3',
    '#393677',
    '#7c493a',
    '#4c271f',
  ]
  const head = skin(hair, [
    '........',
    '........',
    '........',
    '......33',
    '....3334',
    '...34334',
    '..334434',
    '.3344444',
  ])
  const face = skin(hair, [
    '........',
    '........',
    '.344444.',
    '33444433',
    '35644653',
    '34477443',
    '34833843',
    '33888833',
  ])
  const back = skin(hair, [
    '........',
    '........',
    '........',
    '........',
    '........',
    '........',
    '3......3',
    '433..334',
  ])
  const top = skin(hair)
  const skull = new T.Mesh(new T.BoxGeometry(8, 8, 8), [head, head, top, top, back, face])
  skull.position.y = 28
  skull.castShadow = skull.receiveShadow = true
  body.add(skull)
  const shirt = ['#099caa', '#11a6ae', '#0399a4', '#363588', '#373c9b', '#c28c66', '#ac7052', '#d29368']
  mesh(
    body,
    new T.BoxGeometry(8, 12, 4),
    skin(shirt, [
      '...55...',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '3......4',
      '443..344',
    ]),
    0,
    18,
    0,
  )
  const sleeve = skin(shirt, [
    '........',
    '........',
    '........',
    '........',
    '57555775',
    '55775557',
    '77555555',
    '55777566',
    '57555665',
    '75755575',
    '55577555',
    '57775555',
  ])
  const pants = skin(
    ['#383988', '#39358b', '#3e418f', '#473b9d', '#48434b', '#39363d'],
    [
      '........',
      '........',
      '........',
      '........',
      '........',
      '333...33',
      '........',
      '........',
      '........',
      '........',
      '44444444',
      '55555555',
    ],
  )
  const limbs: T.Group[] = []
  for (const side of [-1, 1])
    for (const arm of [true, false]) {
      const joint = new T.Group()
      joint.position.set(side * (arm ? 6 : 2), arm ? 23 : 12, 0)
      mesh(joint, new T.BoxGeometry(4, 12, 4), arm ? sleeve : pants, 0, arm ? -5 : -6, 0)
      joint.rotation.z = arm ? side * 0.11 : 0
      limbs.push(joint)
      body.add(joint)
    }
  const shadow = contactShade(24)
  shadow.position.y = 0.17
  body.add(shadow)
  return { body, limbs, shadow }
}
const JUMP_DURATION = 0.48
const JUMP_HEIGHT = 0.42

export class ThirdPersonController {
  readonly camera = new T.PerspectiveCamera(55, 1, 0.045, 85)
  readonly player = avatar()
  readonly keys = new Set<string>()
  yaw = 0.24
  pitch = 0.159
  distance = 3.45
  private length = 3.45
  private phase = 0
  private walk = 0
  private jumpRemaining = 0
  private aim = new T.Vector3()
  constructor(scene: T.Scene) {
    scene.add(this.player.body)
    this.player.body.visible = false
  }
  enter() {
    this.jumpRemaining = 0
    this.player.body.position.set(DOOR.x, 0, -6.98)
    this.player.body.rotation.y = 0.24
    this.yaw = 0.56
    this.pitch = 0.135
    this.length = this.distance = 3.86
    this.update(0)
  }
  jump() {
    if (this.jumpRemaining === 0) this.jumpRemaining = JUMP_DURATION
  }
  update(dt: number) {
    const { body, limbs, shadow } = this.player
    const pos = body.position,
      cos = Math.cos(this.yaw),
      sin = Math.sin(this.yaw)
    const down = (key: string) => Number(this.keys.has('Key' + key))
    const forward = down('W') - down('S'),
      right = down('D') - down('A')
    const vx = right * cos - forward * sin,
      vz = -forward * cos - right * sin
    const speed = (dt * 3.35) / Math.max(1, Math.hypot(vx, vz))
    const px = pos.x,
      pz = pos.z
    if (free(px + vx * speed, pz)) pos.x += vx * speed
    if (free(pos.x, pz + vz * speed)) pos.z += vz * speed
    const delta = Math.hypot(pos.x - px, pos.z - pz)
    if (delta > 0) {
      const turn = Math.atan2(-vx, -vz) - body.rotation.y
      body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-15 * dt))
    }
    this.walk = T.MathUtils.damp(this.walk, delta ? 1 : 0, 15, dt)
    this.phase += delta * 3.5
    limbs.forEach(
      (p, i) => (p.rotation.x = (i === 0 || i === 3 ? 1 : -1) * Math.sin(this.phase) * this.walk * 0.59),
    )
    this.jumpRemaining = Math.max(0, this.jumpRemaining - dt)
    const t = this.jumpRemaining / JUMP_DURATION
    const lift = 4 * JUMP_HEIGHT * t * (1 - t)
    const ground = floorAt(pos.x, pos.z)
    pos.y = ground + lift
    // The contact shadow is a child of the scaled avatar.
    shadow.position.y = 0.17 - lift / body.scale.y
    body.children[0].position.y = 28 + 0.09 * Math.sin(performance.now() * 0.002)
    this.aim.set(pos.x, 1.31 + ground + lift * 0.25, pos.z)
    // Shoulder offset retracts near obstacles, before swinging the camera arm.
    let shift = 0
    while (shift < 1.1 && free(pos.x + cos * (shift + 0.06), pos.z - sin * (shift + 0.06), 0.14))
      shift += 0.06
    this.aim.x += cos * shift
    this.aim.z -= sin * shift
    let d = 0.09
    const horiz = Math.cos(this.pitch)
    while (d < this.distance && free(this.aim.x + sin * d * horiz, this.aim.z + cos * d * horiz, 0.13))
      d += 0.055
    const limit = Math.max(0.09, d - 0.09)
    this.length = Math.min(limit, T.MathUtils.damp(this.length, limit, 9, dt))
    this.camera.position
      .set(sin * horiz, Math.sin(this.pitch), cos * horiz)
      .multiplyScalar(this.length)
      .add(this.aim)
    this.camera.lookAt(this.aim)
    this.camera.setViewOffset(this.camera.aspect * 1000, 1000, 0, -65, this.camera.aspect * 1000, 1000)
    body.visible = this.length > 0.81 || shift > 0.68
  }
}

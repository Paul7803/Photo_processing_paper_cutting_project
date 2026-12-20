import type { AnimatedCutItem } from '../types'

export const motions = { idle: '静止', wander: '漫步', patrol: '往返', circle: '绕圈', hop: '跳跃' }
export type Motion = keyof typeof motions
export const costumes = {
  child: '执花童子',
  girl: '跳绳女孩',
  rabbit: '玉兔',
  deer: '梅花鹿',
  bird: '春燕',
}
export type Costume = keyof typeof costumes
export type Cut = {
  name: string
  url: string
  gif?: boolean
  original?: boolean
  preset?: AnimatedCutItem['proceduralPreset']
}
export type Point = { x: number; z: number }
export type Actor = Point & {
  id: string
  cut: Cut
  motion: Motion
  height: number
  speed: number
  range: number
}
export type Garden = {
  // Missing = built-in design. Explicit null = cleared bay.
  panels: Record<number, Cut | null>
  actors: Actor[]
}
export type PickTarget =
  | { kind: 'panel'; index: number }
  | { kind: 'actor'; id: string }
  | { kind: 'door' }
  | { kind: 'ground'; at: Point }

export const center = { x: -0.72, z: -17.7 }
export const radius = 6.45
export const step = Math.PI / 8
export const span = 2 * radius * Math.tan(step / 2)
export const bays = Array.from({ length: 16 }, (_, i) => {
  const angle = 0.24 + step * i
  const sin = Math.sin(angle),
    cos = Math.cos(angle)
  return { angle, sin, cos, x: center.x + radius * sin, z: center.z + radius * cos, open: i % 4 === 0 }
})
export const slots = bays.filter((b) => !b.open)
export const trees = [
  [-3.2, -4.1],
  [0.57, -4.05],
  [-7, -6.5],
  [8, -6],
  [-9.6, -23.2],
  [13, -15],
  [-12, -25],
  [10, -26],
  [-5, -29],
  [6, -29],
]
export const displays = [
  [-4.5, -27.9],
  [4.5, -27.9],
  [9.2, -6.2],
]
export const benches = [
  [-12, -22],
  [12, -19],
  [-8, -26],
  [8, -26],
]
export function floorAt(x: number, z: number) {
  return Math.hypot(x - center.x, z - center.z) < 6.94 ? 0.095 : 0
}

// Shared clearance tests for walking, camera sweeps, actor paths and placement.
export function free(x: number, z: number, r = 0.26) {
  if (Math.abs(x) > 15.4 - r || z > -3.44 - r || z < -30 + r || (x < -9.95 + r && z > -19.62 - r))
    return false
  const d = Math.hypot(x - center.x, z - center.z)
  if (d < 1.06 + r) return false
  if (Math.abs(d - radius) < 0.4 + r) {
    for (const b of slots) {
      const dx = x - b.x,
        dz = z - b.z
      if (
        Math.abs(dx * b.cos - dz * b.sin) < span / 2 + r + 0.09 &&
        Math.abs(dx * b.sin + dz * b.cos) < 0.1 + r
      )
        return false
    }
  }
  return (
    !trees.some(([tx, tz]) => Math.hypot(x - tx, z - tz) < 0.76 + r) &&
    !displays.some(([bx, bz]) => Math.abs(x - bx) < 1.25 + r && Math.abs(z - bz) < 0.32 + r) &&
    !benches.some(([bx, bz]) => Math.abs(x - bx) < 1.3 + r && Math.abs(z - bz) < 0.36 + r)
  )
}

export function initialGarden(): Garden {
  const seeds: [Costume, Motion, number, number, number][] = [
    ['child', 'patrol', 1.25, -9.5, 0.9],
    ['girl', 'idle', 2.28, -9.02, 0.91],
    ['rabbit', 'hop', 3.84, -8.22, 0.51],
    ['deer', 'wander', 5.26, -11.32, 1.04],
    ['bird', 'wander', -3.6, -10, 0.52],
    ['child', 'patrol', -2.7, -7.2, 0.88],
    ['child', 'circle', -0.5, -14, 0.94],
    ['girl', 'patrol', 1.6, -15.8, 0.89],
    ['deer', 'wander', -3.4, -17.8, 1.1],
    ['bird', 'patrol', 3.4, -18.9, 0.68],
    ['child', 'wander', -8.9, -15.1, 0.91],
    ['rabbit', 'hop', 7.3, -16.6, 0.51],
  ]
  return {
    panels: {},
    actors: seeds.map(([key, motion, x, z, height], i) => ({
      id: 'folk-' + i,
      cut: { url: 'folk:' + key, name: costumes[key] },
      x,
      z,
      height,
      motion,
      speed: 0.32 + (i % 4) * 0.1,
      range: 0.6 + (i % 3) * 0.27,
    })),
  }
}

export function readGarden(value?: Garden): Garden {
  if (!value) return initialGarden()
  const valid = (a: Cut) =>
    a &&
    typeof a.name === 'string' &&
    typeof a.url === 'string' &&
    (/^data:image\/(png|webp|jpeg|gif|svg\+xml)[;,]/i.test(a.url) ||
      (a.url.startsWith('folk:') && Object.hasOwn(costumes, a.url.slice(5))) ||
      ['butterfly', 'lantern-sway', 'lotus-bloom', 'crane-flight'].includes(a.preset ?? ''))
  if (
    !Array.isArray(value.actors) ||
    !value.panels ||
    typeof value.panels !== 'object' ||
    Array.isArray(value.panels) ||
    new Set(value.actors.map((a) => a.id)).size !== value.actors.length ||
    Object.values(value.panels).some((a) => a !== null && !valid(a)) ||
    value.actors.some(
      (a) =>
        !valid(a.cut) ||
        !Object.hasOwn(motions, a.motion) ||
        typeof a.id !== 'string' ||
        ![a.x, a.z, a.range, a.speed, a.height].every(Number.isFinite) ||
        a.speed <= 0 ||
        a.speed > 2.5 ||
        a.range <= 0 ||
        a.range > 5 ||
        a.height <= 0 ||
        a.height > 2 ||
        !free(a.x, a.z, 0.18),
    )
  ) {
    throw new Error('庭院数据无效')
  }
  return value
}

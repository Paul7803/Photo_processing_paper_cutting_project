/**
 * 「从零开始」基础剪纸纸型掩码库（纯数值计算，无 DOM / React 依赖）。
 *
 * 约定与 maskOps.ts 保持一致：
 * - mask 为 Uint8Array，长度 = size * size
 * - 255 = 纸，0 = 镂空
 * - 所有写入严格保持二值（0 或 255）
 */

import type { MaskBuffer } from '../lib/mask'

export type PaperShapeId =
  | 'circle'
  | 'fan'
  | 'square'
  | 'diamond'
  | 'octagon'
  | 'plum'
  | 'lantern'
  | 'oval'

export interface PaperShapeSpec {
  id: PaperShapeId
  label: string
  hint: string
  /** 0..100 坐标系下的 SVG 轮廓路径，用于选择器缩略图 */
  iconPath: string
}

export interface PaperShapeOptions {
  /** 纸张占画布比例（0.35 ~ 0.96），默认 0.84 */
  scale?: number
  /** 仅折扇形生效：扇面张角（度，60 ~ 160），默认 126 */
  fanAngle?: number
  /** 仅折扇形生效：扇骨内径占外径比例（0.15 ~ 0.6），默认 0.34 */
  fanInnerRatio?: number
}

export const PAPER_SHAPES: PaperShapeSpec[] = [
  {
    id: 'circle',
    label: '圆形',
    hint: '传统团花与圆窗花',
    iconPath: 'M50 10 A40 40 0 1 0 50 90 A40 40 0 1 0 50 10 Z',
  },
  {
    id: 'fan',
    label: '折扇形',
    hint: '中式扇面构图',
    iconPath: 'M12 48 A46 46 0 0 1 88 48 L64 74 A16 16 0 0 0 36 74 Z',
  },
  {
    id: 'square',
    label: '正方形',
    hint: '适合四折 / 八折裁剪',
    iconPath: 'M14 14 H86 V86 H14 Z',
  },
  {
    id: 'diamond',
    label: '菱形斗方',
    hint: '年画福字传统斗方',
    iconPath: 'M50 10 L90 50 L50 90 L10 50 Z',
  },
  {
    id: 'octagon',
    label: '八角形',
    hint: '古典宫窗八角框',
    iconPath: 'M34 12 H66 L88 34 V66 L66 88 H34 L12 66 V34 Z',
  },
  {
    id: 'plum',
    label: '梅花形',
    hint: '五瓣花窗柔美轮廓',
    iconPath:
      'M50 12 A17 17 0 0 1 67 28 A17 17 0 0 1 86 44 A17 17 0 0 1 73 66 A17 17 0 0 1 58 86 A17 17 0 0 1 42 86 A17 17 0 0 1 27 66 A17 17 0 0 1 14 44 A17 17 0 0 1 33 28 A17 17 0 0 1 50 12 Z',
  },
  {
    id: 'lantern',
    label: '宫灯形',
    hint: '节庆灯笼剪纸底型',
    iconPath:
      'M36 12 H64 V21 C79 25 88 36 88 50 C88 64 79 75 64 79 V88 H36 V79 C21 75 12 64 12 50 C12 36 21 25 36 21 Z',
  },
  {
    id: 'oval',
    label: '团扇椭圆',
    hint: '纨扇与竖幅花鸟构图',
    iconPath: 'M50 10 A30 40 0 1 0 50 90 A30 40 0 1 0 50 10 Z',
  },
]

export const PAPER_COLOR_PRESETS: { label: string; value: string }[] = [
  { label: '中国红', value: '#c8102e' },
  { label: '朱砂红', value: '#d9381e' },
  { label: '鎏金黄', value: '#d49b27' },
  { label: '黛青', value: '#244c66' },
  { label: '墨黑', value: '#1f1d1b' },
]

export function getPaperShape(id: PaperShapeId): PaperShapeSpec {
  return PAPER_SHAPES.find((s) => s.id === id) ?? PAPER_SHAPES[0]
}

const PAPER = 255

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/**
 * 生成指定形状的二值纸张掩码（255=纸，0=镂空），严格居中于 size×size 画布。
 */
export function createPaperShapeMask(
  shapeId: PaperShapeId,
  size: number,
  options: PaperShapeOptions = {},
): MaskBuffer {
  const safeSize = Math.max(16, Math.round(size))
  const mask = new Uint8Array(safeSize * safeSize)
  const scale = clamp(options.scale ?? 0.84, 0.35, 0.96)
  const cx = (safeSize - 1) / 2
  const cy = (safeSize - 1) / 2
  const radius = (safeSize / 2) * scale

  if (shapeId === 'circle') {
    const r2 = radius * radius
    for (let y = 0; y < safeSize; y++) {
      const dy = y - cy
      const dy2 = dy * dy
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        const dx = x - cx
        if (dx * dx + dy2 <= r2) mask[row + x] = PAPER
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'square') {
    for (let y = 0; y < safeSize; y++) {
      if (Math.abs(y - cy) > radius) continue
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        if (Math.abs(x - cx) <= radius) mask[row + x] = PAPER
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'diamond') {
    for (let y = 0; y < safeSize; y++) {
      const ady = Math.abs(y - cy)
      if (ady > radius) continue
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        if (Math.abs(x - cx) + ady <= radius) mask[row + x] = PAPER
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'octagon') {
    // 正八边形：|dx| <= R, |dy| <= R, |dx| + |dy| <= R * sqrt(2)
    const diagLimit = radius * Math.SQRT2
    for (let y = 0; y < safeSize; y++) {
      const ady = Math.abs(y - cy)
      if (ady > radius) continue
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        const adx = Math.abs(x - cx)
        if (adx <= radius && adx + ady <= diagLimit) {
          mask[row + x] = PAPER
        }
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'oval') {
    const rx = radius * 0.78
    const ry = radius
    const invRx2 = 1 / (rx * rx)
    const invRy2 = 1 / (ry * ry)
    for (let y = 0; y < safeSize; y++) {
      const dy = y - cy
      const ny = dy * dy * invRy2
      if (ny > 1) continue
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        const dx = x - cx
        if (dx * dx * invRx2 + ny <= 1) mask[row + x] = PAPER
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'plum') {
    // 五瓣梅花窗：5 个均布圆瓣 + 中心花心圆，确保为饱满单连通图形
    const petals: Array<{ x: number; y: number }> = []
    const orbitR = radius * 0.43
    const petalR2 = (radius * 0.57) ** 2
    const coreR2 = (radius * 0.5) ** 2
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5
      petals.push({ x: cx + Math.cos(a) * orbitR, y: cy + Math.sin(a) * orbitR })
    }
    for (let y = 0; y < safeSize; y++) {
      const dyc = y - cy
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        const dxc = x - cx
        if (dxc * dxc + dyc * dyc <= coreR2) {
          mask[row + x] = PAPER
          continue
        }
        for (let k = 0; k < 5; k++) {
          const dx = x - petals[k].x
          const dy = y - petals[k].y
          if (dx * dx + dy * dy <= petalR2) {
            mask[row + x] = PAPER
            break
          }
        }
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  if (shapeId === 'lantern') {
    // 传统宫灯：饱满椭圆灯身 + 上下对称灯座/提冠
    const bodyRx = radius * 0.92
    const bodyRy = radius * 0.78
    const invRx2 = 1 / (bodyRx * bodyRx)
    const invRy2 = 1 / (bodyRy * bodyRy)
    const capHalfW = radius * 0.36
    const capInnerY = radius * 0.66
    const capOuterY = radius * 0.94

    for (let y = 0; y < safeSize; y++) {
      const dy = y - cy
      const ady = Math.abs(dy)
      if (ady > capOuterY) continue
      const ny = dy * dy * invRy2
      const inCapY = ady >= capInnerY && ady <= capOuterY
      const row = y * safeSize
      for (let x = 0; x < safeSize; x++) {
        const dx = x - cx
        if ((ny <= 1 && dx * dx * invRx2 + ny <= 1) || (inCapY && Math.abs(dx) <= capHalfW)) {
          mask[row + x] = PAPER
        }
      }
    }
    return { mask, width: safeSize, height: safeSize }
  }

  // fan 折扇形：根据扇面张角与内径比例自动计算外半径与轴心，确保在画布内视觉居中
  const fanAngleDeg = clamp(options.fanAngle ?? 126, 60, 160)
  const innerRatio = clamp(options.fanInnerRatio ?? 0.34, 0.15, 0.6)
  const halfAngle = ((fanAngleDeg / 2) * Math.PI) / 180
  const cosHalf = Math.cos(halfAngle)
  const sinHalf = Math.sin(Math.min(halfAngle, Math.PI / 2))

  // 单位外半径下的扇面宽、高与纵向最底偏移（以轴心为原点，向上为 -y）
  const unitWidth = 2 * sinHalf
  const unitBottomOffset = Math.min(innerRatio * cosHalf, cosHalf) // >= 0 当 halfAngle <= 90°
  const unitHeight = 1 - unitBottomOffset
  const maxSpan = Math.max(unitWidth, unitHeight)

  const outerR = (2 * radius) / maxSpan
  const innerR = outerR * innerRatio
  const outerR2 = outerR * outerR
  const innerR2 = innerR * innerR

  // 扇面顶部为 pivotY - outerR，底部为 pivotY - outerR * unitBottomOffset
  // 使 (top + bottom) / 2 === cy => pivotY = cy + outerR * (1 + unitBottomOffset) / 2
  const pivotY = cy + (outerR * (1 + unitBottomOffset)) / 2

  for (let y = 0; y < safeSize; y++) {
    const up = pivotY - y
    const row = y * safeSize
    for (let x = 0; x < safeSize; x++) {
      const dx = x - cx
      const r2 = dx * dx + up * up
      if (r2 < innerR2 || r2 > outerR2) continue
      const theta = Math.atan2(Math.abs(dx), up)
      if (theta <= halfAngle) {
        mask[row + x] = PAPER
      }
    }
  }

  return { mask, width: safeSize, height: safeSize }
}

/**
 * 工作台底层二值掩码算法库（纯数值计算，无 DOM / React 依赖）。
 *
 * 约定：
 * - mask 为 Uint8Array，长度 = width * height
 * - 255 = 纸，0 = 镂空
 * - 所有写入严格保持二值（0 或 255），不做抗锯齿插值
 */

export interface MaskPoint {
  x: number
  y: number
}

export type PunchShape = 'circle' | 'square' | 'drop' | 'crescent'
export type StampPattern = 'sawtooth' | 'crescent' | 'dot' | 'cloud'

const PAPER = 255
const HOLE = 0

function setPixel(
  mask: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  value: 0 | 255,
): void {
  if (x >= 0 && x < width && y >= 0 && y < height) {
    mask[y * width + x] = value
  }
}

/** 实心圆盘绘制（补纸/擦除笔刷基础原语）。 */
export function drawDisc(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  value: 0 | 255,
): void {
  const r = Math.max(0.5, radius)
  const r2 = r * r
  const minX = Math.max(0, Math.floor(cx - r))
  const maxX = Math.min(width - 1, Math.ceil(cx + r))
  const minY = Math.max(0, Math.floor(cy - r))
  const maxY = Math.min(height - 1, Math.ceil(cy + r))

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy
    const dy2 = dy * dy
    const row = y * width
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx
      if (dx * dx + dy2 <= r2) {
        mask[row + x] = value
      }
    }
  }
}

/**
 * 胶囊线段绘制（圆端粗线）。
 * 用于笔刷连续插值（防止快速拖动断点）、手动连接桥、开放裁剪缝与云纹笔画。
 */
export function drawCapsule(
  mask: Uint8Array,
  width: number,
  height: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  value: 0 | 255,
): void {
  const r = Math.max(0.5, radius)
  const r2 = r * r
  const vx = x2 - x1
  const vy = y2 - y1
  const len2 = vx * vx + vy * vy

  if (len2 < 1e-6) {
    drawDisc(mask, width, height, x1, y1, r, value)
    return
  }

  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - r))
  const maxX = Math.min(width - 1, Math.ceil(Math.max(x1, x2) + r))
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - r))
  const maxY = Math.min(height - 1, Math.ceil(Math.max(y1, y2) + r))

  for (let y = minY; y <= maxY; y++) {
    const row = y * width
    const py = y - y1
    for (let x = minX; x <= maxX; x++) {
      const px = x - x1
      let t = (px * vx + py * vy) / len2
      if (t < 0) t = 0
      else if (t > 1) t = 1
      const dx = px - t * vx
      const dy = py - t * vy
      if (dx * dx + dy * dy <= r2) {
        mask[row + x] = value
      }
    }
  }
}

/** 沿折线绘制等宽胶囊路径。 */
export function drawPolyline(
  mask: Uint8Array,
  width: number,
  height: number,
  points: MaskPoint[],
  radius: number,
  value: 0 | 255,
): void {
  if (points.length === 0) return
  if (points.length === 1) {
    drawDisc(mask, width, height, points[0].x, points[0].y, radius, value)
    return
  }
  for (let i = 1; i < points.length; i++) {
    drawCapsule(
      mask,
      width,
      height,
      points[i - 1].x,
      points[i - 1].y,
      points[i].x,
      points[i].y,
      radius,
      value,
    )
  }
}

/**
 * 多边形扫描线填充（even-odd 奇偶规则）。
 * 用于闭合路径裁剪（cut.scissors）与三角形锯齿纹填充。
 */
export function fillPolygon(
  mask: Uint8Array,
  width: number,
  height: number,
  polygon: MaskPoint[],
  value: 0 | 255,
): void {
  const n = polygon.length
  if (n < 3) return

  let minY = height
  let maxY = -1
  for (let i = 0; i < n; i++) {
    if (polygon[i].y < minY) minY = polygon[i].y
    if (polygon[i].y > maxY) maxY = polygon[i].y
  }

  const yStart = Math.max(0, Math.floor(minY))
  const yEnd = Math.min(height - 1, Math.ceil(maxY))
  const intersections: number[] = []

  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5
    intersections.length = 0

    for (let i = 0, j = n - 1; i < n; j = i++) {
      const pi = polygon[i]
      const pj = polygon[j]
      if ((pi.y <= sy && pj.y > sy) || (pj.y <= sy && pi.y > sy)) {
        const ix = pi.x + ((sy - pi.y) * (pj.x - pi.x)) / (pj.y - pi.y)
        intersections.push(ix)
      }
    }

    if (intersections.length < 2) continue
    intersections.sort((a, b) => a - b)

    const row = y * width
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const xStart = Math.max(0, Math.ceil(intersections[k] - 0.5))
      const xEnd = Math.min(width - 1, Math.floor(intersections[k + 1] - 0.5))
      for (let x = xStart; x <= xEnd; x++) {
        mask[row + x] = value
      }
    }
  }
}

/**
 * 挖洞工具（圆 / 方 / 水滴 / 月牙），向掩码写入 0（镂空）。
 * 孔径下限保护为 4px，避免产生不可切割的微小噪点。
 */
export function punchHole(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  shape: PunchShape,
  size: number,
): void {
  const safeSize = Math.max(4, size)
  const r = safeSize / 2

  if (shape === 'circle') {
    drawDisc(mask, width, height, cx, cy, r, HOLE)
    return
  }

  const minX = Math.max(0, Math.floor(cx - r))
  const maxX = Math.min(width - 1, Math.ceil(cx + r))
  const minY = Math.max(0, Math.floor(cy - r))
  const maxY = Math.min(height - 1, Math.ceil(cy + r))

  if (shape === 'square') {
    for (let y = minY; y <= maxY; y++) {
      if (Math.abs(y - cy) > r) continue
      const row = y * width
      for (let x = minX; x <= maxX; x++) {
        if (Math.abs(x - cx) <= r) mask[row + x] = HOLE
      }
    }
    return
  }

  if (shape === 'drop') {
    // 参数化水滴：顶部尖端 (t=0)，底部圆润 (t=1)
    for (let y = minY; y <= maxY; y++) {
      const v = (y - cy) / r // [-1, 1]
      if (v < -1 || v > 1) continue
      const t = (v + 1) / 2 // [0, 1]
      const halfW = 1.45 * Math.pow(t, 1.2) * Math.sqrt(Math.max(0, 1 - t * t)) * r
      const row = y * width
      for (let x = minX; x <= maxX; x++) {
        if (Math.abs(x - cx) <= halfW) mask[row + x] = HOLE
      }
    }
    return
  }

  // crescent 月牙：外圆减去偏移内圆
  const r2 = r * r
  const innerCx = cx + 0.42 * r
  const innerCy = cy - 0.08 * r
  const innerR2 = (0.82 * r) * (0.82 * r)
  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy
    const idy = y - innerCy
    const row = y * width
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx
      if (dx * dx + dy * dy > r2) continue
      const idx = x - innerCx
      if (idx * idx + idy * idy > innerR2) {
        mask[row + x] = HOLE
      }
    }
  }
}

/**
 * 传统剪纸纹样印章（锯齿纹 / 月牙纹 / 圆点纹 / 云纹），在纸面镂空（置 0）。
 */
export function stampPattern(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  pattern: StampPattern,
  size: number,
  density: number,
): void {
  const s = Math.max(8, size)
  const d = Math.max(1, Math.min(10, Math.round(density)))

  if (pattern === 'sawtooth') {
    // 锯齿纹：沿水平方向排列的等腰三角镂空齿列
    const count = d + 2
    const step = s / count
    const toothHalfW = step * 0.36
    const toothH = Math.max(4, s * 0.36)
    const startX = cx - s / 2 + step / 2
    const baseY = cy + toothH / 2
    const tipY = cy - toothH / 2

    for (let i = 0; i < count; i++) {
      const tx = startX + i * step
      fillPolygon(
        mask,
        width,
        height,
        [
          { x: tx, y: tipY },
          { x: tx - toothHalfW, y: baseY },
          { x: tx + toothHalfW, y: baseY },
        ],
        HOLE,
      )
    }
    return
  }

  if (pattern === 'crescent') {
    // 月牙纹：1 个时为单枚大月牙，多个时沿圆弧对称排布
    if (d === 1) {
      punchHole(mask, width, height, cx, cy, 'crescent', s)
      return
    }
    const count = d + 1
    const orbitR = s * 0.32
    const subSize = Math.max(6, (s * 0.55) / Math.sqrt(d))
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.75 + (i / (count - 1)) * Math.PI * 1.5
      const px = cx + Math.cos(a) * orbitR
      const py = cy + Math.sin(a) * orbitR
      punchHole(mask, width, height, px, py, 'crescent', subSize)
    }
    return
  }

  if (pattern === 'dot') {
    // 圆点纹：中心花蕊 + 外围环形点阵
    const dotR = Math.max(2, (s * 0.14) / Math.sqrt(Math.max(1, d * 0.5)))
    drawDisc(mask, width, height, cx, cy, dotR * 1.15, HOLE)
    const ringCount = d + 3
    const ringR = s * 0.36
    for (let i = 0; i < ringCount; i++) {
      const a = (2 * Math.PI * i) / ringCount
      drawDisc(
        mask,
        width,
        height,
        cx + Math.cos(a) * ringR,
        cy + Math.sin(a) * ringR,
        dotR,
        HOLE,
      )
    }
    return
  }

  // cloud 云纹：如意双卷螺旋线（参数化阿基米德螺线 + 连接桥弧）
  const strokeR = Math.max(1.5, s * 0.045)
  const turns = 1.0 + d * 0.12
  const steps = Math.max(24, Math.round(turns * 28))
  const maxR = s * 0.28

  const drawSpiral = (ox: number, oy: number, dir: 1 | -1) => {
    const pts: MaskPoint[] = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const theta = dir * t * turns * 2 * Math.PI
      const r = maxR * (1 - t * 0.85)
      pts.push({
        x: ox + Math.cos(theta) * r,
        y: oy + Math.sin(theta) * r,
      })
    }
    drawPolyline(mask, width, height, pts, strokeR, HOLE)
  }

  // 左右对称双卷 + 顶部连接云弧
  const offset = s * 0.24
  drawSpiral(cx - offset, cy + s * 0.06, 1)
  drawSpiral(cx + offset, cy + s * 0.06, -1)

  const archPts: MaskPoint[] = []
  const archSteps = 20
  for (let i = 0; i <= archSteps; i++) {
    const t = i / archSteps
    const a = Math.PI + t * Math.PI
    archPts.push({
      x: cx + Math.cos(a) * (offset + maxR * 0.35),
      y: cy - s * 0.02 + Math.sin(a) * (s * 0.26),
    })
  }
  drawPolyline(mask, width, height, archPts, strokeR, HOLE)
}

/**
 * 归一化折叠数 n（限定为 2 / 4 / 8 / 16）。
 */
export function normalizeFoldN(n: number): number {
  if (n <= 2) return 2
  if (n <= 4) return 4
  if (n <= 8) return 8
  return 16
}

/**
 * 计算点 (x, y) 相对于画布中心的角度（以正上方 -π/2 为 0 起点，顺时针 [0, 2π)）。
 */
function angleFromTop(dx: number, dy: number): number {
  let a = Math.atan2(dy, dx) + Math.PI / 2
  if (a < 0) a += 2 * Math.PI
  if (a >= 2 * Math.PI) a -= 2 * Math.PI
  return a
}

/**
 * 折叠操作（fold.fold）：
 * 按 D_n 群把画布收拢到主扇区 [0, 2π/n)（从正上方顺时针展开）。
 * - 若当前画布已有纸面内容，则仅保留主扇区内的掩码，其余区域置 0；
 * - 若当前画布全空，则自动在主扇区内铺满一张新纸，方便直接“从零折纸裁剪”。
 */
export function foldToSector(mask: Uint8Array, width: number, height: number, rawN: number): void {
  const n = normalizeFoldN(rawN)
  const sectorAngle = (2 * Math.PI) / n
  const cx = width / 2
  const cy = height / 2
  const maxR = Math.min(width, height) * 0.48
  const maxR2 = maxR * maxR

  let hasPaper = false
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 127) {
      hasPaper = true
      break
    }
  }

  for (let y = 0; y < height; y++) {
    const dy = y - cy
    const row = y * width
    for (let x = 0; x < width; x++) {
      const dx = x - cx
      const r2 = dx * dx + dy * dy
      const inSector = r2 <= 1 || angleFromTop(dx, dy) < sectorAngle
      if (!inSector) {
        mask[row + x] = HOLE
      } else if (!hasPaper) {
        mask[row + x] = r2 <= maxR2 ? PAPER : HOLE
      }
    }
  }
}

/**
 * 对称展开操作（fold.unfold）：
 * 按 D_n 群对主扇区 [0, 2π/n) 做 n 折旋转 + 交替镜像展开（逆向映射 + 最近邻二值重采样）。
 * 相邻扇区在每条折痕处严格镜面对称，无空洞、无模糊。
 */
export function unfoldFromSector(
  mask: Uint8Array,
  width: number,
  height: number,
  rawN: number,
): void {
  const n = normalizeFoldN(rawN)
  const sectorAngle = (2 * Math.PI) / n
  const cx = width / 2
  const cy = height / 2
  const src = new Uint8Array(mask)

  for (let y = 0; y < height; y++) {
    const dy = y - cy
    const row = y * width
    for (let x = 0; x < width; x++) {
      const dx = x - cx
      const r = Math.hypot(dx, dy)
      if (r < 0.5) {
        mask[row + x] = src[row + x]
        continue
      }

      const theta = angleFromTop(dx, dy)
      const k = Math.min(n - 1, Math.floor(theta / sectorAngle))
      const local = theta - k * sectorAngle
      // 偶数扇区正向映射，奇数扇区沿折痕镜像映射
      const phi = k % 2 === 0 ? local : sectorAngle - local
      const srcAngle = phi - Math.PI / 2

      const sx = Math.round(cx + r * Math.cos(srcAngle))
      const sy = Math.round(cy + r * Math.sin(srcAngle))
      if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
        mask[row + x] = src[sy * width + sx] > 127 ? PAPER : HOLE
      } else {
        mask[row + x] = HOLE
      }
    }
  }
}

/**
 * 对二值掩码在连续坐标 (sx, sy) 处做三次 B 样条（Cubic B-Spline）平滑插值，返回值 ∈ [0, 1]。
 * 核权重严格非负且 C² 连续，不会在二值像素阶梯上产生负瓣振铃锯齿，同时保持纸/镂空在 0.5 阈值处的对称性。
 */
function sampleMaskBSpline(
  src: Uint8Array,
  width: number,
  height: number,
  sx: number,
  sy: number,
): number {
  const x0 = Math.floor(sx)
  const y0 = Math.floor(sy)
  const fx = sx - x0
  const fy = sy - y0

  const ux = 1 - fx
  const fx2 = fx * fx
  const fx3 = fx2 * fx
  const wx0 = (ux * ux * ux) / 6
  const wx1 = (3 * fx3 - 6 * fx2 + 4) / 6
  const wx2 = (-3 * fx3 + 3 * fx2 + 3 * fx + 1) / 6
  const wx3 = fx3 / 6

  const uy = 1 - fy
  const fy2 = fy * fy
  const fy3 = fy2 * fy
  const wy0 = (uy * uy * uy) / 6
  const wy1 = (3 * fy3 - 6 * fy2 + 4) / 6
  const wy2 = (-3 * fy3 + 3 * fy2 + 3 * fy + 1) / 6
  const wy3 = fy3 / 6

  if (x0 >= 1 && x0 <= width - 3 && y0 >= 1 && y0 <= height - 3) {
    const r0 = (y0 - 1) * width + (x0 - 1)
    const r1 = r0 + width
    const r2 = r1 + width
    const r3 = r2 + width

    const v0 =
      (src[r0] > 127 ? wx0 : 0) +
      (src[r0 + 1] > 127 ? wx1 : 0) +
      (src[r0 + 2] > 127 ? wx2 : 0) +
      (src[r0 + 3] > 127 ? wx3 : 0)
    const v1 =
      (src[r1] > 127 ? wx0 : 0) +
      (src[r1 + 1] > 127 ? wx1 : 0) +
      (src[r1 + 2] > 127 ? wx2 : 0) +
      (src[r1 + 3] > 127 ? wx3 : 0)
    const v2 =
      (src[r2] > 127 ? wx0 : 0) +
      (src[r2 + 1] > 127 ? wx1 : 0) +
      (src[r2 + 2] > 127 ? wx2 : 0) +
      (src[r2 + 3] > 127 ? wx3 : 0)
    const v3 =
      (src[r3] > 127 ? wx0 : 0) +
      (src[r3 + 1] > 127 ? wx1 : 0) +
      (src[r3 + 2] > 127 ? wx2 : 0) +
      (src[r3 + 3] > 127 ? wx3 : 0)

    return v0 * wy0 + v1 * wy1 + v2 * wy2 + v3 * wy3
  }

  const wx = [wx0, wx1, wx2, wx3]
  const wy = [wy0, wy1, wy2, wy3]
  let sum = 0
  for (let j = 0; j < 4; j++) {
    const iy = y0 - 1 + j
    if (iy < 0 || iy >= height) continue
    const row = iy * width
    let rowSum = 0
    for (let i = 0; i < 4; i++) {
      const ix = x0 - 1 + i
      if (ix >= 0 && ix < width && src[row + ix] > 127) {
        rowSum += wx[i]
      }
    }
    sum += rowSum * wy[j]
  }
  return sum
}

/**
 * 绕画布中心旋转（逆向仿射变换 + 90° 倍数无损直转 + 三次 B 样条平滑二值重采样）。
 * angleDeg 为顺时针旋转角度（度）。
 */
export function rotateMask(
  mask: Uint8Array,
  width: number,
  height: number,
  angleDeg: number,
): void {
  const norm = ((angleDeg % 360) + 360) % 360
  if (norm < 1e-6 || 360 - norm < 1e-6) return

  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const src = new Uint8Array(mask)

  // 180° 无损像素置换（任意宽高均精确对齐）
  if (Math.abs(norm - 180) < 1e-6) {
    for (let y = 0; y < height; y++) {
      const dstRow = y * width
      const srcRow = (height - 1 - y) * width
      for (let x = 0; x < width; x++) {
        mask[dstRow + x] = src[srcRow + (width - 1 - x)] > 127 ? PAPER : HOLE
      }
    }
    return
  }

  // 90° / 270° 在同奇偶宽高下为精确无损置换
  if ((Math.abs(norm - 90) < 1e-6 || Math.abs(norm - 270) < 1e-6) && (width - height) % 2 === 0) {
    const cw90 = Math.abs(norm - 90) < 1e-6
    for (let y = 0; y < height; y++) {
      const dy = y - cy
      const dstRow = y * width
      for (let x = 0; x < width; x++) {
        const dx = x - cx
        const sx = Math.round(cw90 ? cx + dy : cx - dy)
        const sy = Math.round(cw90 ? cy - dx : cy + dx)
        if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
          mask[dstRow + x] = src[sy * width + sx] > 127 ? PAPER : HOLE
        } else {
          mask[dstRow + x] = HOLE
        }
      }
    }
    return
  }

  const rad = (norm * Math.PI) / 180
  const cosA = Math.cos(-rad)
  const sinA = Math.sin(-rad)

  for (let y = 0; y < height; y++) {
    const dy = y - cy
    const row = y * width
    for (let x = 0; x < width; x++) {
      const dx = x - cx
      const sx = cx + dx * cosA - dy * sinA
      const sy = cy + dx * sinA + dy * cosA
      if (sx < -1 || sx > width || sy < -1 || sy > height) {
        mask[row + x] = HOLE
      } else {
        mask[row + x] = sampleMaskBSpline(src, width, height, sx, sy) >= 0.5 ? PAPER : HOLE
      }
    }
  }
}

export interface RotationOrigin {
  baseMask: Uint8Array
  width: number
  height: number
  totalAngle: number
}

/** 归一化角度到 (-180, 180]，避免浮点漂移并便于 360° 无损还原。 */
export function normalizeAngleDeg(angleDeg: number): number {
  let a = ((angleDeg % 360) + 360) % 360
  if (a > 180) a -= 360
  return Math.abs(a) < 1e-6 ? 0 : Math.round(a * 1000) / 1000
}

/**
 * 连续旋转无损基准缓存：
 * 以当前掩码快照键索引其未旋转原图与累计角度，使连续多次旋转（含撤销/重做后继续旋转）
 * 始终只基于原图按总角度重采样一次，彻底避免多次重采样导致的边缘锯齿与边角裁剪累积。
 */
export class RotationOriginTracker {
  private readonly cache = new Map<string, RotationOrigin>()
  private readonly maxEntries: number

  constructor(maxEntries = 40) {
    this.maxEntries = maxEntries
  }

  applyIncremental(
    mask: Uint8Array,
    width: number,
    height: number,
    deltaAngleDeg: number,
    currentKey: string | null,
  ): RotationOrigin {
    const existing = currentKey ? this.cache.get(currentKey) : undefined
    let baseMask: Uint8Array
    let totalAngle: number

    if (existing && existing.width === width && existing.height === height) {
      baseMask = existing.baseMask
      totalAngle = normalizeAngleDeg(existing.totalAngle + deltaAngleDeg)
      mask.set(baseMask)
    } else {
      baseMask = new Uint8Array(mask)
      totalAngle = normalizeAngleDeg(deltaAngleDeg)
    }

    if (totalAngle !== 0) {
      rotateMask(mask, width, height, totalAngle)
    }
    return { baseMask, width, height, totalAngle }
  }

  record(nextKey: string, origin: RotationOrigin): void {
    if (!nextKey || origin.totalAngle === 0) return
    if (this.cache.has(nextKey)) {
      this.cache.delete(nextKey)
    }
    this.cache.set(nextKey, origin)
    while (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value
      if (oldestKey === undefined) break
      this.cache.delete(oldestKey)
    }
  }

  clear(): void {
    this.cache.clear()
  }
}

/**
 * 整体平移掩码（空白区域填 0 镂空）。
 */
export function translateMask(
  mask: Uint8Array,
  width: number,
  height: number,
  dx: number,
  dy: number,
): void {
  const ix = Math.round(dx)
  const iy = Math.round(dy)
  if (ix === 0 && iy === 0) return

  const src = new Uint8Array(mask)
  mask.fill(HOLE)

  for (let y = 0; y < height; y++) {
    const sy = y - iy
    if (sy < 0 || sy >= height) continue
    const dstRow = y * width
    const srcRow = sy * width
    for (let x = 0; x < width; x++) {
      const sx = x - ix
      if (sx >= 0 && sx < width) {
        mask[dstRow + x] = src[srcRow + sx] > 127 ? PAPER : HOLE
      }
    }
  }
}

export { setPixel }

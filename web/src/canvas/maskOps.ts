/**
 * 工作台底层二值掩码算法库（纯数值计算，无 DOM / React 依赖）。
 *
 * 约定：
 * - mask 为 Uint8Array，长度 = width * height
 * - 255 = 纸，0 = 镂空
 * - 所有写入严格保持二值（0 或 255），不做抗锯齿插值
 */

import type { FoldLine, FoldOp, FoldState } from '../types/project'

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
  angleDeg = 0,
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

  // crescent 月牙：外圆减去偏移内圆（支持按 angleDeg 旋转朝向）
  const r2 = r * r
  const rad = (angleDeg * Math.PI) / 180
  const cosA = Math.cos(rad)
  const sinA = Math.sin(rad)
  const offX = 0.42 * r
  const offY = -0.08 * r
  const innerCx = cx + offX * cosA - offY * sinA
  const innerCy = cy + offX * sinA + offY * cosA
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
 * 支持任意 angleDeg（顺时针，度）矢量级旋转，无重采样失真。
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
  angleDeg = 0,
): void {
  const s = Math.max(8, size)
  const d = Math.max(1, Math.min(10, Math.round(density)))
  const rad = (angleDeg * Math.PI) / 180
  const cosA = Math.cos(rad)
  const sinA = Math.sin(rad)
  const rotPt = (lx: number, ly: number): MaskPoint => ({
    x: cx + lx * cosA - ly * sinA,
    y: cy + lx * sinA + ly * cosA,
  })

  if (pattern === 'sawtooth') {
    // 锯齿纹：沿局部水平方向排列的等腰三角镂空齿列
    const count = d + 2
    const step = s / count
    const toothHalfW = step * 0.36
    const toothH = Math.max(4, s * 0.36)
    const startX = -s / 2 + step / 2
    const baseY = toothH / 2
    const tipY = -toothH / 2

    for (let i = 0; i < count; i++) {
      const tx = startX + i * step
      fillPolygon(
        mask,
        width,
        height,
        [rotPt(tx, tipY), rotPt(tx - toothHalfW, baseY), rotPt(tx + toothHalfW, baseY)],
        HOLE,
      )
    }
    return
  }

  if (pattern === 'crescent') {
    // 月牙纹：1 个时为单枚大月牙，多个时沿圆弧对称排布
    if (d === 1) {
      punchHole(mask, width, height, cx, cy, 'crescent', s, angleDeg)
      return
    }
    const count = d + 1
    const orbitR = s * 0.32
    const subSize = Math.max(6, (s * 0.55) / Math.sqrt(d))
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.75 + (i / (count - 1)) * Math.PI * 1.5
      const p = rotPt(Math.cos(a) * orbitR, Math.sin(a) * orbitR)
      punchHole(mask, width, height, p.x, p.y, 'crescent', subSize, angleDeg)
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
      const a = (2 * Math.PI * i) / ringCount + rad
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
      pts.push(rotPt(ox + Math.cos(theta) * r, oy + Math.sin(theta) * r))
    }
    drawPolyline(mask, width, height, pts, strokeR, HOLE)
  }

  // 左右对称双卷 + 顶部连接云弧
  const offset = s * 0.24
  drawSpiral(-offset, s * 0.06, 1)
  drawSpiral(offset, s * 0.06, -1)

  const archPts: MaskPoint[] = []
  const archSteps = 20
  for (let i = 0; i <= archSteps; i++) {
    const t = i / archSteps
    const a = Math.PI + t * Math.PI
    archPts.push(
      rotPt(Math.cos(a) * (offset + maxR * 0.35), -s * 0.02 + Math.sin(a) * (s * 0.26)),
    )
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

const TWO_PI = Math.PI * 2
const CREASE_EPS = 1e-6

/** 计算折叠主扇区的起始射线角（弧度，默认从正上方 -π/2 顺时针偏移 angleDeg 度）。 */
export function foldStartAngleRad(angleDeg = 0): number {
  return -Math.PI / 2 + (angleDeg * Math.PI) / 180
}

/** 计算点 (dx, dy) 相对起始射线角 startAngle 的顺时针夹角，归一化到 [0, 2π)。 */
function angleFromStart(dx: number, dy: number, startAngle: number): number {
  let a = (Math.atan2(dy, dx) - startAngle) % TWO_PI
  if (a < 0) a += TWO_PI
  if (a >= TWO_PI) a -= TWO_PI
  return a
}

/**
 * 计算点 (x, y) 相对于画布中心的角度（以正上方 -π/2 为 0 起点，顺时针 [0, 2π)）。
 */
function angleFromTop(dx: number, dy: number): number {
  return angleFromStart(dx, dy, -Math.PI / 2)
}

/** 判断点 (dx, dy) 是否位于闭主扇区 [startAngle, startAngle + sectorAngle] 内。 */
function isInPrimarySector(
  dx: number,
  dy: number,
  sectorAngle: number,
  startAngle = -Math.PI / 2,
): boolean {
  if (dx * dx + dy * dy <= 1) return true
  const a = angleFromStart(dx, dy, startAngle)
  return a <= sectorAngle + CREASE_EPS || a >= TWO_PI - CREASE_EPS
}

/** 判断画布像素点 (x, y) 是否落在当前旋转后的可用折叠扇区内。 */
export function isPointInFoldSector(
  x: number,
  y: number,
  width: number,
  height: number,
  rawN: number,
  angleDeg = 0,
): boolean {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const startAngle = foldStartAngleRad(angleDeg)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  return isInPrimarySector(x - cx, y - cy, sectorAngle, startAngle)
}

/**
 * 将主扇区内的一个点按 D_n 群对称映射到全部 n 个扇区（偶数扇区旋转、奇数扇区沿折痕镜像）。
 * 用于在折叠状态下实时绘制所有透明扇区的预览路径/连接线。
 */
export function mapPointToFoldSectors(
  x: number,
  y: number,
  width: number,
  height: number,
  rawN: number,
  angleDeg = 0,
): MaskPoint[] {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const startAngle = foldStartAngleRad(angleDeg)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const dx = x - cx
  const dy = y - cy
  const r = Math.hypot(dx, dy)
  if (r < 1e-6) {
    return Array.from({ length: n }, () => ({ x, y }))
  }
  const phi = angleFromStart(dx, dy, startAngle)
  const out: MaskPoint[] = []
  for (let k = 0; k < n; k++) {
    const a = k % 2 === 0 ? startAngle + k * sectorAngle + phi : startAngle + (k + 1) * sectorAngle - phi
    out.push({
      x: cx + r * Math.cos(a),
      y: cy + r * Math.sin(a),
    })
  }
  return out
}

/**
 * 在折叠状态下，将画布上某次操作（由 drawFootprint 向二值足迹缓冲写入 255 表示受影响像素）
 * 严格限定在可用主扇区内，并通过逆向映射对称同步写入全部 n 个扇区（写入目标值 targetValue）。
 *
 * - 未被本次操作触及的像素保持原状（不会破坏透明扇区原本的图案）；
 * - 仅遍历受影响足迹映射到各扇区的紧凑包围盒，拖拽画笔/橡皮也能保持极高帧率；
 * - 逆向映射 + 主扇区内归一化双线性采样确保折痕与对角线处零空洞、零裂缝。
 */
export function applyFoldedSymmetryEdit(
  mask: Uint8Array,
  width: number,
  height: number,
  rawN: number,
  angleDeg: number,
  targetValue: 0 | 255,
  drawFootprint: (footprint: Uint8Array) => void,
): boolean {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const startAngle = foldStartAngleRad(angleDeg)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2

  const footprint = new Uint8Array(width * height)
  drawFootprint(footprint)

  // 裁剪足迹到可用主扇区，并计算主扇区内受影响像素的紧凑包围盒
  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const dy = y - cy
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (footprint[row + x] <= 127) continue
      if (!isInPrimarySector(x - cx, dy, sectorAngle, startAngle)) {
        footprint[row + x] = 0
        continue
      }
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  if (maxX < minX || maxY < minY) return false

  // 计算主扇区受影响包围盒 4 个角点（加 2px 安全边距）映射到每个扇区后的紧凑包围盒
  const padMinX = Math.max(0, minX - 2)
  const padMaxX = Math.min(width - 1, maxX + 2)
  const padMinY = Math.max(0, minY - 2)
  const padMaxY = Math.min(height - 1, maxY + 2)
  const corners: MaskPoint[] = [
    { x: padMinX, y: padMinY },
    { x: padMaxX, y: padMinY },
    { x: padMinX, y: padMaxY },
    { x: padMaxX, y: padMaxY },
  ]
  const includesCenter =
    padMinX <= cx && cx <= padMaxX && padMinY <= cy && cy <= padMaxY

  // 对每个扇区单独做紧凑逆向映射，避免全图扫描同时防止跨扇区遗漏
  for (let k = 0; k < n; k++) {
    let bMinX = Infinity
    let bMaxX = -Infinity
    let bMinY = Infinity
    let bMaxY = -Infinity

    if (includesCenter) {
      // 包围盒跨过画布中心时，径向展开最大半径即可覆盖全部受影响区域
      const maxR = Math.ceil(
        Math.max(
          Math.hypot(padMinX - cx, padMinY - cy),
          Math.hypot(padMaxX - cx, padMinY - cy),
          Math.hypot(padMinX - cx, padMaxY - cy),
          Math.hypot(padMaxX - cx, padMaxY - cy),
        ),
      ) + 2
      bMinX = Math.max(0, Math.floor(cx - maxR))
      bMaxX = Math.min(width - 1, Math.ceil(cx + maxR))
      bMinY = Math.max(0, Math.floor(cy - maxR))
      bMaxY = Math.min(height - 1, Math.ceil(cy + maxR))
    } else {
      for (const c of corners) {
        const mapped = mapPointToFoldSectors(c.x, c.y, width, height, n, angleDeg)[k]
        if (mapped.x < bMinX) bMinX = mapped.x
        if (mapped.x > bMaxX) bMaxX = mapped.x
        if (mapped.y < bMinY) bMinY = mapped.y
        if (mapped.y > bMaxY) bMaxY = mapped.y
      }
      // 弧线外凸补偿：取最大角点半径与包围盒边中点一起纳入，防止圆弧外缘被切角
      const midTop = mapPointToFoldSectors((padMinX + padMaxX) / 2, padMinY, width, height, n, angleDeg)[k]
      const midBot = mapPointToFoldSectors((padMinX + padMaxX) / 2, padMaxY, width, height, n, angleDeg)[k]
      const midL = mapPointToFoldSectors(padMinX, (padMinY + padMaxY) / 2, width, height, n, angleDeg)[k]
      const midR = mapPointToFoldSectors(padMaxX, (padMinY + padMaxY) / 2, width, height, n, angleDeg)[k]
      for (const m of [midTop, midBot, midL, midR]) {
        if (m.x < bMinX) bMinX = m.x
        if (m.x > bMaxX) bMaxX = m.x
        if (m.y < bMinY) bMinY = m.y
        if (m.y > bMaxY) bMaxY = m.y
      }
      bMinX = Math.max(0, Math.floor(bMinX) - 2)
      bMaxX = Math.min(width - 1, Math.ceil(bMaxX) + 2)
      bMinY = Math.max(0, Math.floor(bMinY) - 2)
      bMaxY = Math.min(height - 1, Math.ceil(bMaxY) + 2)
    }

    // 针对第 k 个扇区直接构造逆向角度映射（避免重复计算其它扇区）
    for (let y = bMinY; y <= bMaxY; y++) {
      const dy = y - cy
      const row = y * width
      for (let x = bMinX; x <= bMaxX; x++) {
        const dx = x - cx
        const r = Math.hypot(dx, dy)
        if (r < 0.5) {
          if (footprint[row + x] > 127) mask[row + x] = targetValue
          continue
        }

        const theta = angleFromStart(dx, dy, startAngle)
        const secIdx = Math.min(n - 1, Math.floor(theta / sectorAngle))
        // 只在当前遍历的扇区（或紧邻折痕边界处）采样，避免跨区重复无谓采样
        if (secIdx !== k && !includesCenter) {
          const distToLower = Math.abs(theta - k * sectorAngle)
          const distToUpper = Math.abs(theta - (k + 1) * sectorAngle)
          const wrapDist = k === 0 ? TWO_PI - theta : k === n - 1 ? theta : Infinity
          if (Math.min(distToLower, distToUpper, wrapDist) > 0.05) continue
        }

        const local = theta - secIdx * sectorAngle
        const phi = secIdx % 2 === 0 ? local : sectorAngle - local
        const srcAngle = startAngle + phi

        const sx = cx + r * Math.cos(srcAngle)
        const sy = cy + r * Math.sin(srcAngle)
        if (sx < padMinX - 1 || sx > padMaxX + 1 || sy < padMinY - 1 || sy > padMaxY + 1) continue

        const x0 = Math.floor(sx)
        const y0 = Math.floor(sy)
        const fx = sx - x0
        const fy = sy - y0

        let validWeight = 0
        let hitWeight = 0
        for (let j = 0; j <= 1; j++) {
          const iy = y0 + j
          const wy = j === 0 ? 1 - fy : fy
          if (wy <= 0) continue
          const sdy = iy - cy
          for (let i = 0; i <= 1; i++) {
            const ix = x0 + i
            const wx = i === 0 ? 1 - fx : fx
            const w = wx * wy
            if (w <= 0) continue
            if (!isInPrimarySector(ix - cx, sdy, sectorAngle, startAngle)) continue
            validWeight += w
            if (ix >= 0 && ix < width && iy >= 0 && iy < height && footprint[iy * width + ix] > 127) {
              hitWeight += w
            }
          }
        }

        if (validWeight > 1e-6) {
          if (hitWeight / validWeight >= 0.5) {
            mask[row + x] = targetValue
          }
        } else {
          const rx = Math.round(sx)
          const ry = Math.round(sy)
          if (rx >= 0 && rx < width && ry >= 0 && ry < height && footprint[ry * width + rx] > 127) {
            mask[row + x] = targetValue
          }
        }
      }
    }
    if (includesCenter) break
  }

  return true
}

/** 点到直线折痕的有向叉积（正=有向线 A→B 的右侧，屏幕坐标 y 向下）。 */
function lineFoldCross(line: FoldLine, x: number, y: number): number {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  return dx * (y - line.y1) - dy * (x - line.x1)
}

/** 点是否位于直线折叠的可编辑/保留侧（折痕线上的点两侧均视为可编辑）。 */
export function isPointInLineFoldSide(
  x: number,
  y: number,
  line: FoldLine,
  side: number,
): boolean {
  const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
  if (len < 1e-6) return true
  return lineFoldCross(line, x, y) * side >= -1e-6 * len - 1e-6
}

/** 将点关于直线折痕做镜像反射。 */
export function reflectPointAcrossLine(x: number, y: number, line: FoldLine): MaskPoint {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  const den = dx * dx + dy * dy
  if (den < 1e-9) return { x, y }
  const t = ((x - line.x1) * dx + (y - line.y1) * dy) / den
  const px = line.x1 + t * dx
  const py = line.y1 + t * dy
  return { x: 2 * px - x, y: 2 * py - y }
}

/** 直线折叠中指向可编辑侧的单位法向量。 */
export function lineFoldNormal(line: FoldLine, side: number): MaskPoint {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return { x: 0, y: 0 }
  return { x: (-dy / len) * side, y: (dx / len) * side }
}

/** 判断点是否位于单次折叠操作的可编辑区域内。 */
function isPointInFoldOp(
  x: number,
  y: number,
  width: number,
  height: number,
  op: FoldOp,
): boolean {
  if (op.kind === 'line') {
    return isPointInLineFoldSide(x, y, op.line, op.side)
  }
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const n = normalizeFoldN(op.n)
  const sectorAngle = TWO_PI / n
  return isInPrimarySector(x - cx, y - cy, sectorAngle, foldStartAngleRad(op.angleDeg))
}

/** 判断点是否位于全部折痕叠加后的可编辑区域（放射折叠主扇区 ∩ 直线折叠半平面）。 */
function isPointInFoldStack(
  x: number,
  y: number,
  width: number,
  height: number,
  folds: FoldState['folds'],
): boolean {
  for (const op of folds) {
    if (!isPointInFoldOp(x, y, width, height, op)) return false
  }
  return true
}

/** 判断点是否在折叠后允许编辑的区域内（所有已应用折痕可编辑区域的交集）。 */
export function isPointInFoldRegion(
  x: number,
  y: number,
  width: number,
  height: number,
  fold: FoldState,
): boolean {
  if (!fold.enabled || fold.folds.length === 0) return true
  return isPointInFoldStack(x, y, width, height, fold.folds)
}

export interface FoldTransform {
  /** 2x3 等距仿射矩阵：x' = m00*x + m01*y + tx, y' = m10*x + m11*y + ty */
  m00: number
  m01: number
  m10: number
  m11: number
  tx: number
  ty: number
}

const IDENTITY_TRANSFORM: FoldTransform = { m00: 1, m01: 0, m10: 0, m11: 1, tx: 0, ty: 0 }
const MAX_FOLD_TRANSFORMS = 128

function applyFoldTransform(t: FoldTransform, x: number, y: number): MaskPoint {
  return {
    x: t.m00 * x + t.m01 * y + t.tx,
    y: t.m10 * x + t.m11 * y + t.ty,
  }
}

function reflectLineTransform(line: FoldLine): FoldTransform {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return IDENTITY_TRANSFORM
  const ux = dx / len
  const uy = dy / len
  const m00 = ux * ux - uy * uy
  const m01 = 2 * ux * uy
  const m10 = m01
  const m11 = uy * uy - ux * ux
  return {
    m00,
    m01,
    m10,
    m11,
    tx: line.x1 - (m00 * line.x1 + m01 * line.y1),
    ty: line.y1 - (m10 * line.x1 + m11 * line.y1),
  }
}

function reflectAxisTransform(cx: number, cy: number, axisAngle: number): FoldTransform {
  const ux = Math.cos(axisAngle)
  const uy = Math.sin(axisAngle)
  const m00 = ux * ux - uy * uy
  const m01 = 2 * ux * uy
  const m10 = m01
  const m11 = uy * uy - ux * ux
  return {
    m00,
    m01,
    m10,
    m11,
    tx: cx - (m00 * cx + m01 * cy),
    ty: cy - (m10 * cx + m11 * cy),
  }
}

function composeTransforms(after: FoldTransform, before: FoldTransform): FoldTransform {
  return {
    m00: after.m00 * before.m00 + after.m01 * before.m10,
    m01: after.m00 * before.m01 + after.m01 * before.m11,
    m10: after.m10 * before.m00 + after.m11 * before.m10,
    m11: after.m10 * before.m01 + after.m11 * before.m11,
    tx: after.m00 * before.tx + after.m01 * before.ty + after.tx,
    ty: after.m10 * before.tx + after.m11 * before.ty + after.ty,
  }
}

function invertFoldTransform(t: FoldTransform): FoldTransform {
  // 所有生成元都是等距变换，逆矩阵的线性部分等于转置
  return {
    m00: t.m00,
    m01: t.m10,
    m10: t.m01,
    m11: t.m11,
    tx: -(t.m00 * t.tx + t.m10 * t.ty),
    ty: -(t.m01 * t.tx + t.m11 * t.ty),
  }
}

function transformKey(t: FoldTransform): string {
  return [t.m00, t.m01, t.m10, t.m11, t.tx, t.ty]
    .map((v) => Math.round(v * 1000))
    .join(',')
}

function rotateAroundTransform(cx: number, cy: number, angleRad: number): FoldTransform {
  const c = Math.cos(angleRad)
  const s = Math.sin(angleRad)
  return {
    m00: c,
    m01: -s,
    m10: s,
    m11: c,
    tx: cx - (c * cx - s * cy),
    ty: cy - (s * cx + c * cy),
  }
}

function radialSectorTransforms(
  cx: number,
  cy: number,
  rawN: number,
  angleDeg: number,
): FoldTransform[] {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const startAngle = foldStartAngleRad(angleDeg)
  const out: FoldTransform[] = []
  for (let k = 0; k < n; k++) {
    if (k === 0) {
      out.push(IDENTITY_TRANSFORM)
    } else if (k % 2 === 0) {
      out.push(rotateAroundTransform(cx, cy, k * sectorAngle))
    } else {
      out.push(reflectAxisTransform(cx, cy, startAngle + ((k + 1) / 2) * sectorAngle))
    }
  }
  return out
}

interface FoldUnfoldCheck {
  op: FoldOp
  atTransform: FoldTransform
}

interface FoldUnfoldBranch {
  transform: FoldTransform
  checks: FoldUnfoldCheck[]
}

function passesBranchChecks(
  branch: FoldUnfoldBranch,
  srcX: number,
  srcY: number,
  width: number,
  height: number,
): boolean {
  for (let i = 0; i < branch.checks.length; i++) {
    const chk = branch.checks[i]
    const mid = applyFoldTransform(chk.atTransform, srcX, srcY)
    if (!isPointInFoldOp(mid.x, mid.y, width, height, chk.op)) return false
  }
  return true
}

/**
 * 按物理折叠顺序的逆序（从最后一次折叠逐层展开到第一次折叠）构建全部展开分支：
 * - k 次直线折叠最多产生 2^k 个物理纸层（而非无限反射群闭包）；
 * - 每个分支携带中间展开点的物理域校验（checks）：若某层在展开前序折痕时落在该折痕的空白侧，
 *   说明折叠前该位置并无纸层，展开时自动忽略，从而严格符合真实折纸几何。
 */
function buildFoldUnfoldBranches(
  width: number,
  height: number,
  folds: FoldOp[],
): FoldUnfoldBranch[] {
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  let branches: FoldUnfoldBranch[] = [{ transform: IDENTITY_TRANSFORM, checks: [] }]

  for (let i = folds.length - 1; i >= 0; i--) {
    const op = folds[i]
    const stepTransforms =
      op.kind === 'line'
        ? [IDENTITY_TRANSFORM, reflectLineTransform(op.line)]
        : radialSectorTransforms(cx, cy, op.n, op.angleDeg)
    const nextBranches: FoldUnfoldBranch[] = []
    for (const branch of branches) {
      // 恒等分支对应的源点已在全部折痕交集内，无需额外域校验
      const checks =
        branch.transform === IDENTITY_TRANSFORM
          ? branch.checks
          : [...branch.checks, { op, atTransform: branch.transform }]
      for (const stepT of stepTransforms) {
        const composed =
          stepT === IDENTITY_TRANSFORM
            ? branch.transform
            : branch.transform === IDENTITY_TRANSFORM
              ? stepT
              : composeTransforms(stepT, branch.transform)
        nextBranches.push({ transform: composed, checks })
        if (nextBranches.length >= MAX_FOLD_TRANSFORMS) break
      }
      if (nextBranches.length >= MAX_FOLD_TRANSFORMS) break
    }
    branches = nextBranches
  }
  return branches
}

/**
 * 返回按当前折叠栈逆序展开得到的全部候选等距变换（恒等变换位于首位）。
 */
export function foldSymmetryTransforms(
  width: number,
  height: number,
  fold: FoldState,
): FoldTransform[] {
  const folds = fold.folds ?? []
  if (folds.length === 0) return [IDENTITY_TRANSFORM]
  const branches = buildFoldUnfoldBranches(width, height, folds)
  const result: FoldTransform[] = []
  const seen = new Set<string>()
  for (const b of branches) {
    const key = transformKey(b.transform)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(b.transform)
  }
  return result.length > 0 ? result : [IDENTITY_TRANSFORM]
}

/**
 * 返回在指定源点 (x, y) 处实际存在物理纸层的展开变换列表（用于印章等固定中心元素的镜像预览）。
 */
export function foldTransformsAtPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  fold: FoldState,
): FoldTransform[] {
  const folds = fold.folds ?? []
  if (!fold.enabled || folds.length === 0) return [IDENTITY_TRANSFORM]
  const branches = buildFoldUnfoldBranches(width, height, folds)
  const result: FoldTransform[] = []
  const seen = new Set<string>()
  for (const b of branches) {
    if (!passesBranchChecks(b, x, y, width, height)) continue
    const key = transformKey(b.transform)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(b.transform)
  }
  return result.length > 0 ? result : [IDENTITY_TRANSFORM]
}

/** 将可编辑区内的点按逆序展开映射到全部物理对称位置（支持多次折叠叠加）。 */
export function mapPointToFoldTargets(
  x: number,
  y: number,
  width: number,
  height: number,
  fold: FoldState,
): MaskPoint[] {
  const folds = fold.folds ?? []
  if (folds.length === 0) return [{ x, y }]
  if (folds.length === 1) {
    const op = folds[0]
    if (op.kind === 'line') {
      return [{ x, y }, reflectPointAcrossLine(x, y, op.line)]
    }
    return mapPointToFoldSectors(x, y, width, height, op.n, op.angleDeg)
  }
  const branches = buildFoldUnfoldBranches(width, height, folds)
  const out: MaskPoint[] = []
  for (const b of branches) {
    if (!passesBranchChecks(b, x, y, width, height)) continue
    const p = applyFoldTransform(b.transform, x, y)
    if (out.some((q) => Math.abs(q.x - p.x) < 0.25 && Math.abs(q.y - p.y) < 0.25)) continue
    out.push(p)
    if (out.length >= MAX_FOLD_TRANSFORMS) break
  }
  return out.length > 0 ? out : [{ x, y }]
}

/**
 * 将可编辑区内的一条折线路径按逆序展开映射到全部物理对称路径（索引 0 为原始主路径，其余为镜像路径）。
 * 若某镜像分支只在局部区域有物理纸层，自动拆分为连续有效子段，避免跨层连线或空点异常。
 */
export function mapPathToFoldTargets(
  points: MaskPoint[],
  width: number,
  height: number,
  fold: FoldState,
): MaskPoint[][] {
  if (points.length === 0) return []
  const folds = fold.folds ?? []
  if (!fold.enabled || folds.length === 0) return [points]
  const branches = buildFoldUnfoldBranches(width, height, folds)
  const paths: MaskPoint[][] = []
  for (let bIdx = 0; bIdx < branches.length; bIdx++) {
    const b = branches[bIdx]
    let current: MaskPoint[] = []
    for (const p of points) {
      if (bIdx === 0 || passesBranchChecks(b, p.x, p.y, width, height)) {
        current.push(bIdx === 0 ? p : applyFoldTransform(b.transform, p.x, p.y))
      } else if (current.length > 0) {
        paths.push(current)
        current = []
      }
    }
    if (current.length > 0) paths.push(current)
  }
  return paths.length > 0 ? paths : [points]
}

/** 用直线折痕的可编辑半平面裁剪画布矩形，返回用于 Canvas clip 的多边形顶点。 */
export function lineFoldClipPolygon(
  width: number,
  height: number,
  line: FoldLine,
  side: number,
): MaskPoint[] {
  const dx = line.x2 - line.x1
  const dy = line.y2 - line.y1
  if (Math.hypot(dx, dy) < 1e-6) {
    return [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ]
  }
  const rect: MaskPoint[] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ]
  const signed = (p: MaskPoint) => lineFoldCross(line, p.x, p.y) * side
  const out: MaskPoint[] = []
  for (let i = 0; i < rect.length; i++) {
    const a = rect[i]
    const b = rect[(i + 1) % rect.length]
    const fa = signed(a)
    const fb = signed(b)
    const inA = fa >= -1e-9
    const inB = fb >= -1e-9
    if (inA) out.push(a)
    if (inA !== inB) {
      const t = fa / (fa - fb)
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  return out
}

/** 在直线折叠的可编辑半平面内选一个合适锚点（用于默认放置印章）。 */
export function lineFoldActiveAnchor(
  line: FoldLine,
  side: number,
  width: number,
  height: number,
): MaskPoint {
  const mid = { x: (line.x1 + line.x2) / 2, y: (line.y1 + line.y2) / 2 }
  const normal = lineFoldNormal(line, side)
  const base = Math.min(width, height)
  for (const frac of [0.18, 0.12, 0.07, 0.03]) {
    const p = { x: mid.x + normal.x * base * frac, y: mid.y + normal.y * base * frac }
    if (
      p.x >= 2 &&
      p.x <= width - 3 &&
      p.y >= 2 &&
      p.y <= height - 3 &&
      isPointInLineFoldSide(p.x, p.y, line, side)
    ) {
      return p
    }
  }
  const center = { x: (width - 1) / 2, y: (height - 1) / 2 }
  if (isPointInLineFoldSide(center.x, center.y, line, side)) return center
  const len = Math.max(1e-6, Math.hypot(line.x2 - line.x1, line.y2 - line.y1))
  let best = mid
  let bestScore = -Infinity
  for (let gy = 1; gy <= 5; gy++) {
    for (let gx = 1; gx <= 5; gx++) {
      const p = { x: (width * gx) / 6, y: (height * gy) / 6 }
      if (!isPointInLineFoldSide(p.x, p.y, line, side)) continue
      const distLine = Math.abs(lineFoldCross(line, p.x, p.y)) / len
      const distCenter = Math.hypot(p.x - center.x, p.y - center.y)
      const score = distLine - distCenter * 0.25
      if (score > bestScore) {
        bestScore = score
        best = p
      }
    }
  }
  return best
}

/**
 * 直线折叠编辑：将 footprint 严格裁剪到可编辑半平面，并关于折痕镜像写入另一侧。
 * 与 applyFoldedSymmetryEdit 保持相同的足迹与紧凑包围盒策略，拖拽画笔也能实时镜像。
 */
export function applyLineFoldSymmetryEdit(
  mask: Uint8Array,
  width: number,
  height: number,
  line: FoldLine,
  side: number,
  targetValue: 0 | 255,
  drawFootprint: (footprint: Uint8Array) => void,
): boolean {
  if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < 1e-6) return false

  const footprint = new Uint8Array(width * height)
  drawFootprint(footprint)

  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (footprint[row + x] <= 127) continue
      if (!isPointInLineFoldSide(x, y, line, side)) {
        footprint[row + x] = 0
        continue
      }
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return false

  // 1) 写入可编辑侧
  for (let y = minY; y <= maxY; y++) {
    const row = y * width
    for (let x = minX; x <= maxX; x++) {
      if (footprint[row + x] > 127) mask[row + x] = targetValue
    }
  }

  // 2) 关于折痕镜像写入另一侧（反射为等距仿射变换，包围盒由 4 个角点决定）
  const padMinX = Math.max(0, minX - 2)
  const padMaxX = Math.min(width - 1, maxX + 2)
  const padMinY = Math.max(0, minY - 2)
  const padMaxY = Math.min(height - 1, maxY + 2)
  const corners: MaskPoint[] = [
    reflectPointAcrossLine(padMinX, padMinY, line),
    reflectPointAcrossLine(padMaxX, padMinY, line),
    reflectPointAcrossLine(padMinX, padMaxY, line),
    reflectPointAcrossLine(padMaxX, padMaxY, line),
  ]
  let bMinX = width
  let bMaxX = -1
  let bMinY = height
  let bMaxY = -1
  for (const c of corners) {
    if (c.x < bMinX) bMinX = c.x
    if (c.x > bMaxX) bMaxX = c.x
    if (c.y < bMinY) bMinY = c.y
    if (c.y > bMaxY) bMaxY = c.y
  }
  bMinX = Math.max(0, Math.floor(bMinX) - 2)
  bMaxX = Math.min(width - 1, Math.ceil(bMaxX) + 2)
  bMinY = Math.max(0, Math.floor(bMinY) - 2)
  bMaxY = Math.min(height - 1, Math.ceil(bMaxY) + 2)

  for (let y = bMinY; y <= bMaxY; y++) {
    const row = y * width
    for (let x = bMinX; x <= bMaxX; x++) {
      const src = reflectPointAcrossLine(x, y, line)
      if (src.x < padMinX - 1 || src.x > padMaxX + 1 || src.y < padMinY - 1 || src.y > padMaxY + 1) {
        continue
      }
      const x0 = Math.floor(src.x)
      const y0 = Math.floor(src.y)
      const fx = src.x - x0
      const fy = src.y - y0
      let validWeight = 0
      let hitWeight = 0
      for (let j = 0; j <= 1; j++) {
        const iy = y0 + j
        const wy = j === 0 ? 1 - fy : fy
        if (wy <= 0) continue
        for (let i = 0; i <= 1; i++) {
          const ix = x0 + i
          const wx = i === 0 ? 1 - fx : fx
          const w = wx * wy
          if (w <= 0) continue
          if (ix < 0 || ix >= width || iy < 0 || iy >= height) continue
          validWeight += w
          if (footprint[iy * width + ix] > 127) hitWeight += w
        }
      }
      if (validWeight > 1e-6) {
        if (hitWeight / validWeight >= 0.5) mask[row + x] = targetValue
      } else {
        const rx = Math.round(src.x)
        const ry = Math.round(src.y)
        if (rx >= 0 && rx < width && ry >= 0 && ry < height && footprint[ry * width + rx] > 127) {
          mask[row + x] = targetValue
        }
      }
    }
  }

  return true
}

/** 在全部折痕叠加后的可编辑区域内选一个默认印章锚点。 */
export function foldActiveAnchor(width: number, height: number, fold: FoldState): MaskPoint {
  const folds = fold.folds ?? []
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  if (folds.length === 0) return { x: cx, y: cy }
  if (folds.length === 1) {
    const op = folds[0]
    if (op.kind === 'line') return lineFoldActiveAnchor(op.line, op.side, width, height)
    const n = normalizeFoldN(op.n)
    const midAngle = foldStartAngleRad(op.angleDeg) + Math.PI / n
    const dist = Math.min(width, height) * 0.24
    const p = { x: cx + Math.cos(midAngle) * dist, y: cy + Math.sin(midAngle) * dist }
    if (
      p.x >= 2 &&
      p.x <= width - 3 &&
      p.y >= 2 &&
      p.y <= height - 3 &&
      isPointInFoldStack(p.x, p.y, width, height, folds)
    ) {
      return p
    }
  }
  // 多次折叠：在画布网格内采样，取可编辑区域重心附近的有效点
  const grid = 24
  const active: MaskPoint[] = []
  let sumX = 0
  let sumY = 0
  for (let gy = 1; gy < grid; gy++) {
    const y = (height * gy) / grid
    for (let gx = 1; gx < grid; gx++) {
      const x = (width * gx) / grid
      if (!isPointInFoldStack(x, y, width, height, folds)) continue
      active.push({ x, y })
      sumX += x
      sumY += y
    }
  }
  if (active.length === 0) return { x: cx, y: cy }
  const meanX = sumX / active.length
  const meanY = sumY / active.length
  let best = active[0]
  let bestDist = Infinity
  for (const p of active) {
    const d = (p.x - meanX) ** 2 + (p.y - meanY) ** 2
    if (d < bestDist) {
      bestDist = d
      best = p
    }
  }
  return best
}

/** 多次折叠叠加编辑：裁剪到全部可编辑区域交集，再按对称变换群写入全部镜像副本。 */
function applyFoldStackSymmetryEdit(
  mask: Uint8Array,
  width: number,
  height: number,
  fold: FoldState,
  targetValue: 0 | 255,
  drawFootprint: (footprint: Uint8Array) => void,
): boolean {
  const footprint = new Uint8Array(width * height)
  drawFootprint(footprint)

  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (footprint[row + x] <= 127) continue
      if (!isPointInFoldStack(x, y, width, height, fold.folds)) {
        footprint[row + x] = 0
        continue
      }
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return false

  const padMinX = Math.max(0, minX - 2)
  const padMaxX = Math.min(width - 1, maxX + 2)
  const padMinY = Math.max(0, minY - 2)
  const padMaxY = Math.min(height - 1, maxY + 2)
  const srcCorners: MaskPoint[] = [
    { x: padMinX, y: padMinY },
    { x: padMaxX, y: padMinY },
    { x: padMinX, y: padMaxY },
    { x: padMaxX, y: padMaxY },
  ]
  const branches = buildFoldUnfoldBranches(width, height, fold.folds)

  for (const branch of branches) {
    const t = branch.transform
    const inv = invertFoldTransform(t)
    let bMinX = Infinity
    let bMaxX = -Infinity
    let bMinY = Infinity
    let bMaxY = -Infinity
    for (const c of srcCorners) {
      const p = applyFoldTransform(t, c.x, c.y)
      if (p.x < bMinX) bMinX = p.x
      if (p.x > bMaxX) bMaxX = p.x
      if (p.y < bMinY) bMinY = p.y
      if (p.y > bMaxY) bMaxY = p.y
    }
    const x0 = Math.max(0, Math.floor(bMinX) - 2)
    const x1 = Math.min(width - 1, Math.ceil(bMaxX) + 2)
    const y0 = Math.max(0, Math.floor(bMinY) - 2)
    const y1 = Math.min(height - 1, Math.ceil(bMaxY) + 2)
    if (x1 < x0 || y1 < y0) continue

    for (let y = y0; y <= y1; y++) {
      const row = y * width
      for (let x = x0; x <= x1; x++) {
        const src = applyFoldTransform(inv, x, y)
        if (
          src.x < padMinX - 1 ||
          src.x > padMaxX + 1 ||
          src.y < padMinY - 1 ||
          src.y > padMaxY + 1
        ) {
          continue
        }
        if (branch.checks.length > 0 && !passesBranchChecks(branch, src.x, src.y, width, height)) {
          continue
        }
        const fx0 = Math.floor(src.x)
        const fy0 = Math.floor(src.y)
        const fx = src.x - fx0
        const fy = src.y - fy0
        let validWeight = 0
        let hitWeight = 0
        for (let j = 0; j <= 1; j++) {
          const iy = fy0 + j
          const wy = j === 0 ? 1 - fy : fy
          if (wy <= 0) continue
          for (let i = 0; i <= 1; i++) {
            const ix = fx0 + i
            const wx = i === 0 ? 1 - fx : fx
            const w = wx * wy
            if (w <= 0) continue
            if (ix < 0 || ix >= width || iy < 0 || iy >= height) continue
            validWeight += w
            if (footprint[iy * width + ix] > 127) hitWeight += w
          }
        }
        if (validWeight > 1e-6) {
          if (hitWeight / validWeight >= 0.5) mask[row + x] = targetValue
        } else {
          const rx = Math.round(src.x)
          const ry = Math.round(src.y)
          if (
            rx >= 0 &&
            rx < width &&
            ry >= 0 &&
            ry < height &&
            footprint[ry * width + rx] > 127
          ) {
            mask[row + x] = targetValue
          }
        }
      }
    }
  }
  return true
}

/** 按当前折叠栈执行对称编辑（单次折叠走原有快速路径，多次折叠走组合对称群）。 */
export function applyFoldSymmetryEdit(
  mask: Uint8Array,
  width: number,
  height: number,
  fold: FoldState,
  targetValue: 0 | 255,
  drawFootprint: (footprint: Uint8Array) => void,
): boolean {
  const folds = fold.folds ?? []
  if (folds.length === 0) return false
  if (folds.length === 1) {
    const op = folds[0]
    if (op.kind === 'line') {
      return applyLineFoldSymmetryEdit(
        mask,
        width,
        height,
        op.line,
        op.side,
        targetValue,
        drawFootprint,
      )
    }
    return applyFoldedSymmetryEdit(
      mask,
      width,
      height,
      op.n,
      op.angleDeg,
      targetValue,
      drawFootprint,
    )
  }
  return applyFoldStackSymmetryEdit(mask, width, height, fold, targetValue, drawFootprint)
}

/**
 * 折叠操作（fold.fold）：
 * 按 D_n 群把画布收拢到闭主扇区 [0, 2π/n]（从正上方顺时针展开，保留折痕上的像素）。
 * - 若当前画布已有纸面内容，则仅保留主扇区内的掩码，其余区域置 0；
 * - 若当前画布全空，则自动在主扇区内铺满一张新纸，方便直接“从零折纸裁剪”。
 */
export function foldToSector(mask: Uint8Array, width: number, height: number, rawN: number): void {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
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
      const inSector = isInPrimarySector(dx, dy, sectorAngle)
      if (!inSector) {
        mask[row + x] = HOLE
      } else if (!hasPaper) {
        mask[row + x] = dx * dx + dy * dy <= maxR2 ? PAPER : HOLE
      }
    }
  }
}

/**
 * 对称展开操作（fold.unfold）：
 * 按 D_n 群对主扇区 [0, 2π/n] 做 n 折旋转 + 交替镜像展开。
 * 采样时仅对落在主扇区内的邻域像素做归一化双线性插值，确保扇区外被折叠清空的区域不会渗入折痕，
 * 从而彻底避免 4/8/16 折展开后在对角线或折痕处出现空白裂缝。
 */
export function unfoldFromSector(
  mask: Uint8Array,
  width: number,
  height: number,
  rawN: number,
  angleDeg = 0,
): void {
  const n = normalizeFoldN(rawN)
  const sectorAngle = TWO_PI / n
  const startAngle = foldStartAngleRad(angleDeg)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const src = new Uint8Array(mask)

  for (let y = 0; y < height; y++) {
    const dy = y - cy
    const row = y * width
    for (let x = 0; x < width; x++) {
      const dx = x - cx
      const r = Math.hypot(dx, dy)
      if (r < 0.5) {
        mask[row + x] = src[row + x] > 127 ? PAPER : HOLE
        continue
      }

      const theta = angleFromStart(dx, dy, startAngle)
      const k = Math.min(n - 1, Math.floor(theta / sectorAngle))
      const local = theta - k * sectorAngle
      // 偶数扇区正向映射，奇数扇区沿折痕镜像映射
      const phi = k % 2 === 0 ? local : sectorAngle - local
      const srcAngle = startAngle + phi

      const sx = cx + r * Math.cos(srcAngle)
      const sy = cy + r * Math.sin(srcAngle)

      if (sx < -1 || sx > width || sy < -1 || sy > height) {
        mask[row + x] = HOLE
        continue
      }

      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0

      let validWeight = 0
      let paperWeight = 0

      for (let j = 0; j <= 1; j++) {
        const iy = y0 + j
        const wy = j === 0 ? 1 - fy : fy
        if (wy <= 0) continue
        const sdy = iy - cy
        for (let i = 0; i <= 1; i++) {
          const ix = x0 + i
          const wx = i === 0 ? 1 - fx : fx
          const w = wx * wy
          if (w <= 0) continue
          if (!isInPrimarySector(ix - cx, sdy, sectorAngle, startAngle)) continue
          validWeight += w
          if (ix >= 0 && ix < width && iy >= 0 && iy < height && src[iy * width + ix] > 127) {
            paperWeight += w
          }
        }
      }

      if (validWeight > 1e-6) {
        mask[row + x] = paperWeight / validWeight >= 0.5 ? PAPER : HOLE
      } else {
        const rx = Math.round(sx)
        const ry = Math.round(sy)
        mask[row + x] =
          rx >= 0 && rx < width && ry >= 0 && ry < height && src[ry * width + rx] > 127 ? PAPER : HOLE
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

const MAX_EXPANDED_CANVAS = 2048

/**
 * 计算源掩码顺时针旋转 rad 弧度后，保持 1:1 原始像素大小且不截断任何边角所需的最小画布尺寸（偶数）。
 * 由于固定行 y 上旋转坐标关于 x 严格线性，每行仅需检查最左/最右两个纸像素即可得到精确极值。
 */
function computeRotatedCanvasSize(
  src: Uint8Array,
  width: number,
  height: number,
  rad: number,
): { outW: number; outH: number } {
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const margin = 4
  const cosR = Math.cos(rad)
  const sinR = Math.sin(rad)
  let maxAbsX = 0
  let maxAbsY = 0

  for (let y = 0; y < height; y++) {
    const row = y * width
    let left = -1
    for (let x = 0; x < width; x++) {
      if (src[row + x] > 127) {
        left = x
        break
      }
    }
    if (left < 0) continue
    let right = left
    for (let x = width - 1; x > left; x--) {
      if (src[row + x] > 127) {
        right = x
        break
      }
    }
    const dy = y - cy
    for (const x of left === right ? [left] : [left, right]) {
      const dx = x - cx
      const rx = Math.abs(dx * cosR - dy * sinR)
      const ry = Math.abs(dx * sinR + dy * cosR)
      if (rx > maxAbsX) maxAbsX = rx
      if (ry > maxAbsY) maxAbsY = ry
    }
  }

  const fitsOriginal = maxAbsX <= cx - 1 && maxAbsY <= cy - 1
  if (fitsOriginal) return { outW: width, outH: height }

  const need = Math.ceil(Math.max(maxAbsX, maxAbsY) * 2) + margin * 2
  const evenNeed = need % 2 === 0 ? need : need + 1
  const side = Math.min(MAX_EXPANDED_CANVAS, Math.max(width, height, evenNeed))
  return { outW: side, outH: side }
}

/**
 * 绕画布中心按 1:1 原始尺寸旋转（逆向仿射变换 + 90° 倍数无损直转 + 三次 B 样条平滑二值重采样）。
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

/**
 * 保持 1:1 原始像素尺寸绕中心旋转；若边角超出原画布，自动对称扩展画布至刚好完整容纳，绝不缩放也绝不截断。
 */
export function rotateMaskExpanded(
  src: Uint8Array,
  width: number,
  height: number,
  angleDeg: number,
): { mask: Uint8Array; width: number; height: number } {
  const norm = ((angleDeg % 360) + 360) % 360
  if (norm < 1e-6 || 360 - norm < 1e-6) {
    return { mask: new Uint8Array(src), width, height }
  }
  const rad = (norm * Math.PI) / 180
  const { outW, outH } = computeRotatedCanvasSize(src, width, height, rad)
  if (outW === width && outH === height) {
    const out = new Uint8Array(src)
    rotateMask(out, width, height, norm)
    return { mask: out, width, height }
  }
  const out = new Uint8Array(outW * outH)
  const srcCx = (width - 1) / 2
  const srcCy = (height - 1) / 2
  const dstCx = (outW - 1) / 2
  const dstCy = (outH - 1) / 2
  const cosA = Math.cos(-rad)
  const sinA = Math.sin(-rad)

  for (let y = 0; y < outH; y++) {
    const dy = y - dstCy
    const row = y * outW
    for (let x = 0; x < outW; x++) {
      const dx = x - dstCx
      const sx = srcCx + dx * cosA - dy * sinA
      const sy = srcCy + dx * sinA + dy * cosA
      if (sx < -1 || sx > width || sy < -1 || sy > height) {
        out[row + x] = HOLE
      } else {
        out[row + x] = sampleMaskBSpline(src, width, height, sx, sy) >= 0.5 ? PAPER : HOLE
      }
    }
  }
  return { mask: out, width: outW, height: outH }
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

  /**
   * 支持动态画布扩展的连续旋转：始终基于未旋转原图按 1:1 原始像素尺寸旋转，
   * 边角超出时自动扩展画布容纳，转回 90°/180°/360° 时自动回到原画布尺寸。
   */
  applyIncrementalExpanded(
    mask: Uint8Array,
    width: number,
    height: number,
    deltaAngleDeg: number,
    currentKey: string | null,
  ): { mask: Uint8Array; width: number; height: number; origin: RotationOrigin } {
    const existing = currentKey ? this.cache.get(currentKey) : undefined
    let baseMask: Uint8Array
    let baseW: number
    let baseH: number
    let totalAngle: number

    if (existing) {
      baseMask = existing.baseMask
      baseW = existing.width
      baseH = existing.height
      totalAngle = normalizeAngleDeg(existing.totalAngle + deltaAngleDeg)
    } else {
      baseMask = new Uint8Array(mask)
      baseW = width
      baseH = height
      totalAngle = normalizeAngleDeg(deltaAngleDeg)
    }

    const rotated = rotateMaskExpanded(baseMask, baseW, baseH, totalAngle)
    return {
      ...rotated,
      origin: { baseMask, width: baseW, height: baseH, totalAngle },
    }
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

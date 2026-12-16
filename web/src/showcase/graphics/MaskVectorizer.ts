/**
 * 像素掩码 → 平滑矢量 SVG 转换引擎（MaskVectorizer）。
 *
 * 用于解决位图（PNG/JPG/01 二值矩阵/深度阈值切片）直接渲染为纸雕灯时产生的像素锯齿问题：
 * 1. 轻度 3×3 多数滤波去噪，消除孤立 1px 毛刺；
 * 2. Marching Squares 亚像素等值线追踪，完整提取外轮廓与内部镂空孔洞（天然支持 SVG `evenodd` 填充）；
 * 3. Ramer-Douglas-Peucker（RDP）多边形抽稀，彻底折叠像素阶梯锯齿；
 * 4. 保角二次贝塞尔曲线拟合（Sharp Corner Preserving Quadratic Spline）：
 *    自动识别建筑飞檐/直角框边等锐角（夹角小于阈值保留尖角），对山峦/人物/枝叶等有机弧线平滑拟合为 C1 连续曲线；
 * 5. 输出分辨率无关的纯矢量 SVG 源码与 `data:image/svg+xml` URL，供高分辨率抗锯齿光栅化与矢量导出。
 */

import { loadHtmlImage } from '../input/PatternInputAdapter'
import { makeOffscreenCanvas } from './ProceduralTextures'

export interface VectorizeOptions {
  /** 工作追踪分辨率上限（默认 300px，兼顾 <25ms 实时性能与精细轮廓还原） */
  traceMaxSide?: number
  /** RDP 阶梯抽稀容差（像素，越大越平滑，默认 1.15） */
  simplifyEpsilon?: number
  /** 锐角保留阈值（弧度，转角大于该值视为建筑锐角不圆化，默认约 72°） */
  sharpCornerAngleRad?: number
  /** 是否执行一次 3×3 轻度平滑去孤点（默认 true） */
  denoise?: boolean
  /** 填充色（默认纯白 #ffffff 作为剪纸掩码实体） */
  fillColor?: string
  /** 是否保留全透明背景（默认 false：在黑底上画白掩码；true：透明底） */
  transparentBg?: boolean
}

export interface VectorizedMaskResult {
  svg: string
  svgDataUrl: string
  width: number
  height: number
  pathCount: number
}

interface Pt {
  x: number
  y: number
}

/**
 * Marching Squares 16 种格点构型查表（边索引：0=上, 1=右, 2=下, 3=左）。
 * 每对 [eA, eB] 表示一条穿过当前 cell 的有向微线段。
 */
const MS_SEGMENTS: Record<number, Array<[number, number]>> = {
  0: [],
  1: [[3, 2]],
  2: [[2, 1]],
  3: [[3, 1]],
  4: [[1, 0]],
  5: [
    [3, 0],
    [1, 2],
  ],
  6: [[2, 0]],
  7: [[3, 0]],
  8: [[0, 3]],
  9: [[0, 2]],
  10: [
    [0, 1],
    [2, 3],
  ],
  11: [[0, 1]],
  12: [[1, 3]],
  13: [[1, 2]],
  14: [[2, 3]],
  15: [],
}

/** 3×3 轻度形态学多数滤波（清除 1px 孤立锯齿毛刺，保留细线条连通性） */
function denoiseBinaryGrid(grid: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(grid.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
        out[idx] = grid[idx]
        continue
      }
      let sum = 0
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * w + x
        sum += grid[row - 1] + grid[row] + grid[row + 1]
      }
      // 孤立 1px 点（周围几乎全空）去除；1px 针孔（周围全实）补平
      if (grid[idx] === 1 && sum <= 2) out[idx] = 0
      else if (grid[idx] === 0 && sum >= 7) out[idx] = 1
      else out[idx] = grid[idx]
    }
  }
  return out
}

/**
 * 利用 Marching Squares 在带 1px 零填充边距的网格上提取所有闭合轮廓环。
 * 零填充确保贴边纸张轮廓（如外围相框边）也能干净闭合，不会出现半开放折线。
 */
function traceClosedContours(grid: Uint8Array, w: number, h: number): Pt[][] {
  const pw = w + 2
  const ph = h + 2
  const padded = new Uint8Array(pw * ph)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      padded[(y + 1) * pw + (x + 1)] = grid[y * w + x]
    }
  }

  // 将边中点量化为整数键（2 倍坐标），用于 O(1) 首尾拼接微线段
  const edgePoint = (cx: number, cy: number, edge: number): [number, number] => {
    switch (edge) {
      case 0:
        return [cx * 2 + 1, cy * 2] // 上边中点
      case 1:
        return [cx * 2 + 2, cy * 2 + 1] // 右边中点
      case 2:
        return [cx * 2 + 1, cy * 2 + 2] // 下边中点
      default:
        return [cx * 2, cy * 2 + 1] // 左边中点
    }
  }

  const keyOf = (qx: number, qy: number) => qy * (pw * 2 + 4) + qx
  const adj = new Map<number, number[]>()
  const coordOf = new Map<number, [number, number]>()

  const addSeg = (k1: number, p1: [number, number], k2: number, p2: [number, number]) => {
    coordOf.set(k1, p1)
    coordOf.set(k2, p2)
    let list = adj.get(k1)
    if (!list) {
      list = []
      adj.set(k1, list)
    }
    list.push(k2)
  }

  for (let cy = 0; cy < ph - 1; cy++) {
    for (let cx = 0; cx < pw - 1; cx++) {
      const tl = padded[cy * pw + cx]
      const tr = padded[cy * pw + cx + 1]
      const br = padded[(cy + 1) * pw + cx + 1]
      const bl = padded[(cy + 1) * pw + cx]
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl
      const segs = MS_SEGMENTS[code]
      if (!segs || segs.length === 0) continue

      for (const [eA, eB] of segs) {
        const pA = edgePoint(cx, cy, eA)
        const pB = edgePoint(cx, cy, eB)
        addSeg(keyOf(pA[0], pA[1]), pA, keyOf(pB[0], pB[1]), pB)
      }
    }
  }

  // 逐环拼接闭合路径
  const visitedEdges = new Set<string>()
  const loops: Pt[][] = []

  for (const [startKey, neighbors] of adj.entries()) {
    for (const firstNext of neighbors) {
      const firstEdgeId = `${startKey}->${firstNext}`
      if (visitedEdges.has(firstEdgeId)) continue

      const ring: Pt[] = []
      let curr = startKey
      let next: number | undefined = firstNext
      let guard = 0
      const maxSteps = pw * ph * 2

      while (next !== undefined && guard++ < maxSteps) {
        const eid = `${curr}->${next}`
        if (visitedEdges.has(eid)) break
        visitedEdges.add(eid)

        const q = coordOf.get(curr)
        if (q) {
          // 还原至原图 [0, w] × [0, h] 坐标（扣除 1px 零填充偏移）
          ring.push({ x: q[0] * 0.5 - 0.5, y: q[1] * 0.5 - 0.5 })
        }

        curr = next
        if (curr === startKey) break

        const cand = adj.get(curr)
        next = cand?.find((n) => !visitedEdges.has(`${curr}->${n}`))
      }

      if (ring.length >= 4) {
        // 过滤面积极小的噪点环
        let area2 = 0
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]
          const b = ring[(i + 1) % ring.length]
          area2 += a.x * b.y - b.x * a.y
        }
        if (Math.abs(area2) * 0.5 >= 2.2) {
          loops.push(ring)
        }
      }
    }
  }

  return loops
}

/** 闭合多边形 Ramer-Douglas-Peucker 简化（折叠像素锯齿折线） */
function simplifyClosedPolygon(points: Pt[], epsilon: number): Pt[] {
  const n = points.length
  if (n <= 4 || epsilon <= 0) return points

  // 寻找距离最远的对顶点将闭合环切分为两条开放链分别抽稀
  let maxDist = -1
  let splitIdx = Math.floor(n / 2)
  const p0 = points[0]
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(points[i].x - p0.x, points[i].y - p0.y)
    if (d > maxDist) {
      maxDist = d
      splitIdx = i
    }
  }

  const rdp = (chain: Pt[]): Pt[] => {
    if (chain.length <= 2) return chain
    const a = chain[0]
    const b = chain[chain.length - 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lenSq = dx * dx + dy * dy

    let bestD = -1
    let bestI = 0
    for (let i = 1; i < chain.length - 1; i++) {
      const p = chain[i]
      let dist: number
      if (lenSq < 1e-8) {
        dist = Math.hypot(p.x - a.x, p.y - a.y)
      } else {
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
        dist = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
      }
      if (dist > bestD) {
        bestD = dist
        bestI = i
      }
    }

    if (bestD > epsilon) {
      const left = rdp(chain.slice(0, bestI + 1))
      const right = rdp(chain.slice(bestI))
      return [...left.slice(0, -1), ...right]
    }
    return [a, b]
  }

  const chain1 = rdp(points.slice(0, splitIdx + 1))
  const chain2 = rdp([...points.slice(splitIdx), points[0]])
  const merged = [...chain1.slice(0, -1), ...chain2.slice(0, -1)]
  return merged.length >= 3 ? merged : points
}

/**
 * 将简化后的闭合顶点环拟合为「保角平滑二次贝塞尔 SVG Path」：
 * - 遇到近似直角/锐角（如相框角、亭台飞檐尖角）直接走折线 `L`，保持凌厉精刻感；
 * - 遇到柔和转折（山峦、枝叶、圆弧）采用中点二次贝塞尔 `Q`，彻底消除锯齿！
 */
function polygonToSmoothSvgPath(
  pts: Pt[],
  scaleX: number,
  scaleY: number,
  sharpAngleRad: number,
): string {
  const n = pts.length
  if (n < 3) return ''

  const fmt = (v: number) => Number(v.toFixed(2))
  const sx = (p: Pt) => fmt(p.x * scaleX)
  const sy = (p: Pt) => fmt(p.y * scaleY)

  // 判断每个顶点是否为建筑/边框锐角
  const isSharp = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]
    const curr = pts[i]
    const next = pts[(i + 1) % n]
    const v1x = curr.x - prev.x
    const v1y = curr.y - prev.y
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < 1e-5 || l2 < 1e-5) continue
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)))
    const turnAngle = Math.acos(dot) // 0 = 直线，PI/2 = 直角
    if (turnAngle >= sharpAngleRad) {
      isSharp[i] = 1
    }
  }

  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 })
  const start = isSharp[0] ? pts[0] : mid(pts[n - 1], pts[0])
  const cmds: string[] = [`M${sx(start)} ${sy(start)}`]

  for (let i = 0; i < n; i++) {
    const curr = pts[i]
    const next = pts[(i + 1) % n]
    const mNext = mid(curr, next)

    if (isSharp[i]) {
      cmds.push(`L${sx(curr)} ${sy(curr)}`)
      if (!isSharp[(i + 1) % n]) {
        cmds.push(`L${sx(mNext)} ${sy(mNext)}`)
      }
    } else {
      const target = isSharp[(i + 1) % n] ? next : mNext
      cmds.push(`Q${sx(curr)} ${sy(curr)} ${sx(target)} ${sy(target)}`)
    }
  }

  cmds.push('Z')
  return cmds.join('')
}

/**
 * 将任意位图掩码（HTMLCanvasElement 或 PNG/DataURL）矢量化为高精度平滑 SVG。
 */
export async function vectorizeMaskToSvg(
  maskSource: string | HTMLCanvasElement,
  options: VectorizeOptions = {},
): Promise<VectorizedMaskResult> {
  const {
    traceMaxSide = 320,
    simplifyEpsilon = 1.15,
    sharpCornerAngleRad = (72 * Math.PI) / 180,
    denoise = true,
    fillColor = '#ffffff',
    transparentBg = false,
  } = options

  let origW: number
  let origH: number
  let sourceEl: HTMLCanvasElement | HTMLImageElement

  if (typeof maskSource === 'string') {
    const img = await loadHtmlImage(maskSource)
    origW = img.naturalWidth || img.width || 512
    origH = img.naturalHeight || img.height || 512
    sourceEl = img
  } else {
    origW = maskSource.width || 512
    origH = maskSource.height || 512
    sourceEl = maskSource
  }

  const scale = Math.min(1, traceMaxSide / Math.max(origW, origH))
  const tw = Math.max(16, Math.round(origW * scale))
  const th = Math.max(16, Math.round(origH * scale))

  const { ctx } = makeOffscreenCanvas(tw, th)
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(sourceEl, 0, 0, tw, th)
  const px = ctx.getImageData(0, 0, tw, th).data

  let grid: Uint8Array = new Uint8Array(tw * th)
  for (let i = 0; i < tw * th; i++) {
    // 兼顾灰度掩码（白=纸）与带透明通道图
    const lum = px[i * 4]
    const alpha = px[i * 4 + 3]
    grid[i] = alpha > 127 && lum > 127 ? 1 : 0
  }

  if (denoise) {
    grid = denoiseBinaryGrid(grid, tw, th)
  }

  const rawLoops = traceClosedContours(grid, tw, th)
  const sx = origW / tw
  const sy = origH / th

  const pathParts: string[] = []
  for (const loop of rawLoops) {
    const simplified = simplifyClosedPolygon(loop, simplifyEpsilon)
    const d = polygonToSmoothSvgPath(simplified, sx, sy, sharpCornerAngleRad)
    if (d) pathParts.push(d)
  }

  const bgRect = transparentBg ? '' : `<rect width="${origW}" height="${origH}" fill="#000000"/>`
  const combinedD = pathParts.join(' ')
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${origW} ${origH}" width="${origW}" height="${origH}" shape-rendering="geometricPrecision">`,
    bgRect,
    combinedD ? `<path fill="${fillColor}" fill-rule="evenodd" d="${combinedD}"/>` : '',
    `</svg>`,
  ].join('')

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return {
    svg,
    svgDataUrl,
    width: origW,
    height: origH,
    pathCount: pathParts.length,
  }
}

/**
 * 快速同步对内存中的 Canvas 掩码进行 SVG 平滑矢量化（供分层算法批处理调用）。
 */
export function vectorizeCanvasMaskSync(
  canvas: HTMLCanvasElement,
  options: VectorizeOptions = {},
): VectorizedMaskResult {
  const {
    traceMaxSide = 320,
    simplifyEpsilon = 1.15,
    sharpCornerAngleRad = (72 * Math.PI) / 180,
    denoise = true,
    fillColor = '#ffffff',
    transparentBg = false,
  } = options

  const origW = canvas.width || 512
  const origH = canvas.height || 512
  const scale = Math.min(1, traceMaxSide / Math.max(origW, origH))
  const tw = Math.max(16, Math.round(origW * scale))
  const th = Math.max(16, Math.round(origH * scale))

  const { ctx } = makeOffscreenCanvas(tw, th)
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(canvas, 0, 0, tw, th)
  const px = ctx.getImageData(0, 0, tw, th).data

  let grid: Uint8Array = new Uint8Array(tw * th)
  for (let i = 0; i < tw * th; i++) {
    grid[i] = px[i * 4 + 3] > 127 && px[i * 4] > 127 ? 1 : 0
  }
  if (denoise) {
    grid = denoiseBinaryGrid(grid, tw, th)
  }

  const rawLoops = traceClosedContours(grid, tw, th)
  const sx = origW / tw
  const sy = origH / th

  const pathParts: string[] = []
  for (const loop of rawLoops) {
    const simplified = simplifyClosedPolygon(loop, simplifyEpsilon)
    const d = polygonToSmoothSvgPath(simplified, sx, sy, sharpCornerAngleRad)
    if (d) pathParts.push(d)
  }

  const bgRect = transparentBg ? '' : `<rect width="${origW}" height="${origH}" fill="#000000"/>`
  const combinedD = pathParts.join(' ')
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${origW} ${origH}" width="${origW}" height="${origH}" shape-rendering="geometricPrecision">`,
    bgRect,
    combinedD ? `<path fill="${fillColor}" fill-rule="evenodd" d="${combinedD}"/>` : '',
    `</svg>`,
  ].join('')

  return {
    svg,
    svgDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: origW,
    height: origH,
    pathCount: pathParts.length,
  }
}

// node --test tests/maskOps.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyFoldSymmetryEdit,
  applyFoldedSymmetryEdit,
  drawDisc,
  foldToSector,
  isPointInFoldRegion,
  isPointInFoldSector,
  mapPathToFoldTargets,
  mapPointToFoldSectors,
  mapPointToFoldTargets,
  reflectPointAcrossLine,
  rotateMask,
  rotateMaskExpanded,
  RotationOriginTracker,
  stampPattern,
  translateMask,
  unfoldFromSector,
} from '../src/canvas/maskOps.ts'
import { createPaperShapeMask } from '../src/canvas/paperShapes.ts'

function countPaper(mask) {
  let n = 0
  for (let i = 0; i < mask.length; i++) if (mask[i] > 127) n++
  return n
}

function diffPixels(a, b) {
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}

/** 统计 4 邻域边界暴露边数（越锯齿，同等面积下的周长越大）。 */
function boundaryPerimeter(mask, width, height) {
  let p = 0
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (mask[row + x] <= 127) continue
      if (x === 0 || mask[row + x - 1] <= 127) p++
      if (x === width - 1 || mask[row + x + 1] <= 127) p++
      if (y === 0 || mask[(y - 1) * width + x] <= 127) p++
      if (y === height - 1 || mask[(y + 1) * width + x] <= 127) p++
    }
  }
  return p
}

test('rotateMask preserves pixels losslessly across 90/180/270 degree multiples', () => {
  const w = 64
  const h = 64
  const orig = new Uint8Array(w * h)
  // 绘制非对称图形（L 形 + 圆点）
  for (let y = 12; y < 44; y++) {
    for (let x = 16; x < 24; x++) orig[y * w + x] = 255
  }
  for (let y = 36; y < 44; y++) {
    for (let x = 16; x < 42; x++) orig[y * w + x] = 255
  }
  drawDisc(orig, w, h, 44, 18, 6, 255)

  const m = new Uint8Array(orig)
  for (let i = 0; i < 4; i++) rotateMask(m, w, h, 90)
  assert.equal(diffPixels(m, orig), 0)

  rotateMask(m, w, h, 180)
  rotateMask(m, w, h, 180)
  assert.equal(diffPixels(m, orig), 0)
})

test('rotateMask Cubic B-Spline keeps edges smooth and area balanced even across repeated uncached rotations', () => {
  const w = 128
  const h = 128
  const circle = new Uint8Array(w * h)
  drawDisc(circle, w, h, 63.5, 63.5, 40, 255)
  const origArea = countPaper(circle)
  const origPerimeter = boundaryPerimeter(circle, w, h)

  const rotated = new Uint8Array(circle)
  rotateMask(rotated, w, h, 23)

  // 单次 23° 旋转：面积与边界周长应高度稳定且无锯齿杂点
  const rotArea = countPaper(rotated)
  const rotPerimeter = boundaryPerimeter(rotated, w, h)
  assert.ok(Math.abs(rotArea - origArea) <= origArea * 0.01, `area drift too large: ${origArea} -> ${rotArea}`)
  assert.ok(
    Math.abs(rotPerimeter - origPerimeter) <= origPerimeter * 0.03,
    `perimeter roughened: ${origPerimeter} -> ${rotPerimeter}`,
  )

  // 即便不经过原图缓存、直接连续旋转 24 次 × 15° = 360°，边缘仍保持平滑（不会像最近邻那样周长翻倍）
  const repeated = new Uint8Array(circle)
  for (let i = 0; i < 24; i++) rotateMask(repeated, w, h, 15)
  const repPerimeter = boundaryPerimeter(repeated, w, h)
  assert.ok(
    Math.abs(repPerimeter - origPerimeter) <= origPerimeter * 0.03,
    `repeated rotation perimeter roughened: ${origPerimeter} -> ${repPerimeter}`,
  )
})

test('RotationOriginTracker prevents cumulative degradation across repeated rotations and undo', () => {
  const w = 96
  const h = 96
  const orig = new Uint8Array(w * h)
  for (let y = 20; y < 76; y++) {
    for (let x = 28; x < 68; x++) orig[y * w + x] = 255
  }
  drawDisc(orig, w, h, 48, 48, 12, 0)

  const tracker = new RotationOriginTracker(40)
  const work = new Uint8Array(orig)
  let key = 'snap-0'
  const snapshots = new Map([[key, new Uint8Array(orig)]])

  // 连续旋转 24 次 × 15° = 360°
  for (let step = 1; step <= 24; step++) {
    const origin = tracker.applyIncremental(work, w, h, 15, key)
    key = `snap-${step}`
    tracker.record(key, origin)
    snapshots.set(key, new Uint8Array(work))
  }

  // 转满 360° 必须与原图逐像素完全一致，零累积退化
  assert.equal(diffPixels(work, orig), 0)

  // 第 6 次（累计 90°）必须与从原图单次旋转 90° 完全一致
  const direct90 = new Uint8Array(orig)
  rotateMask(direct90, w, h, 90)
  assert.equal(diffPixels(snapshots.get('snap-6'), direct90), 0)

  // 模拟撤销回到第 2 次（30°），再增量旋转 +15° 应等于原图直接旋转 45°
  const afterUndo = new Uint8Array(snapshots.get('snap-2'))
  tracker.applyIncremental(afterUndo, w, h, 15, 'snap-2')
  const direct45 = new Uint8Array(orig)
  rotateMask(direct45, w, h, 45)
  assert.equal(diffPixels(afterUndo, direct45), 0)

  // 若中间进行了非旋转编辑（新 key 不在缓存中），则以编辑后的图形作为新的旋转基准
  const edited = new Uint8Array(orig)
  drawDisc(edited, w, h, 24, 24, 5, 255)
  const expectedEdited90 = new Uint8Array(edited)
  rotateMask(expectedEdited90, w, h, 90)
  tracker.applyIncremental(edited, w, h, 90, 'edited-by-brush')
  assert.equal(diffPixels(edited, expectedEdited90), 0)
})

test('rotateMaskExpanded keeps 1:1 size without clipping at 45° and restores original dimensions at 90°', () => {
  const size = 128
  const square = createPaperShapeMask('square', size, { scale: 0.92 }).mask
  const origArea = countPaper(square)
  const tracker = new RotationOriginTracker(10)

  // 旋转 45° 时，保持 1:1 原始像素大小并自动扩展画布，既不缩小也不截断任何边角
  const r45 = tracker.applyIncrementalExpanded(square, size, size, 45, 'sq-0')
  tracker.record('sq-45', r45.origin)
  assert.ok(r45.width > size && r45.height > size, `expected expanded canvas at 45°, got ${r45.width}x${r45.height}`)
  const area45 = countPaper(r45.mask)
  assert.ok(
    Math.abs(area45 - origArea) <= origArea * 0.015,
    `expected constant 1:1 area (~${origArea}), got ${area45}`,
  )
  for (let i = 0; i < r45.width; i++) {
    assert.equal(r45.mask[i], 0, `top border clipped at x=${i}`)
    assert.equal(r45.mask[(r45.height - 1) * r45.width + i], 0, `bottom border clipped at x=${i}`)
  }
  for (let i = 0; i < r45.height; i++) {
    assert.equal(r45.mask[i * r45.width], 0, `left border clipped at y=${i}`)
    assert.equal(r45.mask[i * r45.width + (r45.width - 1)], 0, `right border clipped at y=${i}`)
  }

  // 继续旋转 +45° 至 90°：自动回到原始 128×128 画布并与原方形完全一致
  const r90 = tracker.applyIncrementalExpanded(r45.mask, r45.width, r45.height, 45, 'sq-45')
  assert.equal(r90.width, size)
  assert.equal(r90.height, size)
  assert.equal(diffPixels(r90.mask, square), 0)

  // 本身不会超出边界的居中圆形不扩展画布
  const circle = createPaperShapeMask('circle', size, { scale: 0.8 }).mask
  const rCircle = rotateMaskExpanded(circle, size, size, 37)
  assert.equal(rCircle.width, size)
  assert.equal(rCircle.height, size)
})

test('translateMask shifts pixels cleanly and clips out-of-bounds areas', () => {
  const w = 32
  const h = 32
  const m = new Uint8Array(w * h)
  m[10 * w + 10] = 255
  translateMask(m, w, h, 5, -3)
  assert.equal(m[7 * w + 15], 255)
  assert.equal(m[10 * w + 10], 0)
  assert.equal(countPaper(m), 1)
})

test('foldToSector + unfoldFromSector leaves no blank diagonal or crease gaps on square and circle', () => {
  const size = 256

  // 正方形本身具备 D_4 / D_8（2、4、8 折）对称性：折叠再展开应逐像素还原，无对角线或中轴空白裂缝
  const square = createPaperShapeMask('square', size, { scale: 0.84 })
  for (const n of [2, 4, 8]) {
    const work = new Uint8Array(square.mask)
    foldToSector(work, size, size, n)
    unfoldFromSector(work, size, size, n)
    assert.equal(
      diffPixels(work, square.mask),
      0,
      `square fold+unfold with n=${n} produced ${diffPixels(work, square.mask)} mismatched pixels`,
    )
  }

  // 圆形具备任意折数对称性：2 / 4 / 8 / 16 折展开后内部（含所有折痕与对角线）不得出现任何镂空缝隙
  const circle = createPaperShapeMask('circle', size, { scale: 0.84 })
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  const innerR2 = ((size / 2) * 0.84 - 2) ** 2
  for (const n of [2, 4, 8, 16]) {
    const work = new Uint8Array(circle.mask)
    foldToSector(work, size, size, n)
    unfoldFromSector(work, size, size, n)
    let holes = 0
    for (let y = 0; y < size; y++) {
      const dy = y - cy
      for (let x = 0; x < size; x++) {
        const dx = x - cx
        if (dx * dx + dy * dy <= innerR2 && work[y * size + x] !== 255) holes++
      }
    }
    assert.equal(holes, 0, `circle fold+unfold with n=${n} left ${holes} crease gap pixels`)
  }
})

test('foldToSector + unfoldFromSector mirrors intentional cutouts placed on the 45-degree diagonal', () => {
  const size = 256
  const square = createPaperShapeMask('square', size, { scale: 0.84 })
  const work = new Uint8Array(square.mask)
  foldToSector(work, size, size, 8)
  // 在主扇区 45° 对角线折痕上挖一个半径 10px 的圆洞
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  drawDisc(work, size, size, cx + 40, cy - 40, 10, 0)
  unfoldFromSector(work, size, size, 8)

  // 四条对角线对称位置都应被镂空，而对角线未挖洞的更远处仍保持完整纸面
  for (const [sx, sy] of [
    [cx + 40, cy - 40],
    [cx + 40, cy + 40],
    [cx - 40, cy + 40],
    [cx - 40, cy - 40],
  ]) {
    assert.equal(work[Math.round(sy) * size + Math.round(sx)], 0)
  }
  for (const [sx, sy] of [
    [cx + 80, cy - 80],
    [cx + 80, cy + 80],
    [cx - 80, cy + 80],
    [cx - 80, cy - 80],
  ]) {
    assert.equal(work[Math.round(sy) * size + Math.round(sx)], 255)
  }
})

test('isPointInFoldSector rotates active sector together with fold angleDeg', () => {
  const size = 256
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  // 22.5° 方向（主扇区 [0°, 45°] 正中）与 67.5° 方向（[45°, 90°] 正中）
  const p22 = { x: cx + 60 * Math.sin((22.5 * Math.PI) / 180), y: cy - 60 * Math.cos((22.5 * Math.PI) / 180) }
  const p67 = { x: cx + 60 * Math.sin((67.5 * Math.PI) / 180), y: cy - 60 * Math.cos((67.5 * Math.PI) / 180) }

  // 初始 angleDeg=0：22.5° 在可用扇区内，67.5° 在锁定扇区内
  assert.equal(isPointInFoldSector(p22.x, p22.y, size, size, 8, 0), true)
  assert.equal(isPointInFoldSector(p67.x, p67.y, size, size, 8, 0), false)

  // 顺时针旋转 +45° 后：可用扇区旋转至 [45°, 90°]，67.5° 变为可用、22.5° 变为不可用
  assert.equal(isPointInFoldSector(p22.x, p22.y, size, size, 8, 45), false)
  assert.equal(isPointInFoldSector(p67.x, p67.y, size, size, 8, 45), true)
})

test('applyFoldedSymmetryEdit ignores edits outside active sector and mirrors in-sector edits to all n sectors', () => {
  const size = 256
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  const square = createPaperShapeMask('square', size, { scale: 0.84 })

  // 1) 在非主扇区（左侧 -90° 位置）尝试操作，应无任何反应
  const untouched = new Uint8Array(square.mask)
  const ignored = applyFoldedSymmetryEdit(untouched, size, size, 8, 0, 0, (fp) => {
    drawDisc(fp, size, size, cx - 60, cy, 10, 255)
  })
  assert.equal(ignored, false)
  assert.equal(diffPixels(untouched, square.mask), 0)

  // 2) 在 8 折主扇区（22.5° 方向）挖一个半径 10px 的圆洞，全部 8 个对称位置都应同步出现镂空
  const work = new Uint8Array(square.mask)
  const hit = { x: cx + 60 * Math.sin((22.5 * Math.PI) / 180), y: cy - 60 * Math.cos((22.5 * Math.PI) / 180) }
  const applied = applyFoldedSymmetryEdit(work, size, size, 8, 0, 0, (fp) => {
    drawDisc(fp, size, size, hit.x, hit.y, 10, 255)
  })
  assert.equal(applied, true)

  const mirroredCenters = mapPointToFoldSectors(hit.x, hit.y, size, size, 8, 0)
  assert.equal(mirroredCenters.length, 8)
  for (const pt of mirroredCenters) {
    assert.equal(work[Math.round(pt.y) * size + Math.round(pt.x)], 0)
  }
  // 中心未操作区域保持纸面完好
  assert.equal(work[Math.round(cy) * size + Math.round(cx)], 255)

  // 3) 旋转可用扇区 +45° 后，在 [45°, 90°] 扇区内挖洞也能正确同步到全部 8 折
  const rotatedWork = new Uint8Array(square.mask)
  const rotHit = { x: cx + 60 * Math.sin((67.5 * Math.PI) / 180), y: cy - 60 * Math.cos((67.5 * Math.PI) / 180) }
  const rotApplied = applyFoldedSymmetryEdit(rotatedWork, size, size, 8, 45, 0, (fp) => {
    drawDisc(fp, size, size, rotHit.x, rotHit.y, 8, 255)
  })
  assert.equal(rotApplied, true)
  for (const pt of mapPointToFoldSectors(rotHit.x, rotHit.y, size, size, 8, 45)) {
    assert.equal(rotatedWork[Math.round(pt.y) * size + Math.round(pt.x)], 0)
  }
})

test('line fold reflects points across arbitrary crease lines', () => {
  // 对角线 y=x：坐标互换
  const diagonal = { x1: 0, y1: 0, x2: 100, y2: 100 }
  assert.deepEqual(reflectPointAcrossLine(20, 70, diagonal), { x: 70, y: 20 })
  // 竖直线 x=80：水平翻转
  const vertical = { x1: 80, y1: 0, x2: 80, y2: 255 }
  const mirrored = reflectPointAcrossLine(20, 50, vertical)
  assert.ok(Math.abs(mirrored.x - 140) < 1e-6)
  assert.ok(Math.abs(mirrored.y - 50) < 1e-6)

  const fold = {
    enabled: true,
    folds: [{ kind: 'line', line: diagonal, side: -1 }],
  }
  // (200,60) 在对角线左上方（side=-1 可编辑），(60,200) 在锁定侧
  assert.equal(isPointInFoldRegion(200, 60, 256, 256, fold), true)
  assert.equal(isPointInFoldRegion(60, 200, 256, 256, fold), false)
  const targets = mapPointToFoldTargets(200, 60, 256, 256, fold)
  assert.equal(targets.length, 2)
  assert.deepEqual(targets[0], { x: 200, y: 60 })
  assert.deepEqual(targets[1], { x: 60, y: 200 })
})

test('applyFoldSymmetryEdit line mode ignores locked-side edits and mirrors diagonal edits', () => {
  const size = 256
  const fold = {
    enabled: true,
    folds: [
      {
        kind: 'line',
        line: { x1: 0, y1: 0, x2: size - 1, y2: size - 1 },
        side: -1,
      },
    ],
  }
  const work = new Uint8Array(size * size).fill(255)

  // 在锁定侧操作应被忽略
  const ignored = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 60, 200, 10, 255)
  })
  assert.equal(ignored, false)
  assert.equal(countPaper(work), size * size)

  // 在可编辑侧挖洞，应同时镜像到对角线另一侧
  const applied = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 200, 60, 10, 255)
  })
  assert.equal(applied, true)
  assert.equal(work[60 * size + 200], 0)
  assert.equal(work[200 * size + 60], 0)
  const holes = size * size - countPaper(work)
  assert.ok(holes > 400 && holes < 900, `unexpected mirrored hole area: ${holes}`)
  // 折痕中心与未操作区域保持纸面完整
  assert.equal(work[128 * size + 128], 255)
  assert.equal(work[40 * size + 200], 255)

  // 补纸动作同样镜像恢复两侧
  const patched = applyFoldSymmetryEdit(work, size, size, fold, 255, (fp) => {
    drawDisc(fp, size, size, 200, 60, 12, 255)
  })
  assert.equal(patched, true)
  assert.equal(work[60 * size + 200], 255)
  assert.equal(work[200 * size + 60], 255)
})

test('applyFoldSymmetryEdit line mode supports off-center vertical crease', () => {
  const size = 96
  const fold = {
    enabled: true,
    folds: [
      {
        kind: 'line',
        line: { x1: 32, y1: 0, x2: 32, y2: size - 1 },
        side: 1,
      },
    ],
  }
  const work = new Uint8Array(size * size).fill(255)
  // side=1 保留 x < 32 的左侧
  const applied = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 20, 40, 6, 255)
  })
  assert.equal(applied, true)
  // 关于 x=32 镜像：x -> 64 - x，中心 (20,40) -> (44,40)
  assert.equal(work[40 * size + 20], 0)
  assert.equal(work[40 * size + 44], 0)
  const ignored = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 70, 40, 6, 255)
  })
  assert.equal(ignored, false)
})

test('multi-fold stack clips to intersection and mirrors edits across all creases', () => {
  const size = 128
  // 横向折痕 y=64 保留 y>=64（side=1），纵向折痕 x=64 保留 x>=64（side=-1）
  // 可编辑区域 = 右下象限
  const fold = {
    enabled: true,
    folds: [
      { kind: 'line', line: { x1: 0, y1: 64, x2: size - 1, y2: 64 }, side: 1 },
      { kind: 'line', line: { x1: 64, y1: 0, x2: 64, y2: size - 1 }, side: -1 },
    ],
  }
  const work = new Uint8Array(size * size).fill(255)

  // 锁定区域（左下/右上/左上）操作应全部被拒绝
  for (const [x, y] of [
    [30, 100],
    [100, 30],
    [30, 30],
  ]) {
    const ignored = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
      drawDisc(fp, size, size, x, y, 6, 255)
    })
    assert.equal(ignored, false, `edit at locked (${x},${y}) should be ignored`)
  }
  assert.equal(countPaper(work), size * size)

  // 可编辑象限内挖洞，应同步镜像到全部 4 个象限
  const applied = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 96, 96, 8, 255)
  })
  assert.equal(applied, true)
  for (const [x, y] of [
    [96, 96],
    [32, 96],
    [96, 32],
    [32, 32],
  ]) {
    assert.equal(work[y * size + x], 0, `mirrored hole missing at (${x},${y})`)
  }
  assert.equal(work[40 * size + 40], 255)

  // 多点映射应去重后返回 4 个对称位置
  const targets = mapPointToFoldTargets(96, 88, size, size, fold)
  assert.equal(targets.length, 4)
  const centers = new Set(targets.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`))
  assert.deepEqual(
    [...centers].sort(),
    ['32,40', '32,88', '96,40', '96,88'],
  )
})

test('multi-line angled folds unfold sequentially to at most 2^k physical copies (not infinite group)', () => {
  const size = 256
  // 第 1 折：竖直中线 x=128，保留右侧 x>=128（(128,0)->(128,255) 的左侧为 side=-1）
  // 第 2 折：非正交斜折痕（约 37°），保留右下方
  const fold = {
    enabled: true,
    folds: [
      { kind: 'line', line: { x1: 128, y1: 0, x2: 128, y2: 255 }, side: -1 },
      { kind: 'line', line: { x1: 128, y1: 128, x2: 228, y2: 203 }, side: 1 },
    ],
  }
  const p = { x: 160, y: 200 }
  assert.equal(isPointInFoldRegion(p.x, p.y, size, size, fold), true)

  // 逆序展开：先关于第 2 折反射，再对落在第 1 折可编辑侧的点关于 x=128 反射，至多 4 个点
  const targets = mapPointToFoldTargets(p.x, p.y, size, size, fold)
  assert.ok(targets.length === 2 || targets.length === 4, `expected 2 or 4 targets, got ${targets.length}`)

  const work = new Uint8Array(size * size).fill(255)
  const applied = applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, p.x, p.y, 8, 255)
  })
  assert.equal(applied, true)

  // 每个物理映射中心都应被挖空，且总镂空面积与 targets.length 个圆孔一致（绝不会出现 128 个孔）
  for (const t of targets) {
    assert.equal(work[Math.round(t.y) * size + Math.round(t.x)], 0)
  }
  const singleDiscArea = Math.PI * 8 * 8
  const actualHoles = size * size - countPaper(work)
  assert.ok(
    actualHoles > singleDiscArea * targets.length * 0.75 &&
      actualHoles < singleDiscArea * targets.length * 1.25,
    `expected ~${Math.round(singleDiscArea * targets.length)} hole pixels for ${targets.length} copies, got ${actualHoles}`,
  )
})

test('parallel line folds respect physical paper layers (4 layers in overlap, 2 layers outside)', () => {
  const size = 128
  // 第 1 折：x=64 保留右侧 x>=64；第 2 折：x=80 保留右侧 x>=80
  // [80, 96] 处为 4 层纸（原 [64,80] 翻折过来 + 原 [0,64] 翻折过来）
  // [96, 128) 处仅有 2 层纸（因为第 2 折反射到 x<64 的区域在第 1 折后已无纸层）
  const fold = {
    enabled: true,
    folds: [
      { kind: 'line', line: { x1: 64, y1: 0, x2: 64, y2: size - 1 }, side: -1 },
      { kind: 'line', line: { x1: 80, y1: 0, x2: 80, y2: size - 1 }, side: -1 },
    ],
  }

  // 4 层重叠区 (88, 64) -> 展开应为 4 处：88, 72, 40, 56
  const targets4 = mapPointToFoldTargets(88, 64, size, size, fold)
  assert.equal(targets4.length, 4)
  assert.deepEqual(
    targets4.map((p) => Math.round(p.x)).sort((a, b) => a - b),
    [40, 56, 72, 88],
  )

  // 2 层区 (112, 64) -> 展开应仅为 2 处：112, 16（不会错误在 x=48 或 x=80 处多打孔）
  const targets2 = mapPointToFoldTargets(112, 64, size, size, fold)
  assert.equal(targets2.length, 2)
  assert.deepEqual(
    targets2.map((p) => Math.round(p.x)).sort((a, b) => a - b),
    [16, 112],
  )

  const work = new Uint8Array(size * size).fill(255)
  applyFoldSymmetryEdit(work, size, size, fold, 0, (fp) => {
    drawDisc(fp, size, size, 112, 64, 5, 255)
  })
  assert.equal(work[64 * size + 112], 0)
  assert.equal(work[64 * size + 16], 0)
  assert.equal(work[64 * size + 48], 255)
  assert.equal(work[64 * size + 80], 255)

  // 路径跨越 4 层区与 2 层区时，mapPathToFoldTargets 不报错且只返回有效连续子段
  const paths = mapPathToFoldTargets(
    [
      { x: 88, y: 64 },
      { x: 92, y: 64 },
      { x: 112, y: 64 },
    ],
    size,
    size,
    fold,
  )
  assert.ok(paths.length >= 2 && paths.length <= 4)
  for (const seg of paths) {
    assert.ok(seg.length >= 1)
  }
})

test('stampPattern supports arbitrary rotation angles across all four traditional patterns', () => {
  const size = 160
  const cx = 80
  const cy = 80
  for (const pattern of ['sawtooth', 'crescent', 'dot', 'cloud']) {
    const upright = new Uint8Array(size * size).fill(255)
    const rotated = new Uint8Array(size * size).fill(255)
    stampPattern(upright, size, size, cx, cy, pattern, 72, 3, 0)
    stampPattern(rotated, size, size, cx, cy, pattern, 72, 3, 90)

    const uprightHoles = size * size - countPaper(upright)
    const rotatedHoles = size * size - countPaper(rotated)
    assert.ok(uprightHoles > 80, `${pattern} should punch visible holes`)
    assert.ok(
      Math.abs(rotatedHoles - uprightHoles) <= uprightHoles * 0.08,
      `${pattern} rotated area drifted too far: ${uprightHoles} -> ${rotatedHoles}`,
    )
    assert.ok(diffPixels(upright, rotated) > 0, `${pattern} rotated by 90° should change orientation`)
  }
})

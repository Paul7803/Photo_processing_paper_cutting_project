// node --test tests/maskOps.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  drawDisc,
  rotateMask,
  RotationOriginTracker,
  translateMask,
} from '../src/canvas/maskOps.ts'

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

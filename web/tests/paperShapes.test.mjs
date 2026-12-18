// node --test tests/paperShapes.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { createPaperShapeMask, PAPER_SHAPES } from '../src/canvas/paperShapes.ts'

function countPaper(mask) {
  let n = 0
  for (let i = 0; i < mask.length; i++) if (mask[i] === 255) n++
  return n
}

function countComponents(mask, size) {
  const visited = new Uint8Array(mask.length)
  const queue = new Int32Array(mask.length)
  let comps = 0
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 255 || visited[i]) continue
    comps++
    let head = 0
    let tail = 0
    queue[tail++] = i
    visited[i] = 1
    while (head < tail) {
      const idx = queue[head++]
      const x = idx % size
      const y = (idx - x) / size
      if (x > 0 && mask[idx - 1] === 255 && !visited[idx - 1]) {
        visited[idx - 1] = 1
        queue[tail++] = idx - 1
      }
      if (x + 1 < size && mask[idx + 1] === 255 && !visited[idx + 1]) {
        visited[idx + 1] = 1
        queue[tail++] = idx + 1
      }
      if (y > 0 && mask[idx - size] === 255 && !visited[idx - size]) {
        visited[idx - size] = 1
        queue[tail++] = idx - size
      }
      if (y + 1 < size && mask[idx + size] === 255 && !visited[idx + size]) {
        visited[idx + size] = 1
        queue[tail++] = idx + size
      }
    }
  }
  return comps
}

test('all base paper shapes are binary, horizontally symmetric, centered, and single-component', () => {
  const size = 128
  for (const spec of PAPER_SHAPES) {
    const { mask, width, height } = createPaperShapeMask(spec.id, size, { scale: 0.84 })
    assert.equal(width, size)
    assert.equal(height, size)

    // 严格二值（0 或 255）
    for (let i = 0; i < mask.length; i++) {
      assert.ok(mask[i] === 0 || mask[i] === 255, `${spec.id} contains non-binary value ${mask[i]}`)
    }

    // 面积合理且四边留白
    const area = countPaper(mask)
    assert.ok(area > size * size * 0.15, `${spec.id} area too small: ${area}`)
    assert.ok(area < size * size * 0.85, `${spec.id} area too large: ${area}`)
    for (let k = 0; k < size; k++) {
      assert.equal(mask[k], 0, `${spec.id} touched top edge`)
      assert.equal(mask[(size - 1) * size + k], 0, `${spec.id} touched bottom edge`)
      assert.equal(mask[k * size], 0, `${spec.id} touched left edge`)
      assert.equal(mask[k * size + size - 1], 0, `${spec.id} touched right edge`)
    }

    // 左右严格对称
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size / 2; x++) {
        assert.equal(
          mask[y * size + x],
          mask[y * size + (size - 1 - x)],
          `${spec.id} not horizontally symmetric at (${x}, ${y})`,
        )
      }
    }

    // 单连通整体，无孤岛
    assert.equal(countComponents(mask, size), 1, `${spec.id} should be a single connected paper piece`)
  }
})

function boundingBox(mask, size) {
  let minX = size
  let maxX = -1
  let minY = size
  let maxY = -1
  for (let y = 0; y < size; y++) {
    const row = y * size
    for (let x = 0; x < size; x++) {
      if (mask[row + x] === 255) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  return { width: maxX - minX + 1, height: maxY - minY + 1 }
}

test('fan paper shape responds to fanAngle, fanInnerRatio, and scale options', () => {
  const size = 128
  const narrow = createPaperShapeMask('fan', size, { scale: 0.84, fanAngle: 80, fanInnerRatio: 0.34 })
  const wide = createPaperShapeMask('fan', size, { scale: 0.84, fanAngle: 150, fanInnerRatio: 0.34 })
  const thickRing = createPaperShapeMask('fan', size, { scale: 0.84, fanAngle: 126, fanInnerRatio: 0.2 })
  const thinRing = createPaperShapeMask('fan', size, { scale: 0.84, fanAngle: 126, fanInnerRatio: 0.5 })
  const small = createPaperShapeMask('fan', size, { scale: 0.5, fanAngle: 126, fanInnerRatio: 0.34 })

  const narrowBox = boundingBox(narrow.mask, size)
  const wideBox = boundingBox(wide.mask, size)
  assert.ok(
    wideBox.width / wideBox.height > narrowBox.width / narrowBox.height,
    'wider fan angle should produce a wider aspect ratio',
  )
  assert.ok(countPaper(thickRing.mask) > countPaper(thinRing.mask), 'smaller inner ratio should have larger area')
  assert.ok(countPaper(thickRing.mask) > countPaper(small.mask), 'larger scale should have larger area')
  assert.equal(countComponents(wide.mask, size), 1)
  assert.equal(countComponents(thinRing.mask, size), 1)
})

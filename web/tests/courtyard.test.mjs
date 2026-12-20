// node --experimental-strip-types --test tests/courtyard.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { bays, center, free, initialGarden, radius, readGarden, slots, trees } from '../src/showcase/outdoor/layout.ts'

test('players can pass through the four entrances, but not the screens or sculpture', () => {
  assert.equal(slots.length, 12)
  assert.equal(bays.filter(bay => bay.open).length, 4)
  for (const bay of bays) {
    assert.equal(free(bay.x, bay.z), bay.open)
    if (bay.open) {
      for (let d = -1; d <= 1; d += 0.1) {
        assert.ok(free(bay.x + d * bay.sin, bay.z + d * bay.cos))
      }
    }
  }
  assert.equal(free(center.x, center.z), false)
  assert.equal(free(2.02, -6.98), true)
  assert.equal(free(2.02, -2.6), false)
})

test('bamboo clumps keep sufficient clearance from pavilion pillars and eaves', () => {
  const eaveRadius = radius + 0.69
  for (const [tx, tz] of trees) {
    const dist = Math.hypot(tx - center.x, tz - center.z)
    assert.ok(
      dist >= eaveRadius + 2.6,
      `bamboo clump at (${tx}, ${tz}) is too close to pavilion (${dist.toFixed(2)}m from center)`,
    )
  }
})

test('legacy projects start with independent, walkable actor positions', () => {
  const garden = readGarden(undefined)
  assert.equal(garden.actors.length, 12)
  for (const actor of garden.actors) assert.ok(free(actor.x, actor.z, 0.18))
  garden.actors.pop()
  assert.equal(readGarden(undefined).actors.length, 12)
})

test('saved gardens distinguish empty and default panels and preserve animation settings', () => {
  const garden = initialGarden()
  garden.panels[0] = null
  garden.panels[2] = { name: '作品', url: 'data:image/png;base64,AAAA' }
  garden.actors[0].cut = { name: '兔子', url: 'data:image/gif;base64,AAAA', gif: true, original: true }
  const restored = readGarden(JSON.parse(JSON.stringify(garden)))
  assert.deepEqual(restored, garden)
  assert.equal(restored.panels[1], undefined)
  assert.equal(restored.panels[0], null)
  restored.actors[0].motion = 'invalid'
  assert.throws(() => readGarden(restored))
})

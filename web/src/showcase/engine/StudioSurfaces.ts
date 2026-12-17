import * as THREE from 'three'
import { makeOffscreenCanvas } from '../graphics/ProceduralTextures'

/** Bake stationary contact shadows in metres. UV1 is independent of the grain/plaster UVs. */
export function contactMap(width: number, height: number) {
  const scale = 128
  const { canvas, ctx } = makeOffscreenCanvas(Math.round(width * scale), Math.round(height * scale))
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // Centre origin, positive Y upwards on walls or towards the back of the room on floors.
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(scale, -scale)
  ctx.fillStyle = '#000'
  const shade = (x: number, y: number, w: number, h: number, blur: number, opacity: number) => {
    ctx.globalAlpha = opacity
    ctx.filter = 'blur(' + (scale * blur) + 'px)'
    ctx.fillRect(x - w / 2, y - h / 2, w, h)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.channel = 1
  function apply(mesh: THREE.Mesh, x = 0, y = 0, horizontal = false) {
    const geometry = mesh.geometry
    const p = geometry.getAttribute('position')
    const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2)
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, 0.5 + (p.getX(i) + x) / width, 0.5 + ((horizontal ? -p.getZ(i) : p.getY(i)) + y) / height)
    }
    geometry.setAttribute('uv1', uv)
    const mat = mesh.material as THREE.MeshStandardMaterial
    mat.aoMap = map
    // The indoor bounce and fill are local lights. Include them in contact occlusion.
    mat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <aomap_fragment>',
        '#include <aomap_fragment>\nreflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.83);',
      )
    }
  }
  function edges() {
    for (const side of [-1, 1]) {
      shade(side * (width / 2 + 0.12), 0, 0.32, height + 1, 0.19, 0.58)
      shade(0, side * (height / 2 + 0.07), width + 1, 0.4, 0.2, 0.72)
    }
  }
  // Reset the tabletop when a lamp moves or is deleted, without allocating a new GPU map.
  let base: ImageData | undefined
  function saveBase() {
    base = ctx.getImageData(0, 0, canvas.width, canvas.height)
  }
  function restoreBase() {
    if (base) ctx.putImageData(base, 0, 0)
    map.needsUpdate = true
  }
  return { shade, apply, edges, saveBase, restoreBase }
}

/** Orient the long grain along each timber, including legs and crosspieces. */
export function timberUVs(geometry: THREE.BufferGeometry, verticalMap: boolean) {
  geometry.computeBoundingBox()
  const size = geometry.boundingBox!.getSize(new THREE.Vector3())
  const uv = geometry.getAttribute('uv')
  const normal = geometry.getAttribute('normal')
  for (let i = 0; i < uv.count; i++) {
    const w = Math.abs(normal.getX(i)) > 0.5 ? size.z : size.x
    const h = Math.abs(normal.getY(i)) > 0.5 ? size.z : size.y
    const along = w > h ? uv.getX(i) : uv.getY(i)
    const across = (w > h ? uv.getY(i) : uv.getX(i)) * Math.min(1, Math.min(w, h) * 2.1)
    uv.setXY(i, verticalMap ? across : along, verticalMap ? along : across)
  }
}

/** Translucent woven shade: deeper folds at the seam, brighter around the bulb. */
export function createShadeFabric() {
  const { canvas, ctx } = makeOffscreenCanvas(512, 128)
  const g = ctx.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, '#a39486')
  g.addColorStop(0.18, '#cabeb1')
  g.addColorStop(0.8, '#fff6e4')
  g.addColorStop(1, '#ede2cd')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 128)
  for (let x = 0; x < 512; x++) {
    ctx.fillStyle = 'rgba(59,30,9,' + (0.06 + 0.05 * Math.cos(x * Math.PI / 64) + 0.035 * Math.sin(x * 31)) + ')'
    ctx.fillRect(x, 0, 1, 128)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Broad window and narrow lamp reflections for the brass and polished steel. */
export function metalReflections() {
  const { canvas, ctx } = makeOffscreenCanvas(256, 128)
  const sky = ctx.createLinearGradient(0, 0, 0, 128)
  sky.addColorStop(0, '#463428')
  sky.addColorStop(0.44, '#ab927b')
  sky.addColorStop(0.53, '#38261e')
  sky.addColorStop(1, '#896949')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 256, 128)
  ctx.fillStyle = '#ffedd0'
  for (const x of [18, 30, 42, 54, 158, 202]) ctx.fillRect(x, 39, 9, 34)
  const tex = new THREE.CanvasTexture(canvas)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

import { GifFramePlayer } from '../graphics/GifFramePlayer'
import { makeOffscreenCanvas } from '../graphics/ProceduralTextures'
import { loadHtmlImage, patternInputAdapter } from '../input/PatternInputAdapter'
import type { Costume, Cut } from './layout'

const red = '#bc211b'
export function folk(key: Costume) {
  const child = key === 'child' || key === 'girl'
  const { canvas, ctx: c } = makeOffscreenCanvas(child ? 384 : 512, 512)
  c.scale(2.56, 2.56)
  c.fillStyle = c.strokeStyle = red
  c.lineCap = c.lineJoin = 'round'
  const path = (d: string, stroke = 0) => {
    const p = new Path2D(d)
    if (stroke) {
      c.lineWidth = stroke
      c.stroke(p)
    } else c.fill(p)
  }
  const dot = (x: number, y: number, r: number) => {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
  }
  function flower(x: number, y: number, r: number) {
    c.save()
    c.globalCompositeOperation = 'destination-out'
    c.translate(x, y)
    for (let i = 0; i < 7; i++) {
      c.rotate((2 * Math.PI) / 7)
      c.beginPath()
      c.ellipse(0, -r * 0.65, r * 0.14, r * 0.35, 0.22, 0, Math.PI * 2)
      c.fill()
    }
    dot(0, 0, r * 0.17)
    c.restore()
  }
  if (child) {
    const girl = key === 'girl'
    dot(74, 42, 28)
    dot(48, 44, 6)
    dot(100, 44, 6)
    if (girl) {
      dot(42, 25, 12)
      dot(105, 25, 12)
      path('M47 103 L26 143 Q76 166 119 141 L96 100Z')
      path('M12 87 C-1 -25 151 -25 137 91', 3)
    } else path('M46 32 Q48 5 70 15 Q96 4 98 35 Q61 28 48 41Z')
    path(
      'M60 65 Q75 61 90 65 L115 78 137 85 130 100 98 94 106 128 Q74 142 41 128 L52 91 26 111 11 97 34 77Z',
    )
    dot(137, 91, 8)
    dot(11, 99, 8)
    path(
      girl
        ? 'M60 131 L56 173 38 187 M91 138 L99 180 112 188'
        : 'M62 124 L48 155 19 145 M87 127 L105 184 122 188',
      18,
    )
    if (!girl) {
      path('M134 95 L141 62', 3)
      dot(141, 60, 9)
      flower(141, 60, 7)
    }
    c.globalCompositeOperation = 'destination-out'
    path(
      'M52 42 Q62 28 69 42 M80 42 Q87 30 96 41 M65 53 Q74 64 85 52 M59 69 L74 81 90 69 M47 123 Q73 132 100 122',
      2.8,
    )
    path('M74 81V111 M68 86H80 M68 95H80 M68 104H80', 1.8)
    if (girl) path('M35 139 Q74 155 111 138', 2)
    flower(58, 108, 11)
    flower(92, 108, 11)
  } else if (key === 'rabbit') {
    c.translate(0, -9)
    path(
      'M137 91 Q18 -4 118 100 Q-15 47 118 118 C72 86 28 108 25 147 L3 190 Q6 201 33 179 L58 160 Q94 179 126 157 L172 202 Q197 207 149 149 Q190 151 194 128 Q192 96 137 91Z',
    )
    dot(22, 123, 14)
    flower(68, 134, 22)
    c.globalCompositeOperation = 'destination-out'
    dot(167, 118, 5)
    path('M120 109 Q89 124 119 144 M36 156 Q86 147 51 165 M133 99 L92 58 M182 139 L169 135', 3)
  } else if (key === 'deer') {
    path(
      'M46 65 L6 57 Q10 42 28 40 L44 34 73 40 52 53 Q69 103 122 91 Q166 86 182 67 L168 99 Q176 120 144 144 L175 193 163 193 128 149 135 125 83 137 47 193 34 193 59 133 Q40 110 46 65Z',
    )
    path(
      'M75 126 L93 189H83 M150 115 L120 165 99 165 M42 43 Q4 23 13 6 M38 40 Q71 17 65 5 M28 30 L30 12 M54 28 L79 15',
      6,
    )
    flower(116, 112, 16)
    c.globalCompositeOperation = 'destination-out'
    dot(30, 49, 3)
    path('M50 78 Q63 120 92 113 M141 101 L152 96 M144 109 L159 103 M146 118 L161 111', 3)
  } else {
    path(
      'M5 87 L28 77 Q52 56 72 84 Q89 40 173 7 Q156 43 127 64 L174 39 Q156 73 120 88 L196 79 Q152 119 108 123 L179 185 103 148 119 189 Q57 142 40 98Z',
    )
    flower(75, 110, 17)
    c.globalCompositeOperation = 'destination-out'
    dot(39, 82, 4)
    for (let i = 0; i < 5; i++) path('M' + (86 + i * 8) + ' 90 l42 ' + (-47 + i * 10), 3)
  }
  return canvas
}

export async function staticCut(url: string, name: string): Promise<Cut> {
  const pattern = await patternInputAdapter.normalize({ kind: 'data-url', dataUrl: url, name })
  return { name, url: await patternInputAdapter.tintMaskAsPaperCut(pattern.maskDataUrl, red) }
}

// Keep a single composite plus one restore buffer instead of a canvas per GIF frame.
export interface PaperFrame {
  canvas: HTMLCanvasElement
  tick?: (dt: number, time: number) => boolean
  dispose?: () => void
}
export async function paperFrame(cut: Cut): Promise<PaperFrame> {
  if (cut.url.startsWith('folk:')) return { canvas: folk(cut.url.slice(5) as Costume) }
  if (cut.preset) {
    const player = new GifFramePlayer({
      id: 'preset',
      name: cut.name,
      gifDataUrl: '',
      proceduralPreset: cut.preset,
      width: 320,
      height: 320,
      aspectRatio: 1,
      createdAt: 0,
    })
    const { canvas, ctx } = makeOffscreenCanvas(320, 320)
    return {
      canvas,
      dispose: () => player.dispose(),
      tick(dt, time) {
        player.update(dt, time)
        ctx.drawImage(player.canvas, 0, 0)
        stencil(ctx, false)
        ctx.clearRect(0, 0, 320, 12)
        ctx.clearRect(0, 308, 320, 12)
        ctx.clearRect(0, 0, 12, 320)
        ctx.clearRect(308, 0, 12, 320)
        return true
      },
    }
  }
  if (!cut.gif) {
    const img = await loadHtmlImage(cut.url)
    const { canvas, ctx } = makeOffscreenCanvas(img.naturalWidth, img.naturalHeight)
    ctx.drawImage(img, 0, 0)
    return { canvas }
  }
  const { decompressFrame, parseGIF } = await import('gifuct-js')
  const data = parseGIF(await (await fetch(cut.url)).arrayBuffer())
  const frames = data.frames.filter((f) => 'image' in f)
  const { width: w, height: h } = data.lsd
  if (
    !frames.length ||
    !w ||
    !h ||
    w * h > 8_388_608 ||
    frames.some((f) => f.image.descriptor.width * f.image.descriptor.height > 8_388_608)
  )
    throw Error('GIF 尺寸过大或没有画面')
  const surface = makeOffscreenCanvas(w, h),
    patch = makeOffscreenCanvas(w, h)
  const scale = Math.min(1, 384 / Math.max(w, h))
  const { canvas, ctx } = makeOffscreenCanvas(
    Math.max(1, Math.round(w * scale)),
    Math.max(1, Math.round(h * scale)),
  )
  let index = 0,
    remaining = 0,
    restore: (() => void) | undefined
  let darkBackground: boolean | undefined
  const transparent = frames.some((f) => f.gce?.extras.transparentColorGiven)
  const next = () => {
    restore?.()
    restore = undefined
    if (!index) surface.ctx.clearRect(0, 0, w, h)
    const frame = decompressFrame(frames[index], data.gct, true)
    const { width, height, left, top } = frame.dims
    if (frame.disposalType === 2) restore = () => surface.ctx.clearRect(left, top, width, height)
    if (frame.disposalType === 3) {
      const saved = surface.ctx.getImageData(left, top, width, height)
      restore = () => surface.ctx.putImageData(saved, left, top)
    }
    patch.ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.patch), width, height), 0, 0)
    surface.ctx.drawImage(patch.canvas, 0, 0, width, height, left, top, width, height)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(surface.canvas, 0, 0, canvas.width, canvas.height)
    if (!cut.original) darkBackground = stencil(ctx, transparent, darkBackground)
    remaining += Math.max(20, frame.delay || 100)
    index = (index + 1) % frames.length
  }
  next()
  return {
    canvas,
    tick(dt) {
      if (frames.length === 1 || (remaining -= dt * 1000) > 0) return false
      do next()
      while (remaining <= 0)
      return true
    },
  }
}

function stencil(ctx: CanvasRenderingContext2D, alpha: boolean, background?: boolean) {
  const frame = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
  const d = frame.data
  // Lock the background polarity on the first composite to avoid flashing as the subject moves.
  const dark =
    background ??
    [0, frame.width - 1, frame.width * (frame.height - 1), frame.width * frame.height - 1].filter(
      (i) => d[4 * i] + d[4 * i + 1] + d[4 * i + 2] < 270,
    ).length >= 3
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]
    if (!alpha && (dark ? l < 76 : l > 192)) d[i + 3] = 0
    d[i] = 188
    d[i + 1] = 33
    d[i + 2] = 27
  }
  ctx.putImageData(frame, 0, 0)
  return dark
}

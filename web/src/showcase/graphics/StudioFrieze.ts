import { makeOffscreenCanvas } from './ProceduralTextures'

/** 横幅「喜上眉梢」。以半幅梅枝和喜鹊对折成双，镂空处露出后方的宣纸。 */
export function createStudioFrieze() {
  const { canvas, ctx } = makeOffscreenCanvas(3072, 768)
  ctx.scale(1.5, 1.5)
  ctx.fillStyle = ctx.strokeStyle = '#b51916'
  ctx.lineCap = ctx.lineJoin = 'round'
  const shape = (d: string, width = 0) => {
    const path = new Path2D(d)
    if (width) {
      ctx.lineWidth = width
      ctx.stroke(path)
    } else ctx.fill(path)
  }
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  function cut(draw: () => void) {
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    draw()
    ctx.restore()
  }
  function blossom(x: number, y: number, r: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(r, r)
    ctx.rotate((x + y) / 70)
    for (let i = 0; i < 5; i++) {
      ctx.rotate((2 * Math.PI) / 5)
      dot(0, -0.54, 0.45)
    }
    cut(() => {
      for (let i = 0; i < 5; i++) {
        ctx.rotate((2 * Math.PI) / 5)
        shape('M-.32 -.53 Q0 -1.02 .32 -.53 Q0 -.76 -.32 -.53')
        dot(0, -0.4, 0.095)
        shape('M0 -.35 L0 -.08', 0.055)
      }
      dot(0, 0, 0.16)
    })
    ctx.restore()
  }
  function leaf(x: number, y: number, angle: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    shape('M0 0 Q27 -43 83 -13 Q43 22 0 0')
    cut(() => shape('M8 -3 Q29 -15 65 -12 Q30 -10 8 -3'))
    ctx.restore()
  }

  function magpie() {
    // Tail, feet on the branch, breast and swept wing.
    shape('M535 306 Q396 326 248 429 Q365 414 551 336 L357 429 Q464 410 575 338Z')
    shape('M596 311 L621 368 L603 375 M621 368 L641 371 M646 316 L673 352 L658 361 M673 352 L690 351', 7)
    shape(
      'M469 342 Q515 306 546 247 Q580 190 641 188 C672 181 653 117 712 112 Q753 108 763 142 L814 166 L760 164 Q732 183 727 226 C718 315 643 365 553 325Z',
    )
    cut(() => {
      dot(730, 139, 10)
      shape('M674 148 Q690 105 737 125 Q701 120 674 148')
      shape(
        'M714 194 Q710 235 688 258 L691 242 Q668 282 626 292 Q664 299 684 282 Q661 326 592 317 Q709 355 722 207Z',
      )
      shape('M531 293 Q585 167 678 220 Q626 212 591 251 Q575 266 531 293')
      shape('M682 218 C675 279 570 310 513 317 Q632 315 677 251Z')
      for (let i = 0; i < 5; i++) {
        const x = 544 + i * 20
        shape(`M${x} ${308 - i * 8} q26 -26 45 -28 q-11 12 -45 28`)
      }
      shape('M318 404 Q396 365 474 346 M388 395 L491 353 M757 151 L785 159', 4)
    })
    dot(733, 139, 5)
  }

  for (const mirror of [false, true]) {
    ctx.save()
    if (mirror) {
      ctx.translate(2048, 0)
      ctx.scale(-1, 1)
    }
    shape(
      'M30 403 C155 356 178 258 341 250 Q409 250 456 204 Q443 237 409 250 L515 243 Q459 270 353 275 C188 292 229 349 30 454Z',
    )
    shape(
      'M104 396 Q174 329 173 165 Q170 93 83 40 Q205 76 191 214 L256 135 Q240 183 189 242 Q186 347 104 396',
    )
    shape('M37 459 Q265 432 414 455 Q537 470 631 373 Q539 488 381 476 L37 480Z')
    shape('M401 451 Q519 438 589 387 T735 331 L846 299', 12)
    shape('M685 351 Q766 334 804 250 L840 208 M693 344 Q739 397 909 450 M744 398 L823 383', 9)
    shape(
      'M183 219 Q262 86 429 105 T641 45 M322 110 L367 39 M430 99 L521 167 M155 122 L56 186 M86 352 L124 237',
      9,
    )
    for (const [x, y, a] of [
      [120, 339, -2.24],
      [207, 291, -0.68],
      [290, 258, 0.48],
      [362, 252, -1.18],
      [370, 101, 0.8],
      [447, 104, -0.6],
      [550, 90, 0.03],
      [191, 181, -1.13],
      [136, 279, -1.64],
      [542, 416, 0.32],
      [705, 350, -0.88],
      [790, 410, 0.7],
      [738, 369, -0.21],
      [407, 468, -0.27],
      [207, 455, -0.69],
    ]) {
      leaf(x, y, a)
    }
    for (const [x, y, r] of [
      [91, 105, 54],
      [184, 188, 43],
      [97, 241, 61],
      [283, 137, 69],
      [321, 264, 39],
      [420, 189, 56],
      [505, 138, 32],
      [504, 75, 44],
      [598, 70, 24],
      [735, 347, 38],
      [797, 392, 49],
      [820, 230, 36],
      [215, 405, 45],
      [111, 438, 28],
      [480, 445, 35],
    ]) {
      blossom(x, y, r)
    }
    magpie()
    ctx.restore()
  }

  ctx.save()
  ctx.translate(1024, 256)
  dot(0, 0, 214)
  cut(() => {
    dot(0, 0, 158)
    for (let i = 0; i < 36; i++) {
      ctx.rotate(Math.PI / 18)
      shape('M0 -208 Q23 -186 0 -166 Q-23 -186 0 -208')
    }
  })
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(0, 0, 146, 0, Math.PI * 2)
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 218px KaiTi, STKaiti, SimSun, serif'
  ctx.fillText('福', 0, 9)
  ctx.restore()

  // One continuous fret border joins the two halves.
  ctx.lineWidth = 10
  ctx.strokeRect(9, 9, 2030, 494)
  ctx.lineWidth = 5
  ctx.strokeRect(41, 41, 1966, 430)
  for (let i = 0; i < 4; i++) {
    const len = i % 2 ? 512 : 2048
    for (let x = 32; x <= len - 64; x += 32) {
      shape(`M${x} 40 v-19 h21 v12 h-11`, 5)
    }
    ctx.translate(len, 0)
    ctx.rotate(Math.PI / 2)
  }
  return canvas
}

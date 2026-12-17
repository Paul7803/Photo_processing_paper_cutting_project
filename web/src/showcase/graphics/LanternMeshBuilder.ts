/**
 * 四面中式红纸雕灯笼 3D 共享建模器（LanternMeshBuilder）。
 *
 * 复刻概念图中的四面中式实木宫灯结构，同时服务于：
 * - `LampPreviewEngine`（制作工坊 360° 实时 3D 精修预览）；
 * - `StudioSceneEngine`（工作室原木工作台实景陈列）。
 *
 * 结构组成：
 * 1. 阶梯状方形实木底座与四角小木足；
 * 2. 四根伸出顶框的经典中式实木立柱与柱头；
 * 3. 四面上下镂空回纹木雕花边（带柔和透光内衬）；
 * 4. 四个统一比例（2:3）的单层中国红剪纸透光灯面（面一前 / 面二右 / 面三后 / 面四左）；
 * 5. 镂空顶框 + 内部柔和发光灯芯与宣纸内壁（俯视可见内部暖光）。
 */

import * as THREE from 'three'
import type { LampFrameColor, LanternConfig } from '../types'
import { FRAME_FINISH_PALETTE } from './LampCompositor'
import { createWoodTextures, makeOffscreenCanvas } from './ProceduralTextures'

export interface BuiltLanternResult {
  group: THREE.Group
  /** 四个贴纸面材质（前/右/后/左），供昼夜自适应微调亮度 */
  panelMats: THREE.MeshBasicMaterial[]
  /** 上下镂空回纹背光条材质，随内部发光色同步 */
  fretGlowMats: THREE.MeshBasicMaterial[]
  /** 内部灯芯与顶部柔光材质 */
  coreGlowMat: THREE.MeshBasicMaterial
  /** 整灯物理总高（含底座与顶部柱头） */
  totalHeight: number
  /** 灯身主体宽度 */
  bodyWidth: number
  /** 底座总宽 */
  baseWidth: number
}

export interface LampFrameMaterialSet {
  outerMat: THREE.MeshStandardMaterial
  trimMat: THREE.MeshStandardMaterial
  innerMat: THREE.MeshStandardMaterial
}

/**
 * 共享博物馆级相框/灯架 PBR 材质工厂（相框灯与四面灯笼通用）。
 *
 * 关键色彩校正：
 * - `color` 设为纯白 `#ffffff`，避免 Three.js 线性空间中 `color * map` 二次叠乘导致胡桃棕发黑、素雅白发黄；
 * - 曜石黑采用带丝缎微光的深黑檀质感，保留倒角轮廓而非死黑；
 * - 胡桃棕采用温润大气的中浅北美胡桃木/花梨暖棕，与曜石黑形成鲜明层次；
 * - 素雅白采用清冷通透的博物馆哑光瓷白（微冷月白调），在暖色室内光下依然高洁素雅不泛奶油黄。
 */
export function createLampFrameMaterials(
  frameColor: LampFrameColor,
  seedOffset = 0,
): LampFrameMaterialSet {
  const finish = FRAME_FINISH_PALETTE[frameColor]

  if (frameColor === 'walnut') {
    const woodTex = createWoodTextures(
      {
        base: '#b5845c',
        tones: ['#b88860', '#b08058', '#bc8c64', '#b3835b'],
        dark: 'rgba(82, 52, 28, 0.11)',
        light: 'rgba(246, 224, 198, 0.09)',
      },
      711 + seedOffset,
    )
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.0038,
      roughness: finish.roughness,
      metalness: 0.04,
    })
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f7ece0'),
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.0028,
      roughness: Math.max(0.3, finish.roughness - 0.05),
      metalness: 0.06,
    })
    const innerMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(finish.innerHex),
      roughness: 0.56,
      metalness: 0.04,
    })
    return { outerMat, trimMat, innerMat }
  }

  if (frameColor === 'ivory') {
    // 素雅瓷白：清透微冷月白底 + 极细微哑光丝纹，绝不发黄发奶油
    const porcelainTex = createWoodTextures(
      {
        base: '#f1f4f8',
        tones: ['#f2f5f8', '#edf1f6', '#f5f7fa', '#eef1f5'],
        dark: 'rgba(176, 184, 196, 0.07)',
        light: 'rgba(255, 255, 255, 0.26)',
      },
      713 + seedOffset,
    )
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: porcelainTex.map,
      bumpMap: porcelainTex.bumpMap,
      bumpScale: 0.0022,
      roughness: finish.roughness,
      metalness: 0.04,
      emissive: new THREE.Color('#e8eef5'),
      emissiveIntensity: 0.06,
    })
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      map: porcelainTex.map,
      roughness: 0.28,
      metalness: 0.06,
      emissive: new THREE.Color('#eef3f9'),
      emissiveIntensity: 0.08,
    })
    const innerMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(finish.innerHex),
      roughness: 0.52,
      metalness: 0.03,
    })
    return { outerMat, trimMat, innerMat }
  }

  // 曜石黑：丝缎哑光石墨黑檀，深邃沉稳且边缘有高级光泽
  const ebonyTex = createWoodTextures(
    {
      base: '#242328',
      tones: ['#26252a', '#212025', '#29282e', '#1e1d22'],
      dark: 'rgba(8, 8, 12, 0.36)',
      light: 'rgba(116, 118, 130, 0.16)',
    },
    712 + seedOffset,
  )
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ebonyTex.map,
    bumpMap: ebonyTex.bumpMap,
    bumpScale: 0.007,
    roughness: finish.roughness,
    metalness: 0.18,
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d2d3da'),
    map: ebonyTex.map,
    roughness: 0.28,
    metalness: 0.24,
  })
  const innerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(finish.innerHex),
    roughness: 0.65,
    metalness: 0.1,
  })
  return { outerMat, trimMat, innerMat }
}

/** 生成与当前发光颜色匹配的中式回纹镂空木格透光花边贴图 */
function createFretworkBandCanvas(
  frameColor: LampFrameColor,
  glowColor: string,
  glowIntensity: number,
  width = 512,
  height = 84,
): HTMLCanvasElement {
  const { canvas, ctx } = makeOffscreenCanvas(width, height)

  // 底层：内部透出的柔和灯色（边缘略暗）
  const g = ctx.createLinearGradient(0, 0, width, 0)
  const clampedInt = Math.max(0.2, Math.min(2.0, glowIntensity))
  const glowCol = new THREE.Color(glowColor)
  const softGlow = glowCol.clone().multiplyScalar(Math.min(1.15, 0.55 + clampedInt * 0.42))
  const edgeGlow = softGlow.clone().multiplyScalar(0.62)
  g.addColorStop(0, `#${edgeGlow.getHexString()}`)
  g.addColorStop(0.5, `#${softGlow.getHexString()}`)
  g.addColorStop(1, `#${edgeGlow.getHexString()}`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)

  // 上层：按三种高定框体色精细匹配的中式回纹窗棂
  const borderHex =
    frameColor === 'walnut' ? '#996d49' : frameColor === 'ivory' ? '#dce1e8' : '#1b1a1f'
  const fretHex =
    frameColor === 'walnut' ? '#b5845c' : frameColor === 'ivory' ? '#f2f5f9' : '#2a2930'
  ctx.fillStyle = borderHex
  ctx.strokeStyle = fretHex

  const padY = 9
  const barT = 8
  // 上下边框木筋
  ctx.fillRect(0, 0, width, padY)
  ctx.fillRect(0, height - padY, width, padY)
  ctx.fillRect(0, 0, padY, height)
  ctx.fillRect(width - padY, 0, padY, height)

  // 连续中式回纹单元格
  const innerH = height - padY * 2
  const cells = 8
  const cellW = (width - padY * 2) / cells
  ctx.lineWidth = barT
  ctx.lineCap = 'square'
  ctx.lineJoin = 'miter'

  for (let i = 0; i < cells; i++) {
    const x0 = padY + i * cellW
    const x1 = x0 + cellW
    const y0 = padY + barT * 0.65
    const y1 = height - padY - barT * 0.65
    const midY = height * 0.5
    const cx = (x0 + x1) * 0.5

    // 单元分隔竖筋
    ctx.beginPath()
    ctx.moveTo(x0, padY)
    ctx.lineTo(x0, height - padY)
    ctx.stroke()

    // 回纹折线（工字 + 双钩回字格）
    ctx.beginPath()
    ctx.moveTo(x0 + cellW * 0.2, y0)
    ctx.lineTo(x0 + cellW * 0.2, y1 - innerH * 0.22)
    ctx.lineTo(cx, y1 - innerH * 0.22)
    ctx.lineTo(cx, y0 + innerH * 0.22)
    ctx.lineTo(x1 - cellW * 0.2, y0 + innerH * 0.22)
    ctx.lineTo(x1 - cellW * 0.2, y1)
    ctx.stroke()

    // 中心横连接点
    ctx.beginPath()
    ctx.moveTo(x0 + cellW * 0.2, midY)
    ctx.lineTo(x0, midY)
    ctx.moveTo(x1 - cellW * 0.2, midY)
    ctx.lineTo(x1, midY)
    ctx.stroke()
  }

  return canvas
}

/** 生成顶部俯视时看到的柔和发光灯腔光晕贴图 */
function createTopWellGlowTexture(glowColor: string, glowIntensity: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeOffscreenCanvas(256, 256)
  const col = new THREE.Color(glowColor)
  const bright = col.clone().lerp(new THREE.Color('#fff9ec'), 0.45)
  const mid = col.clone().multiplyScalar(Math.min(1.2, 0.6 + glowIntensity * 0.42))
  const edge = col.clone().multiplyScalar(0.28)

  const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 142)
  grad.addColorStop(0, `#${bright.getHexString()}`)
  grad.addColorStop(0.45, `#${mid.getHexString()}`)
  grad.addColorStop(1, `#${edge.getHexString()}`)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * 构建一盏完整的四面中式木质红纸雕灯笼 3D 模型。
 * 坐标系约定：底部四足稳坐于 `y = 0` 平面之上，中心在 `(0, y, 0)`。
 */
export function buildLanternMesh(params: {
  panelCanvases: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
  frameColor: LampFrameColor
  lantern: Pick<LanternConfig, 'glowColor' | 'glowIntensity'>
  /** 单个纸雕画面宽度（米/场景单位） */
  panelWidth: number
  /** 单个纸雕画面高度（默认 1.5 * panelWidth，即 2:3 竖幅） */
  panelHeight?: number
  /** 是否为工作台实景模式（开启阴影投射与接收） */
  castShadow?: boolean
  /** 初始表面亮度倍率（用于工作室昼夜自适应） */
  emissiveScale?: number
  /** 可选：绑定到每个子网格上的自定义 userData（如 hotspot / lampId） */
  userData?: Record<string, unknown>
}): BuiltLanternResult {
  const {
    panelCanvases,
    frameColor,
    lantern,
    panelWidth,
    panelHeight = panelWidth * 1.5,
    castShadow = false,
    emissiveScale = 1.0,
    userData,
  } = params

  const group = new THREE.Group()
  if (userData) Object.assign(group.userData, userData)

  const { outerMat: woodMat, trimMat: trimWoodMat } = createLampFrameMaterials(frameColor)

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material = woodMat,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = castShadow
    mesh.receiveShadow = castShadow
    if (userData) Object.assign(mesh.userData, userData)
    group.add(mesh)
    return mesh
  }

  // 严格按概念图比例推导各部件尺寸
  const postW = panelWidth * 0.095
  const innerRailH = panelWidth * 0.045
  const fretH = panelHeight * 0.088
  const outerRailH = panelWidth * 0.072
  const footH = panelWidth * 0.042
  const plinthLowerH = panelWidth * 0.072
  const plinthUpperH = panelWidth * 0.056
  const baseTotalH = footH + plinthLowerH + plinthUpperH

  const faceInnerW = panelWidth + innerRailH * 0.6
  const bodyW = faceInnerW + postW * 2
  const baseWidth = bodyW * 1.15
  const bodyCoreH = outerRailH + fretH + innerRailH + panelHeight + innerRailH + fretH + outerRailH
  const finialOverhang = postW * 1.15
  const totalHeight = baseTotalH + bodyCoreH + finialOverhang

  const halfBody = bodyW * 0.5
  const postOffset = halfBody - postW * 0.5
  const panelCenterY = baseTotalH + outerRailH + fretH + innerRailH + panelHeight * 0.5
  const topRailCenterY = baseTotalH + bodyCoreH - outerRailH * 0.5
  const botRailCenterY = baseTotalH + outerRailH * 0.5

  // 1. 方形实木阶梯底座 + 四角稳固木脚
  const footW = baseWidth * 0.16
  const footOff = baseWidth * 0.5 - footW * 0.52
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(footW, footH, footW, sx * footOff, footH * 0.5, sz * footOff, woodMat)
    }
  }
  addBox(baseWidth, plinthLowerH, baseWidth, 0, footH + plinthLowerH * 0.5, 0, woodMat)
  addBox(
    bodyW * 1.07,
    plinthUpperH,
    bodyW * 1.07,
    0,
    footH + plinthLowerH + plinthUpperH * 0.5,
    0,
    trimWoodMat,
  )

  // 2. 四根中式方木立柱（顶部伸出顶框形成经典宫灯柱头）
  const postH = bodyCoreH + finialOverhang
  const postCenterY = baseTotalH + postH * 0.5
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(postW, postH, postW, sx * postOffset, postCenterY, sz * postOffset, woodMat)
      // 柱头微收顶帽
      addBox(
        postW * 1.12,
        postW * 0.28,
        postW * 1.12,
        sx * postOffset,
        baseTotalH + postH - postW * 0.14,
        sz * postOffset,
        trimWoodMat,
      )
    }
  }

  // 3. 顶部与底部四向横枋（顶部保持中空，透出内部暖光）
  const railSpan = bodyW - postW * 1.4
  const railEdge = halfBody - postW * 0.45
  const railDepth = postW * 0.88
  // 上下主横枋（前后 + 左右）
  for (const y of [botRailCenterY, topRailCenterY]) {
    addBox(railSpan, outerRailH, railDepth, 0, y, railEdge, woodMat)
    addBox(railSpan, outerRailH, railDepth, 0, y, -railEdge, woodMat)
    addBox(railDepth, outerRailH, railSpan, railEdge, y, 0, woodMat)
    addBox(railDepth, outerRailH, railSpan, -railEdge, y, 0, woodMat)
  }
  // 顶沿突出精致檐口挑边
  const eaveY = baseTotalH + bodyCoreH + outerRailH * 0.12
  const eaveSpan = bodyW * 1.06
  const eaveH = outerRailH * 0.44
  const eaveD = postW * 1.1
  addBox(eaveSpan, eaveH, eaveD, 0, eaveY, halfBody - eaveD * 0.35, trimWoodMat)
  addBox(eaveSpan, eaveH, eaveD, 0, eaveY, -(halfBody - eaveD * 0.35), trimWoodMat)
  addBox(eaveD, eaveH, eaveSpan, halfBody - eaveD * 0.35, eaveY, 0, trimWoodMat)
  addBox(eaveD, eaveH, eaveSpan, -(halfBody - eaveD * 0.35), eaveY, 0, trimWoodMat)

  // 4. 内部灯腔柔光底盘 + 中央发光灯芯 + 顶部透光宣纸柔光层
  const glowCol = new THREE.Color(lantern.glowColor || '#ffbd6b')
  const coreBright = glowCol
    .clone()
    .lerp(new THREE.Color('#fff9ea'), 0.45)
    .multiplyScalar(Math.min(1.4, 0.72 + lantern.glowIntensity * 0.45))

  const coreGlowMat = new THREE.MeshBasicMaterial({
    color: coreBright,
  })
  // 内部暖光灯泡与铜灯座
  const brassSocket = new THREE.Mesh(
    new THREE.CylinderGeometry(panelWidth * 0.11, panelWidth * 0.14, panelWidth * 0.12, 16),
    new THREE.MeshStandardMaterial({ color: 0xc59a54, roughness: 0.35, metalness: 0.8 }),
  )
  brassSocket.position.set(0, baseTotalH + panelWidth * 0.06, 0)
  group.add(brassSocket)

  const bulbMesh = new THREE.Mesh(
    new THREE.SphereGeometry(panelWidth * 0.14, 18, 16),
    coreGlowMat,
  )
  bulbMesh.position.set(0, baseTotalH + panelWidth * 0.24, 0)
  group.add(bulbMesh)

  // 顶部内陷柔光片（从上方俯瞰时透出温暖柔和的灯腔光韵，不暴露空洞穿帮）
  const topWellMat = new THREE.MeshBasicMaterial({
    map: createTopWellGlowTexture(lantern.glowColor, lantern.glowIntensity),
    color: new THREE.Color().setScalar(emissiveScale),
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  })
  const topWell = new THREE.Mesh(
    new THREE.PlaneGeometry(bodyW - postW * 2.1, bodyW - postW * 2.1),
    topWellMat,
  )
  topWell.rotation.x = -Math.PI / 2
  topWell.position.set(0, baseTotalH + bodyCoreH - outerRailH * 0.75, 0)
  group.add(topWell)

  // 5. 四面单层红纸剪纸灯面 + 上下镂空回纹雕花带 + 精致内框压线
  const fretCanvas = createFretworkBandCanvas(
    frameColor,
    lantern.glowColor,
    lantern.glowIntensity,
    512,
    84,
  )
  const fretTex = new THREE.CanvasTexture(fretCanvas)
  fretTex.colorSpace = THREE.SRGBColorSpace
  fretTex.anisotropy = 8
  fretTex.needsUpdate = true

  const fretMat = new THREE.MeshBasicMaterial({
    map: fretTex,
    color: new THREE.Color().setScalar(emissiveScale),
    side: THREE.DoubleSide,
  })

  const panelMats: THREE.MeshBasicMaterial[] = []
  const fretGlowMats: THREE.MeshBasicMaterial[] = [fretMat, topWellMat]
  const panelInsetZ = halfBody - postW * 0.56

  // 面一(+Z前), 面二(+X右), 面三(-Z后), 面四(-X左)
  const faceAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 2]

  for (let i = 0; i < 4; i++) {
    const faceGroup = new THREE.Group()
    faceGroup.rotation.y = faceAngles[i]
    if (userData) Object.assign(faceGroup.userData, userData)

    const tex = new THREE.CanvasTexture(panelCanvases[i])
    tex.colorSpace = THREE.SRGBColorSpace
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 8
    tex.needsUpdate = true

    const panelMat = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color().setScalar(emissiveScale),
      side: THREE.DoubleSide,
    })
    panelMats.push(panelMat)

    // 剪纸灯面主体
    const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(panelWidth, panelHeight), panelMat)
    panelMesh.position.set(0, panelCenterY, panelInsetZ)
    if (userData) Object.assign(panelMesh.userData, userData)
    faceGroup.add(panelMesh)

    // 上下回纹木格透光装饰带
    const topFretY = panelCenterY + panelHeight * 0.5 + innerRailH + fretH * 0.5
    const botFretY = panelCenterY - panelHeight * 0.5 - innerRailH - fretH * 0.5
    for (const fy of [topFretY, botFretY]) {
      const fretMesh = new THREE.Mesh(new THREE.PlaneGeometry(faceInnerW, fretH), fretMat)
      fretMesh.position.set(0, fy, panelInsetZ + 0.002)
      if (userData) Object.assign(fretMesh.userData, userData)
      faceGroup.add(fretMesh)
    }

    // 分隔主画面与上下回纹带的细实木压线
    const sepBarD = postW * 0.42
    const sepZ = panelInsetZ + sepBarD * 0.35
    const addFaceBar = (bw: number, bh: number, bx: number, by: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, sepBarD), trimWoodMat)
      m.position.set(bx, by, sepZ)
      m.castShadow = castShadow
      m.receiveShadow = castShadow
      if (userData) Object.assign(m.userData, userData)
      faceGroup.add(m)
    }
    addFaceBar(faceInnerW, innerRailH, 0, panelCenterY + panelHeight * 0.5 + innerRailH * 0.5)
    addFaceBar(faceInnerW, innerRailH, 0, panelCenterY - panelHeight * 0.5 - innerRailH * 0.5)
    // 左右细内压条
    const sideLip = innerRailH * 0.45
    addFaceBar(sideLip, panelHeight + innerRailH * 2, -panelWidth * 0.5 - sideLip * 0.35, panelCenterY)
    addFaceBar(sideLip, panelHeight + innerRailH * 2, panelWidth * 0.5 + sideLip * 0.35, panelCenterY)

    group.add(faceGroup)
  }

  return {
    group,
    panelMats,
    fretGlowMats,
    coreGlowMat,
    totalHeight,
    bodyWidth: bodyW,
    baseWidth,
  }
}

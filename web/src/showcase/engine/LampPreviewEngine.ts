import { stageLamp } from '../graphics/LampScenery'
/**
 * 纸雕灯 3D 交互式预览引擎（LampPreviewEngine · 精装立体升级版）。
 *
 * 视觉精进要点（对标实物纸雕灯精装展示）：
 * 1. 所有纸层共享同一份 `buildDiffusedLightField` 物理背光散射场，色彩浑然一体；
 * 2. 采用 `renderSoftShadowCanvas` 真实高斯柔化阴影面替代生硬黑片，每层产生柔和立体的悬空投影；
 * 3. 加深灯箱物理腔体（真实内嵌黑/棕/白磨砂内壁 + 细微玻璃微反光 + 卡纸双面厚度边），
 *    微倾视角即可直观感受强浮雕纵深；
 * 4. 展台背景增加暗色美术馆墙面与随灯色自适应的柔和背光光晕溢出（对标图2/图3精装氛围），
 *    展开 Z 轴层叠时清晰呈现每一层纸雕与夹层发光片的空间关系。
 */

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  buildDiffusedLightField,
  renderBackplateCanvas,
  renderBackgroundDecorationCanvas,
  renderForegroundMaskCanvas,
  renderInterLayerEmitterCanvas,
  renderLanternPanelCanvas,
  renderPaperLayerCanvas,
  renderSoftShadowCanvas,
} from '../graphics/LampCompositor'
import { buildLanternMesh, createLampFrameMaterials } from '../graphics/LanternMeshBuilder'
import { makeOffscreenCanvas } from '../graphics/ProceduralTextures'
import {
  getLampKind,
  type LampFrameColor,
  type LampKind,
  type LampLightingConfig,
  type PaperCutLamp,
} from '../types'

interface LayerNode {
  group: THREE.Group
  baseZ: number
  explodedZ: number
}

/** 生成展台后墙柔和的背光溢出光晕贴图（呼应图2/图3灯箱四周的氛围溢光） */
function createWallHaloTexture(lighting: LampLightingConfig): THREE.CanvasTexture {
  const { canvas, ctx } = makeOffscreenCanvas(512, 512)
  ctx.clearRect(0, 0, 512, 512)

  const topColor =
    lighting.areaStyle === 'solid'
      ? lighting.areaColor
      : lighting.areaStyle === 'gradient'
        ? lighting.areaGradientTop
        : lighting.areaBandColors[0]
  const bottomColor =
    lighting.areaStyle === 'solid'
      ? lighting.areaColor
      : lighting.areaStyle === 'gradient'
        ? lighting.areaGradientBottom
        : lighting.areaBandColors[2]

  // 上半部氛围溢光
  const gTop = ctx.createRadialGradient(256, 175, 24, 256, 175, 225)
  gTop.addColorStop(0, topColor)
  gTop.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.55
  ctx.fillStyle = gTop
  ctx.fillRect(0, 0, 512, 512)

  // 下半部暖光溢光
  const gBot = ctx.createRadialGradient(256, 330, 24, 256, 330, 235)
  gBot.addColorStop(0, bottomColor)
  gBot.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.62
  ctx.fillStyle = gBot
  ctx.fillRect(0, 0, 512, 512)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** 生成四面灯笼专属的展台后墙柔和暖晕贴图 */
function createLanternWallHaloTexture(glowColor: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeOffscreenCanvas(512, 512)
  ctx.clearRect(0, 0, 512, 512)
  const g = ctx.createRadialGradient(256, 260, 26, 256, 260, 240)
  g.addColorStop(0, glowColor)
  g.addColorStop(0.5, glowColor)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.52
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 512)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export class LampPreviewEngine {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls

  private readonly rootGroup = new THREE.Group()
  private readonly frameGroup = new THREE.Group()
  private readonly layersGroup = new THREE.Group()
  private readonly backdropGroup = new THREE.Group()
  private readonly warmLight: THREE.PointLight
  private readonly rimLight: THREE.PointLight

  private layerNodes: LayerNode[] = []
  private currentKind: LampKind | null = null
  private lanternTargetRotY: number | null = null
  private explodedTarget = 0
  private explodedCurrent = 0
  private autoRotate = false
  private rafId = 0
  private resizeObserver: ResizeObserver
  private buildVersion = 0
  private disposed = false

  constructor(container: HTMLElement) {
    this.container = container

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(container.clientWidth || 640, container.clientHeight || 480)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color('#0d0b10')

    this.camera = new THREE.PerspectiveCamera(
      34,
      (container.clientWidth || 640) / Math.max(container.clientHeight || 480, 1),
      0.05,
      40,
    )
    // 默认轻微侧视角，第一时间呈现纸雕灯的真实物理深框与立体层叠
    this.camera.position.set(0.32, 0.1, 2.75)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.075
    this.controls.enablePan = false
    this.controls.minDistance = 1.15
    this.controls.maxDistance = 5.6

    // 美术馆级中性三点布光（凸显丝缎黑檀、温润胡桃木纹与高洁瓷白质感，且不洗白自发光纸面）
    this.scene.add(new THREE.HemisphereLight(0xf0f4fc, 0x332a24, 0.68))
    const key = new THREE.DirectionalLight(0xfffaf2, 0.95)
    key.position.set(2.4, 3.0, 3.4)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0xdce7f8, 0.42)
    fill.position.set(-2.6, 1.8, 2.2)
    this.scene.add(fill)

    this.warmLight = new THREE.PointLight(0xffb562, 1.35, 5.5, 1.5)
    this.warmLight.position.set(0, -0.08, 0.45)
    this.rootGroup.add(this.warmLight)

    this.rimLight = new THREE.PointLight(0x8892e8, 0.9, 5.0, 1.5)
    this.rimLight.position.set(0, 0.35, -0.42)
    this.rootGroup.add(this.rimLight)

    this.scene.add(this.backdropGroup)
    this.rootGroup.add(this.frameGroup)
    this.rootGroup.add(this.layersGroup)
    this.scene.add(this.rootGroup)

    this.resizeObserver = new ResizeObserver(() => this.handleResize())
    this.resizeObserver.observe(container)

    this.loop()
  }

  /** 设置是否处于 Z 轴炸开层叠预览状态（仅相框多层纸雕灯生效） */
  setExploded(exploded: boolean): void {
    if (this.currentKind === 'lantern') {
      this.explodedTarget = 0
      return
    }
    this.explodedTarget = exploded ? 1 : 0
    if (exploded) {
      this.camera.position.set(1.55, 0.4, 2.55)
    } else {
      this.camera.position.set(0.3, 0.08, 2.72)
    }
  }

  /** 设置是否轻柔摇曳（相框灯）或 360° 缓转（四面灯笼） */
  setAutoSwing(enabled: boolean): void {
    this.autoRotate = enabled
    if (enabled) {
      this.lanternTargetRotY = null
    }
  }

  /** 四面灯笼模式：平滑旋转灯体使指定面（0=面一前 / 1=面二右 / 2=面三后 / 3=面四左）朝向微侧视角便于精修 */
  focusLanternPanel(panelIndex: number): void {
    if (this.currentKind !== 'lantern') return
    const idx = ((panelIndex % 4) + 4) % 4
    this.autoRotate = false
    // 略偏 0.28rad 的微侧角度，聚焦该面同时仍能欣赏到相邻木柱与立体感
    this.lanternTargetRotY = -idx * (Math.PI / 2) + 0.24
  }

  /** 导出当前 3D 预览画幅 PNG */
  capturePng(): string {
    this.renderer.render(this.scene, this.camera)
    return this.renderer.domElement.toDataURL('image/png')
  }

  /** 根据最新纸雕灯配置重建 3D 精装深框（相框灯）或四面中式灯笼 */
  async updateLamp(lamp: PaperCutLamp): Promise<void> {
    const version = ++this.buildVersion
    const kind = getLampKind(lamp)

    if (kind === 'lantern' && lamp.lantern) {
      await this.updateLanternLamp(lamp, version)
      return
    }

    const kindChanged = this.currentKind !== 'shadowbox'
    this.currentKind = 'shadowbox'
    this.lanternTargetRotY = null
    if (kindChanged) {
      this.rootGroup.rotation.y = 0
      this.frameGroup.position.z = 0
      this.camera.position.set(0.32, 0.1, 2.75)
      this.controls.target.set(0, 0, 0)
      this.controls.update()
    }

    const ratio = Math.max(0.45, Math.min(2.2, lamp.aspectRatio || 1))
    const boxW = ratio >= 1 ? 1.44 : 1.44 * ratio
    const boxH = ratio >= 1 ? 1.44 / ratio : 1.44

    const texMax = 720
    const texW = ratio >= 1 ? texMax : Math.max(220, Math.round(texMax * ratio))
    const texH = ratio >= 1 ? Math.max(220, Math.round(texMax / ratio)) : texMax

    lamp = await stageLamp(lamp, texW, texH)
    const { lighting } = lamp
    const visibleLayers = lamp.layers.filter((l) => l.visible)
    const total = visibleLayers.length

    // 1. 生成背板光场 + 共享散射光场（确保所有纸层色彩与背光物理统一！）
    const backCanvas = renderBackplateCanvas(lighting, texW, texH, 1.0)
    const lightField = buildDiffusedLightField(backCanvas, lighting.scatterStrength)
    const bgCanvas = renderBackgroundDecorationCanvas(lamp.background, texW, texH)
    const fgMask = renderForegroundMaskCanvas(lamp.foreground, texW, texH)

    // 2. 并行渲染所有纸层（优先从平滑 SVG 矢量掩码以 896px 高分抗锯齿光栅化）+ 真实高斯模糊柔和层间阴影
    const blurBase = Math.max(5, Math.round(Math.min(texW, texH) * 0.022 * lighting.shadowDepth * lighting.layerSpacing))
    const [layerCanvases, shadowCanvases, fgCanvas, fgShadowCanvas] = await Promise.all([
      Promise.all(
        visibleLayers.map((layer, idx) =>
          renderPaperLayerCanvas(
            layer.svgDataUrl ?? layer.maskDataUrl,
            idx,
            total,
            lighting,
            texW,
            texH,
            layer.translucency,
            1.0,
            lightField,
          ),
        ),
      ),
      Promise.all(
        visibleLayers.map((layer, idx) =>
          lighting.shadowDepth > 0.04
            ? renderSoftShadowCanvas(
                layer.svgDataUrl ?? layer.maskDataUrl,
                texW,
                texH,
                blurBase * (0.75 + (idx / Math.max(1, total)) * 0.55),
                Math.min(0.76, (0.32 + (idx / Math.max(1, total)) * 0.42) * lighting.shadowDepth),
              )
            : Promise.resolve(null),
        ),
      ),
      fgMask
        ? renderPaperLayerCanvas(fgMask, total, total + 1, lighting, texW, texH, 0.82, 1.0, lightField)
        : Promise.resolve(null),
      fgMask && lighting.shadowDepth > 0.04
        ? renderSoftShadowCanvas(fgMask, texW, texH, blurBase * 1.25, Math.min(0.84, 0.65 * lighting.shadowDepth))
        : Promise.resolve(null),
    ])

    if (this.disposed || version !== this.buildVersion) return

    this.clearGroup(this.layersGroup)
    this.clearGroup(this.frameGroup)
    this.clearGroup(this.backdropGroup)
    this.layerNodes = []

    // 真实深框物理间距（比初版明显更有纵深层次感）
    const baseGap = 0.036 * lighting.layerSpacing
    const explodedGap = 0.19
    const slotCount = total + (bgCanvas ? 1 : 0) + (fgCanvas ? 1 : 0) + 1
    const boxDepth = Math.max(0.24, slotCount * baseGap + 0.1)

    const makeTex = (c: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.generateMipmaps = true
      tex.anisotropy = 8
      tex.needsUpdate = true
      return tex
    }

    let zIndex = 0
    let renderOrderCursor = 10
    const pushLayerNode = (group: THREE.Group) => {
      const baseZ = -boxDepth * 0.5 + 0.032 + zIndex * baseGap
      const explodedZ = (zIndex - slotCount * 0.45) * explodedGap
      group.position.z = THREE.MathUtils.lerp(baseZ, explodedZ, this.explodedCurrent)
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.renderOrder = renderOrderCursor++
        }
      })
      this.layersGroup.add(group)
      this.layerNodes.push({ group, baseZ, explodedZ })
      zIndex++
    }

    // 1. 背板与主光源层
    const backGroup = new THREE.Group()
    const backMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(boxW, boxH),
      new THREE.MeshBasicMaterial({ map: makeTex(backCanvas), side: THREE.DoubleSide }),
    )
    backGroup.add(backMesh)
    pushLayerNode(backGroup)

    // 2. 可选背景装饰层（星空 / 疏离细烟花）
    if (bgCanvas) {
      const bgGroup = new THREE.Group()
      const bgMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshBasicMaterial({
          map: makeTex(bgCanvas),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      bgGroup.add(bgMesh)
      pushLayerNode(bgGroup)
    }

    const shOffX = lighting.pointKind !== 'none' ? (0.5 - lighting.pointX) * 0.02 * lighting.layerSpacing : 0
    const shOffY = lighting.pointKind !== 'none' ? (0.5 - lighting.pointY) * 0.02 * lighting.layerSpacing - 0.008 : -0.01

    // 3. 逐层剪纸实体（含真实模糊阴影 + 纸张物理切面厚度 + 可选夹层发光片）
    for (let idx = 0; idx < total; idx++) {
      if (
        lighting.mode === 'interlayer' &&
        idx === Math.max(0, Math.min(total - 1, lighting.activeInterLayerIndex))
      ) {
        const emitGroup = new THREE.Group()
        const emitCanvas = renderInterLayerEmitterCanvas(lighting, texW, texH, 1.0)
        const emitMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(boxW * 0.99, boxH * 0.99),
          new THREE.MeshBasicMaterial({
            map: makeTex(emitCanvas),
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        )
        emitGroup.add(emitMesh)
        pushLayerNode(emitGroup)
      }

      const layerGroup = new THREE.Group()
      const tex = makeTex(layerCanvases[idx])

      // 真实高斯柔化层间阴影面（投射到后方一层，营造明显浮雕感）
      const shCanvas = shadowCanvases[idx]
      if (shCanvas) {
        const shMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(boxW, boxH),
          new THREE.MeshBasicMaterial({
            map: makeTex(shCanvas),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        )
        shMesh.position.set(shOffX, shOffY, -baseGap * 0.42)
        layerGroup.add(shMesh)
      }

      // 纸张微厚度背面切边（置于正面之前绘制，柔和抗锯齿无硬裁剪）
      const edgeMat = new THREE.MeshBasicMaterial({
        map: tex,
        color: 0xb89674,
        transparent: true,
        opacity: 0.24 * lighting.rimLightIntensity,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      for (const dz of [-0.005, -0.0025]) {
        const slice = new THREE.Mesh(new THREE.PlaneGeometry(boxW, boxH), edgeMat)
        slice.position.z = dz
        layerGroup.add(slice)
      }

      // 纸张实体正面（移除 alphaTest 硬裁剪，启用平滑 Alpha 混合 + 严格前后 renderOrder，彻底消除 3D 边缘锯齿）
      const paperMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const frontMesh = new THREE.Mesh(new THREE.PlaneGeometry(boxW, boxH), paperMat)
      layerGroup.add(frontMesh)

      pushLayerNode(layerGroup)
    }

    // 4. 可选精细前景植物装饰层
    if (fgCanvas) {
      const fgGroup = new THREE.Group()
      if (fgShadowCanvas) {
        const fgSh = new THREE.Mesh(
          new THREE.PlaneGeometry(boxW, boxH),
          new THREE.MeshBasicMaterial({
            map: makeTex(fgShadowCanvas),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        )
        fgSh.position.set(shOffX * 1.15, shOffY * 1.15, -baseGap * 0.45)
        fgGroup.add(fgSh)
      }
      const fgMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshBasicMaterial({
          map: makeTex(fgCanvas),
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      fgGroup.add(fgMesh)
      pushLayerNode(fgGroup)
    }

    // 5. 精装立体深框 + 暗房墙面背光溢晕展台
    const barThick = 0.088
    this.buildLuxuryFrame(boxW, boxH, boxDepth, barThick, lamp.frameColor, backGroup)
    this.buildGalleryBackdrop(boxW, boxH, boxDepth, barThick, lighting)

    // 同步环境点光源色温
    const bottomHex =
      lighting.areaStyle === 'solid'
        ? lighting.areaColor
        : lighting.areaStyle === 'gradient'
          ? lighting.areaGradientBottom
          : lighting.areaBandColors[2]
    const topHex =
      lighting.areaStyle === 'solid'
        ? lighting.areaColor
        : lighting.areaStyle === 'gradient'
          ? lighting.areaGradientTop
          : lighting.areaBandColors[0]

    this.warmLight.color.set(bottomHex)
    this.warmLight.intensity = 1.25 * lighting.areaIntensity
    this.rimLight.color.set(topHex)
    this.rimLight.intensity = 1.05 * lighting.areaIntensity
  }

  /** 渲染并搭建四面中式红纸雕灯笼 3D 实时预览 */
  private async updateLanternLamp(lamp: PaperCutLamp, version: number): Promise<void> {
    const lantern = lamp.lantern!
    const kindChanged = this.currentKind !== 'lantern'
    this.currentKind = 'lantern'
    this.explodedTarget = 0
    this.explodedCurrent = 0

    // 并行渲染四面单层红纸透光贴图（2:3 统一竖幅比例）
    const renderedPanels = (await Promise.all(
      lantern.panels.map((panel) =>
        renderLanternPanelCanvas(
          panel.svgDataUrl ?? panel.maskDataUrl,
          lantern,
          480,
          720,
          1.0,
        ),
      ),
    )) as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]

    if (this.disposed || version !== this.buildVersion) return

    this.clearGroup(this.layersGroup)
    this.clearGroup(this.frameGroup)
    this.clearGroup(this.backdropGroup)
    this.layerNodes = []
    this.frameGroup.position.set(0, 0, 0)

    const built = buildLanternMesh({
      panelCanvases: renderedPanels,
      frameColor: lamp.frameColor,
      lantern,
      panelWidth: 0.72,
      panelHeight: 1.08,
      castShadow: false,
      emissiveScale: 1.0,
    })

    // 将灯笼几何中心对齐至原点，便于 360° 丝滑旋转检视
    built.group.position.set(0, -built.totalHeight * 0.5, 0)
    this.layersGroup.add(built.group)

    // 展台桌面 + 暗色展墙 + 随灯笼内光色温晕染的柔和墙面氛围光
    const floorY = -built.totalHeight * 0.5 - 0.004
    const wallZ = -1.35

    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(9.0, 5.8),
      new THREE.MeshStandardMaterial({ color: 0x221f26, roughness: 0.92 }),
    )
    wall.position.set(0, 0.55, wallZ)
    this.backdropGroup.add(wall)

    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.0),
      new THREE.MeshBasicMaterial({
        map: createLanternWallHaloTexture(lantern.glowColor),
        transparent: true,
        opacity: Math.min(0.86, 0.42 * lantern.glowIntensity + 0.14),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    halo.position.set(0, 0.06, wallZ + 0.015)
    this.backdropGroup.add(halo)

    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(9.0, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x231d19, roughness: 0.38, metalness: 0.08 }),
    )
    table.rotation.x = -Math.PI / 2
    table.position.set(0, floorY, 0.8)
    this.backdropGroup.add(table)
    this.backdropGroup.visible = true

    // 同步灯笼内部发光颜色与亮度至环境柔光
    this.warmLight.color.set(lantern.glowColor)
    this.warmLight.position.set(0, -0.05, 0.95)
    this.warmLight.intensity = 1.45 * lantern.glowIntensity

    this.rimLight.color.set(lantern.glowColor)
    this.rimLight.position.set(-0.75, 0.55, -0.75)
    this.rimLight.intensity = 0.85 * lantern.glowIntensity

    if (kindChanged) {
      // 默认呈概念图经典 3/4 视角，同时展示面一与面二两面透光红纸
      this.rootGroup.rotation.y = -0.58
      this.lanternTargetRotY = null
      this.camera.position.set(0.28, 0.44, 2.72)
      this.controls.target.set(0, 0.02, 0)
      this.controls.update()
    }
  }

  /** 构建曜石黑/温润胡桃棕/素雅瓷白三色精装博物馆深相框（含内壁凹槽与阶梯压线） */
  private buildLuxuryFrame(
    boxW: number,
    boxH: number,
    boxDepth: number,
    barThick: number,
    colorKey: LampFrameColor,
    backGroup: THREE.Group,
  ): void {
    const totalDepth = boxDepth + 0.085
    const { outerMat, trimMat, innerMat: innerCavityMat } = createLampFrameMaterials(colorKey, 100)

    const addBar = (w: number, h: number, d: number, x: number, y: number, z: number, mat = outerMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z)
      this.frameGroup.add(m)
    }

    // 四周深框主体（略向前伸出形成真实内凹卡槽）
    const frameZ = 0.02
    addBar(boxW + barThick * 2, barThick, totalDepth, 0, boxH / 2 + barThick / 2, frameZ)
    addBar(boxW + barThick * 2, barThick, totalDepth, 0, -boxH / 2 - barThick / 2, frameZ)
    addBar(barThick, boxH, totalDepth, -boxW / 2 - barThick / 2, 0, frameZ)
    addBar(barThick, boxH, totalDepth, boxW / 2 + barThick / 2, 0, frameZ)

    // 阶梯状精装内压线（增强画框立体精致度与金属/瓷漆折光）
    const lip = 0.018
    const frontZ = frameZ + totalDepth / 2 - 0.01
    addBar(boxW + lip * 2, lip, 0.022, 0, boxH / 2 + lip / 2, frontZ, trimMat)
    addBar(boxW + lip * 2, lip, 0.022, 0, -boxH / 2 - lip / 2, frontZ, trimMat)
    addBar(lip, boxH, 0.022, -boxW / 2 - lip / 2, 0, frontZ, trimMat)
    addBar(lip, boxH, 0.022, boxW / 2 + lip / 2, 0, frontZ, trimMat)

    // 展开时背壳跟随光源，避免随前框移动而遮住全部纸层。
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(boxW + barThick * 1.9, boxH + barThick * 1.9, 0.02),
      innerCavityMat,
    )
    shell.position.z = frameZ - totalDepth / 2 - 0.008 - this.layerNodes[0].baseZ
    backGroup.add(shell)
  }

  /** 构建暗房展台墙面、柔和背光溢晕与反光桌面（呼应图2/图3精装实拍氛围） */
  private buildGalleryBackdrop(
    boxW: number,
    boxH: number,
    boxDepth: number,
    barThick: number,
    lighting: LampLightingConfig,
  ): void {
    const floorY = -boxH / 2 - barThick - 0.004
    const wallZ = -boxDepth * 0.5 - 0.42

    // 暗哑展墙（略提亮底色以便凸显曜石黑/胡桃棕精装外框的立体轮廓）
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 5.5),
      new THREE.MeshStandardMaterial({ color: 0x26242d, roughness: 0.9 }),
    )
    wall.position.set(0, 0.5, wallZ)
    this.backdropGroup.add(wall)

    // 墙面随灯光色温柔和晕开的背光光晕（呼应图3四周柔美紫金墙面溢光）
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(boxW * 3.1, boxH * 2.8),
      new THREE.MeshBasicMaterial({
        map: createWallHaloTexture(lighting),
        transparent: true,
        opacity: Math.min(0.88, 0.62 * lighting.areaIntensity),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    halo.position.set(0, 0.02, wallZ + 0.01)
    this.backdropGroup.add(halo)

    // 柔和微反光展台桌面
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 4.2),
      new THREE.MeshStandardMaterial({ color: 0x222026, roughness: 0.36, metalness: 0.1 }),
    )
    table.rotation.x = -Math.PI / 2
    table.position.set(0, floorY, 0.9)
    this.backdropGroup.add(table)
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0]
      group.remove(child)
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const m of mats) {
            if ('map' in m && m.map) (m.map as THREE.Texture).dispose()
            if ('emissiveMap' in m && m.emissiveMap) (m.emissiveMap as THREE.Texture).dispose()
            if ('bumpMap' in m && m.bumpMap) (m.bumpMap as THREE.Texture).dispose()
            m.dispose()
          }
        }
      })
    }
  }

  private handleResize(): void {
    if (this.disposed) return
    const w = this.container.clientWidth || 640
    const h = Math.max(this.container.clientHeight || 480, 1)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
  }

  private loop = (): void => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)

    if (Math.abs(this.explodedCurrent - this.explodedTarget) > 0.001) {
      this.explodedCurrent += (this.explodedTarget - this.explodedCurrent) * 0.1
      for (const node of this.layerNodes) {
        node.group.position.z = THREE.MathUtils.lerp(node.baseZ, node.explodedZ, this.explodedCurrent)
      }
      this.frameGroup.position.z = THREE.MathUtils.lerp(0, 0.42, this.explodedCurrent)
      this.backdropGroup.visible = this.explodedCurrent < 0.35
    }

    if (this.currentKind === 'lantern') {
      if (this.autoRotate) {
        this.rootGroup.rotation.y += 0.006
      } else if (this.lanternTargetRotY !== null) {
        let diff = this.lanternTargetRotY - this.rootGroup.rotation.y
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        if (Math.abs(diff) < 0.003) {
          this.rootGroup.rotation.y = this.lanternTargetRotY
          this.lanternTargetRotY = null
        } else {
          this.rootGroup.rotation.y += diff * 0.12
        }
      }
    } else if (this.autoRotate) {
      this.rootGroup.rotation.y = Math.sin(performance.now() * 0.00085) * 0.36
    } else {
      this.rootGroup.rotation.y *= 0.9
    }

    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.resizeObserver.disconnect()
    this.clearGroup(this.layersGroup)
    this.clearGroup(this.frameGroup)
    this.clearGroup(this.backdropGroup)
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

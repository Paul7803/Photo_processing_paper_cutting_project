/**
 * 纸雕灯 3D 交互式预览引擎（LampPreviewEngine）。
 *
 * 专为「做个纸雕灯」工作坊打造的高精度原生 Three.js 场景：
 * - 自适应图片长宽比的立体倒角相框（曜石黑 / 胡桃棕 / 素雅白，带细腻木纹/哑光漆面质感）；
 * - 真实 Z 轴物理分层叠加：背板光源层 → 可选星空/烟花层 → N 层带纤维与切面高光的纸层（附定向层间投影面）→ 可选前景帧景层；
 * - 单层夹层发光模式下，在选中纸层正后方放置实体半透明发光片，展开视图下可直观看到发光层随切换上下移动；
 * - 支持平滑「一键展开 Z 轴层叠」（参考图 image 2 / image 3 / image 5）、自由轨道旋转与高清截图。
 */

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  FRAME_FINISH_PALETTE,
  renderBackplateCanvas,
  renderBackgroundDecorationCanvas,
  renderForegroundMaskCanvas,
  renderInterLayerEmitterCanvas,
  renderPaperLayerCanvas,
} from '../graphics/LampCompositor'
import { createWoodTextures } from '../graphics/ProceduralTextures'
import type { LampFrameColor, PaperCutLamp } from '../types'

interface LayerNode {
  group: THREE.Group
  baseZ: number
  explodedZ: number
}

/**
 * 独立可控的 3D 纸雕灯预览器类（高内聚，严格管理 GPU 资源释放）。
 */
export class LampPreviewEngine {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls

  private readonly rootGroup = new THREE.Group()
  private readonly frameGroup = new THREE.Group()
  private readonly layersGroup = new THREE.Group()
  private readonly warmLight: THREE.PointLight

  private layerNodes: LayerNode[] = []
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
    this.renderer.toneMappingExposure = 1.12
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color('#14100e')

    this.camera = new THREE.PerspectiveCamera(
      36,
      (container.clientWidth || 640) / Math.max(container.clientHeight || 480, 1),
      0.05,
      40,
    )
    this.camera.position.set(0.18, 0.12, 2.75)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.075
    this.controls.enablePan = false
    this.controls.minDistance = 1.15
    this.controls.maxDistance = 5.4

    // 柔和工作室展台照明（不盖过纸雕灯内部背光）
    this.scene.add(new THREE.HemisphereLight(0xffe8cc, 0x2a1c16, 0.72))
    const rim = new THREE.DirectionalLight(0xfff1dc, 0.95)
    rim.position.set(2.2, 2.8, 3.0)
    this.scene.add(rim)
    const backRim = new THREE.DirectionalLight(0x8aa8dc, 0.35)
    backRim.position.set(-2.4, 1.5, -2.0)
    this.scene.add(backRim)

    this.warmLight = new THREE.PointLight(0xffb562, 1.4, 4.5, 1.6)
    this.warmLight.position.set(0, 0, -0.15)
    this.rootGroup.add(this.warmLight)

    this.rootGroup.add(this.frameGroup)
    this.rootGroup.add(this.layersGroup)
    this.scene.add(this.rootGroup)

    this.resizeObserver = new ResizeObserver(() => this.handleResize())
    this.resizeObserver.observe(container)

    this.loop()
  }

  /** 设置是否处于 Z 轴炸开层叠预览状态 */
  setExploded(exploded: boolean): void {
    this.explodedTarget = exploded ? 1 : 0
    if (exploded) {
      // 自动稍微偏转视角以便观察纵深层叠
      this.camera.position.set(1.45, 0.42, 2.55)
    } else {
      this.camera.position.set(0.12, 0.08, 2.65)
    }
  }

  /** 设置是否轻柔左右摇曳展示立体视差 */
  setAutoSwing(enabled: boolean): void {
    this.autoRotate = enabled
  }

  /** 导出当前 3D 预览画幅 PNG */
  capturePng(): string {
    this.renderer.render(this.scene, this.camera)
    return this.renderer.domElement.toDataURL('image/png')
  }

  /** 根据最新纸雕灯配置重建 3D 实体相框与所有 Z 轴光学图层 */
  async updateLamp(lamp: PaperCutLamp): Promise<void> {
    const version = ++this.buildVersion
    const ratio = Math.max(0.45, Math.min(2.2, lamp.aspectRatio || 1))
    const boxW = ratio >= 1 ? 1.42 : 1.42 * ratio
    const boxH = ratio >= 1 ? 1.42 / ratio : 1.42

    const texMax = 560
    const texW = ratio >= 1 ? texMax : Math.max(160, Math.round(texMax * ratio))
    const texH = ratio >= 1 ? Math.max(160, Math.round(texMax / ratio)) : texMax

    const { lighting } = lamp
    const visibleLayers = lamp.layers.filter((l) => l.visible)
    const total = visibleLayers.length

    // 异步并行准备所有纸层贴图（渲染特种纸纤维 + 切面溢光 + 透光衰减）
    const backCanvas = renderBackplateCanvas(lighting, texW, texH, 1.0)
    const bgCanvas = renderBackgroundDecorationCanvas(lamp.background, texW, texH)
    const fgMask = renderForegroundMaskCanvas(lamp.foreground, texW, texH)

    const layerCanvases = await Promise.all(
      visibleLayers.map((layer, idx) =>
        renderPaperLayerCanvas(layer.maskDataUrl, idx, total, lighting, texW, texH, layer.translucency, 1.0),
      ),
    )
    const fgCanvas = fgMask
      ? await renderPaperLayerCanvas(fgMask, total, total + 1, lighting, texW, texH, 0.85, 1.0)
      : null

    if (this.disposed || version !== this.buildVersion) return

    // 清理旧模型
    this.clearGroup(this.layersGroup)
    this.clearGroup(this.frameGroup)
    this.layerNodes = []

    // 计算真实物理层间距
    const baseGap = 0.024 * lighting.layerSpacing
    const explodedGap = 0.165
    const slotCount = total + (bgCanvas ? 1 : 0) + (fgCanvas ? 1 : 0) + 1
    const boxDepth = Math.max(0.18, slotCount * baseGap + 0.08)

    const makeTex = (c: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      tex.needsUpdate = true
      return tex
    }

    let zIndex = 0
    const pushLayerNode = (group: THREE.Group, isFrameBack = false) => {
      const baseZ = -boxDepth * 0.5 + 0.028 + zIndex * baseGap
      const explodedZ = (zIndex - slotCount * 0.45) * explodedGap
      group.position.z = THREE.MathUtils.lerp(baseZ, explodedZ, this.explodedCurrent)
      if (isFrameBack) {
        this.layersGroup.add(group)
      } else {
        this.layersGroup.add(group)
      }
      this.layerNodes.push({ group, baseZ, explodedZ })
      zIndex++
    }

    // 1. 背板与主光源层
    const backGroup = new THREE.Group()
    const backTex = makeTex(backCanvas)
    const backMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(boxW, boxH),
      new THREE.MeshBasicMaterial({ map: backTex, side: THREE.DoubleSide }),
    )
    backGroup.add(backMesh)
    pushLayerNode(backGroup, true)

    // 2. 可选背景装饰层（星空 / 精致烟花）
    if (bgCanvas) {
      const bgGroup = new THREE.Group()
      const bgTex = makeTex(bgCanvas)
      const bgMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshBasicMaterial({
          map: bgTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      bgGroup.add(bgMesh)
      pushLayerNode(bgGroup)
    }

    // 投影偏移（依据点光源方向）
    const shOffX = lighting.pointKind !== 'none' ? (0.5 - lighting.pointX) * 0.022 * lighting.layerSpacing : 0
    const shOffY = lighting.pointKind !== 'none' ? (0.5 - lighting.pointY) * 0.022 * lighting.layerSpacing - 0.008 : -0.01

    // 3. 逐层剪纸实体 + 层间投影面 +（可选）夹层发光片
    for (let idx = 0; idx < total; idx++) {
      // 夹层发光模式：在选中纸层正下方插入独立发光膜
      if (
        lighting.mode === 'interlayer' &&
        idx === Math.max(0, Math.min(total - 1, lighting.activeInterLayerIndex))
      ) {
        const emitGroup = new THREE.Group()
        const emitCanvas = renderInterLayerEmitterCanvas(lighting, texW, texH, 1.0)
        const emitTex = makeTex(emitCanvas)
        const emitMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(boxW * 0.99, boxH * 0.99),
          new THREE.MeshBasicMaterial({
            map: emitTex,
            transparent: true,
            opacity: 0.88,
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

      // 投影背衬层（投射到后一层上的柔和阴影，呈现物理厚度感）
      if (lighting.shadowDepth > 0.05) {
        const shadowMat = new THREE.MeshBasicMaterial({
          map: tex,
          color: 0x050308,
          transparent: true,
          opacity: Math.min(0.62, (0.24 + (idx / Math.max(1, total)) * 0.34) * lighting.shadowDepth),
          depthWrite: false,
          side: THREE.DoubleSide,
        })
        const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(boxW, boxH), shadowMat)
        shadowMesh.position.set(shOffX, shOffY, -0.009)
        layerGroup.add(shadowMesh)
      }

      // 纸张实体（微薄双层叠加营造真实纸张切面厚度）
      const paperMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex,
        emissiveIntensity: 0.72,
        transparent: true,
        alphaTest: 0.04,
        roughness: 0.88,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
      const frontMesh = new THREE.Mesh(new THREE.PlaneGeometry(boxW, boxH), paperMat)
      layerGroup.add(frontMesh)

      const backThicknessMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshBasicMaterial({
          map: tex,
          color: 0xffd296,
          transparent: true,
          opacity: 0.35 * lighting.rimLightIntensity,
          alphaTest: 0.05,
          side: THREE.DoubleSide,
        }),
      )
      backThicknessMesh.position.z = -0.0028
      layerGroup.add(backThicknessMesh)

      pushLayerNode(layerGroup)
    }

    // 4. 可选前景帧景装饰层
    if (fgCanvas) {
      const fgGroup = new THREE.Group()
      const fgTex = makeTex(fgCanvas)
      const fgShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshBasicMaterial({
          map: fgTex,
          color: 0x040206,
          transparent: true,
          opacity: Math.min(0.7, 0.52 * lighting.shadowDepth),
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      fgShadow.position.set(shOffX * 1.2, shOffY * 1.2, -0.01)
      fgGroup.add(fgShadow)

      const fgMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW, boxH),
        new THREE.MeshStandardMaterial({
          map: fgTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveMap: fgTex,
          emissiveIntensity: 0.45,
          transparent: true,
          alphaTest: 0.04,
          roughness: 0.9,
          side: THREE.DoubleSide,
        }),
      )
      fgGroup.add(fgMesh)
      pushLayerNode(fgGroup)
    }

    // 5. 构建与画幅长宽比自适应的高级感立体相框
    this.buildFrame(boxW, boxH, boxDepth, lamp.frameColor)

    // 同步内部环境暖光色温
    this.warmLight.color.set(
      lighting.areaStyle === 'solid' ? lighting.areaColor : lighting.areaGradientBottom,
    )
    this.warmLight.intensity = 1.2 * lighting.areaIntensity
  }

  /** 构建黑/棕/白三色高端立体木质/哑光相框与背壳 */
  private buildFrame(boxW: number, boxH: number, boxDepth: number, colorKey: LampFrameColor): void {
    const finish = FRAME_FINISH_PALETTE[colorKey]
    const barThick = 0.072
    const totalDepth = boxDepth + 0.05

    const woodTex =
      colorKey === 'walnut'
        ? createWoodTextures(
            {
              base: '#5a3622',
              dark: 'rgba(26, 12, 5, 0.34)',
              light: 'rgba(155, 108, 68, 0.2)',
            },
            601,
          )
        : colorKey === 'obsidian'
          ? createWoodTextures(
              {
                base: '#1e1c1b',
                dark: 'rgba(6, 5, 5, 0.4)',
                light: 'rgba(62, 58, 54, 0.16)',
              },
              602,
            )
          : createWoodTextures(
              {
                base: '#ece5d8',
                dark: 'rgba(195, 182, 162, 0.18)',
                light: 'rgba(255, 252, 246, 0.25)',
              },
              603,
            )

    const outerMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(finish.baseHex),
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: colorKey === 'ivory' ? 0.004 : 0.01,
      roughness: finish.roughness,
      metalness: colorKey === 'obsidian' ? 0.12 : 0.04,
    })

    const innerLipMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(finish.innerHex),
      roughness: 0.65,
      metalness: 0.05,
    })

    const addBar = (w: number, h: number, d: number, x: number, y: number, z: number, mat = outerMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z)
      this.frameGroup.add(m)
    }

    // 四周主框体
    addBar(boxW + barThick * 2, barThick, totalDepth, 0, boxH / 2 + barThick / 2, 0)
    addBar(boxW + barThick * 2, barThick, totalDepth, 0, -boxH / 2 - barThick / 2, 0)
    addBar(barThick, boxH, totalDepth, -boxW / 2 - barThick / 2, 0, 0)
    addBar(barThick, boxH, totalDepth, boxW / 2 + barThick / 2, 0, 0)

    // 精致内沿压线（增添博物馆级装裱层次）
    const lip = 0.016
    const frontZ = totalDepth / 2 - 0.008
    addBar(boxW + lip * 2, lip, 0.018, 0, boxH / 2 + lip / 2, frontZ, innerLipMat)
    addBar(boxW + lip * 2, lip, 0.018, 0, -boxH / 2 - lip / 2, frontZ, innerLipMat)
    addBar(lip, boxH, 0.018, -boxW / 2 - lip / 2, 0, frontZ, innerLipMat)
    addBar(lip, boxH, 0.018, boxW / 2 + lip / 2, 0, frontZ, innerLipMat)

    // 封闭背板外壳
    addBar(boxW + barThick * 1.8, boxH + barThick * 1.8, 0.018, 0, 0, -totalDepth / 2 - 0.006, innerLipMat)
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

    // 平滑插值展开/合拢 Z 轴层叠
    if (Math.abs(this.explodedCurrent - this.explodedTarget) > 0.001) {
      this.explodedCurrent += (this.explodedTarget - this.explodedCurrent) * 0.1
      for (const node of this.layerNodes) {
        node.group.position.z = THREE.MathUtils.lerp(node.baseZ, node.explodedZ, this.explodedCurrent)
      }
      // 展开时稍微淡隐外框以便完整检视每一层结构
      this.frameGroup.position.z = THREE.MathUtils.lerp(0, 0.34, this.explodedCurrent)
    }

    if (this.autoRotate) {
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
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

/**
 * 中式剪纸工作室 3D 场景主引擎（StudioSceneEngine）。
 *
 * 参考概念版 `paper-cut-studio.offline.html` 与参考渲染图的氛围质感，
 * 以高内聚、低耦合的面向对象结构构建可交互的中式非遗工作坊：
 *
 * 工作室与庭院：
 * 1. 【纸雕灯工作台（Workbench）】：中央原木大桌，动态陈列所有已保存的纸雕灯（「做了几个就摆几个」），
 *    每盏灯按真实长宽比、相框材质与多层次光影渲染，并随 24 小时天色平滑自适应亮度；
 * 2. 【窗花剪纸展览墙（Gallery）】：右侧双软木展板 + 黄铜轨道射灯，每件作品框体严格按原图比例自适应，
 *    射灯照度昼夜平稳充足且严格收敛于展墙，绝不破坏纸雕灯的黑夜光影氛围；
 * 3. 【剪纸动起来展板（Animate）】：左侧后墙中式素绫动态展板，自适应排版展示所有 `.gif` 动态剪纸，
 *    通过 `GifFramePlayer` 在 3D 空间内实时播放；
 * 4. 【门外空间入口（Door）】：后墙右侧实木门与黄铜壁灯，点击切换为第三人称庭院漫游。
 */

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { CourtyardWorld } from '../outdoor/CourtyardWorld'
import type { Garden, PickTarget } from '../outdoor/layout'
import { BACK_Z, DOOR, FACADE_Z, WALL_DEPTH, WINDOW } from './StudioCourtyard'
import { contactMap, createShadeFabric, metalReflections, timberUVs } from './StudioSurfaces'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createStudioFrieze } from '../graphics/StudioFrieze'
import { GifFramePlayer } from '../graphics/GifFramePlayer'
import {
  composeLampFrontCanvas,
  renderLanternPanelCanvas,
} from '../graphics/LampCompositor'
import { buildLanternMesh, createLampFrameMaterials } from '../graphics/LanternMeshBuilder'
import { loadImage, maskFromDataUrl, maskToImageData } from '../../lib/mask'
import { renderPaperCutMotifDataUrl } from '../graphics/PaperCutPresets'
import {
  createCorkTextures,
  createCuttingMatTexture,
  createPlasterTextures,
  createRugTextures,
  createSeededRandom,
  createSilkBoardTextures,
  createSoftCircleTexture,
  createWickerTexture,
  getSpecialtyPaperFiberCanvas,
  createWindowGlazeTexture,
  createWoodTextures,
} from '../graphics/ProceduralTextures'
import { loadHtmlImage } from '../input/PatternInputAdapter'
import {
  getLampKind,
  STUDIO_INDOOR_LIGHT_COLOR,
  type AnimatedCutItem,
  type ExhibitionArtwork,
  type PaperCutLamp,
  type StudioZone,
} from '../types'
import { evaluateStudioLighting, type LightingSnapshot } from './DayNightController'

export interface StudioBootProgress {
  percent: number
  stage: string
}

export interface StudioBootInitialState {
  garden?: Garden
  lamps?: PaperCutLamp[]
  exhibitions?: ExhibitionArtwork[]
  animations?: AnimatedCutItem[]
  selectedExhibitionId?: string | null
  activeZone?: StudioZone
  time?: { enabled: boolean; autoCycle: boolean; minutes: number; minutesPerSecond: number }
  outdoor?: { active: boolean; blocked: boolean; placing: boolean }
}

export interface StudioEngineCallbacks {
  onZoneFocus?: (zone: StudioZone) => void
  onLampClick?: (lampId: string) => void
  onExhibitionClick?: (exhibitionId: string) => void
  onGardenPick?: (pick:PickTarget)=>void
  onGardenMessage?: (message:string)=>void
  onDoorClick?: () => void
  onTimeAutoAdvance?: (nextMinutes: number) => void
  onProgress?: (progress: StudioBootProgress) => void
  onReady?: () => void
  /** 俯视桌面剪纸时，3D 切割垫投影到画布容器中的屏幕矩形（用于把 2D 画布直接贴合到桌面垫子上） */
  onPaperSurfaceChange?: (rect: PaperSurfaceRect | null) => void
}

export interface PaperSurfaceRect {
  x: number
  y: number
  width: number
  height: number
}

/** 让出一次浏览器绘制帧，确保加载进度与动画在重任务间隙实时刷新。 */
function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      window.setTimeout(resolve, 0)
    })
  })
}

interface CameraPreset {
  pos: THREE.Vector3
  target: THREE.Vector3
}

interface PlacedLampRuntime {
  id: string
  group: THREE.Group
  frontMats: THREE.MeshBasicMaterial[]
  spillLight: THREE.SpotLight | THREE.PointLight
  baseLightIntensity: number
  phase: number
}

interface AnimatedTileRuntime {
  player: GifFramePlayer
  texture: THREE.CanvasTexture
}

const ROOM_W = 7.6
const ROOM_D = 7.4
const ROOM_H = 3.3
const FRONT_Z = 4.8
const LEFT_X = -3.8
const RIGHT_X = 3.8
const TABLE_W = 2.6
const TABLE_D = 0.98
const TABLE_Y = 0.78
const { left: WIN_X0, right: WIN_X1, sill: WIN_Y0, top: WIN_Y1 } = WINDOW
const WIN_W = WIN_X1 - WIN_X0
const WIN_H = WIN_Y1 - WIN_Y0
const WIN_CX = (WIN_X0 + WIN_X1) / 2
const WIN_CY = (WIN_Y0 + WIN_Y1) / 2
const FRIEZE_WIDTH = 5.6
const PAPER_MAT_CENTER = new THREE.Vector3(-0.6, TABLE_Y + 0.003, -0.23)
const PAPER_MAT_LOCAL_X = 0.02
const PAPER_MAT_LOCAL_Z = 0.12
const PAPER_MAT_WIDTH = 0.88
const PAPER_MAT_DEPTH = 0.44

/** 工作室视角预设 */
const CAMERA_PRESETS: Record<StudioZone, CameraPreset> = {
  overview: { pos: new THREE.Vector3(-0.56, 1.56, 3.74), target: new THREE.Vector3(0.2, 1.38, -1.65) },
  workbench: { pos: new THREE.Vector3(-0.74, 1.44, 1.24), target: new THREE.Vector3(-0.62, 0.92, -0.35) },
  // 垂直俯视桌面：目标位于桌面切割垫中央，进入时按视口自适应相机距离与正上方朝向
  paper: {
    pos: new THREE.Vector3(PAPER_MAT_CENTER.x, PAPER_MAT_CENTER.y + 0.62, PAPER_MAT_CENTER.z),
    target: PAPER_MAT_CENTER.clone(),
  },
  gallery: { pos: new THREE.Vector3(0.88, 1.66, 0.45), target: new THREE.Vector3(3.75, 1.66, -0.15) },
  animate: { pos: new THREE.Vector3(-1.32, 1.66, -0.58), target: new THREE.Vector3(-3.75, 1.66, -1.18) },
  frieze: {
    pos: new THREE.Vector3(WIN_CX, 1.61, FRONT_Z - 4.12),
    target: new THREE.Vector3(WIN_CX, WIN_CY, FRONT_Z - 0.04),
  },
  door: { pos: new THREE.Vector3(1.55, 1.48, -0.15), target: new THREE.Vector3(2.02, 1.32, -2.55) },
}

export class StudioSceneEngine {
  private readonly container: HTMLElement
  private readonly callbacks: StudioEngineCallbacks
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls

  // 核心区域分组（用于射线点击聚焦与动态内容更新）
  private readonly roomGroup = new THREE.Group()
  private readonly workbenchGroup = new THREE.Group()
  private readonly placedLampsGroup = new THREE.Group()
  private readonly galleryGroup = new THREE.Group()
  private readonly galleryDynamicGroup = new THREE.Group()
  private readonly animateBoardGroup = new THREE.Group()
  private readonly animateDynamicGroup = new THREE.Group()
  private readonly doorGroup = new THREE.Group()

  // 共享材质（供动态相框与模型复用）
  private darkWalnutMat!: THREE.MeshStandardMaterial
  private ebonyMat!: THREE.MeshStandardMaterial
  private brassMat!: THREE.MeshStandardMaterial

  // 动态光影与环境引用
  private hemiLight!: THREE.HemisphereLight
  private sunLight!: THREE.DirectionalLight
  private windowFillLight!: THREE.PointLight
  private ceilingBounce!: THREE.PointLight
  private deskSpot!: THREE.SpotLight
  private deskShadeMat!: THREE.MeshStandardMaterial
  private sconceLight!: THREE.SpotLight
  private sconceBulbMat!: THREE.MeshStandardMaterial
  private gallerySpotLights: THREE.SpotLight[] = []
  courtyard: CourtyardWorld | null = null
  private windowGlassMat!: THREE.MeshBasicMaterial
  private dustMat!: THREE.PointsMaterial
  private dustGeo!: THREE.BufferGeometry
  private dustPhases!: Float32Array

  // 动态展品运行时
  private placedLamps: PlacedLampRuntime[] = []
  private animatedTiles: AnimatedTileRuntime[] = []
  private exhibitionTargets = new Map<string, { center: THREE.Vector3; w: number; h: number }>()
  private exhibitionHighlights = new Map<string, THREE.LineSegments>()
  private selectedExhibitionId: string | null = null
  private lampsBuildVersion = 0
  private galleryBuildVersion = 0
  private paperFocusActive = false
  private paperPanX = 0
  private paperPanZ = 0
  private paperZoomDistance = 1.0
  private paperNeedsRender = true
  private activeCutMesh: THREE.Mesh | null = null
  private activeCutMat: THREE.MeshStandardMaterial | null = null
  private defaultActiveCutTex: THREE.Texture | null = null
  private customActiveCutTex: THREE.CanvasTexture | null = null
  private activeCutSyncSeq = 0
  private paperHiddenProps: THREE.Object3D[] = []

  // 相机平滑过渡与时间状态
  private camLerp: {
    startPos: THREE.Vector3
    endPos: THREE.Vector3
    startTarget: THREE.Vector3
    endTarget: THREE.Vector3
    startUp?: THREE.Vector3
    endUp?: THREE.Vector3
    paper?: boolean
    t: number
  } | null = null

  private timeEnabled = true
  private timeAutoCycle = false
  private currentMinutes = 6 * 60 + 38
  private minutesPerSecond = 24
  private lastSnapshot: LightingSnapshot

  private readonly raycaster = new THREE.Raycaster()
  private readonly pointerDown = new THREE.Vector2()
  private readonly clock = new THREE.Timer()
  private readonly tabletopAO = contactMap(TABLE_W, TABLE_D)
  private resizeObserver: ResizeObserver | null = null
  private pointerBound = false
  private booted = false
  private rafId = 0
  private paused = false
  private disposed = false

  constructor(container: HTMLElement, callbacks: StudioEngineCallbacks = {}) {
    this.container = container
    this.callbacks = callbacks

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.fog = new THREE.FogExp2(0x261b14, 0.02)

    const w = container.clientWidth || window.innerWidth
    const h = Math.max(container.clientHeight || window.innerHeight, 1)
    this.camera = new THREE.PerspectiveCamera(53, w / h, 0.08, 60)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.068
    this.controls.maxDistance = 6.8
    this.controls.minDistance = 0.72
    this.controls.maxPolarAngle = Math.PI * 0.56
    // 允许真正接近垂直俯视桌面，实现桌面加工视角
    this.controls.minPolarAngle = Math.PI * 0.03

    this.camera.position.copy(CAMERA_PRESETS.overview.pos)
    this.controls.target.copy(CAMERA_PRESETS.overview.target)
    this.controls.update()
    this.controls.addEventListener('start', () => {
      this.camLerp = null
    })

    this.scene.add(this.roomGroup)
    this.lastSnapshot = evaluateStudioLighting(this.currentMinutes, this.timeEnabled)
  }

  /**
   * 异步分步初始化 3D 工作室场景：
   * 每阶段之间让出浏览器绘制帧，避免主线程锁死导致加载动画无法渲染。
   */
  async boot(initial: StudioBootInitialState = {}): Promise<void> {
    const runStage = async (
      percent: number,
      stage: string,
      work: () => void | Promise<void>,
    ): Promise<boolean> => {
      if (this.disposed) return false
      this.callbacks.onProgress?.({ percent, stage })
      await yieldToPaint()
      if (this.disposed) return false
      await work()
      return !this.disposed
    }

    if (
      !(await runStage(15, '准备基础材质与实木纹理…', () => {
        const walnutTex = createWoodTextures(
          { base: '#775546', dark: 'rgba(28, 14, 6, 0.34)', light: 'rgba(182, 130, 84, 0.18)' },
          44,
          true,
        )
        this.darkWalnutMat = new THREE.MeshStandardMaterial({
          map: walnutTex.map,
          bumpMap: walnutTex.bumpMap,
          bumpScale: 0.003,
          roughness: 0.54,
          metalness: 0.04,
        })
        this.ebonyMat = new THREE.MeshStandardMaterial({
          color: 0x201d1b,
          roughness: 0.45,
          metalness: 0.08,
        })
        this.brassMat = new THREE.MeshStandardMaterial({
          color: 0xbb8849,
          roughness: 0.3,
          metalness: 0.82,
          envMap: metalReflections(),
          envMapIntensity: 1.4,
        })
      }))
    ) {
      return
    }

    if (
      !(await runStage(35, '搭建中式工作坊建筑与后墙长卷…', () => {
        this.buildRoomShell()
        this.buildLatticeWindow()
        this.buildWoodenDoorAndSconce()
      }))
    ) {
      return
    }

    if (
      !(await runStage(56, '布置纸雕工作台、展览墙与动态展板…', () => {
        this.buildWorkbenchAndCraftProps()
        this.buildLeftShelfAndAnimatedBoard()
        this.buildRightExhibitionWall()
        this.buildDust()
        this.roomGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.receiveShadow = true
        })
        this.buildLightingRig()
      }))
    ) {
      return
    }

    if (
      !(await runStage(76, '构建窗外中式剪纸庭院…', () => {
        this.courtyard = new CourtyardWorld(
          this.renderer.domElement,
          (pick) => this.callbacks.onGardenPick?.(pick),
          (msg) => this.callbacks.onGardenMessage?.(msg),
        )
        if (initial.garden) this.courtyard.sync(initial.garden)
        if (initial.outdoor) {
          this.setOutdoor(initial.outdoor.active, initial.outdoor.blocked, initial.outdoor.placing)
        }
      }))
    ) {
      return
    }

    if (
      !(await runStage(92, '同步展品并编译光影着色器…', async () => {
        if (initial.time) {
          this.timeEnabled = initial.time.enabled
          this.timeAutoCycle = initial.time.autoCycle
          this.currentMinutes = ((initial.time.minutes % 1440) + 1440) % 1440
          this.minutesPerSecond = initial.time.minutesPerSecond
        }
        this.lastSnapshot = evaluateStudioLighting(this.currentMinutes, this.timeEnabled)
        this.applyLightingSnapshot(this.lastSnapshot)

        await Promise.all([
          initial.lamps ? this.syncLamps(initial.lamps) : Promise.resolve(),
          initial.exhibitions ? this.syncExhibitions(initial.exhibitions) : Promise.resolve(),
        ])
        if (this.disposed) return
        if (initial.animations) this.syncAnimations(initial.animations)
        if (initial.selectedExhibitionId !== undefined) {
          this.setSelectedExhibition(initial.selectedExhibitionId)
        }
        if (initial.activeZone === 'frieze' || initial.activeZone === 'paper') {
          this.focusZone(initial.activeZone)
        }

        this.clock.connect(document)
        this.bindPointerEvents()
        this.pointerBound = true
        this.resizeObserver = new ResizeObserver(() => this.handleResize())
        this.resizeObserver.observe(this.container)
        this.handleResize()

        // 在加载遮罩淡出前完成首帧着色器编译与渲染
        this.courtyard?.render(this.renderer, this.camera, this.scene)
      }))
    ) {
      return
    }

    this.booted = true
    this.callbacks.onProgress?.({ percent: 100, stage: '工作坊布置完成' })
    if (!this.paused && !this.rafId) {
      this.clock.reset()
      this.rafId = requestAnimationFrame(this.animate)
    }
    requestAnimationFrame(() => {
      if (!this.disposed) this.callbacks.onReady?.()
    })
  }

  /* ==========================================================================
   * 公开控制接口
   * ========================================================================== */

  syncGarden(garden: Garden): void {
    this.courtyard?.sync(garden)
  }

  setOutdoor(active: boolean, blocked: boolean, placing: boolean): void {
    this.controls.enabled = !active
    if (!this.courtyard) return
    if (this.courtyard.active && !active) this.focusZone('overview')
    this.courtyard.setMode(active, blocked, placing)
  }

  /** 清空 OrbitControls 残余旋转/平移/缩放惯性 */
  private clearControlsInertia(): void {
    const controls = this.controls as unknown as {
      _sphericalDelta?: THREE.Spherical
      _panOffset?: THREE.Vector3
      _scale?: number
    }
    controls._sphericalDelta?.set(0, 0, 0)
    controls._panOffset?.set(0, 0, 0)
    if (typeof controls._scale === 'number') controls._scale = 1
  }

  /** 同步 OrbitControls 内部上轴四元数并清空残余惯性，避免切换俯视/返回时视角漂移 */
  private syncControlsOrbitAxis(): void {
    const controls = this.controls as unknown as {
      _quat?: THREE.Quaternion
      _quatInverse?: THREE.Quaternion
    }
    if (controls._quat) {
      controls._quat.setFromUnitVectors(this.camera.up, new THREE.Vector3(0, 1, 0))
    }
    if (controls._quat && controls._quatInverse) {
      controls._quatInverse.copy(controls._quat).invert()
    }
    this.clearControlsInertia()
  }

  /** 切换功能区视角：桌面剪纸采用自然平滑运镜，落点严格标正为正上方俯视 */
  focusZone(zone: StudioZone): void {
    const enteringPaper = zone === 'paper'
    // 点击桌面与状态同步可能连续触发同一次切换，正在飞入时忽略重复调用
    if (enteringPaper && this.paperFocusActive && this.camLerp?.paper) return

    const preset = CAMERA_PRESETS[zone] ?? CAMERA_PRESETS.overview
    const endPos = preset.pos.clone()
    const endTarget = preset.target.clone()
    const leavingPaper = this.paperFocusActive && !enteringPaper

    // 俯视桌面加工时锁定旋转并隐藏桌面杂物，把 3D 自带的切割垫完整露出来
    this.paperFocusActive = enteringPaper
    this.controls.enableRotate = !enteringPaper
    this.placedLampsGroup.visible = !enteringPaper
    for (const obj of this.paperHiddenProps) obj.visible = !enteringPaper
    this.renderer.shadowMap.needsUpdate = true

    if (enteringPaper) {
      this.paperNeedsRender = true
      this.controls.minDistance = 0.24
      const distance = this.computeDefaultPaperDistance()
      this.paperPanX = 0
      this.paperPanZ = 0
      this.paperZoomDistance = distance
      endTarget.copy(PAPER_MAT_CENTER)
      endPos.copy(PAPER_MAT_CENTER).add(new THREE.Vector3(0, distance, 0))
    } else {
      this.controls.minDistance = 0.72
      this.callbacks.onPaperSurfaceChange?.(null)
      if (!leavingPaper) this.camera.up.set(0, 1, 0)
    }
    if (zone === 'frieze') {
      // Fit both ends of the scroll when the studio is in a narrow window.
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2)
      const distance = (FRIEZE_WIDTH + 0.65) / (2 * this.camera.aspect * Math.tan(halfFov))
      endPos.z = Math.max(BACK_Z + 0.7, Math.min(endPos.z, FRONT_Z - distance))
    }

    if (enteringPaper || leavingPaper) {
      this.clearControlsInertia()
      this.camLerp = {
        startPos: this.camera.position.clone(),
        endPos,
        startTarget: this.controls.target.clone(),
        endTarget,
        startUp: this.camera.up.clone(),
        endUp: enteringPaper ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0),
        paper: true,
        t: 0,
      }
      return
    }

    this.camLerp = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      t: 0,
    }
  }

  /** 同步应用桌面剪纸俯视相机的平移与缩放状态 */
  private applyPaperCameraTransform(): void {
    const tx = PAPER_MAT_CENTER.x + this.paperPanX
    const tz = PAPER_MAT_CENTER.z + this.paperPanZ
    this.controls.target.set(tx, PAPER_MAT_CENTER.y, tz)
    this.camera.position.set(tx, PAPER_MAT_CENTER.y + this.paperZoomDistance, tz)
    this.camera.up.set(0, 0, -1)
    this.camera.lookAt(tx, PAPER_MAT_CENTER.y, tz)
    this.camera.updateMatrixWorld()
  }

  /** 计算 3D 切割垫四角在画布容器内的屏幕像素矩形 */
  private computePaperSurfaceRect(): PaperSurfaceRect | null {
    if (!this.paperFocusActive) return null
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (w <= 0 || h <= 0) return null
    this.camera.updateMatrixWorld()
    const halfW = PAPER_MAT_WIDTH / 2
    const halfD = PAPER_MAT_DEPTH / 2
    const pts = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ].map(([dx, dz]) => {
      const v = new THREE.Vector3(PAPER_MAT_CENTER.x + dx, PAPER_MAT_CENTER.y, PAPER_MAT_CENTER.z + dz)
      return v.project(this.camera)
    })
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of pts) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    return {
      x: ((minX + 1) / 2) * w,
      y: ((1 - maxY) / 2) * h,
      width: ((maxX - minX) / 2) * w,
      height: ((maxY - minY) / 2) * h,
    }
  }

  /** 把 3D 切割垫四角投影为画布容器内的屏幕像素矩形并通知上层 */
  private emitPaperSurfaceRect(): void {
    const rect = this.computePaperSurfaceRect()
    if (rect) this.callbacks.onPaperSurfaceChange?.(rect)
  }

  private computeDefaultPaperDistance(): number {
    const w = this.container.clientWidth || window.innerWidth || 1
    const h = this.container.clientHeight || window.innerHeight || 1
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const pxPerMeter = Math.min(
      (w * 0.8) / PAPER_MAT_WIDTH,
      (h * 0.78) / PAPER_MAT_DEPTH,
    )
    return Math.max(0.42, h / (2 * tanHalf * pxPerMeter))
  }

  /** 桌面剪纸模式：将 3D 俯视相机一键复位居中并恢复默认缩放，返回最新切割垫投影矩形 */
  resetPaperView(): PaperSurfaceRect | null {
    if (!this.paperFocusActive || this.camLerp) return null
    this.paperPanX = 0
    this.paperPanZ = 0
    this.paperZoomDistance = this.computeDefaultPaperDistance()
    this.applyPaperCameraTransform()
    this.renderer.render(this.scene, this.camera)
    this.paperNeedsRender = false
    return this.computePaperSurfaceRect()
  }

  /** 将用户当前编辑的活动剪纸图层同步到 3D 工作室桌面切割垫上（返回全景时所见即所得） */
  async syncActivePaper(
    layer: { maskDataUrl: string; paperColor: string; offsetX?: number; offsetY?: number } | null,
  ): Promise<void> {
    const seq = ++this.activeCutSyncSeq
    if (!this.activeCutMat || !this.activeCutMesh) return

    const paperSpan = PAPER_MAT_DEPTH / 1.24
    if (!layer || !layer.maskDataUrl) {
      if (this.defaultActiveCutTex) {
        this.activeCutMat.map = this.defaultActiveCutTex
        this.activeCutMat.needsUpdate = true
      }
      this.activeCutMesh.scale.set(1, 1, 1)
      this.activeCutMesh.position.set(PAPER_MAT_LOCAL_X, TABLE_Y + 0.008, PAPER_MAT_LOCAL_Z)
      return
    }

    try {
      const img = await loadImage(layer.maskDataUrl)
      if (this.disposed || seq !== this.activeCutSyncSeq || !this.activeCutMat || !this.activeCutMesh) {
        return
      }
      const natW = img.naturalWidth || 1024
      const natH = img.naturalHeight || 1024
      const buf = await maskFromDataUrl(layer.maskDataUrl, 512)
      if (this.disposed || seq !== this.activeCutSyncSeq || !this.activeCutMat || !this.activeCutMesh) {
        return
      }
      const canvas = document.createElement('canvas')
      canvas.width = buf.width
      canvas.height = buf.height
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.putImageData(maskToImageData(buf, layer.paperColor), 0, 0)

      const nextTex = new THREE.CanvasTexture(canvas)
      nextTex.colorSpace = THREE.SRGBColorSpace
      nextTex.anisotropy = 4
      nextTex.needsUpdate = true

      const prevCustom = this.customActiveCutTex
      this.customActiveCutTex = nextTex
      this.activeCutMat.map = nextTex
      this.activeCutMat.needsUpdate = true
      prevCustom?.dispose()

      this.activeCutMesh.scale.set(natW / 1024, natH / 1024, 1)
      const ox = ((layer.offsetX ?? 0) / 1024) * paperSpan
      const oy = ((layer.offsetY ?? 0) / 1024) * paperSpan
      this.activeCutMesh.position.set(
        THREE.MathUtils.clamp(PAPER_MAT_LOCAL_X + ox, PAPER_MAT_LOCAL_X - 0.24, PAPER_MAT_LOCAL_X + 0.24),
        TABLE_Y + 0.008,
        THREE.MathUtils.clamp(PAPER_MAT_LOCAL_Z + oy, PAPER_MAT_LOCAL_Z - 0.1, PAPER_MAT_LOCAL_Z + 0.1),
      )
    } catch {
      // 解码失败时静默保留现有贴图
    }
  }

  /** 桌面剪纸模式：同步平移 3D 俯视相机并立即渲染一帧，返回更新后的切割垫屏幕投影矩形（与 2D 纸稿同帧零延迟对齐） */
  panPaperView(deltaScreenX: number, deltaScreenY: number): PaperSurfaceRect | null {
    if (!this.paperFocusActive || this.camLerp) return null
    const h = Math.max(this.container.clientHeight, 1)
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const metersPerPx = (2 * this.paperZoomDistance * tanHalf) / h
    this.paperPanX = THREE.MathUtils.clamp(this.paperPanX - deltaScreenX * metersPerPx, -1.1, 1.1)
    this.paperPanZ = THREE.MathUtils.clamp(this.paperPanZ - deltaScreenY * metersPerPx, -0.65, 0.65)
    this.applyPaperCameraTransform()
    this.renderer.render(this.scene, this.camera)
    this.paperNeedsRender = false
    return this.computePaperSurfaceRect()
  }

  /** 桌面剪纸模式：以鼠标屏幕坐标为锚点同步缩放 3D 俯视相机并立即渲染一帧，返回最新切割垫投影矩形 */
  zoomPaperView(zoomFactor: number, screenX: number, screenY: number): PaperSurfaceRect | null {
    if (!this.paperFocusActive || this.camLerp) return null
    const w = Math.max(this.container.clientWidth, 1)
    const h = Math.max(this.container.clientHeight, 1)
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))

    const oldDist = this.paperZoomDistance
    const nextDist = THREE.MathUtils.clamp(oldDist / zoomFactor, 0.24, 2.2)
    const oldMpp = (2 * oldDist * tanHalf) / h
    const newMpp = (2 * nextDist * tanHalf) / h

    const dxPx = screenX - w / 2
    const dyPx = screenY - h / 2
    const anchorX = PAPER_MAT_CENTER.x + this.paperPanX + dxPx * oldMpp
    const anchorZ = PAPER_MAT_CENTER.z + this.paperPanZ + dyPx * oldMpp

    this.paperZoomDistance = nextDist
    this.paperPanX = THREE.MathUtils.clamp(anchorX - PAPER_MAT_CENTER.x - dxPx * newMpp, -1.1, 1.1)
    this.paperPanZ = THREE.MathUtils.clamp(anchorZ - PAPER_MAT_CENTER.z - dyPx * newMpp, -0.65, 0.65)
    this.applyPaperCameraTransform()
    this.renderer.render(this.scene, this.camera)
    this.paperNeedsRender = false
    return this.computePaperSurfaceRect()
  }

  /** 点击单件窗花展品时，镜头自动 Zoom In 聚焦至该作品正前方 */
  focusExhibitionArtwork(id: string): void {
    const info = this.exhibitionTargets.get(id)
    if (!info) return
    const zoomDist = Math.max(0.88, Math.min(1.55, Math.max(info.w, info.h) * 2.15))
    const endTarget = info.center.clone()
    const endPos = new THREE.Vector3(info.center.x - zoomDist, info.center.y, info.center.z)
    this.camLerp = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      t: 0,
    }
  }

  /** 高亮显示当前选中的展览墙剪纸作品 */
  setSelectedExhibition(id: string | null): void {
    this.selectedExhibitionId = id
    for (const [artId, outline] of this.exhibitionHighlights.entries()) {
      outline.visible = artId === id
    }
  }

  /** 同步 24 小时时间系统配置 */
  setTimeState(enabled: boolean, autoCycle: boolean, minutes: number, minutesPerSecond: number): void {
    this.timeEnabled = enabled
    this.timeAutoCycle = autoCycle
    this.currentMinutes = ((minutes % 1440) + 1440) % 1440
    this.minutesPerSecond = minutesPerSecond
    this.lastSnapshot = evaluateStudioLighting(this.currentMinutes, this.timeEnabled)
    if (this.sunLight && this.courtyard) {
      this.applyLightingSnapshot(this.lastSnapshot)
      if (this.paperFocusActive) {
        this.renderer.shadowMap.needsUpdate = true
        this.paperNeedsRender = true
      }
    }
  }

  /** 同步工作台纸雕灯陈列（「做了几个就摆几个」，同时支持相框式多层纸雕灯与四面中式红纸雕灯笼） */
  async syncLamps(lamps: PaperCutLamp[]): Promise<void> {
    const version = ++this.lampsBuildVersion

    // 预先异步合成每盏灯的光学贴图（相框灯合成前视图，四面灯笼并行渲染四面单层红纸）
    const rendered = await Promise.all(
      lamps.map(async (lamp) => {
        if (getLampKind(lamp) === 'lantern' && lamp.lantern) {
          const panelCanvases = (await Promise.all(
            lamp.lantern.panels.map((p) =>
              renderLanternPanelCanvas(
                p.svgDataUrl ?? p.maskDataUrl,
                lamp.lantern!,
                360,
                540,
                1.0,
              ),
            ),
          )) as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
          return { lamp, kind: 'lantern' as const, panelCanvases }
        }
        return {
          lamp,
          kind: 'shadowbox' as const,
          canvas: await composeLampFrontCanvas(lamp, 512, 1.0),
        }
      }),
    )

    if (this.disposed || version !== this.lampsBuildVersion) return

    this.clearObject3D(this.placedLampsGroup)
    this.placedLamps = []

    this.tabletopAO.restoreBase()
    const count = rendered.length
    if (count === 0) {
      if (this.sunLight) this.sunLight.shadow.needsUpdate = true
      return
    }

    // 在工作台上优雅排布 1 ~ N 盏纸雕灯（避开右侧台灯与中央切割垫，错落有致）
    const slotPresets: Array<{ x: number; z: number; rotY: number }> = [
      { x: -0.92, z: 0.02, rotY: 0.48 },
      { x: -0.42, z: -0.24, rotY: 0.1 },
      { x: 0.12, z: -0.25, rotY: -0.08 },
      { x: -0.96, z: -0.28, rotY: 0.34 },
      { x: 0.48, z: -0.22, rotY: -0.22 },
      { x: -0.24, z: 0.16, rotY: 0.08 },
    ]

    rendered.forEach((entry, idx) => {
      const { lamp } = entry
      const slot =
        slotPresets[idx] ?? {
          x: -0.95 + (idx % 5) * 0.44,
          z: -0.26 + Math.floor(idx / 5) * 0.24,
          rotY: (idx % 2 === 0 ? 1 : -1) * 0.14,
        }

      if (entry.kind === 'lantern' && lamp.lantern) {
        const lanternCfg = lamp.lantern
        const panelW = count > 3 ? 0.155 : 0.185
        const panelH = panelW * 1.5
        const built = buildLanternMesh({
          panelCanvases: entry.panelCanvases,
          frameColor: lamp.frameColor,
          lantern: lanternCfg,
          panelWidth: panelW,
          panelHeight: panelH,
          castShadow: true,
          emissiveScale: this.lastSnapshot.lampEmissiveScale,
          userData: { hotspot: 'workbench', lampId: lamp.id },
        })

        this.tabletopAO.shade(slot.x, -slot.z, panelW + 0.04, panelW + 0.04, 0.026, 0.91)
        const lampGroup = built.group
        lampGroup.position.set(slot.x, TABLE_Y, slot.z)
        lampGroup.rotation.y = slot.rotY

        // 360° 向四周柔和洒出的灯笼暖光（默认与室内灯光同色，随用户调节发光颜色与亮度实时变化）
        const baseIntensity =
          (count > 2 ? 0.58 : 0.85) * Math.max(0.2, Math.min(2.0, lanternCfg.glowIntensity))
        const glowLight = new THREE.PointLight(
          new THREE.Color(lanternCfg.glowColor || STUDIO_INDOOR_LIGHT_COLOR),
          baseIntensity * this.lastSnapshot.lampAdaptiveIntensity,
          2.35,
          1.7,
        )
        glowLight.position.set(0, built.totalHeight * 0.5, 0)
        lampGroup.add(glowLight)

        this.placedLampsGroup.add(lampGroup)
        this.placedLamps.push({
          id: lamp.id,
          group: lampGroup,
          frontMats: [...built.panelMats, ...built.fretGlowMats],
          spillLight: glowLight,
          baseLightIntensity: baseIntensity,
          phase: idx * 1.9,
        })
        return
      }

      const canvas = entry.canvas
      const ratio = Math.max(0.5, Math.min(2.0, lamp.aspectRatio || 1))
      const maxDim = count > 3 ? 0.31 : 0.37
      const w = ratio >= 1 ? maxDim : maxDim * ratio
      const h = ratio >= 1 ? maxDim / ratio : maxDim
      const d = 0.095
      this.tabletopAO.shade(slot.x, -slot.z, w + 0.07, d + 0.03, 0.018, 0.95)
      const bar = 0.022

      const lampGroup = new THREE.Group()
      lampGroup.position.set(slot.x, TABLE_Y, slot.z)
      lampGroup.rotation.y = slot.rotY
      lampGroup.userData.hotspot = 'workbench'
      lampGroup.userData.lampId = lamp.id

      const { outerMat: frameMat, trimMat: frameTrimMat } = createLampFrameMaterials(
        lamp.frameColor,
        200 + idx,
      )

      // 底座小木脚 + 四周自适应比例灯框 + 背壳
      const cy = h / 2 + bar + 0.008
      this.addBox(lampGroup, w + bar * 2 + 0.016, 0.014, d + 0.02, frameTrimMat, 0, 0.007, 0)
      this.addBox(lampGroup, w + bar * 2, bar, d, frameMat, 0, cy + h / 2 + bar / 2, 0)
      this.addBox(lampGroup, w + bar * 2, bar, d, frameMat, 0, cy - h / 2 - bar / 2, 0)
      this.addBox(lampGroup, bar, h, d, frameMat, -w / 2 - bar / 2, cy, 0)
      this.addBox(lampGroup, bar, h, d, frameMat, w / 2 + bar / 2, cy, 0)
      this.addBox(lampGroup, w + bar * 1.4, h + bar * 1.4, 0.012, frameMat, 0, cy, -d / 2 + 0.006)

      // 正面发光纸雕画面（使用 MeshBasicMaterial 与单独预览引擎一致，避免被自身溢光及环境光重复叠加导致过曝）
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      tex.needsUpdate = true

      const frontMat = new THREE.MeshBasicMaterial({
        map: tex,
        color: new THREE.Color().setScalar(this.lastSnapshot.lampEmissiveScale),
      })
      const frontPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), frontMat)
      frontPlane.position.set(0, cy, d / 2 - 0.014)
      frontPlane.userData.hotspot = 'workbench'
      frontPlane.userData.lampId = lamp.id
      lampGroup.add(frontPlane)

      // 向前柔和溢出的暖色散射聚光（仅照亮前方工作台木面与周边剪纸，避免反向直射灯箱画面或烤白桌底）
      const lightColor =
        lamp.lighting.areaStyle === 'solid'
          ? lamp.lighting.areaColor
          : lamp.lighting.areaStyle === 'gradient'
            ? lamp.lighting.areaGradientBottom
            : lamp.lighting.areaBandColors[2]
      const baseIntensity =
        (count > 2 ? 0.55 : 0.82) * Math.max(0.45, Math.min(1.35, lamp.lighting.areaIntensity))
      const spill = new THREE.SpotLight(
        new THREE.Color(lightColor),
        baseIntensity * this.lastSnapshot.lampAdaptiveIntensity,
        2.3,
        Math.PI * 0.44,
        0.92,
        1.8,
      )
      spill.position.set(0, cy, d / 2 + 0.025)
      spill.target.position.set(0, -0.06, d / 2 + 0.58)
      lampGroup.add(spill)
      lampGroup.add(spill.target)

      this.placedLampsGroup.add(lampGroup)
      this.placedLamps.push({
        id: lamp.id,
        group: lampGroup,
        frontMats: [frontMat],
        spillLight: spill,
        baseLightIntensity: baseIntensity,
        phase: idx * 1.9,
      })
    })
    if (this.sunLight) this.sunLight.shadow.needsUpdate = true
    this.renderer.shadowMap.needsUpdate = true
  }

  /** 同步窗花剪纸展览墙（每件剪纸的框体严格随原图长宽比自适应调整，并支持点击单幅特写修改） */
  async syncExhibitions(items: ExhibitionArtwork[]): Promise<void> {
    const version = ++this.galleryBuildVersion

    const loaded = await Promise.all(
      items.map(async (item) => {
        try {
          const img = await loadHtmlImage(item.imageDataUrl)
          return { item, img }
        } catch {
          return null
        }
      }),
    )
    if (this.disposed || version !== this.galleryBuildVersion) return

    this.clearObject3D(this.galleryDynamicGroup)
    this.exhibitionTargets.clear()
    this.exhibitionHighlights.clear()

    const valid = loaded.filter((v): v is { item: ExhibitionArtwork; img: HTMLImageElement } => v !== null)
    const board1Items = valid.filter((_, i) => i % 2 === 0)
    const board2Items = valid.filter((_, i) => i % 2 === 1)

    this.layoutExhibitionBoard(-1.18, board1Items)
    this.layoutExhibitionBoard(0.92, board2Items)
    if (this.sunLight) this.sunLight.shadow.needsUpdate = true
    this.renderer.shadowMap.needsUpdate = true
  }

  /** 同步「剪纸动起来」展板（自适应排版展示 GIF 动图，并在 3D 中实时逐帧更新） */
  syncAnimations(items: AnimatedCutItem[]): void {
    for (const tile of this.animatedTiles) {
      tile.player.dispose()
      tile.texture.dispose()
    }
    this.animatedTiles = []
    this.clearObject3D(this.animateDynamicGroup)

    const count = items.length
    if (count === 0) return

    // 展板有效内框：宽 1.66m × 高 1.18m，依据数量与每张图宽高比自适应分排布局
    const innerW = 1.56
    const innerH = 1.06
    const rows = count <= 2 ? 1 : count <= 6 ? 2 : 3
    const gap = 0.06
    const rowH = (innerH - gap * (rows - 1)) / rows

    const perRow = Math.ceil(count / rows)
    for (let r = 0; r < rows; r++) {
      const rowItems = items.slice(r * perRow, (r + 1) * perRow)
      if (rowItems.length === 0) continue

      const sumAspect = rowItems.reduce((acc, it) => acc + Math.max(0.5, Math.min(2.0, it.aspectRatio || 1)), 0)
      const availW = innerW - gap * (rowItems.length - 1)
      const hFit = Math.min(rowH, availW / Math.max(sumAspect, 0.5))
      const totalRowW = sumAspect * hFit + gap * (rowItems.length - 1)

      let cursorX = -totalRowW / 2
      const rowCenterY = innerH / 2 - r * (rowH + gap) - rowH / 2

      for (const item of rowItems) {
        const aspect = Math.max(0.5, Math.min(2.0, item.aspectRatio || 1))
        const w = hFit * aspect
        const h = hFit
        const cx = cursorX + w / 2
        cursorX += w + gap

        const player = new GifFramePlayer(item, 280)
        const tex = new THREE.CanvasTexture(player.canvas)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = 4
        tex.needsUpdate = true

        // 细金木镶边画框（严格随 GIF 宽高比自适应）
        const ft = 0.016
        this.addBox(this.animateDynamicGroup, w + ft * 2, h + ft * 2, 0.014, this.darkWalnutMat, cx, rowCenterY, 0.018, false, true)
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshStandardMaterial({
            map: tex,
            emissive: new THREE.Color('#fff5e4'),
            emissiveMap: tex,
            emissiveIntensity: 0.34,
            roughness: 0.7,
          }),
        )
        mesh.position.set(cx, rowCenterY, 0.027)
        mesh.userData.hotspot = 'animate'
        this.animateDynamicGroup.add(mesh)

        this.animatedTiles.push({ player, texture: tex })
      }
    }
  }

  /** 暂停/恢复主工作室渲染循环（切走步骤或打开纸雕灯弹窗时彻底停止 rAF，做到零占用休眠） */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return
    this.paused = paused
    if (paused) {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId)
        this.rafId = 0
      }
    } else if (this.booted && !this.disposed) {
      this.clock.reset() // 清空暂停期间累积的 dt，避免动画跳帧
      this.handleResize()
      if (!this.rafId) {
        this.rafId = requestAnimationFrame(this.animate)
      }
    }
  }

  /** 截取当前工作室全画幅高清 PNG */
  captureScreenshot(): string {
    this.courtyard?.render(this.renderer, this.camera, this.scene)
    return this.renderer.domElement.toDataURL('image/png')
  }

  /* ==========================================================================
   * 室内建筑与中式氛围搭建
   * ========================================================================== */

  private addBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true,
    recv = true,
  ): THREE.Mesh {
    const timber = mat === this.darkWalnutMat || mat.userData.timber
    const geometry = timber && Math.min(w, h, d) >= 0.026
      ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.005, Math.min(w, h, d) * 0.1))
      : new THREE.BoxGeometry(w, h, d)
    if (timber) timberUVs(geometry, mat === this.darkWalnutMat || mat.userData.vertical)
    const mesh = new THREE.Mesh(geometry, mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = cast
    mesh.receiveShadow = recv
    parent.add(mesh)
    return mesh
  }

  private buildRoomShell(): void {
    const plaster = createPlasterTextures()
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xf9f5f3,
      map: plaster.map,
      bumpMap: plaster.bumpMap,
      bumpScale: 0.003,
      roughness: 0.94,
      shadowSide: THREE.DoubleSide,
    })

    const floorTex = createWoodTextures(
      {
        base: '#ae8055',
        tones: ['#a67e60', '#9c7356', '#b68866', '#865f46', '#a97a59', '#b68b69'],
        dark: 'rgba(54, 30, 14, 0.24)',
        light: 'rgba(242, 204, 152, 0.16)',
      },
      11,
      false,
      11,
    )
    floorTex.map.repeat.set(3.2, 4.0)
    floorTex.bumpMap.repeat.set(3.2, 4.0)
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.59,
      metalness: 0.03,
    })

    const ceilingTex = createWoodTextures(
      {
        base: '#9b714e',
        tones: ['#956c50', '#875f47', '#996f54', '#80593f', '#90684e'],
        dark: 'rgba(42, 24, 12, 0.28)',
        light: 'rgba(225, 182, 134, 0.16)',
      },
      22,
      false,
      10,
    )
    ceilingTex.map.repeat.set(2.8, 2.8)
    ceilingTex.bumpMap.repeat.set(2.8, 2.8)
    const ceilingMat = new THREE.MeshStandardMaterial({
      map: ceilingTex.map,
      bumpMap: ceilingTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.72,
      metalness: 0.02,
      shadowSide: THREE.DoubleSide,
    })

    const beamTex = createWoodTextures(
      { base: '#785747', dark: 'rgba(34, 18, 9, 0.30)', light: 'rgba(212, 166, 118, 0.18)' },
      33,
    )
    beamTex.map.repeat.set(2.4, 1)
    const beamMat = new THREE.MeshStandardMaterial({
      map: beamTex.map,
      bumpMap: beamTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.68,
      shadowSide: THREE.DoubleSide,
      metalness: 0.03,
    })

    beamMat.userData.timber = true
    const midZ = (BACK_Z + FRONT_Z) / 2
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 0, midZ)
    floor.receiveShadow = true
    const floorAO = contactMap(ROOM_W, ROOM_D)
    floorAO.edges()
    floorAO.shade(-0.56, midZ + 0.22, 3.48, 2.41, 0.022, 0.74)
    floorAO.shade(LEFT_X + 0.34, midZ - 0.5, 0.65, 2.12, 0.12, 0.73)
    floorAO.apply(floor)
    this.roomGroup.add(floor)

    // 实心屋顶与裸露中式实木屋梁
    const ceiling = this.addBox(this.roomGroup, ROOM_W + 0.6, 0.24, ROOM_D + 0.8, ceilingMat, 0, ROOM_H + 0.12, midZ - 0.15)
    const beamXs = [-3.68, -2.56, -1.44, -0.32, 0.8, 1.92, 3.04, 3.68]
    const ceilingAO = contactMap(ROOM_W + 0.6, ROOM_D + 0.8)
    ceilingAO.edges()
    for (const x of beamXs) ceilingAO.shade(x, 0, 0.22, ROOM_D + 0.8, 0.085, 0.8)
    ceilingAO.apply(ceiling, 0, 0, true)
    beamXs.forEach((bx, idx) => {
      const isEdge = idx === 0 || idx === beamXs.length - 1
      const bh = isEdge ? 0.2 : 0.21
      this.addBox(this.roomGroup, isEdge ? 0.16 : 0.15, bh, ROOM_D + 0.08, beamMat, bx, ROOM_H - bh / 2, midZ)
    })
    this.addBox(this.roomGroup, ROOM_W, 0.17, 0.14, beamMat, 0, ROOM_H - 0.085, BACK_Z + 0.07)

    // 左、右、前墙面
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat.clone())
    leftWall.rotation.y = Math.PI / 2
    leftWall.position.set(LEFT_X, ROOM_H / 2, midZ)
    leftWall.receiveShadow = true
    leftWall.castShadow = true
    const leftAO = contactMap(ROOM_D, ROOM_H)
    leftAO.edges()
    leftAO.shade(1.26 + midZ, 0.04, 1.88, 1.4, 0.048, 0.78)
    leftAO.apply(leftWall)
    this.roomGroup.add(leftWall)

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat.clone())
    rightWall.rotation.y = -Math.PI / 2
    rightWall.position.set(RIGHT_X, ROOM_H / 2, midZ)
    rightWall.receiveShadow = true
    rightWall.castShadow = true
    const rightAO = contactMap(ROOM_D, ROOM_H)
    rightAO.edges()
    for (const z of [-1.18, 0.92]) rightAO.shade(z - midZ, -0.04, 1.83, 1.64, 0.05, 0.82)
    rightAO.apply(rightWall)
    this.roomGroup.add(rightWall)

    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat.clone())
    frontWall.rotation.y = Math.PI
    frontWall.position.set(0, ROOM_H / 2, FRONT_Z)
    this.roomGroup.add(frontWall)
    this.buildWallFrieze(frontWall)

    // A single plaster shell prevents light leaking through seams at the jambs.
    const backAO = contactMap(ROOM_W, ROOM_H)
    backAO.edges()
    backAO.shade(WIN_CX, WIN_CY - ROOM_H / 2 - 0.03, WIN_W + 0.16, WIN_H + 0.19, 0.053, 0.61)
    backAO.shade(DOOR.x, DOOR.height / 2 - ROOM_H / 2, DOOR.width + 0.18, DOOR.height + 0.18, 0.052, 0.68)
    const jambL = DOOR.x - DOOR.width / 2
    const jambR = DOOR.x + DOOR.width / 2
    const outline = new THREE.Shape()
    outline.moveTo(LEFT_X, 0)
    outline.lineTo(jambL, 0)
    outline.lineTo(jambL, DOOR.height)
    outline.lineTo(jambR, DOOR.height)
    outline.lineTo(jambR, 0)
    outline.lineTo(RIGHT_X, 0)
    outline.lineTo(RIGHT_X, ROOM_H)
    outline.lineTo(LEFT_X, ROOM_H)
    outline.closePath()
    const opening = new THREE.Path()
    opening.moveTo(WIN_X0, WIN_Y0)
    opening.lineTo(WIN_X0, WIN_Y1)
    opening.lineTo(WIN_X1, WIN_Y1)
    opening.lineTo(WIN_X1, WIN_Y0)
    opening.closePath()
    outline.holes.push(opening)
    const shell = new THREE.ExtrudeGeometry(outline, { depth: WALL_DEPTH, bevelEnabled: false })
    const uv = shell.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / ROOM_W, uv.getY(i) / ROOM_H)
    }
    const rear = new THREE.Mesh(shell, wallMat)
    rear.position.z = FACADE_Z
    rear.castShadow = true
    backAO.apply(rear, 0, -ROOM_H / 2)
    this.roomGroup.add(rear)

    // 深胡桃木踢脚线在门框处收口
    const BASE_H = 0.11
    for (const [a, b] of [[LEFT_X, jambL - 0.07], [jambR + 0.07, RIGHT_X]]) {
      this.addBox(this.roomGroup, b - a, BASE_H, 0.03, this.darkWalnutMat, (a + b) / 2, BASE_H / 2, BACK_Z + 0.015, false)
    }
    this.addBox(this.roomGroup, 0.03, BASE_H, ROOM_D, this.darkWalnutMat, LEFT_X + 0.015, BASE_H / 2, midZ, false, true)
    this.addBox(this.roomGroup, 0.03, BASE_H, ROOM_D, this.darkWalnutMat, RIGHT_X - 0.015, BASE_H / 2, midZ, false, true)
  }

  /** 窗对面的横幅固定在室内墙上，院内透窗时直接渲染同一个物件。 */
  private buildWallFrieze(wall: THREE.Mesh): void {
    const mount = new THREE.Group()
    mount.name = '喜上眉梢'
    const width = FRIEZE_WIDTH
    const height = width / 4
    // The wall faces -Z, so its local horizontal axis points toward -X.
    mount.position.set(-WIN_CX, WIN_CY - ROOM_H / 2, 0.018)
    wall.add(mount)

    const ao = contactMap(ROOM_W, ROOM_H)
    ao.edges()
    ao.shade(mount.position.x, mount.position.y - 0.025, width + 0.22, height + 0.16, 0.042, 0.48)
    ao.apply(wall)

    const fiber = new THREE.CanvasTexture(getSpecialtyPaperFiberCanvas())
    fiber.wrapS = fiber.wrapT = THREE.RepeatWrapping
    fiber.repeat.set(12, 3)
    const paper = new THREE.MeshStandardMaterial({
      color: 0xffefd2, roughness: 0.97, bumpMap: fiber, bumpScale: 0.0006,
    })
    this.addBox(mount, width + 0.2, height + 0.16, 0.022, paper, 0, 0, 0, false)
    const art = new THREE.CanvasTexture(createStudioFrieze())
    art.colorSpace = THREE.SRGBColorSpace
    art.anisotropy = 8
    const cut = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshStandardMaterial({
        map: art, alphaTest: 0.45, alphaToCoverage: true,
        roughness: 0.92, bumpMap: fiber, bumpScale: 0.0008,
      }),
    )
    cut.position.z = 0.015
    mount.add(cut)

    for (const sign of [-1, 1]) {
      const y = sign * (height / 2 + 0.1)
      const x = sign * (width / 2 + 0.12)
      this.addBox(mount, width + 0.29, 0.05, 0.054, this.darkWalnutMat, 0, y, 0)
      this.addBox(mount, 0.05, height + 0.16, 0.054, this.darkWalnutMat, x, 0, 0)
      this.addBox(mount, width + 0.18, 0.009, 0.01, this.brassMat, 0, y - sign * 0.029, 0.014, false)
      this.addBox(mount, 0.009, height + 0.15, 0.01, this.brassMat, x - sign * 0.029, 0, 0.014, false)
    }
  }

  private buildLatticeWindow(): void {
    const windowGroup = new THREE.Group()
    this.roomGroup.add(windowGroup)

    const frameD = 0.18
    const frameZ = BACK_Z - 0.06
    this.addBox(windowGroup, WIN_W + 0.14, 0.075, frameD, this.darkWalnutMat, WIN_CX, WIN_Y1 + 0.02, frameZ)
    this.addBox(windowGroup, WIN_W + 0.22, 0.065, frameD + 0.08, this.darkWalnutMat, WIN_CX, WIN_Y0 - 0.02, frameZ + 0.03)
    this.addBox(windowGroup, 0.075, WIN_H + 0.08, frameD, this.darkWalnutMat, WIN_X0 - 0.02, WIN_CY, frameZ)
    this.addBox(windowGroup, 0.075, WIN_H + 0.08, frameD, this.darkWalnutMat, WIN_X1 + 0.02, WIN_CY, frameZ)

    // 四扇中式回纹木窗格
    const panelCount = 4
    const panelW = WIN_W / panelCount
    const barD = 0.04
    const barZ = BACK_Z - 0.08

    for (let i = 0; i < panelCount; i++) {
      const px0 = WIN_X0 + i * panelW
      const pcx = px0 + panelW / 2
      const st = 0.038
      this.addBox(windowGroup, st, WIN_H, 0.055, this.darkWalnutMat, px0 + st / 2, WIN_CY, barZ)
      this.addBox(windowGroup, st, WIN_H, 0.055, this.darkWalnutMat, px0 + panelW - st / 2, WIN_CY, barZ)
      this.addBox(windowGroup, panelW, st, 0.055, this.darkWalnutMat, pcx, WIN_Y0 + st / 2, barZ)
      this.addBox(windowGroup, panelW, st, 0.055, this.darkWalnutMat, pcx, WIN_Y1 - st / 2, barZ)

      // Interlocking stepped corners with continuous rails, flush with the sash.
      const mw = 0.018
      const edge = panelW / 2 - st
      const top = WIN_H / 2 - st
      const rail = edge - 0.104
      for (const side of [-1, 1]) {
        this.addBox(windowGroup, mw, 2 * (top - 0.09), barD, this.darkWalnutMat, pcx + side * rail, WIN_CY, barZ)
        this.addBox(windowGroup, edge - rail, mw, barD, this.darkWalnutMat, pcx + side * (edge + rail) / 2, WIN_CY, barZ)
        const y = WIN_CY + side * (top - 0.09)
        this.addBox(windowGroup, rail * 2, mw, barD, this.darkWalnutMat, pcx, y, barZ)
        for (const sx of [-1, 1]) {
          this.addBox(windowGroup, mw, 0.19, barD, this.darkWalnutMat,
            pcx + sx * (rail - 0.096), WIN_CY + side * (top - 0.095), barZ)
          this.addBox(windowGroup, edge - rail + 0.096, mw, barD, this.darkWalnutMat,
            pcx + sx * (edge + rail - 0.096) / 2, WIN_CY + side * (top - 0.19), barZ)
        }
      }
    }

    // 柔和窗玻璃柔光层
    this.windowGlassMat = new THREE.MeshBasicMaterial({
      map: createWindowGlazeTexture(),
      side: THREE.DoubleSide,
      color: 0xffffff,
      transparent: true,
      toneMapped: false,
      opacity: 0.72,
      depthWrite: false,
    })
    const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, WIN_H), this.windowGlassMat)
    windowGlass.position.set(WIN_CX, WIN_CY, BACK_Z - 0.115)
    this.roomGroup.add(windowGlass)
  }

  private buildWoodenDoorAndSconce(): void {
    const { x: DOOR_X, width: DOOR_W, height: DOOR_H } = DOOR
    this.doorGroup.position.set(DOOR_X, 0, BACK_Z + 0.02)
    this.doorGroup.userData.hotspot = 'door'
    this.roomGroup.add(this.doorGroup)

    this.addBox(this.doorGroup, DOOR_W + 0.14, 0.08, 0.06, this.darkWalnutMat, 0, DOOR_H + 0.04, 0.01)
    this.addBox(this.doorGroup, 0.075, DOOR_H + 0.04, 0.06, this.darkWalnutMat, -DOOR_W / 2 - 0.035, DOOR_H / 2, 0.01)
    this.addBox(this.doorGroup, 0.075, DOOR_H + 0.04, 0.06, this.darkWalnutMat, DOOR_W / 2 + 0.035, DOOR_H / 2, 0.01)

    const doorLeafMat = this.darkWalnutMat.clone()
    doorLeafMat.color.setRGB(1.18, 1.14, 1.1)
    doorLeafMat.userData = { timber: true, vertical: true }
    this.addBox(this.doorGroup, DOOR_W + 0.012, DOOR_H + 0.012, 0.045, doorLeafMat, 0, DOOR_H / 2, -0.005)

    const molding = this.darkWalnutMat.clone()
    molding.color.setHex(0xc8aea0)
    molding.userData = { timber: true, vertical: true }
    const addDoorPanel = (cy: number, ph: number) => {
      const pw = DOOR_W - 0.24
      this.addBox(this.doorGroup, pw, 0.03, 0.022, molding, 0, cy + ph / 2, 0.02, false, true)
      this.addBox(this.doorGroup, pw, 0.03, 0.022, molding, 0, cy - ph / 2, 0.02, false, true)
      this.addBox(this.doorGroup, 0.03, ph, 0.022, molding, -pw / 2, cy, 0.02, false, true)
      this.addBox(this.doorGroup, 0.03, ph, 0.022, molding, pw / 2, cy, 0.02, false, true)
      this.addBox(this.doorGroup, pw - 0.06, ph - 0.06, 0.012, doorLeafMat, 0, cy, 0.016, false, true)
    }
    addDoorPanel(1.5, 0.96)
    addDoorPanel(0.52, 0.62)

    // 黄铜执手与锁孔
    const handleX = -DOOR_W / 2 + 0.11
    const handleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 16), this.brassMat)
    handleBase.rotation.x = Math.PI / 2
    handleBase.position.set(handleX, 1.02, 0.028)
    this.doorGroup.add(handleBase)

    const lever = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.017, 0.02, 2, 0.007), this.brassMat)
    lever.position.set(handleX + 0.048, 1.02, 0.048)
    this.doorGroup.add(lever)
    const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.01, 20), this.brassMat)
    lock.position.set(handleX, 0.955, 0.024)
    lock.rotation.x = Math.PI / 2
    this.doorGroup.add(lock)
    for (const y of [0.22, 1.85]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.102, 12), this.brassMat)
      hinge.position.set(DOOR_W / 2, y, 0.046)
      this.doorGroup.add(hinge)
    }

    // 门左侧复古黄铜暖光壁灯（呼应夜景参考图 image.png）
    const sconce = new THREE.Group()
    sconce.position.set(1.25, 1.88, BACK_Z + 0.05)
    const backplate = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.018, 16), this.brassMat)
    backplate.rotation.x = Math.PI / 2
    sconce.add(backplate)
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.11), this.brassMat)
    arm.position.set(0, 0, 0.055)
    sconce.add(arm)
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.072, 0.11, 18, 1, true), this.brassMat)
    shade.position.set(0, -0.055, 0.1)
    sconce.add(shade)
    this.sconceBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffefc8,
      emissive: new THREE.Color(0xffb85c),
      emissiveIntensity: 0.7,
    })
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 12), this.sconceBulbMat)
    bulb.position.set(0, -0.09, 0.1)
    sconce.add(bulb)
    this.sconceLight = new THREE.SpotLight(0xffdb94, 0.7, 2.8, 1.04, 0.83, 1.6)
    this.sconceLight.target.position.set(0, -0.44, -0.05)
    sconce.add(this.sconceLight.target)
    this.sconceLight.position.set(0, -0.14, 0.16)
    sconce.add(this.sconceLight)
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.004, 8, 28), this.brassMat)
    lip.position.set(0, -0.11, 0.1)
    lip.rotation.x = Math.PI / 2
    sconce.add(lip)
    this.roomGroup.add(sconce)
  }

  private buildWorkbenchAndCraftProps(): void {
    // 亚麻编织大地毯
    const rugTex = createRugTextures()
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.45, 0.014, 2.38),
      new THREE.MeshStandardMaterial({
        map: rugTex.map,
        bumpMap: rugTex.bumpMap,
        bumpScale: 0.003,
        roughness: 0.94,
      }),
    )
    rug.position.set(-0.56, 0.007, -0.22)
    rug.receiveShadow = true
    const rugAO = contactMap(3.45, 2.38)
    rugAO.shade(-0.06, 0.1, 2.58, 1.05, 0.21, 0.81)
    rugAO.apply(rug, 0, 0, true)
    this.roomGroup.add(rug)

    const tableWoodTex = createWoodTextures(
      { base: '#825838', dark: 'rgba(30, 16, 7, 0.32)', light: 'rgba(208, 158, 108, 0.18)' },
      55,
    )
    tableWoodTex.map.repeat.set(1.6, 1)
    const tableWoodMat = new THREE.MeshStandardMaterial({
      map: tableWoodTex.map,
      bumpMap: tableWoodTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.64,
      metalness: 0.03,
    })

    tableWoodMat.userData.timber = true
    this.workbenchGroup.position.set(-0.62, 0, -0.35)
    this.workbenchGroup.userData.hotspot = 'workbench'
    this.roomGroup.add(this.workbenchGroup)

    const TW = TABLE_W
    const TD = TABLE_D
    const TOP_T = 0.068
    const tabletop = this.addBox(this.workbenchGroup, TW, TOP_T, TD, tableWoodMat.clone(), 0, TABLE_Y - TOP_T / 2, 0)
    const topAO = this.tabletopAO
    topAO.shade(0.02, -0.12, 0.9, 0.46, 0.012, 0.57)
    topAO.shade(0.58, 0.05, 0.1, 0.1, 0.025, 0.84)
    topAO.shade(0.92, 0.1, 0.18, 0.17, 0.022, 0.79)
    topAO.shade(-0.57, -0.25, 0.26, 0.19, 0.011, 0.63)
    topAO.apply(tabletop, 0, 0, true)
    topAO.saveBase()
    this.addBox(this.workbenchGroup, TW - 0.36, 0.07, TD - 0.24, this.darkWalnutMat, 0, TABLE_Y - TOP_T - 0.035, 0)

    const legW = 0.105
    const legX = TW / 2 - 0.28
    const legZ = TD / 2 - 0.16
    const legH = TABLE_Y - TOP_T
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        rugAO.shade(sx * legX - 0.06, 0.13 - sz * legZ, 0.19, 0.19, 0.076, 0.94)
        rugAO.shade(sx * legX - 0.06, 0.13 - sz * legZ, 0.13, 0.13, 0.015, 0.95)
        this.addBox(this.workbenchGroup, legW, legH, legW, tableWoodMat, sx * legX, legH / 2, sz * legZ)
      }
      this.addBox(this.workbenchGroup, 0.075, 0.085, legZ * 2 + 0.04, tableWoodMat, sx * legX, 0.22, 0)
    }
    this.addBox(this.workbenchGroup, TW - 0.34, 0.078, 0.075, tableWoodMat, 0, 0.22, 0)
    for (const side of [-1, 1]) {
      this.addBox(this.workbenchGroup, 0.045, 0.084, 0.014, this.darkWalnutMat, side * legX, 0.22, legZ + legW / 2)
    }

    // 动态摆放纸雕灯的专用容器
    this.placedLampsGroup.userData.hotspot = 'workbench'
    this.workbenchGroup.add(this.placedLampsGroup)

    // 绿色刻度切割垫 + 正在刻制的红团花剪纸
    const cuttingMat = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.006, 0.44),
      new THREE.MeshStandardMaterial({ map: createCuttingMatTexture(), roughness: 0.72, metalness: 0.02 }),
    )
    cuttingMat.position.set(0.02, TABLE_Y + 0.003, 0.12)
    cuttingMat.receiveShadow = true
    cuttingMat.userData.hotspot = 'paper'
    this.workbenchGroup.add(cuttingMat)

    // 覆盖切割垫与纸张的大号透明拾取面，确保点击垫子任意位置都能稳定触发俯视桌面
    const paperHotspot = new THREE.Mesh(
      new THREE.PlaneGeometry(1.36, 0.58),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    paperHotspot.rotation.x = -Math.PI / 2
    paperHotspot.position.set(-0.06, TABLE_Y + 0.018, 0.12)
    paperHotspot.userData.hotspot = 'paper'
    this.workbenchGroup.add(paperHotspot)

    const activeCutImg = new Image()
    activeCutImg.src = renderPaperCutMotifDataUrl('mandala', { paperBg: false })
    const activeCutTex = new THREE.Texture(activeCutImg)
    activeCutTex.colorSpace = THREE.SRGBColorSpace
    activeCutImg.onload = () => {
      activeCutTex.needsUpdate = true
    }
    this.defaultActiveCutTex = activeCutTex
    const activeCutMat = new THREE.MeshStandardMaterial({
      map: activeCutTex,
      transparent: true,
      alphaTest: 0.14,
      roughness: 0.78,
      side: THREE.DoubleSide,
    })
    this.activeCutMat = activeCutMat
    const paperSpan = PAPER_MAT_DEPTH / 1.24
    const activeCut = new THREE.Mesh(
      new THREE.PlaneGeometry(paperSpan, paperSpan),
      activeCutMat,
    )
    activeCut.rotation.x = -Math.PI / 2
    activeCut.position.set(PAPER_MAT_LOCAL_X, TABLE_Y + 0.008, PAPER_MAT_LOCAL_Z)
    activeCut.userData.hotspot = 'paper'
    this.activeCutMesh = activeCut
    this.workbenchGroup.add(activeCut)
    this.paperHiddenProps.push(activeCut)

    // 散落红宣纸、剪刀、刻刀与陶制笔筒
    const paperGrain = new THREE.CanvasTexture(getSpecialtyPaperFiberCanvas())
    const redPaperMat = new THREE.MeshStandardMaterial({
      color: 0xb42421, roughness: 0.82, side: THREE.DoubleSide, bumpMap: paperGrain, bumpScale: 0.001,
    })
    const vermilion = redPaperMat.clone()
    vermilion.color.setHex(0xe33a32)
    for (const [rx, rz, rot, rw, rd] of [
      [-0.58, 0.26, 0.18, 0.24, 0.18],
      [-0.52, 0.22, -0.1, 0.21, 0.17],
    ]) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), rot > 0 ? redPaperMat : vermilion)
      sheet.rotation.x = -Math.PI / 2
      sheet.rotation.z = rot
      sheet.position.set(rx, TABLE_Y + (rot > 0 ? 0.002 : 0.003), rz)
      sheet.receiveShadow = true
      sheet.userData.hotspot = 'paper'
      this.workbenchGroup.add(sheet)
      this.paperHiddenProps.push(sheet)
    }

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xcfd4d8, roughness: 0.28, metalness: 0.88, envMap: this.brassMat.envMap,
    })
    const scissors = new THREE.Group()
    scissors.position.set(0.24, TABLE_Y + 0.01, 0.18)
    scissors.rotation.y = -0.45
    for (const s of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.004, 0.011), steelMat)
      blade.position.set(0.03, 0, s * 0.008)
      blade.rotation.y = s * 0.14
      scissors.add(blade)
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0035, 8, 16), this.brassMat)
      loop.rotation.x = Math.PI / 2
      loop.position.set(-0.045, 0, s * 0.022)
      scissors.add(loop)
    }
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.009, 12), this.brassMat)
    pin.position.x = 0.001
    scissors.add(pin)
    this.workbenchGroup.add(scissors)
    this.paperHiddenProps.push(scissors)

    const toolWoodMat = new THREE.MeshStandardMaterial({ color: 0xb0804d, roughness: 0.65 })
    for (const [tx, tz, ry] of [
      [-0.24, 0.16, 0.35],
      [-0.3, 0.08, 0.62],
    ]) {
      const knife = new THREE.Group()
      knife.position.set(tx, TABLE_Y + 0.011, tz)
      knife.rotation.y = ry
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.006, 0.13, 10), toolWoodMat)
      handle.rotation.z = Math.PI / 2
      knife.add(handle)
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.045, 4), steelMat)
      tip.rotation.z = -Math.PI / 2
      tip.position.x = 0.085
      knife.add(tip)
      this.workbenchGroup.add(knife)
      this.paperHiddenProps.push(knife)
    }

    // 陶制工具筒
    const cupGroup = new THREE.Group()
    cupGroup.position.set(0.58, TABLE_Y, -0.05)
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.036, 0.11, 32, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.62 }),
    )
    cup.position.y = 0.055
    cup.castShadow = true
    cupGroup.add(cup)
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0026, 8, 32), cup.material)
    rim.rotation.x = Math.PI / 2
    rim.position.y = 0.11
    cupGroup.add(rim)
    const inside = new THREE.Mesh(new THREE.CircleGeometry(0.041, 32), this.ebonyMat)
    inside.rotation.x = -Math.PI / 2
    inside.position.y = 0.105
    cupGroup.add(inside)
    for (let i = 0; i < 6; i++) {
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.0035, 0.2, 8),
        i % 2 ? toolWoodMat : this.darkWalnutMat,
      )
      const a = (i / 6) * Math.PI * 2
      stick.position.set(Math.cos(a) * 0.015, 0.115, Math.sin(a) * 0.015)
      stick.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16)
      cupGroup.add(stick)
    }
    this.workbenchGroup.add(cupGroup)
    this.paperHiddenProps.push(cupGroup)

    // 右侧实木摇臂台灯
    const deskLampGroup = new THREE.Group()
    deskLampGroup.position.set(0.92, TABLE_Y, -0.1)
    deskLampGroup.rotation.y = -0.38
    this.workbenchGroup.add(deskLampGroup)

    const oakMat = this.darkWalnutMat.clone()
    oakMat.color.setRGB(1.12, 1.08, 1.04)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.026, 24), oakMat)
    base.position.y = 0.013
    base.castShadow = true
    deskLampGroup.add(base)

    const arm1 = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.34, 0.024, 1, 0.003), oakMat)
    arm1.position.set(0.045, 0.17, 0)
    arm1.rotation.z = -0.26
    arm1.castShadow = true
    deskLampGroup.add(arm1)

    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.038, 16), this.brassMat)
    joint.rotation.x = Math.PI / 2
    joint.position.set(0.09, 0.32, 0)
    deskLampGroup.add(joint)

    const arm2 = new THREE.Mesh(new RoundedBoxGeometry(0.022, 0.28, 0.022, 1, 0.003), oakMat)
    arm2.position.set(-0.02, 0.4, 0)
    arm2.rotation.z = 0.92
    arm2.castShadow = true
    deskLampGroup.add(arm2)

    const fabric = createShadeFabric()
    this.deskShadeMat = new THREE.MeshStandardMaterial({
      color: 0xe0ceb6,
      map: fabric,
      emissiveMap: fabric,
      emissive: new THREE.Color(0xffd384),
      emissiveIntensity: 0.85,
      roughness: 0.86,
      side: THREE.DoubleSide,
    })
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.125, 0.165, 24, 1, true), this.deskShadeMat)
    shade.position.set(-0.15, 0.39, 0)
    shade.rotation.z = 0.36
    shade.castShadow = true
    for (const end of [-1, 1]) {
      const lip = new THREE.Mesh(new THREE.TorusGeometry(end === 1 ? 0.055 : 0.125, 0.003, 8, 40), this.brassMat)
      lip.rotation.x = Math.PI / 2
      lip.position.y = end * 0.0825
      shade.add(lip)
    }
    deskLampGroup.add(shade)

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), new THREE.MeshBasicMaterial({ color: 0xfff3d4 }))
    bulb.position.set(-0.15, 0.37, 0)
    deskLampGroup.add(bulb)

    this.deskSpot = new THREE.SpotLight(
      new THREE.Color(STUDIO_INDOOR_LIGHT_COLOR),
      2.0,
      3.1,
      Math.PI * 0.36,
      0.72,
      1.5,
    )
    this.deskSpot.position.set(-0.15, 0.36, 0)
    this.deskSpot.target.position.set(-0.28, 0, 0.08)
    deskLampGroup.add(this.deskSpot)
    deskLampGroup.add(this.deskSpot.target)
  }

  private buildLeftShelfAndAnimatedBoard(): void {
    const shelfWoodTex = createWoodTextures(
      { base: '#825838', dark: 'rgba(30, 16, 7, 0.32)', light: 'rgba(208, 158, 108, 0.18)' },
      77,
    )
    const shelfWoodMat = new THREE.MeshStandardMaterial({
      map: shelfWoodTex.map,
      bumpMap: shelfWoodTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.54,
    })

    shelfWoodMat.userData.timber = true
    // 左侧实木宣纸与匠人器具收纳架（还原并丰富中式作坊陈设）
    const shelfGroup = new THREE.Group()
    shelfGroup.position.set(LEFT_X + 0.34, 0, 0.62)
    this.roomGroup.add(shelfGroup)

    const SW = 0.5
    const SD = 1.48
    const SH = 1.18
    for (const sx of [-SW / 2 + 0.03, SW / 2 - 0.03]) {
      for (const sz of [-SD / 2 + 0.03, SD / 2 - 0.03]) {
        this.addBox(shelfGroup, 0.048, SH, 0.048, shelfWoodMat, sx, SH / 2, sz)
      }
    }
    // 两侧加固横档
    for (const sz of [-SD / 2 + 0.03, SD / 2 - 0.03]) {
      this.addBox(shelfGroup, SW - 0.04, 0.026, 0.026, this.darkWalnutMat, 0, 0.36, sz)
      this.addBox(shelfGroup, SW - 0.04, 0.026, 0.026, this.darkWalnutMat, 0, 0.76, sz)
    }
    for (const sy of [0.16, 0.56, 0.96]) {
      this.addBox(shelfGroup, SW, 0.032, SD, shelfWoodMat, 0, sy, 0)
    }

    const scrollMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc6, roughness: 0.85 })
    const scrollEndMat = new THREE.MeshStandardMaterial({ color: 0xc2b092, roughness: 0.9 })
    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xb9221c, roughness: 0.62 })
    const toolWoodMat = new THREE.MeshStandardMaterial({ color: 0xa67746, roughness: 0.62 })
    const celadonMat = new THREE.MeshStandardMaterial({ color: 0x8ea396, roughness: 0.36, metalness: 0.06 })
    const redPaperMat = new THREE.MeshStandardMaterial({ color: 0xc42520, roughness: 0.82 })
    const goldPaperMat = new THREE.MeshStandardMaterial({ color: 0xd4a456, roughness: 0.65 })
    const linenMat = new THREE.MeshStandardMaterial({ color: 0xdfd3be, roughness: 0.92 })

    const addRoll = (
      parent: THREE.Object3D,
      x: number,
      y: number,
      z: number,
      len: number,
      r: number,
      ry = 1.54,
      withRibbon = false,
    ) => {
      const rollGroup = new THREE.Group()
      rollGroup.position.set(x, y, z)
      rollGroup.rotation.set(0, ry, Math.PI / 2)
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), [scrollMat, scrollEndMat, scrollEndMat])
      roll.castShadow = true
      rollGroup.add(roll)
      if (withRibbon) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.0025, r + 0.0025, 0.024, 14), ribbonMat)
        rollGroup.add(band)
      }
      parent.add(rollGroup)
    }

    // ---- 顶层：系红丝带的宣纸卷堆叠 + 雕花木笔筒毛笔刻刀 + 黄铜浆糊罐 + 印泥盒 + 小卷红宣纸 ----
    addRoll(shelfGroup, 0.02, 1.015, 0.3, 0.56, 0.038, 1.48, true)
    addRoll(shelfGroup, 0.06, 1.015, 0.16, 0.52, 0.034, 1.62, false)
    addRoll(shelfGroup, -0.02, 1.072, 0.24, 0.54, 0.035, 1.54, true)
    addRoll(shelfGroup, 0.01, 1.008, -0.02, 0.44, 0.03, 1.44, false)

    // 木质笔筒与 7 支中式毛笔/刻刀
    const brushJar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.18, 18), toolWoodMat)
    brushJar.position.set(-0.04, 1.07, -0.44)
    brushJar.castShadow = true
    shelfGroup.add(brushJar)
    const jarRim = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.005, 8, 20), this.darkWalnutMat)
    jarRim.rotation.x = Math.PI / 2
    jarRim.position.set(-0.04, 1.158, -0.44)
    shelfGroup.add(jarRim)
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0045, 0.34 + (i % 3) * 0.04, 8),
        i % 2 ? toolWoodMat : this.darkWalnutMat,
      )
      const a = (i / 7) * Math.PI * 2
      b.position.set(-0.04 + Math.cos(a) * 0.024, 1.24, -0.44 + Math.sin(a) * 0.024)
      b.rotation.set(Math.sin(a) * 0.14, 0, -Math.cos(a) * 0.14)
      shelfGroup.add(b)
    }

    // 黄铜浆糊小罐 + 朱砂印泥盒 + 闲章
    const brassPot = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.05, 0.06, 18), this.brassMat)
    brassPot.position.set(0.09, 1.005, -0.24)
    brassPot.castShadow = true
    shelfGroup.add(brassPot)
    const inkBox = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.026, 20), ribbonMat)
    inkBox.position.set(-0.08, 0.99, -0.22)
    shelfGroup.add(inkBox)
    this.addBox(shelfGroup, 0.026, 0.068, 0.026, celadonMat, 0.1, 1.01, -0.36)

    // ---- 中层：多层错落红宣纸叠 + 金箔纸页 + 系绳画卷 + 青瓷小瓶插竹枝 ----
    for (let s = 0; s < 5; s++) {
      const sheet = this.addBox(
        shelfGroup,
        0.36,
        0.011,
        0.44,
        s === 4 ? goldPaperMat : redPaperMat,
        0.01 + (s % 2) * 0.008,
        0.583 + s * 0.012,
        0.36 + (s % 3 - 1) * 0.006,
      )
      sheet.rotation.y = (s - 2) * 0.028
    }
    addRoll(shelfGroup, 0.02, 0.615, -0.16, 0.5, 0.036, 1.52, true)
    addRoll(shelfGroup, -0.02, 0.615, -0.29, 0.48, 0.034, 1.6, false)
    addRoll(shelfGroup, 0.04, 0.672, -0.22, 0.46, 0.032, 1.56, false)

    // 青瓷梅瓶 + 纤细装饰干枝
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.046, 0.19, 18), celadonMat)
    vase.position.set(0.08, 0.67, -0.52)
    vase.castShadow = true
    shelfGroup.add(vase)
    for (const [rx, rz] of [
      [0.18, 0.14],
      [-0.14, -0.18],
    ]) {
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.22, 6), this.darkWalnutMat)
      twig.position.set(0.08, 0.82, -0.52)
      twig.rotation.set(rx, 0, rz)
      shelfGroup.add(twig)
    }

    // ---- 底层：两只带镂空框沿的藤编收纳筐（内放折叠棉麻布与纸筒，层次立体） ----
    const wickerMat = new THREE.MeshStandardMaterial({ map: createWickerTexture(), roughness: 0.9 })
    const addOpenBasket = (bz: number, seedShift: number) => {
      const bg = new THREE.Group()
      bg.position.set(0.02, 0.18, bz)
      const bw = 0.4
      const bh = 0.24
      const bd = 0.54
      const wt = 0.024
      // 筐底 + 四周筐壁（真实中空）
      this.addBox(bg, bw, 0.02, bd, wickerMat, 0, 0.01, 0)
      this.addBox(bg, bw, bh, wt, wickerMat, 0, bh / 2, bd / 2 - wt / 2)
      this.addBox(bg, bw, bh, wt, wickerMat, 0, bh / 2, -bd / 2 + wt / 2)
      this.addBox(bg, wt, bh, bd - wt * 2, wickerMat, bw / 2 - wt / 2, bh / 2, 0)
      this.addBox(bg, wt, bh, bd - wt * 2, wickerMat, -bw / 2 + wt / 2, bh / 2, 0)
      // 内部收纳的亚麻布料与短宣纸卷
      this.addBox(bg, bw - 0.08, 0.11, bd - 0.14, linenMat, -0.01, 0.08, seedShift * 0.02)
      addRoll(bg, 0.06, 0.16, -0.05, 0.34, 0.032, 1.48, seedShift > 0)
      addRoll(bg, -0.04, 0.15, 0.08, 0.32, 0.028, 1.62, false)
      shelfGroup.add(bg)
    }
    addOpenBasket(0.35, 1)
    addOpenBasket(-0.34, -1)

    // ---- 架侧落地高藤编画筒筐（紧邻木架后侧，直立插满长短不一的宣纸大卷，复刻参考图左侧视觉重心） ----
    const basketGroup = new THREE.Group()
    basketGroup.position.set(LEFT_X + 0.38, 0, -0.36)
    this.roomGroup.add(basketGroup)
    const floorBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.46, 20, 1, true), wickerMat)
    floorBasket.position.y = 0.23
    floorBasket.castShadow = true
    floorBasket.receiveShadow = true
    basketGroup.add(floorBasket)
    const basketRim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.014, 10, 22), wickerMat)
    basketRim.rotation.x = Math.PI / 2
    basketRim.position.y = 0.46
    basketGroup.add(basketRim)
    const standRolls: [number, number, number, number, number, number, number][] = [
      [-0.06, 0.52, -0.04, 0.9, 0.042, 0.08, -0.06],
      [0.05, 0.56, -0.05, 0.96, 0.038, -0.07, 0.09],
      [0.01, 0.49, 0.06, 0.84, 0.044, 0.04, 0.05],
      [-0.08, 0.44, 0.05, 0.74, 0.036, 0.11, 0.04],
      [0.08, 0.46, 0.04, 0.78, 0.035, -0.09, -0.05],
      [-0.02, 0.42, -0.07, 0.7, 0.032, -0.06, -0.08],
    ]
    for (const [rx, ry, rz, len, rad, rotX, rotZ] of standRolls) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, len, 14), [scrollMat, scrollEndMat, scrollEndMat])
      r.position.set(rx, ry, rz)
      r.rotation.set(rotX, 0, rotZ)
      r.castShadow = true
      basketGroup.add(r)
    }

    // 左墙「剪纸动起来」专属中式素绫动态展板（位于画筒筐后上方，清晰独立区域，支持点击进入特写）
    this.animateBoardGroup.position.set(LEFT_X + 0.03, 1.72, -1.26)
    this.animateBoardGroup.rotation.y = Math.PI / 2
    this.animateBoardGroup.userData.hotspot = 'animate'
    this.roomGroup.add(this.animateBoardGroup)

    const ABW = 1.72
    const ABH = 1.24
    const FT = 0.055
    const silkTex = createSilkBoardTextures()
    const silkMat = new THREE.MeshStandardMaterial({
      map: silkTex.map,
      bumpMap: silkTex.bumpMap,
      bumpScale: 0.008,
      roughness: 0.88,
    })

    const backing = new THREE.Mesh(new THREE.BoxGeometry(ABW, ABH, 0.028), silkMat)
    backing.receiveShadow = true
    backing.userData.hotspot = 'animate'
    this.animateBoardGroup.add(backing)

    // 胡桃木外框 + 顶部细铜饰条
    this.addBox(this.animateBoardGroup, ABW + FT * 2, FT, 0.058, this.darkWalnutMat, 0, ABH / 2 + FT / 2, 0.012)
    this.addBox(this.animateBoardGroup, ABW + FT * 2, FT, 0.058, this.darkWalnutMat, 0, -ABH / 2 - FT / 2, 0.012)
    this.addBox(this.animateBoardGroup, FT, ABH, 0.058, this.darkWalnutMat, -ABW / 2 - FT / 2, 0, 0.012)
    this.addBox(this.animateBoardGroup, FT, ABH, 0.058, this.darkWalnutMat, ABW / 2 + FT / 2, 0, 0.012)
    this.addBox(this.animateBoardGroup, 0.52, 0.016, 0.012, this.brassMat, 0, ABH / 2 + FT + 0.01, 0.024, false, false)

    this.animateDynamicGroup.userData.hotspot = 'animate'
    this.animateBoardGroup.add(this.animateDynamicGroup)
  }

  private buildRightExhibitionWall(): void {
    this.galleryGroup.userData.hotspot = 'gallery'
    this.roomGroup.add(this.galleryGroup)

    const corkTex = createCorkTextures()
    const corkMat = new THREE.MeshStandardMaterial({
      map: corkTex.map,
      bumpMap: corkTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.92,
    })

    // 两块带深胡桃木外框的大幅软木展板
    for (const zCenter of [-1.18, 0.92]) {
      const board = new THREE.Group()
      board.position.set(RIGHT_X - 0.03, 1.66, zCenter)
      board.rotation.y = -Math.PI / 2
      board.userData.hotspot = 'gallery'

      const BW = 1.68
      const BH = 1.46
      const FT = 0.055
      const cork = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, 0.026), corkMat)
      cork.receiveShadow = true
      cork.castShadow = true
      cork.userData.hotspot = 'gallery'
      board.add(cork)

      this.addBox(board, BW + FT * 2, FT, 0.055, this.darkWalnutMat, 0, BH / 2 + FT / 2, 0.012)
      this.addBox(board, BW + FT * 2, FT, 0.055, this.darkWalnutMat, 0, -BH / 2 - FT / 2, 0.012)
      this.addBox(board, FT, BH, 0.055, this.darkWalnutMat, -BW / 2 - FT / 2, 0, 0.012)
      this.addBox(board, FT, BH, 0.055, this.darkWalnutMat, BW / 2 + FT / 2, 0, 0.012)
      this.galleryGroup.add(board)
    }

    this.galleryDynamicGroup.userData.hotspot = 'gallery'
    this.galleryGroup.add(this.galleryDynamicGroup)

    // 顶置黄铜画廊轨道射灯（光束严格收敛于右墙展板，照度柔和且绝不干扰纸雕灯夜景）
    const trackGroup = new THREE.Group()
    trackGroup.position.set(RIGHT_X - 0.88, ROOM_H - 0.14, -0.15)
    this.roomGroup.add(trackGroup)

    this.addBox(trackGroup, 0.032, 0.024, 3.25, this.brassMat, 0, 0, 0, false, false)
    for (const tz of [-1.05, 0.15, 1.15]) {
      const head = new THREE.Group()
      head.position.set(0, -0.06, tz)
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10), this.brassMat)
      stem.position.y = 0.03
      head.add(stem)
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.125, 16), this.brassMat)
      can.rotation.z = 0.62
      can.position.set(0.02, -0.02, 0)
      head.add(can)
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.032, 14), new THREE.MeshBasicMaterial({ color: 0xffe4ad }))
      lens.position.set(0.056, -0.068, 0)
      lens.rotation.y = Math.PI / 2
      lens.rotation.x = 0.92
      head.add(lens)
      trackGroup.add(head)

      if (tz !== 0.15) {
        const sp = new THREE.SpotLight(0xffd89d, 1.32, 3.85, Math.PI * 0.28, 0.72, 1.85)
        sp.position.set(RIGHT_X - 0.82, ROOM_H - 0.24, tz - 0.12)
        sp.target.position.set(RIGHT_X - 0.04, 1.62, tz - 0.12)
        this.scene.add(sp)
        this.scene.add(sp.target)
        this.gallerySpotLights.push(sp)
      }
    }
  }

  /** 按每张剪纸的实际长宽比在单块软木展板上自适应排版装框 */
  private layoutExhibitionBoard(
    zCenter: number,
    items: Array<{ item: ExhibitionArtwork; img: HTMLImageElement }>,
  ): void {
    if (items.length === 0) return

    const container = new THREE.Group()
    container.position.set(RIGHT_X - 0.03, 1.66, zCenter)
    container.rotation.y = -Math.PI / 2
    container.userData.hotspot = 'gallery'

    const innerW = 1.54
    const innerH = 1.32
    const rows = items.length <= 2 ? 1 : items.length <= 6 ? 2 : 3
    const gap = 0.08
    const rowH = (innerH - gap * (rows - 1)) / rows
    const perRow = Math.ceil(items.length / rows)

    for (let r = 0; r < rows; r++) {
      const slice = items.slice(r * perRow, (r + 1) * perRow)
      if (slice.length === 0) continue

      const sumRatio = slice.reduce((acc, s) => acc + Math.max(0.45, Math.min(2.1, s.item.aspectRatio || 1)), 0)
      const availW = innerW - gap * (slice.length - 1)
      const hFit = Math.min(rowH * 0.92, availW / Math.max(sumRatio, 0.45))
      const totalRowW = sumRatio * hFit + gap * (slice.length - 1)

      let cursorX = -totalRowW / 2
      const cy = innerH / 2 - r * (rowH + gap) - rowH / 2

      for (const { item, img } of slice) {
        const aspect = Math.max(0.45, Math.min(2.1, item.aspectRatio || 1))
        const w = hFit * aspect
        const h = hFit
        const cx = cursorX + w / 2
        cursorX += w + gap

        const tex = new THREE.Texture(img)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = 8
        tex.needsUpdate = true

        // 随剪纸比例自适应的精致细框（挂入独立子组，绑定 exhibitionId 以支持点击特写修改）
        const artGroup = new THREE.Group()
        artGroup.position.set(cx, cy, 0)
        artGroup.userData.hotspot = 'gallery'
        artGroup.userData.exhibitionId = item.id

        const frameMat =
          item.frameTone === 'ebony'
            ? this.ebonyMat
            : item.frameTone === 'gold'
              ? this.brassMat
              : this.darkWalnutMat
        const ft = 0.018
        const fz = 0.02
        this.addBox(artGroup, w + ft * 2, ft, 0.018, frameMat, 0, h / 2 + ft / 2, fz, false, true)
        this.addBox(artGroup, w + ft * 2, ft, 0.018, frameMat, 0, -h / 2 - ft / 2, fz, false, true)
        this.addBox(artGroup, ft, h, 0.018, frameMat, -w / 2 - ft / 2, 0, fz, false, true)
        this.addBox(artGroup, ft, h, 0.018, frameMat, w / 2 + ft / 2, 0, fz, false, true)

        // 若启用宣纸衬底，背后垫一块温润米白宣纸卡
        if (item.hasPaperBacking) {
          const backing = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.9 }),
          )
          backing.position.set(0, 0, fz - 0.002)
          artGroup.add(backing)
        }

        const artMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshStandardMaterial({
            map: tex,
            transparent: true,
            alphaTest: 0.08,
            roughness: 0.78,
            side: THREE.DoubleSide,
          }),
        )
        artMesh.position.set(0, 0, fz + 0.002)
        artMesh.receiveShadow = true
        artGroup.add(artMesh)

        // 顶部细铜挂钉
        const pin = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), this.brassMat)
        pin.position.set(0, h / 2 + ft * 0.5, fz + 0.012)
        artGroup.add(pin)

        // 选中高亮鎏金虚框（仅在点击单幅特写时显示）
        const hlGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + ft * 2.9, h + ft * 2.9, 0.026))
        const hlLine = new THREE.LineSegments(
          hlGeo,
          new THREE.LineBasicMaterial({ color: 0xffd27a }),
        )
        hlLine.position.set(0, 0, fz + 0.004)
        hlLine.visible = item.id === this.selectedExhibitionId
        artGroup.add(hlLine)
        this.exhibitionHighlights.set(item.id, hlLine)

        container.add(artGroup)

        // 记录该展品在世界坐标系中的中心，供点击 Zoom In 精准对焦
        // container 位于 (RIGHT_X - 0.03, 1.66, zCenter) 且 rotation.y = -PI/2 => 局部 +X 映射至世界 +Z
        this.exhibitionTargets.set(item.id, {
          center: new THREE.Vector3(RIGHT_X - 0.05, 1.66 + cy, zCenter + cx),
          w: w + ft * 2,
          h: h + ft * 2,
        })
      }
    }

    this.galleryDynamicGroup.add(container)
  }

  private buildDust(): void {
    const moteCount = 60
    const motePos = new Float32Array(moteCount * 3)
    this.dustPhases = new Float32Array(moteCount)
    const rand = createSeededRandom(909)
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = -2.1 + rand() * 3.1
      motePos[i * 3 + 1] = 0.75 + rand() * 1.9
      motePos[i * 3 + 2] = -2.2 + rand() * 2.2
      this.dustPhases[i] = rand() * Math.PI * 2
    }
    this.dustGeo = new THREE.BufferGeometry()
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3))
    this.dustMat = new THREE.PointsMaterial({
      map: createSoftCircleTexture(),
      color: 0xffe4ad,
      size: 0.016,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.scene.add(new THREE.Points(this.dustGeo, this.dustMat))
  }

  private buildLightingRig(): void {
    this.hemiLight = new THREE.HemisphereLight(0xfff1dc, 0xa87c52, 1.16)
    this.scene.add(this.hemiLight)

    this.sunLight = new THREE.DirectionalLight(0xffd796, 3.15)
    this.sunLight.position.set(-3.7, 3.3, -6.9)
    this.sunLight.target.position.set(0.85, 0.25, 0.55)
    this.sunLight.castShadow = true
    this.sunLight.shadow.mapSize.set(1024, 1024)
    this.sunLight.shadow.autoUpdate = false
    this.sunLight.shadow.needsUpdate = true
    this.sunLight.shadow.camera.near = 1.0
    this.sunLight.shadow.camera.far = 19.0
    this.sunLight.shadow.camera.left = -6.4
    this.sunLight.shadow.camera.right = 6.4
    this.sunLight.shadow.camera.top = 6.2
    this.sunLight.shadow.camera.bottom = -5.2
    this.sunLight.shadow.radius = 4.4
    this.sunLight.shadow.bias = -0.00008
    this.sunLight.shadow.normalBias = 0.006
    this.scene.add(this.sunLight)
    this.scene.add(this.sunLight.target)

    this.windowFillLight = new THREE.PointLight(0xffe4ba, 2.2, 11.5, 1.25)
    this.windowFillLight.position.set(WIN_CX, 2.05, BACK_Z + 1.32)
    this.scene.add(this.windowFillLight)

    this.ceilingBounce = new THREE.PointLight(0xffdfb9, 1.45, 12.0, 1.35)
    this.ceilingBounce.position.set(0.65, 1.98, 0.96)
    this.scene.add(this.ceilingBounce)
  }

  private applyLightingSnapshot(s: LightingSnapshot): void {
    this.sunLight.position.copy(s.sunPos)
    this.sunLight.target.position.copy(s.sunTarget)
    this.sunLight.target.updateMatrixWorld()
    this.sunLight.color.copy(s.sunColor)
    this.sunLight.intensity = s.sunIntensity
    this.sunLight.shadow.needsUpdate = true

    this.hemiLight.color.copy(s.hemiSky)
    this.hemiLight.groundColor.copy(s.hemiGround)
    this.hemiLight.intensity = s.hemiIntensity

    this.windowFillLight.color.copy(s.windowFillColor)
    this.windowFillLight.intensity = s.windowFillIntensity
    this.ceilingBounce.intensity = s.ceilingBounceIntensity

    this.brassMat.envMapIntensity = 0.84 + 0.24 * (1 - s.nightFactor)
    this.courtyard?.updateLight(s)
    this.windowGlassMat.color.copy(s.windowGlassTint)
    this.windowGlassMat.opacity = s.windowGlassOpacity * 0.65
    this.dustMat.opacity = s.dustOpacity

    this.deskSpot.intensity = 1.05 * s.practicalLampBoost
    this.deskShadeMat.emissiveIntensity = 1.24 * s.practicalLampBoost
    this.sconceLight.intensity = 0.64 * s.practicalLampBoost * s.nightFactor
    this.sconceBulbMat.emissiveIntensity = 0.88 * s.practicalLampBoost * s.nightFactor

    for (const sp of this.gallerySpotLights) {
      sp.intensity = s.gallerySpotIntensity
    }
    for (const lamp of this.placedLamps) {
      for (const mat of lamp.frontMats) {
        mat.color.setScalar(s.lampEmissiveScale)
      }
    }

    this.renderer.toneMappingExposure = s.exposure
    this.renderer.shadowMap.needsUpdate = true
  }

  /* ==========================================================================
   * 射线点击与渲染循环
   * ========================================================================== */

  private onPointerDown = (e: PointerEvent): void => {
    if (this.paused || this.courtyard?.active) return
    this.pointerDown.set(e.clientX, e.clientY)
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (this.paused || this.courtyard?.active) return
    const dist = Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y)
    if (dist > 6) return // 忽略拖拽旋转操作

    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const hits = this.raycaster.intersectObjects(
      [this.workbenchGroup, this.galleryGroup, this.animateBoardGroup, this.doorGroup],
      true,
    )
    if (hits.length === 0) return

    let firstHotspot: StudioZone | null = null
    let paperHotspotHit: StudioZone | null = null
    let foundLampId: string | null = null
    let foundExhibitionId: string | null = null
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object
      let visible = true
      let lampId: string | null = null
      let exhibitionId: string | null = null
      let hotspot: StudioZone | null = null
      while (obj) {
        if (!obj.visible) visible = false
        if (!lampId && typeof obj.userData.lampId === 'string') lampId = obj.userData.lampId
        if (!exhibitionId && typeof obj.userData.exhibitionId === 'string') {
          exhibitionId = obj.userData.exhibitionId
        }
        if (!hotspot && typeof obj.userData.hotspot === 'string') {
          hotspot = obj.userData.hotspot as StudioZone
        }
        obj = obj.parent
      }
      if (!visible) continue
      if (!foundLampId && lampId) foundLampId = lampId
      if (!foundExhibitionId && exhibitionId) foundExhibitionId = exhibitionId
      if (!paperHotspotHit && hotspot === 'paper') paperHotspotHit = hotspot
      if (!firstHotspot && hotspot) firstHotspot = hotspot
      if (foundLampId) break
    }

    if (foundLampId) {
      this.focusZone('workbench')
      this.callbacks.onZoneFocus?.('workbench')
      this.callbacks.onLampClick?.(foundLampId)
      return
    }

    if (foundExhibitionId) {
      this.setSelectedExhibition(foundExhibitionId)
      this.focusExhibitionArtwork(foundExhibitionId)
      this.callbacks.onZoneFocus?.('gallery')
      this.callbacks.onExhibitionClick?.(foundExhibitionId)
      return
    }

    const foundHotspot = paperHotspotHit ?? firstHotspot

    if (foundHotspot === 'door') {
      this.focusZone('door')
      this.callbacks.onZoneFocus?.('door')
      this.callbacks.onDoorClick?.()
    } else if (foundHotspot) {
      this.focusZone(foundHotspot)
      this.callbacks.onZoneFocus?.(foundHotspot)
    }
  }

  private bindPointerEvents(): void {
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp)
  }

  private handleResize(): void {
    if (this.disposed || this.paused) return
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (w <= 0 || h <= 0) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    if (this.paperFocusActive && !this.camLerp) {
      this.paperNeedsRender = true
      this.emitPaperSurfaceRect()
    }
  }

  private autoSyncAccum = 0

  private animate = (): void => {
    if (this.disposed || this.paused) {
      this.rafId = 0
      return
    }
    this.rafId = requestAnimationFrame(this.animate)

    this.clock.update()
    const dt = Math.min(this.clock.getDelta(), 0.1)
    const t = this.clock.getElapsed()

    // 24 小时自然时间流动
    if (this.timeEnabled && this.timeAutoCycle) {
      this.currentMinutes = (this.currentMinutes + dt * this.minutesPerSecond) % 1440
      this.lastSnapshot = evaluateStudioLighting(this.currentMinutes, true)
      this.applyLightingSnapshot(this.lastSnapshot)
      if (this.paperFocusActive) {
        this.renderer.shadowMap.needsUpdate = true
        this.paperNeedsRender = true
      }

      this.autoSyncAccum += dt
      if (this.autoSyncAccum >= 0.15) {
        this.autoSyncAccum = 0
        this.callbacks.onTimeAutoAdvance?.(this.currentMinutes)
      }
    }

    // 桌面剪纸静态俯视快速通道：庭院、光尘与墙面展板均不可见，冻结阴影贴图并按需单通道渲染，大幅降低 GPU/CPU 占用
    if (this.paperFocusActive && !this.camLerp) {
      if (this.paperNeedsRender) {
        this.applyPaperCameraTransform()
        this.renderer.render(this.scene, this.camera)
        this.paperNeedsRender = false
      }
      return
    }

    const courtyard = this.courtyard
    if (!courtyard) return
    courtyard.update(dt, t, this.camera)
    if (courtyard.active) {
      this.renderer.shadowMap.needsUpdate = true
      courtyard.render(this.renderer, this.camera, this.scene)
      return
    }

    // 相机平滑过渡
    let paperLerpDone = false
    if (this.camLerp) {
      const lerp = this.camLerp
      lerp.t = Math.min(1, lerp.t + dt * 1.5)
      const ease = 1 - Math.pow(1 - lerp.t, 3)
      this.camera.position.lerpVectors(lerp.startPos, lerp.endPos, ease)
      this.controls.target.lerpVectors(lerp.startTarget, lerp.endTarget, ease)
      if (lerp.startUp && lerp.endUp) {
        this.camera.up.lerpVectors(lerp.startUp, lerp.endUp, ease)
        if (this.camera.up.lengthSq() < 1e-6) this.camera.up.copy(lerp.endUp)
        else this.camera.up.normalize()
        this.camera.lookAt(this.controls.target)
      }
      if (lerp.t >= 1) {
        this.camLerp = null
        if (lerp.paper) {
          if (this.paperFocusActive) {
            // 落点严格锁定为正上方垂直俯视并居中对准切割垫
            this.controls.target.copy(PAPER_MAT_CENTER)
            this.camera.position.set(PAPER_MAT_CENTER.x, lerp.endPos.y, PAPER_MAT_CENTER.z)
            this.camera.up.set(0, 0, -1)
            this.camera.lookAt(PAPER_MAT_CENTER)
            this.syncControlsOrbitAxis()
            this.renderer.shadowMap.needsUpdate = true
            this.paperNeedsRender = true
            paperLerpDone = true
          } else {
            this.camera.up.set(0, 1, 0)
            this.syncControlsOrbitAxis()
          }
        }
      }
    }

    // 工作台纸雕灯自然暖光微呼吸（随昼夜自适应强度平滑变化）
    for (const lamp of this.placedLamps) {
      const flicker = 0.99 + 0.01 * Math.sin(t * 1.65 + lamp.phase)
      lamp.spillLight.intensity =
        lamp.baseLightIntensity * this.lastSnapshot.lampAdaptiveIntensity * flicker
    }

    // 漂浮金色光尘
    const posAttr = this.dustGeo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < posAttr.count; i++) {
      const py = posAttr.getY(i) + dt * 0.024
      posAttr.setY(i, py > 2.85 ? 0.45 : py)
      posAttr.setX(i, posAttr.getX(i) + Math.sin(t * 0.5 + this.dustPhases[i]) * dt * 0.011)
    }
    posAttr.needsUpdate = true

    // 驱动「剪纸动起来」展板 GIF 实时帧更新
    for (const tile of this.animatedTiles) {
      if (tile.player.update(dt, t)) {
        tile.texture.needsUpdate = true
      }
    }

    if (!this.camLerp?.paper) {
      this.controls.update()
      this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, LEFT_X + 0.35, RIGHT_X - 0.35)
      this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 0.45, ROOM_H - 0.36)
      this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, BACK_Z + 0.35, FRONT_Z - 0.35)
    }

    if (this.paperFocusActive && !this.camLerp) {
      // 保持正上方垂直俯视，但允许在桌面范围内自由平移与缩放
      this.applyPaperCameraTransform()
    }

    if (paperLerpDone) this.emitPaperSurfaceRect()

    courtyard.render(this.renderer, this.camera, this.scene)
  }

  private clearObject3D(group: THREE.Object3D): void {
    while (group.children.length > 0) {
      const child = group.children[0]
      group.remove(child)
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const m of mats) {
            if ('map' in m && m.map) (m.map as THREE.Texture).dispose()
            if ('bumpMap' in m && m.bumpMap) (m.bumpMap as THREE.Texture).dispose()
            if ('aoMap' in m && m.aoMap) (m.aoMap as THREE.Texture).dispose()
            if ('emissiveMap' in m && m.emissiveMap) (m.emissiveMap as THREE.Texture).dispose()
            m.dispose()
          }
        }
      })
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.rafId) {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
    }
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (this.pointerBound) {
      this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
      this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp)
      this.pointerBound = false
    }
    for (const tile of this.animatedTiles) {
      tile.player.dispose()
      tile.texture.dispose()
    }
    this.animatedTiles = []
    this.clearObject3D(this.scene)
    this.dustGeo?.dispose()
    this.dustMat?.map?.dispose()
    this.dustMat?.dispose()
    this.customActiveCutTex?.dispose()
    this.customActiveCutTex = null
    this.defaultActiveCutTex?.dispose()
    this.defaultActiveCutTex = null
    this.courtyard?.dispose()
    this.courtyard = null
    this.sunLight?.shadow.dispose()
    this.clock.dispose()
    this.brassMat?.envMap?.dispose()
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

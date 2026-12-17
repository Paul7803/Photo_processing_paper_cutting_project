/**
 * 第四阶段「结果展示 · 剪纸工作室」核心领域模型与接口契约。
 *
 * 设计原则：
 * 1. 与前三阶段的数据契约解耦，仅通过适配器读取主工程（Project）图层；
 * 2. 面向未来后端算法扩展预留清晰接口（深度分层、自适应分层、外部空间入口）；
 * 3. 所有实体均可序列化为 JSON，支持工程保存/恢复与单场景独立 HTML 导出。
 */

/** 工作室可切换的五大视角/功能区 */
export type StudioZone = 'overview' | 'workbench' | 'gallery' | 'animate' | 'door'

/** 统一输入适配器支持的格式 */
export type PatternInputFormat = 'binary' | 'raster' | 'svg' | 'gif' | 'project'

/** 经过输入适配器归一化后的剪纸图像资产 */
export interface NormalizedPattern {
  inputType?: 'image' | 'paired' | 'papercut'
  referenceUrl?: string
  id: string
  name: string
  sourceFormat: PatternInputFormat
  width: number
  height: number
  /** 宽高比 width / height，用于相框与展板自适应 */
  aspectRatio: number
  /** 可直接预览的彩色/原图 Data URL */
  originalDataUrl: string
  /** 归一化后的二值剪纸掩码（255 = 纸张实体，0 = 镂空透光）PNG Data URL */
  maskDataUrl: string
  /** 矢量化平滑后的 SVG 掩码 Data URL（用于抗锯齿高分辨率纸雕渲染） */
  svgDataUrl?: string
  /** 可选：原始 0/1 二值矩阵（行优先） */
  binaryMatrix?: number[][]
}

/** 纸雕灯分层模式 */
export type LampLayerMode = 'auto' | 'single' | 'depth' | 'adaptive'

/** 纸雕灯相框材质配色（曜石黑 / 胡桃棕 / 素雅白） */
export type LampFrameColor = 'obsidian' | 'walnut' | 'ivory'

/** 面光源色彩模式（纯色 / 冷暖渐变 / 色彩分层） */
export type AreaLightStyle = 'solid' | 'gradient' | 'bands'

/** 点光源类型（可与面光源共存） */
export type PointLightKind = 'none' | 'sun' | 'moon'

/** 光源布置模式：背板主光 vs 单层夹层发光（可切换所在层并向邻层散射） */
export type LampLightMode = 'backplate' | 'interlayer'

/** 可选背景装饰层 */
export type LampBackgroundEffect = 'none' | 'stars' | 'fireworks' | 'peaks' | 'river' | 'oldTown' | 'moonLake'

/** 可选前景帧景装饰层（树状/叶状花纹，仅作边缘点缀） */
export type LampForegroundEffect = 'none' | 'pine' | 'bamboo' | 'canopy' | 'forest' | 'grove' | 'walkers' | 'willows'

/** 单个纸雕剪纸层（depthIndex = 0 为最远背景层，递增至最近前景层） */
export interface LampPaperLayer {
  id: string
  name: string
  /** 0 = 最远（最亮最透），N-1 = 最近（最深剪影） */
  depthIndex: number
  /** 该层的纸张掩码（白色/不透明为纸张实体，黑色/透明为镂空） */
  maskDataUrl: string
  /** 可选：平滑矢量 SVG 掩码（优先用于无锯齿高分辨率纸雕渲染） */
  svgDataUrl?: string
  /** 该层透光率/明度微调系数 (0.2 ~ 1.4) */
  translucency: number
  /** 该层是否启用显示 */
  visible: boolean
}

/** 纸雕灯完整光影与物理材质配置 */
export interface LampLightingConfig {
  /** 光源模式：背板整体背光 或 单层夹层发光 */
  mode: LampLightMode
  /** 夹层模式下，光源放置在哪个剪纸层之下（0 ~ layers.length - 1） */
  activeInterLayerIndex: number

  /** 面光源开关与配色 */
  areaEnabled: boolean
  areaStyle: AreaLightStyle
  areaColor: string
  areaGradientTop: string
  areaGradientBottom: string
  areaBandColors: [string, string, string]
  areaIntensity: number

  /** 点光源（太阳/月亮），可与面光源共存，位置可自由拖拽确定 */
  pointKind: PointLightKind
  /** 归一化 X 坐标 (0.08 ~ 0.92) */
  pointX: number
  /** 归一化 Y 坐标 (0.08 ~ 0.92) */
  pointY: number
  /** 发光核心半径比例 (0.06 ~ 0.36) */
  pointRadius: number
  pointIntensity: number
  pointColor: string

  /** 物理光影微细节控制 */
  /** 漫反射与向邻层散射强度 (0 ~ 1.5) */
  scatterStrength: number
  /** 层间投影柔和深度 (0 ~ 1.5) */
  shadowDepth: number
  /** 激光切面边缘溢光与光晕 (0 ~ 1.5) */
  rimLightIntensity: number
  /** 特种纸纤维肌理强度 (0 ~ 1) */
  paperFiberStrength: number
  /** 纸层 Z 轴间距系数 (0.5 ~ 2.2) */
  layerSpacing: number
  /** 前深后浅透光衰减对比度 (0.5 ~ 1.6) */
  translucencyCurve: number
  /** 纸张基准色调（控制纸面暖度） */
  paperTint: string
}

/** 一件保存在工作台上的纸雕灯成品 */
export interface PaperCutLamp {
  id: string
  name: string
  createdAt: number
  width: number
  height: number
  aspectRatio: number
  sourceDataUrl: string
  splitSource?: NormalizedPattern
  splitPreset?: 'balanced' | 'composition' | 'silhouette'
  customDepthUrl?: string
  layerMode: LampLayerMode
  frameColor: LampFrameColor
  lighting: LampLightingConfig
  subjectScale?: number
  subjectOffset?: number
  background: LampBackgroundEffect
  foreground: LampForegroundEffect
  layers: LampPaperLayer[]
  /** 预合成的前视图缩略图（也用于工作台 3D 展示和导出） */
  previewDataUrl?: string
  /** 标记当前分层是否使用了后端真实算法 */
  backendSplit?: boolean
  splitNote?: string
}

/** 窗花剪纸展览墙上的单件展品 */
export interface ExhibitionArtwork {
  id: string
  name: string
  imageDataUrl: string
  width: number
  height: number
  /** 展框严格按该宽高比自适应 */
  aspectRatio: number
  /** 是否衬底米白宣纸 */
  hasPaperBacking: boolean
  /** 框体色调 */
  frameTone: 'walnut' | 'ebony' | 'gold'
  createdAt: number
}

/** 「剪纸动起来」展板上的单个 GIF 动图条目 */
export interface AnimatedCutItem {
  id: string
  name: string
  /** 原始 GIF data URL 或本地 Object URL / 内置生成的动态画布标识 */
  gifDataUrl: string
  width: number
  height: number
  aspectRatio: number
  /** 若为内置示例，可指定程序化动画类型；用户上传的真实 .gif 为 undefined */
  proceduralPreset?: 'butterfly' | 'lantern-sway' | 'lotus-bloom' | 'crane-flight'
  createdAt: number
}

/** 工作室 24 小时昼夜时间系统状态 */
export interface StudioTimeState {
  /** 是否启用动态「时间」系统（关闭时维持柔和恒定展陈光影） */
  enabled: boolean
  /** 开启时间功能后是否自动按 24 小时流动 */
  autoCycle: boolean
  /** 当前分钟数 0 ~ 1439（默认 06:38 晨光） */
  minutes: number
  /** 自动流动速度（分钟/秒，默认 24 即 1 分钟走完一天） */
  minutesPerSecond: number
}

/** 可保存/导入的工作室展示工程文件格式 */
export interface ShowcaseProjectSnapshot {
  version: 2
  savedAt: number
  time: StudioTimeState
  activeZone: StudioZone
  lamps: PaperCutLamp[]
  exhibitions: ExhibitionArtwork[]
  animations: AnimatedCutItem[]
}

/** 创建默认的高级暖色纸雕灯光影配置 */
export function createDefaultLampLighting(): LampLightingConfig {
  return {
    mode: 'backplate',
    activeInterLayerIndex: 0,
    areaEnabled: true,
    areaStyle: 'gradient',
    areaColor: '#f5a54a',
    areaGradientTop: '#1d1647',
    areaGradientBottom: '#ec7c32',
    areaBandColors: ['#1b1848', '#b85042', '#ffcf70'],
    areaIntensity: 1.05,
    pointKind: 'sun',
    pointX: 0.52,
    pointY: 0.38,
    pointRadius: 0.2,
    pointIntensity: 1.0,
    pointColor: '#fff3c4',
    scatterStrength: 0.85,
    shadowDepth: 0.95,
    rimLightIntensity: 0.85,
    paperFiberStrength: 0.72,
    layerSpacing: 1.0,
    translucencyCurve: 1.0,
    paperTint: '#f4e6d0',
  }
}

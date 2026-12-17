/**
 * 24 小时自然昼夜光影控制器（DayNightController）。
 *
 * 设计核心：
 * - 采用周期性多关键帧 + C1 平滑插值（smoothstep），彻底消除时间滑块拖动或自动流逝时的亮度跳变；
 * - 同步驱动窗外晴空/星空渐变、太阳与月光弧线、室内漫反射、壁灯与台灯；
 * - 为工作台纸雕灯输出平滑的 `lampAdaptiveIntensity` 系数，实现「昼间温润、暮夜璀璨」的自适应光度调节；
 * - 展览墙顶射灯保持恒定克制的画廊照度（昼夜充足且不溢出干扰纸雕灯夜景氛围）。
 */

import * as THREE from 'three'

export interface LightingSnapshot {
  hour: number
  isNight: boolean
  /** 0 = 纯白昼，1 = 纯深夜（用于星空淡入、台灯壁灯平滑渐亮） */
  nightFactor: number

  sunPos: THREE.Vector3
  sunTarget: THREE.Vector3
  sunColor: THREE.Color
  sunIntensity: number

  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number

  windowFillColor: THREE.Color
  windowFillIntensity: number

  ceilingBounceIntensity: number
  daySkyTint: THREE.Color
  nightSkyOpacity: number
  windowGlassTint: THREE.Color
  windowGlassOpacity: number
  /** 窗外 3D 竹林随昼夜平滑变色（白昼暖青绿 → 夜间深靛蓝黑剪影） */
  bambooLeafColor: THREE.Color
  dustOpacity: number

  /** 室内实用暖灯（台灯、门侧壁灯）平滑增益 */
  practicalLampBoost: number
  /** 纸雕灯随室外光线自适应的发光强度倍数（平滑无跳变） */
  lampAdaptiveIntensity: number
  /** 纸雕灯表面自发光系数 */
  lampEmissiveScale: number
  /** 展览墙射灯强度（稳定且严格局限于右墙） */
  gallerySpotIntensity: number
  /** 渲染器曝光度（平滑微调，防止夜间发灰或日间过曝） */
  exposure: number
}

interface Keyframe {
  hour: number
  nightFactor: number
  sunColor: number
  sunIntensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  windowFillIntensity: number
  ceilingBounce: number
  daySkyTint: number
  practicalBoost: number
  lampAdaptive: number
  lampEmissive: number
  gallerySpot: number
  exposure: number
}

/**
 * 覆盖 0:00 ~ 24:00 的周期性平滑关键帧表（首尾 0h 与 24h 完全一致，保证跨午夜无缝循环）。
 */
const KEYFRAMES: Keyframe[] = [
  {
    hour: 0.0,
    nightFactor: 1.0,
    sunColor: 0x6f90d6,
    sunIntensity: 0.55,
    hemiSky: 0x3b4d74,
    hemiGround: 0x452b1c,
    hemiIntensity: 0.42,
    windowFillIntensity: 0.34,
    ceilingBounce: 0.58,
    daySkyTint: 0x1e2c4c,
    practicalBoost: 1.75,
    lampAdaptive: 1.56,
    lampEmissive: 1.38,
    gallerySpot: 1.42,
    exposure: 1.04,
  },
  {
    hour: 4.5,
    nightFactor: 0.94,
    sunColor: 0x7b92c8,
    sunIntensity: 0.52,
    hemiSky: 0x485678,
    hemiGround: 0x4c3020,
    hemiIntensity: 0.46,
    windowFillIntensity: 0.42,
    ceilingBounce: 0.65,
    daySkyTint: 0x2c3b5e,
    practicalBoost: 1.65,
    lampAdaptive: 1.5,
    lampEmissive: 1.32,
    gallerySpot: 1.4,
    exposure: 1.05,
  },
  {
    hour: 5.7,
    nightFactor: 0.42,
    sunColor: 0xffa65e,
    sunIntensity: 1.65,
    hemiSky: 0xffe2be,
    hemiGround: 0x7e5738,
    hemiIntensity: 0.82,
    windowFillIntensity: 1.35,
    ceilingBounce: 1.05,
    daySkyTint: 0xffd09a,
    practicalBoost: 1.28,
    lampAdaptive: 1.24,
    lampEmissive: 1.16,
    gallerySpot: 1.34,
    exposure: 1.09,
  },
  {
    hour: 6.63, // 06:38 经典晨光参照时刻
    nightFactor: 0.08,
    sunColor: 0xffd796,
    sunIntensity: 3.15,
    hemiSky: 0xfff1dc,
    hemiGround: 0xa67b52,
    hemiIntensity: 1.16,
    windowFillIntensity: 2.2,
    ceilingBounce: 1.45,
    daySkyTint: 0xfff7ea,
    practicalBoost: 1.02,
    lampAdaptive: 1.06,
    lampEmissive: 1.05,
    gallerySpot: 1.28,
    exposure: 1.12,
  },
  {
    hour: 9.0,
    nightFactor: 0.0,
    sunColor: 0xffebd0,
    sunIntensity: 3.65,
    hemiSky: 0xf4f4f2,
    hemiGround: 0xac825a,
    hemiIntensity: 1.38,
    windowFillIntensity: 2.55,
    ceilingBounce: 1.58,
    daySkyTint: 0xfdf8ee,
    practicalBoost: 0.78,
    lampAdaptive: 0.9,
    lampEmissive: 0.95,
    gallerySpot: 1.22,
    exposure: 1.13,
  },
  {
    hour: 12.5,
    nightFactor: 0.0,
    sunColor: 0xfff5e4,
    sunIntensity: 3.95,
    hemiSky: 0xedf2ff,
    hemiGround: 0xae8660,
    hemiIntensity: 1.48,
    windowFillIntensity: 2.75,
    ceilingBounce: 1.62,
    daySkyTint: 0xf5f7fc,
    practicalBoost: 0.68,
    lampAdaptive: 0.84,
    lampEmissive: 0.92,
    gallerySpot: 1.2,
    exposure: 1.13,
  },
  {
    hour: 16.0,
    nightFactor: 0.05,
    sunColor: 0xffdc9f,
    sunIntensity: 3.15,
    hemiSky: 0xffe4c2,
    hemiGround: 0x996d48,
    hemiIntensity: 1.18,
    windowFillIntensity: 2.05,
    ceilingBounce: 1.38,
    daySkyTint: 0xffe2b4,
    practicalBoost: 0.96,
    lampAdaptive: 1.04,
    lampEmissive: 1.04,
    gallerySpot: 1.26,
    exposure: 1.11,
  },
  {
    hour: 17.8,
    nightFactor: 0.36,
    sunColor: 0xff8c48,
    sunIntensity: 1.68,
    hemiSky: 0xd8936e,
    hemiGround: 0x744c30,
    hemiIntensity: 0.82,
    windowFillIntensity: 1.22,
    ceilingBounce: 1.02,
    daySkyTint: 0xe68854,
    practicalBoost: 1.32,
    lampAdaptive: 1.28,
    lampEmissive: 1.2,
    gallerySpot: 1.35,
    exposure: 1.08,
  },
  {
    hour: 19.3,
    nightFactor: 0.82,
    sunColor: 0x8b86b8,
    sunIntensity: 0.68,
    hemiSky: 0x5c648a,
    hemiGround: 0x543524,
    hemiIntensity: 0.54,
    windowFillIntensity: 0.52,
    ceilingBounce: 0.72,
    daySkyTint: 0x3b446d,
    practicalBoost: 1.62,
    lampAdaptive: 1.48,
    lampEmissive: 1.32,
    gallerySpot: 1.4,
    exposure: 1.05,
  },
  {
    hour: 21.5, // 21:30 静谧夜景参照时刻
    nightFactor: 1.0,
    sunColor: 0x6e8fd4,
    sunIntensity: 0.58,
    hemiSky: 0x3e5078,
    hemiGround: 0x472d1e,
    hemiIntensity: 0.44,
    windowFillIntensity: 0.36,
    ceilingBounce: 0.6,
    daySkyTint: 0x1e2c4c,
    practicalBoost: 1.75,
    lampAdaptive: 1.56,
    lampEmissive: 1.38,
    gallerySpot: 1.42,
    exposure: 1.04,
  },
  {
    hour: 24.0,
    nightFactor: 1.0,
    sunColor: 0x6f90d6,
    sunIntensity: 0.55,
    hemiSky: 0x3b4d74,
    hemiGround: 0x452b1c,
    hemiIntensity: 0.42,
    windowFillIntensity: 0.34,
    ceilingBounce: 0.58,
    daySkyTint: 0x1e2c4c,
    practicalBoost: 1.75,
    lampAdaptive: 1.56,
    lampEmissive: 1.38,
    gallerySpot: 1.42,
    exposure: 1.04,
  },
]

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpColor(hexA: number, hexB: number, t: number): THREE.Color {
  return new THREE.Color(hexA).lerp(new THREE.Color(hexB), t)
}

/**
 * 计算任意时刻（0 ~ 1440 分钟）对应的平滑光影快照。
 * 当 `timeEnabled = false` 时，返回柔和均衡的「展厅恒定晨光（约 06:38）」状态。
 */
export function evaluateStudioLighting(minutes: number, timeEnabled: boolean): LightingSnapshot {
  const effectiveMinutes = timeEnabled ? ((minutes % 1440) + 1440) % 1440 : 6 * 60 + 38
  const hour = effectiveMinutes / 60

  // 查找相邻关键帧并进行 smoothstep 平滑插值
  let k0 = KEYFRAMES[0]
  let k1 = KEYFRAMES[KEYFRAMES.length - 1]
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i]
      k1 = KEYFRAMES[i + 1]
      break
    }
  }
  const span = Math.max(0.0001, k1.hour - k0.hour)
  const u = smoothstep((hour - k0.hour) / span)

  const nightFactor = lerp(k0.nightFactor, k1.nightFactor, u)

  // 太阳与月亮平滑方位（日间从左后窗扫向右后窗，夜间平缓过渡至高空月光角）
  const dayT = Math.max(0, Math.min(1, (hour - 5.2) / 13.8))
  const elev = Math.sin(dayT * Math.PI)
  const daySunX = lerp(-4.2, 2.2, dayT)
  const daySunY = lerp(2.4, 7.2, Math.pow(Math.max(0, elev), 0.85))
  const dayTargetX = lerp(1.05, -0.85, dayT)

  const moon = smoothstep((nightFactor - 0.5) / 0.45)
  const sunX = lerp(daySunX, -2.2, moon)
  const sunY = lerp(daySunY, 4.9, moon)
  const targetX = lerp(dayTargetX, 0.25, moon)

  const sunColor = lerpColor(k0.sunColor, k1.sunColor, u)
  const daySkyTint = lerpColor(k0.daySkyTint, k1.daySkyTint, u)

  // Warm indirect room light survives dusk. The sun fades before switching to
  // moonlight so the moving window shadow never sweeps back at full strength.
  const daylight = 1 - smoothstep((nightFactor - 0.08) / 0.66)
  const twilight = 4 * nightFactor * (1 - nightFactor)
  const hemiSky = lerpColor(k0.hemiSky, k1.hemiSky, u)
  const hemiGround = lerpColor(k0.hemiGround, k1.hemiGround, u)
  hemiSky.lerp(new THREE.Color(0xffe1c2), nightFactor * 0.71)
  hemiGround.lerp(new THREE.Color(0xd6c4b4), 0.65)
  const bambooLeafColor = new THREE.Color(0x9f9a68).multiply(daySkyTint)
    .lerp(new THREE.Color(0x142932), smoothstep(nightFactor))
  return {
    hour,
    isNight: nightFactor > 0.55,
    nightFactor,
    sunPos: new THREE.Vector3(sunX, sunY, -6.95),
    sunTarget: new THREE.Vector3(targetX, 0.28, 0.55),
    sunColor,
    sunIntensity: lerp(k0.sunIntensity, k1.sunIntensity, u) * daylight * 1.48 + 0.14 * moon,
    hemiSky,
    hemiGround,
    hemiIntensity: lerp(k0.hemiIntensity, k1.hemiIntensity, u) * 0.92 + 0.38 * nightFactor,
    windowFillColor: sunColor.clone().lerp(new THREE.Color(0xfff9f2), daylight * 0.72),
    windowFillIntensity: lerp(k0.windowFillIntensity, k1.windowFillIntensity, u) * 1.18 + nightFactor * 0.58,
    ceilingBounceIntensity: lerp(k0.ceilingBounce, k1.ceilingBounce, u) + nightFactor * 1.48,
    daySkyTint,
    nightSkyOpacity: smoothstep(nightFactor),
    windowGlassTint: daySkyTint.clone().multiplyScalar(1.7).lerp(new THREE.Color(0x6d91bf), nightFactor),
    windowGlassOpacity: 0.82 * daylight + 0.07 * nightFactor + 0.25 * twilight,
    bambooLeafColor,
    dustOpacity: 0.17 * daylight,
    practicalLampBoost: lerp(k0.practicalBoost, k1.practicalBoost, u),
    lampAdaptiveIntensity: lerp(k0.lampAdaptive, k1.lampAdaptive, u) * (0.48 + 0.3 * nightFactor),
    lampEmissiveScale: lerp(k0.lampEmissive, k1.lampEmissive, u) * (0.88 + 0.36 * nightFactor),
    gallerySpotIntensity: lerp(k0.gallerySpot, k1.gallerySpot, u) * 2.35,
    exposure: lerp(k0.exposure, k1.exposure, u) * 0.93,
  }
}

/** 格式化分钟数为 HH:MM */
export function formatTimeMinutes(minutes: number): string {
  const safe = ((Math.floor(minutes) % 1440) + 1440) % 1440
  const h = Math.floor(safe / 60)
  const m = safe % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

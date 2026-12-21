import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import type { PhotoGuide, TransformParams } from '../types/project'
import { Slider } from './Slider'

const selectClass = 'mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]'
const percent = (v: number) => Math.round(v * 100) + '%'

type Props = {
  params: TransformParams
  setParam: <K extends keyof TransformParams>(key: K, value: TransformParams[K]) => void
}

export function PhotoControls({ params, setParam }: Props) {
  return (
    <>
      <label className="text-xs text-[#c9bcae]">
        主体提取
        <select value={params.extraction} className={selectClass}
          onChange={e => setParam('extraction', e.target.value as TransformParams['extraction'])}>
          <option value="auto">自动分离背景</option>
          <option value="center">居中主体 · 适合杂乱背景</option>
          <option value="whole">保留整图 · 跳过分割</option>
        </select>
      </label>
      <Slider label="细节层级" value={params.detail} min={0} max={1} step={0.05}
        onChange={v => setParam('detail', v)} format={percent} />
      {params.mode === 'architecture' && (
        <label className="flex items-start gap-2 text-xs">
          <input className="mt-0.5" type="checkbox" checked={params.simplifyArchitecture}
            onChange={e => setParam('simplifyArchitecture', e.target.checked)} />
          <span>简化纹理
            <span className="mt-1 block text-[11px] text-[#b9aba0]">合并屋面碎孔，保留长线。调低细节可进一步简化。</span>
          </span>
        </label>
      )}
      {params.mode === 'feather' ? (
        <Slider label="羽纹密度" value={params.ornament} min={0} max={1} step={0.05}
          onChange={v => setParam('ornament', v)} format={v => v ? percent(v) : '关闭'} />
      ) : (
        <label className="text-xs text-[#c9bcae]">
          建筑对称
          <select value={params.mirror} className={selectClass}
            onChange={e => setParam('mirror', e.target.value as TransformParams['mirror'])}>
            <option value="none">保留原视角</option>
            <option value="left">保留左侧，镜像至右侧</option>
            <option value="right">保留右侧，镜像至左侧</option>
          </select>
        </label>
      )}
      <label className="text-xs text-[#c9bcae]">
        窗花边框
        <select className={selectClass} value={params.photoFrame}
          onChange={e => setParam('photoFrame', e.target.value as TransformParams['photoFrame'])}>
          <option value="none">无边框</option>
          <option value="circle">圆框</option>
          <option value="double">双环菱纹</option>
        </select>
      </label>
      {params.photoFrame !== 'none' ? (
        <p className="text-[11px] text-[#b9aba0]">自动缩放并居中，让轮廓与圆框相接。</p>
      ) : params.extraction !== 'whole' && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={params.centerSubject}
            onChange={e => setParam('centerSubject', e.target.checked)} />
          放大主体并居中
        </label>
      )}
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={params.joinNearby}
          onChange={e => setParam('joinNearby', e.target.checked)} />
        短桥连接相邻纸块
      </label>
    </>
  )
}

const tools = {
  keep: { label: '保留', color: '#047857', symbol: '+' },
  remove: { label: '去除', color: '#c8102e', symbol: '−' },
  eye: { label: '点睛', color: '#8b5600', symbol: '◎' },
}

export function PhotoMarkers({ imageUrl, params, setParam }: Props & { imageUrl: string }) {
  const [active, setActive] = useState<PhotoGuide['kind']>('keep')
  const { guides, mode, extraction } = params
  const [diameter, setDiameter] = useState(3)
  const [show, setShow] = useState(true)
  const [overlay, setOverlay] = useState('')
  const [status, setStatus] = useState('')
  const [size, setSize] = useState({ w: 1, h: 1 })
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const stroke = useRef<PhotoGuide | null>(null)
  const available = (Object.keys(tools) as PhotoGuide['kind'][]).filter(
    k => k === 'eye' ? mode === 'feather' : extraction !== 'whole')
  const tool = available.includes(active) ? active : available[0]
  const preview = show && extraction !== 'whole'
  useEffect(() => {
    setOverlay('')
    setStatus('')
    if (!preview) return
    const controller = new AbortController()
    const { signal } = controller
    setStatus('正在分割…')
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.previewSubject(imageUrl, { mode, extraction, guides }, signal)
        if (signal.aborted) return
        setOverlay(result.overlay)
        setStatus(result.empty ? '未找到主体，请涂抹要保留的区域。' : '青色为提取的主体')
      } catch {
        if (!signal.aborted) setStatus('分割预览失败，请检查后端或切换预览重试。')
      }
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [imageUrl, mode, extraction, guides, preview])

  type Pointer = React.PointerEvent<HTMLImageElement>
  const locate = (e: Pointer): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    const clamp = (v: number) => Math.max(0, Math.min(1, v))
    return [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)]
  }
  const start = (e: Pointer) => {
    if (!tool || !e.isPrimary || e.button !== 0 || guides.length >= 64) return
    const [x, y] = locate(e)
    if (tool === 'eye') {
      setParam('guides', [...guides, { kind: tool, x, y }])
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    stroke.current = { kind: tool, x, y, radius: diameter / 200, path: [] }
    setCursor([x, y])
  }
  const move = (e: Pointer) => {
    if (!e.isPrimary) return
    const point = locate(e)
    const g = stroke.current
    if (g?.path && e.currentTarget.hasPointerCapture(e.pointerId)) {
      const [x, y] = g.path.at(-1) ?? [g.x, g.y]
      if (Math.hypot(point[0]-x, point[1]-y) > .001) {
        if (g.path.length >= 512) g.path = g.path.filter((_, i) => i % 2 === 0)
        g.path.push(point)
      }
    }
    setCursor(point)
  }
  const finish = (e: Pointer) => {
    if (!stroke.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    move(e)
    setParam('guides', [...guides, stroke.current])
    stroke.current = null
    setCursor(null)
  }
  const { w, h } = size
  const side = Math.max(w, h)
  const visible = guides.map((g, i) => ({ g, i })).filter(({ g }) => available.includes(g.kind))
  const remove = (i: number) => setParam('guides', guides.filter((_, j) => j !== i))
  const marks = visible.map(v => v.g)
  if (stroke.current) marks.push(stroke.current)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      {tool && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {available.map(k => (
            <button key={k} aria-pressed={tool === k} onClick={() => setActive(k)}
              className="rounded border border-white/15 px-2 py-1 text-[#f2e9dc] hover:bg-white/10"
              style={tool === k ? { backgroundColor: tools[k].color } : undefined}>
              {tools[k].symbol} {tools[k].label}
            </button>
          ))}
          <button className="ml-auto disabled:opacity-40" disabled={!visible.length}
            onClick={() => remove(visible[visible.length-1].i)}>撤销一笔</button>
          <button className="text-[#c9bcae] disabled:opacity-40" disabled={!guides.length}
            onClick={() => setParam('guides', [])}>清空标记</button>
        </div>
      )}
      {extraction !== 'whole' && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#d6c2ac]">
          {tool !== 'eye' && <label className="flex items-center gap-2">笔径
            <input className="w-24 accent-[#df493b]" type="range" min={1} max={15}
              value={diameter} onChange={e => setDiameter(Number(e.target.value))} />
            {diameter}%
          </label>}
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />
            主体预览
          </label>
          <span role="status" className="text-[11px] text-teal-200">{status}</span>
        </div>
      )}
      <div className="flex min-h-40 flex-1 items-center justify-center rounded bg-[#14110f] p-2">
        <div className="relative max-w-full">
          <img src={imageUrl} alt="输入照片" draggable={false}
            onLoad={e => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onPointerDown={start} onPointerMove={move} onPointerUp={finish}
            onPointerLeave={() => setCursor(null)}
            onLostPointerCapture={() => { stroke.current = null; setCursor(null) }}
            className={'block max-h-[clamp(145px,calc(100vh-470px),52vh)] max-w-full ' +
              (tool ? 'cursor-crosshair touch-none select-none' : '')} />
          {preview && overlay && <img src={overlay} alt="主体分割" className="pointer-events-none absolute inset-0 h-full w-full opacity-35" />}
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
            {marks.map(({ x, y, kind, path, radius }, i) => radius && (
              <polyline key={i} points={[[x,y], ...(path?.length ? path : [[x,y]])].map(([a,b]) => `${a*w},${b*h}`).join(' ')}
                fill="none" stroke={tools[kind].color} strokeWidth={radius*side*2}
                strokeLinecap="round" strokeLinejoin="round" opacity={i < visible.length ? .55 : .85} />
            ))}
            {cursor && tool && tool !== 'eye' && <circle cx={cursor[0]*w} cy={cursor[1]*h} r={diameter*side/200}
              fill={tools[tool].color} fillOpacity=".35" stroke="white" vectorEffect="non-scaling-stroke" />}
          </svg>
          {visible.map(({ g, i }) => !g.radius && (
            <button key={i} title={'删除标记 · ' + tools[g.kind].label}
              className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white text-xs text-white shadow"
              style={{ left: g.x * 100 + '%', top: g.y * 100 + '%', backgroundColor: tools[g.kind].color }}
              onClick={() => remove(i)}>{tools[g.kind].symbol}</button>
          ))}
        </div>
      </div>
      {tool && (
        <p className="text-[11px] leading-relaxed text-[#b9aba0]">
          {guides.length >= 64 ? '已满 64 笔，请撤销或清空。' : tool === 'eye' ? '点击鸟眼中心添加眼纹，点击标记删除。' :
            '在原图上拖动涂抹，绿色保留、红色去除。画笔只调整主体范围，不直接填红或镂空。'}
        </p>
      )}
    </div>
  )
}

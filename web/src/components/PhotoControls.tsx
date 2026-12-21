import { useState } from 'react'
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
  const guides = params.guides
  const available = (Object.keys(tools) as PhotoGuide['kind'][]).filter(
    k => k === 'eye' ? params.mode === 'feather' : params.extraction !== 'whole')
  const tool = available.includes(active) ? active : available[0]
  const mark = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!tool || guides.length >= 64) return
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.max(0, Math.min(1, n))
    setParam('guides', [...guides, {
      kind: tool, x: clamp((e.clientX-left)/width), y: clamp((e.clientY-top)/height),
    }])
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      {tool && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {available.map(k => (
            <button key={k} aria-pressed={tool === k} onClick={() => setActive(k)}
              className="rounded border border-white/15 px-2 py-1 text-[#f2e9dc] hover:bg-white/10"
              style={tool === k ? { backgroundColor: tools[k].color } : undefined}>
              {tools[k].symbol} {tools[k].label}
            </button>
          ))}
          <button className="ml-auto text-[#c9bcae] disabled:opacity-40"
            disabled={!guides.length} onClick={() => setParam('guides', [])}>清空标记</button>
        </div>
      )}
      <div className="flex min-h-40 flex-1 items-center justify-center rounded bg-[#14110f] p-2">
        <div className="relative max-w-full">
          <img src={imageUrl} alt="输入照片" draggable={false} onClick={mark}
            className={'block max-h-[clamp(145px,calc(100vh-470px),52vh)] max-w-full ' + (tool ? 'cursor-crosshair' : '')} />
          {guides.map(({ x, y, kind }, i) => available.includes(kind) && (
            <button key={i} title={'删除标记 · ' + tools[kind].label}
              className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white text-xs text-white shadow"
              style={{ left: x * 100 + '%', top: y * 100 + '%', backgroundColor: tools[kind].color }}
              onClick={() => setParam('guides', guides.filter((_, j) => j !== i))}>
              {tools[kind].symbol}
            </button>
          ))}
        </div>
      </div>
      {tool && (
        <p className="text-[11px] leading-relaxed text-[#b9aba0]">
          {guides.length >= 64 ? '标记已满。' : tool === 'eye' ? '点击鸟眼中心添加弧形眼纹。' :
            '可选：点击原图标记要' + tools[tool].label + '的区域。'}点击标记可删除。
        </p>
      )}
    </div>
  )
}

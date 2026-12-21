import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createPaperShapeMask,
  getPaperShape,
  PAPER_COLOR_PRESETS,
  PAPER_SHAPES,
  type PaperShapeId,
} from '../canvas/paperShapes'
import { DesignStudio, type StudioMode } from '../components/DesignStudio'
import { MaskPreview } from '../components/MaskPreview'
import { PhotoControls, PhotoMarkers } from '../components/PhotoControls'
import { api } from '../api/client'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { fileToDataUrl } from '../lib/image'
import { maskToDataUrl, maskToImageData } from '../lib/mask'
import { useShowcaseStore } from '../showcase/store/useShowcaseStore'
import { useProject } from '../store/useProject'
import {
  CANVAS_SIZE,
  defaultFoldState,
  defaultTransformParams,
  type GlyphCarving,
  type GlyphFontOption,
  type GlyphFrame,
  type GlyphPattern,
  type GlyphPolarity,
  type SourceKind,
  type TransformParams,
  type TransformResponse,
} from '../types/project'

const DEFAULT_GLYPH_FONTS: GlyphFontOption[] = [
  { id: 'default', label: '思源黑体', hint: '现代醒目（默认）' },
]

const GLYPH_FRAME_OPTIONS: { value: GlyphFrame; label: string }[] = [
  { value: 'none', label: '无边框' },
  { value: 'square', label: '方框' },
  { value: 'circle', label: '圆框' },
  { value: 'diamond', label: '菱形斗方' },
  { value: 'petal', label: '莲瓣花框' },
  { value: 'scallop', label: '锯齿团花' },
]

const GLYPH_CARVING_OPTIONS: { value: GlyphCarving; label: string }[] = [
  { value: 'none', label: '实心' },
  { value: 'hollow', label: '双钩空心' },
  { value: 'crescent', label: '月牙内雕' },
  { value: 'dot', label: '珠点内雕' },
]

const GLYPH_PATTERN_OPTIONS: { value: GlyphPattern; label: string }[] = [
  { value: 'none', label: '无底纹' },
  { value: 'ice', label: '冰裂纹' },
  { value: 'lattice', label: '窗棂菱格' },
  { value: 'rays', label: '放射光芒' },
]

const GLYPH_PRESET_CHARS = ['福', '喜', '囍', '春', '寿', '家']

function PaperPreview({ result }: { result: TransformResponse }) {
  const layer = result.layers[0]
  return (
    <div className="relative min-h-36 flex-1">
      <div className="absolute inset-0 flex items-center justify-center">
        <MaskPreview fitInk dataUrl={layer.maskDataUrl} color={layer.paperColor}
          className="max-h-full max-w-full rounded-md p-3" />
      </div>
    </div>
  )
}

const KINDS: { id: SourceKind | StudioMode; label: string; hint: string }[] = [
  { id: 'photo', label: '照片', hint: '上传人像 / 动物 / 建筑等照片' },
  { id: 'text', label: '文字描述', hint: '一句话描述想要的图案' },
  { id: 'glyph', label: '汉字', hint: '姓名 / 福字 / 祝福语' },
  { id: 'studio', label: '吉字工坊', hint: '福 / 囍 / 寿 / 喜 / 春' },
  { id: 'gallery', label: '花样簿', hint: '主图 / 配饰 / 边框' },
  { id: 'scratch', label: '从零开始', hint: '选择圆形 / 折扇等基础纸型' },
]

const SCRATCH_PREVIEW_SIZE = 512

function ScratchPaperPreview({
  shapeId,
  scale,
  paperColor,
  fanAngle,
  fanInnerRatio,
}: {
  shapeId: PaperShapeId
  scale: number
  paperColor: string
  fanAngle: number
  fanInnerRatio: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const buf = createPaperShapeMask(shapeId, SCRATCH_PREVIEW_SIZE, {
      scale,
      fanAngle,
      fanInnerRatio,
    })
    canvas.width = buf.width
    canvas.height = buf.height
    ctx.clearRect(0, 0, buf.width, buf.height)
    ctx.putImageData(maskToImageData(buf, paperColor), 0, 0)
  }, [shapeId, scale, paperColor, fanAngle, fanInnerRatio])

  return (
    <canvas
      ref={canvasRef}
      aria-label="基础纸张预览画布"
      className="aspect-square max-h-[clamp(180px,calc(100vh-445px),46vh)] max-w-full rounded border border-black/15 bg-[#f5efe6] shadow-inner"
    />
  )
}

export function InputStage() {
  const {
    busy,
    projects,
    project,
    inputMode,
    setInputMode,
    addWork,
    replaceActiveWork,
    setStep,
    setBusy,
    setError,
  } = useProject()
  const { inputDraft, setInputDraft } = useProject()
  const hasExistingWorks = projects.length > 0
  const effectiveReplace = hasExistingWorks && inputMode === 'replace'
  const {
    kind,
    imageUrl,
    imageName,
    prompt,
    glyph,
    glyphFont,
    scratchShape,
    scratchScale,
    scratchPaperColor,
    scratchFanAngle,
    scratchFanInnerRatio,
    params,
  } = inputDraft
  const enhanced = kind === 'photo' && (params.mode === 'feather' || params.mode === 'architecture')
  const selectedShape = getPaperShape(scratchShape)
  const [reference, setReference] = useState<TransformResponse | null>(null)
  const [compare, setCompare] = useState(false)
  const [glyphFonts, setGlyphFonts] = useState<GlyphFontOption[]>(DEFAULT_GLYPH_FONTS)
  const [glyphFontsUnavailable, setGlyphFontsUnavailable] = useState(false)
  const normalizedGlyph = glyph.trim()
  const activeGlyphFont = glyphFonts.some((f) => f.id === glyphFont) ? glyphFont : glyphFonts[0].id
  useEffect(() => {
    let cancelled = false
    api
      .listGlyphFonts()
      .then((fonts) => {
        if (cancelled || !fonts.length) return
        setGlyphFonts(fonts)
        setGlyphFontsUnavailable(false)
        const currentFont = useProject.getState().inputDraft.glyphFont
        if (!fonts.some((f) => f.id === currentFont)) {
          setInputDraft({ glyphFont: fonts[0].id })
        }
      })
      .catch(() => {
        if (cancelled) return
        setGlyphFontsUnavailable(true)
        // Ensure displayed font ('default') matches the request sent to an older backend.
        if (useProject.getState().inputDraft.glyphFont !== 'default') {
          setInputDraft({ glyphFont: 'default' })
        }
      })
    return () => {
      cancelled = true
    }
  }, [setInputDraft])
  const [studio, setStudio] = useState<StudioMode | null>(null)
  const [attempt, setAttempt] = useState(0)
  const request = useMemo(() => {
    if (studio) return null
    if (kind === 'photo' && imageUrl) {
      return { source: imageUrl, run: (signal: AbortSignal) => api.transformPhoto(imageUrl, params, signal) }
    }
    if (kind === 'glyph' && normalizedGlyph) {
      return { source: normalizedGlyph, run: (signal: AbortSignal) =>
        api.transformGlyph(normalizedGlyph, activeGlyphFont, params, signal) }
    }
    return null
  }, [studio, kind, imageUrl, normalizedGlyph, activeGlyphFont, params, attempt])
  const [preview, setPreview] = useState<{
    request: NonNullable<typeof request>
    result?: TransformResponse
    error?: string
  } | null>(null)
  const [hidden, setHidden] = useState<typeof request>(null)
  const current = preview?.request === request ? preview : null
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const result = await request.run(signal)
        if (signal.aborted) return
        if (!result.layers.length) throw new Error('未生成剪纸，请调整参数')
        setPreview({ request, result })
      } catch (err) {
        if (!signal.aborted) setPreview({ request, error: err instanceof Error ? err.message : String(err) })
      }
    }, 320)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [request])

  const displayed = preview?.request.source === request?.source ? preview?.result : undefined
  const previewPane = request && hidden !== request && (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs text-[#c9bcae]">
        <span role="status" className="truncate">
          {current?.error ? '预览失败' : !current ? '正在更新预览…' : current.result?.layers[0].name}
          {kind === 'glyph' && current?.result?.note && ' · ' + current.result.note}
        </span>
        <button className="shrink-0" onClick={() => { setHidden(request); setCompare(false) }}>收起</button>
      </div>
      {current?.error ? (
        <div role="alert" className="m-auto text-center text-xs text-rose-200">
          {current.error}
          <button className="ml-2 underline" onClick={() => setAttempt(n => n + 1)}>重试</button>
        </div>
      ) : displayed && (
        <div className={'flex min-h-36 flex-1 ' + (current ? '' : 'opacity-50')}>
          <PaperPreview result={displayed} />
        </div>
      )}
    </div>
  )

  const setKind = (id: SourceKind | StudioMode) => {
    if (id === 'studio' || id === 'gallery') setStudio(id)
    else {
      setStudio(null)
      setInputDraft({ kind: id })
    }
  }
  const setPrompt = (prompt: string) => setInputDraft({ prompt })
  const setGlyph = (glyph: string) => setInputDraft({ glyph })

  const setParam = <K extends keyof TransformParams>(key: K, value: TransformParams[K]) =>
    setInputDraft({ params: { ...params, [key]: value } })

  const toggleReference = async () => {
    if (compare || reference) {
      setCompare(!compare)
      return
    }
    setError(null)
    setBusy('正在生成传统剪纸对照…')
    try {
      const result = await api.transformPhoto(imageUrl, defaultTransformParams())
      if (useProject.getState().inputDraft.imageUrl !== imageUrl) return
      setReference(result)
      setCompare(true)
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  const selection = useRef(0)
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const id = ++selection.current
    try {
      // Skip the extra JPEG pass for ordinary photos. The backend fits the
      // original to the working canvas, keeping fine architectural lines.
      const imageUrl = await fileToDataUrl(file, 2048)
      if (selection.current !== id) return
      setHidden(null)
      setPreview(null)
      setReference(null)
      setCompare(false)
      setError(null)
      setInputDraft({ imageUrl, imageName: file.name, params: { ...useProject.getState().inputDraft.params, guides: [] } })
    } catch (err) {
      if (selection.current === id) setError(String(err))
    }
  }

  const enterDesktop = () => {
    const showcase = useShowcaseStore.getState()
    showcase.closeLampCreator()
    showcase.setActiveZone('paper')
    setStep('showcase')
  }

  const applyDesign = (name: string, maskDataUrl: string, artwork: import('../lib/motifs').Artwork) => {
    setError(null)
    const payload = {
      name: name || '花样剪纸',
      source: { kind: 'design' as const, value: name },
      fold: defaultFoldState(),
      layers: [
        {
          layerId: 'layer_0',
          name,
          maskDataUrl,
          artwork,
          visible: true,
          zDepth: 0,
          lightIntensity: 1,
          paperColor: '#b71e29',
        },
      ],
      op: { tool: 'input.design', label: `图案设计（${name}）`, params: { name }, stubbed: false },
    }
    if (effectiveReplace) replaceActiveWork(payload)
    else addWork(payload)
    enterDesktop()
  }

  const confirmScratch = () => {
    setError(null)
    const buf = createPaperShapeMask(scratchShape, CANVAS_SIZE, {
      scale: scratchScale,
      fanAngle: scratchFanAngle,
      fanInnerRatio: scratchFanInnerRatio,
    })
    const maskDataUrl = maskToDataUrl(buf)
    const payload = {
      name: `${selectedShape.label}纸稿`,
      source: { kind: 'scratch' as const, value: scratchShape },
      fold: defaultFoldState(),
      layers: [
        {
          layerId: 'layer_0',
          name: selectedShape.label,
          zDepth: 0,
          paperColor: scratchPaperColor,
          lightIntensity: 1,
          maskDataUrl,
          visible: true,
        },
      ],
      op: {
        tool: 'input.scratch',
        label: `从零开始（${selectedShape.label}）`,
        params: {
          shape: scratchShape,
          scale: scratchScale,
          paperColor: scratchPaperColor,
          ...(scratchShape === 'fan'
            ? { fanAngle: scratchFanAngle, fanInnerRatio: scratchFanInnerRatio }
            : {}),
        },
        stubbed: false,
      },
    }
    if (effectiveReplace) replaceActiveWork(payload)
    else addWork(payload)
    enterDesktop()
  }

  const generate = () => {
    // Only a completed preview for these exact inputs may enter the workbench.
    const res = current?.result
    if (!res) return
    setError(null)
    try {
      const sourceValue = kind === 'photo' ? imageUrl : kind === 'text' ? prompt : glyph
      const autoName =
        kind === 'photo'
          ? (imageName ? imageName.replace(/\.[^.]+$/, '') : '') || '照片剪纸'
          : kind === 'glyph'
            ? `汉字·${normalizedGlyph || '福'}`
            : prompt.trim().slice(0, 12) || '文字剪纸'
      const payload = {
        name: autoName,
        source: { kind, value: sourceValue },
        fold: defaultFoldState(),
        layers: res.layers,
        op: {
          tool: `transform.${kind}`,
          label: `生成剪纸（${kind}）`,
          params: kind === 'glyph' ? { ...params, font: activeGlyphFont } : { ...params },
          stubbed: res.stubbed,
        },
      }
      if (effectiveReplace) replaceActiveWork(payload)
      else addWork(payload)
      enterDesktop()
    } catch (err) {
      setError(String(err))
    }
  }

  const tabs = (
    <div className="@container">
      <div className="grid grid-cols-3 gap-2 @min-[540px]:grid-cols-6 @min-[900px]:flex">
        {KINDS.map(k => (
          <button
            key={k.id}
            aria-pressed={(studio ?? kind) === k.id}
            title={k.hint}
            onClick={() => setKind(k.id)}
            className="rounded-md border border-white/10 bg-white/5 px-2 py-2 text-left text-[#a3968a] transition hover:bg-white/10 aria-pressed:border-[#c8102e] aria-pressed:bg-[#c8102e]/15 aria-pressed:text-[#ffd9d9] @min-[900px]:px-3"
          >
            <div className="text-sm">{k.label}</div>
            <div className="hidden text-[11px] opacity-70 @min-[900px]:block">{k.hint}</div>
          </button>
        ))}
      </div>
    </div>
  )
  const workModeBar = hasExistingWorks ? (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ffe0c0]/12 bg-white/[0.03] px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[#c9b7a3]">工作台已有 {projects.length} 张剪纸：</span>
        <div className="inline-flex rounded-md border border-[#ffe0c0]/15 bg-[#14110f] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setInputMode('new')}
            className={`rounded px-2.5 py-0.5 transition ${
              !effectiveReplace
                ? 'bg-[#c8102e] font-medium text-white'
                : 'text-[#a3968a] hover:text-[#f2e9dc]'
            }`}
          >
            作为新作品加入
          </button>
          <button
            type="button"
            onClick={() => setInputMode('replace')}
            className={`max-w-[160px] truncate rounded px-2.5 py-0.5 transition ${
              effectiveReplace
                ? 'bg-[#c8102e] font-medium text-white'
                : 'text-[#a3968a] hover:text-[#f2e9dc]'
            }`}
            title={`替换当前活动作品「${project.meta.name}」`}
          >
            替换「{project.meta.name}」
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={enterDesktop}
        className="text-[11px] text-[#f5b95b] hover:underline"
      >
        直接回桌面剪纸 →
      </button>
    </div>
  ) : null

  if (studio)
    return (
      <DesignStudio
        mode={studio}
        tabs={tabs}
        onUse={applyDesign}
        disabled={!!busy}
        onEdit={() => setStudio('studio')}
        submitLabel={effectiveReplace ? `替换「${project.meta.name}」→` : '加入工作台 →'}
        banner={workModeBar}
      />
    )

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_306px] gap-4 overflow-auto p-4">
      <div className={'flex min-w-0 flex-col gap-3 ' + (kind === 'photo' || kind === 'glyph' ? 'self-start' : '')}>
        {tabs}
        <Panel title={KINDS.find((k) => k.id === kind)!.label} className="flex flex-1 flex-col">
          {kind === 'photo' && (
            <div className="flex flex-1 flex-col gap-2">
              <label className="flex min-w-0 cursor-pointer items-center gap-3 self-start max-w-full rounded focus-within:ring-1">
                <span className="shrink-0 rounded bg-white/10 px-3 py-1.5 text-xs text-[#f2e9dc]">{imageUrl ? '更换照片' : '选择照片'}</span>
                <span className="truncate text-xs text-[#a3968a]">{imageName}</span>
                <input
                  disabled={!!busy}
                  type="file"
                  accept="image/*"
                  onChange={onFile}
                  className="sr-only"
                />
              </label>
              {imageUrl ? (
                <div className="flex min-h-[clamp(225px,calc(100vh-370px),420px)] gap-3">
                  {enhanced && compare && reference && previewPane ? (
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <p className="text-xs text-[#c9bcae]">传统剪纸 · 默认参数</p>
                      <PaperPreview result={reference} />
                    </div>
                  ) : enhanced ? (
                    <PhotoMarkers imageUrl={imageUrl} params={params} setParam={setParam} />
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center justify-center rounded bg-[#14110f]">
                      <img src={imageUrl} alt="输入照片" className="max-h-[clamp(190px,calc(100vh-400px),390px)] object-contain" />
                    </div>
                  )}
                  {previewPane}
                </div>
              ) : (
                <div className="flex min-h-40 flex-1 items-center justify-center rounded border border-dashed border-white/10 bg-[#14110f]">
                  <span className="text-xs text-[#a3968a]">选择照片后自动预览剪纸效果</span>
                </div>
              )}
            </div>
          )}

          {kind === 'text' && (
            <div className="space-y-2">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="例如：一只戴斗笠的熊猫，背景是祥云与松枝"
                className="h-40 w-full resize-none rounded border border-white/10 bg-[#14110f] p-3 text-sm text-[#f2e9dc] outline-none focus:border-[#c8102e]"
              />
              <p className="text-xs text-[#a3968a]">自然语言生成阶段尚未实现（占位），请先使用「照片」「汉字」或「从零开始」。</p>
            </div>
          )}

          {kind === 'glyph' && (
            <div className="flex min-h-[clamp(295px,calc(100vh-320px),490px)] flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {GLYPH_PRESET_CHARS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setGlyph(c)}
                    className={`rounded border px-3.5 py-1.5 text-sm transition ${
                      glyph === c
                        ? 'border-[#c8102e] bg-[#c8102e]/20 text-[#ffd9d9]'
                        : 'border-white/10 bg-white/10 text-[#f2e9dc] hover:bg-white/15'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <input
                maxLength={8}
                value={glyph}
                onChange={(e) => setGlyph(e.target.value)}
                placeholder="输入 1–8 个字符"
                className="w-full rounded border border-white/10 bg-[#14110f] p-3 text-lg text-[#f2e9dc] outline-none focus:border-[#c8102e]"
              />
              {previewPane}
              {!normalizedGlyph && <p className="text-xs text-[#a3968a]">输入汉字后自动预览</p>}
            </div>
          )}

          {kind === 'scratch' && (
            <div className="flex flex-1 flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAPER_SHAPES.map((shape) => {
                  const active = shape.id === scratchShape
                  return (
                    <button
                      key={shape.id}
                      type="button"
                      onClick={() => setInputDraft({ scratchShape: shape.id })}
                      className={`flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition ${
                        active
                          ? 'border-[#c8102e] bg-[#c8102e]/15 text-[#ffd9d9]'
                          : 'border-white/10 bg-[#14110f]/70 text-[#a3968a] hover:border-white/20 hover:bg-white/5 hover:text-[#f2e9dc]'
                      }`}
                    >
                      <svg
                        viewBox="0 0 100 100"
                        className="h-8 w-8 shrink-0 rounded bg-[#f5efe6] p-0.5"
                        aria-hidden="true"
                      >
                        <path
                          d={shape.iconPath}
                          fill={active ? scratchPaperColor : '#a63434'}
                          fillOpacity={active ? 1 : 0.72}
                        />
                      </svg>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium">{shape.label}</div>
                        <div className="truncate text-[10px] opacity-70">{shape.hint}</div>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-white/10 bg-[#14110f] p-4">
                <ScratchPaperPreview
                  shapeId={scratchShape}
                  scale={scratchScale}
                  paperColor={scratchPaperColor}
                  fanAngle={scratchFanAngle}
                  fanInnerRatio={scratchFanInnerRatio}
                />
                <span className="text-[11px] text-[#a3968a]">
                  预览：{selectedShape.label} · {CANVAS_SIZE} × {CANVAS_SIZE} px
                </span>
              </div>
            </div>
          )}
        </Panel>

        {workModeBar}

        <div className="flex gap-3">
          {request && hidden === request && (
            <button onClick={() => setHidden(null)} className="rounded-md border border-white/15 px-4 text-sm">展开预览</button>
          )}
          {enhanced && previewPane && (compare || current?.result) && (
            <button onClick={toggleReference} disabled={!!busy}
              className="rounded-md border border-white/15 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40">
              {compare ? '返回原图' : '对比传统剪纸'}
            </button>
          )}
          {kind === 'scratch' ? (
            <button
              onClick={confirmScratch}
              disabled={!!busy}
              className="flex-1 rounded-md bg-[#c8102e] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {effectiveReplace
                ? `替换「${project.meta.name}」并进入桌面剪纸 →`
                : hasExistingWorks
                  ? '新建纸稿并加入工作台 →'
                  : '确定，进入桌面剪纸 →'}
            </button>
          ) : (
            <button onClick={generate} disabled={!current?.result || !!busy}
              className="flex-1 rounded-md bg-[#c8102e] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-40">
              {effectiveReplace
                ? `生成并替换「${project.meta.name}」→`
                : hasExistingWorks
                  ? '生成并加入工作台 →'
                  : '生成剪纸 →'}
            </button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Panel title={kind === 'scratch' ? '纸张参数' : kind === 'glyph' ? '字形工艺' : '变换参数'}>
          <div className="flex flex-col gap-3">
            {kind === 'glyph' ? (
              <>
                <label className="block text-xs text-[#a3968a]">
                  书法字体
                  <select
                    aria-label="书法字体"
                    value={activeGlyphFont}
                    onChange={(e) => setInputDraft({ glyphFont: e.target.value })}
                    className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
                  >
                    {glyphFonts.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} · {f.hint}
                      </option>
                    ))}
                  </select>
                </label>
                {glyphFontsUnavailable && (
                  <p className="rounded border border-amber-400/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200">
                    未检测到字体列表接口（/api/transform/fonts），请重启后端服务以加载书法字体与新工艺。
                  </p>
                )}

                <div className="flex flex-col gap-1">
                  <span className="text-xs text-[#a3968a]">雕刻工艺</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['relief', '阳刻 · 留红字'],
                        ['intaglio', '阴刻 · 镂空字'],
                      ] as [GlyphPolarity, string][]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={params.glyphPolarity === value}
                        onClick={() => setParam('glyphPolarity', value)}
                        className="rounded border border-white/10 bg-[#14110f] px-2 py-1.5 text-xs text-[#a3968a] transition hover:border-white/25 aria-pressed:border-[#c8102e] aria-pressed:bg-[#c8102e]/20 aria-pressed:text-[#ffd9d9]"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-xs text-[#a3968a]">
                  笔画内雕
                  <select
                    aria-label="笔画内雕"
                    value={params.glyphCarving}
                    onChange={(e) => setParam('glyphCarving', e.target.value as GlyphCarving)}
                    className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
                  >
                    {GLYPH_CARVING_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-[#a3968a]">
                  外框样式
                  <select
                    aria-label="字形边框"
                    value={params.frame}
                    onChange={(e) => setParam('frame', e.target.value as GlyphFrame)}
                    className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
                  >
                    {GLYPH_FRAME_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-[#a3968a]">
                  底纹融合
                  <select
                    aria-label="底纹融合"
                    value={params.glyphPattern}
                    onChange={(e) => setParam('glyphPattern', e.target.value as GlyphPattern)}
                    className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
                  >
                    {GLYPH_PATTERN_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <Slider
                  label="线条粗细"
                  value={params.lineWidth}
                  min={0.1}
                  max={5}
                  step={0.1}
                  onChange={(v) => setParam('lineWidth', v)}
                  format={(v) => `${v.toFixed(1)}×`}
                />

                <label className="flex items-center gap-2 text-xs text-[#f2e9dc]">
                  <input
                    type="checkbox"
                    checked={params.glyphConnect}
                    onChange={(e) => setParam('glyphConnect', e.target.checked)}
                  />
                  自动连通补桥（消除孤岛）
                </label>
                <p className="text-[11px] leading-relaxed text-[#a3968a]">
                  使用距离变换与结构张量沿笔画方向内雕纹样，并在底纹周围留出透气护边；开启自动连桥可保证偏旁与内芯连成整张可剪纸稿。
                </p>
              </>
            ) : kind === 'scratch' ? (
              <>
                <Slider
                  label="纸张大小"
                  value={scratchScale}
                  min={0.4}
                  max={0.96}
                  step={0.02}
                  onChange={(v) => setInputDraft({ scratchScale: v })}
                  format={(v) => `${Math.round(v * 100)}%`}
                />
                {scratchShape === 'fan' && (
                  <>
                    <Slider
                      label="扇面张角"
                      value={scratchFanAngle}
                      min={60}
                      max={160}
                      step={2}
                      onChange={(v) => setInputDraft({ scratchFanAngle: v })}
                      format={(v) => `${v}°`}
                    />
                    <Slider
                      label="扇骨内径"
                      value={scratchFanInnerRatio}
                      min={0.15}
                      max={0.55}
                      step={0.01}
                      onChange={(v) => setInputDraft({ scratchFanInnerRatio: v })}
                      format={(v) => `${Math.round(v * 100)}%`}
                    />
                  </>
                )}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-[#a3968a]">纸张颜色</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {PAPER_COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        title={preset.label}
                        onClick={() => setInputDraft({ scratchPaperColor: preset.value })}
                        className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition ${
                          scratchPaperColor.toLowerCase() === preset.value.toLowerCase()
                            ? 'border-[#ffd9d9] bg-white/10 text-[#f2e9dc]'
                            : 'border-white/10 bg-[#14110f] text-[#a3968a] hover:border-white/25'
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-white/25"
                          style={{ backgroundColor: preset.value }}
                        />
                        {preset.label}
                      </button>
                    ))}
                    <label
                      title="自定义纸色"
                      className="flex cursor-pointer items-center gap-1 rounded border border-white/10 bg-[#14110f] px-2 py-1 text-[11px] text-[#a3968a] hover:border-white/25"
                    >
                      <input
                        type="color"
                        value={scratchPaperColor}
                        onChange={(e) => setInputDraft({ scratchPaperColor: e.target.value })}
                        className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
                      />
                      自定义
                    </label>
                  </div>
                </div>
              </>
            ) : (
              <>
                {kind === 'photo' && (
                  <label className="block text-xs text-[#a3968a]">
                    模式
                    <select
                      value={params.mode}
                      onChange={(e) => {
                        setCompare(false)
                        setParam('mode', e.target.value as TransformParams['mode'])
                      }}
                      className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
                    >
                      <option value="traditional">传统剪纸</option>
                      <option value="feather">花鸟剪纸</option>
                      <option value="architecture">建筑剪纸</option>
                      <option value="silhouette">剪影</option>
                      <option value="lineart">线稿</option>
                    </select>
                  </label>
                )}
                {enhanced ? (
                  <PhotoControls params={params} setParam={setParam} />
                ) : kind === 'photo' && params.mode === 'traditional' ? (
                  <>
                    <label className="flex items-center gap-2 text-xs text-[#f2e9dc]">
                      <input type="checkbox" checked={params.crescents}
                        onChange={e => setParam('crescents', e.target.checked)} />
                      添加月牙纹
                    </label>
                    <p className="text-xs leading-relaxed text-[#a3968a]">
                      按明暗分出红白块面，保留主体轮廓和内部线条。处理线稿时可关闭月牙纹，减少装饰。
                    </p>
                  </>
                ) : (
                  <>
                    {kind === 'photo' && (
                      <Slider
                        label="细节层级"
                        value={params.detail}
                        min={0}
                        max={1}
                        step={0.01}
                        onChange={(v) => setParam('detail', v)}
                        format={(v) => v.toFixed(2)}
                      />
                    )}
                    {kind !== 'text' && (
                      <Slider
                        label="线条粗细"
                        value={params.lineWidth}
                        min={0.1}
                        max={5}
                        step={0.1}
                        onChange={(v) => setParam('lineWidth', v)}
                        format={(v) => `${v.toFixed(1)}×`}
                      />
                    )}
                  </>
                )}
                {kind === 'photo' && params.mode === 'silhouette' && <>
                  <Slider
                    label="背景分离容差"
                    value={params.backgroundTolerance}
                    min={0} max={1} step={0.01}
                    onChange={(v) => setParam('backgroundTolerance', v)}
                    format={(v) => v.toFixed(2)}
                  />
                  <p className="text-[11px] text-[#a3968a]">越大越容易去除接近背景的颜色；若主体缺失请调低。</p>
                  <label className="flex items-center gap-2 text-xs text-[#a3968a]">
                    <input type="checkbox" checked={params.fillHoles} onChange={e => setParam('fillHoles', e.target.checked)} />
                    填充内部孔洞
                  </label>
                  <p className="text-[11px] text-[#a3968a]">保留通向外部的羽毛间隙；封闭的自然孔洞也会填充，可取消勾选。</p>
                </>}
              </>
            )}
          </div>
        </Panel>

        <Panel title="说明">
          <p className="text-xs leading-relaxed text-[#a3968a]">
            {kind === 'scratch' ? (
              '选择基础纸型、尺寸和纸色后点击「确定，进入桌面剪纸」，可直接在 3D 工作室桌面上使用折叠、裁剪、挖洞、纹样印章与平移旋转工具自由创作。'
            ) : (
              <>
                {enhanced ? (
                  params.mode === 'feather'
                    ? '羽纹沿局部明暗和轮廓排列。若杂草被保留，试试居中主体。预览后可调整标记，再点更新预览。'
                    : '建筑模式强调梁柱和窗格。镜像适合正面拍摄、左右对称的建筑。斜拍或建筑群建议保留原视角。'
                ) : '花鸟照片可试花鸟剪纸，楼阁和地标可试建筑剪纸。汉字支持笔画加粗与边框。'}
                生成后进入 3D 工作室桌面剪纸，可在右侧分析孤岛和细线。已有 `.papercut.json` 工程可在顶部「导入工程」恢复；当前编辑会自动保存在本机浏览器。
              </>
            )}
          </p>

        </Panel>
      </div>
    </div>
  )
}

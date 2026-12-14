import { api } from '../api/client'
import { Panel } from '../components/Panel'
import { Slider } from '../components/Slider'
import { fileToDataUrl } from '../lib/image'
import { useProject } from '../store/useProject'
import { type SourceKind, type TransformParams } from '../types/project'

const KINDS: { id: SourceKind; label: string; hint: string }[] = [
  { id: 'photo', label: '照片', hint: '上传人像 / 动物 / 建筑等照片' },
  { id: 'text', label: '文字描述', hint: '一句话描述想要的图案' },
  { id: 'glyph', label: '汉字', hint: '姓名 / 福字 / 祝福语' },
]

export function InputStage() {
  const { commit, busy, setLayers, update, setStep, setBusy, setError, pushOp } = useProject()
  const { inputDraft, setInputDraft } = useProject()
  const { kind, imageUrl, imageName, prompt, glyph, params } = inputDraft
  const setKind = (kind: SourceKind) => setInputDraft({ kind })
  const setPrompt = (prompt: string) => setInputDraft({ prompt })
  const setGlyph = (glyph: string) => setInputDraft({ glyph })

  const setParam = <K extends keyof TransformParams>(key: K, value: TransformParams[K]) =>
    setInputDraft({ params: { ...params, [key]: value } })

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const imageUrl = await fileToDataUrl(file, 1024)
      setInputDraft({ imageUrl, imageName: file.name })
    } catch (err) {
      setError(String(err))
    }
  }

  const canGenerate =
    (kind === 'photo' && imageUrl) || (kind === 'text' && prompt.trim()) || (kind === 'glyph' && glyph.trim())

  const generate = async () => {
    setError(null)
    setBusy('正在生成剪纸掩码…')
    try {
      const res =
        kind === 'photo'
          ? await api.transformPhoto(imageUrl, params)
          : kind === 'text'
            ? await api.transformText(prompt, params)
            : await api.transformGlyph(glyph, 'default', params)

      commit()
      const sourceValue = kind === 'photo' ? imageUrl : kind === 'text' ? prompt : glyph
      update((p) => {
        p.report = null
        p.meta.source = { kind, value: sourceValue }
      })
      setLayers(res.layers)
      pushOp({
        tool: `transform.${kind}`,
        label: `生成剪纸（${kind}）`,
        params: { ...params },
        stubbed: res.stubbed,
      })
      setStep('transform')
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid h-full grid-cols-[1fr_320px] gap-4 p-4">
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              onClick={() => setKind(k.id)}
              className={`rounded-md border px-3 py-2 text-left transition ${
                kind === k.id
                  ? 'border-[#c8102e] bg-[#c8102e]/15 text-[#ffd9d9]'
                  : 'border-white/10 bg-white/5 text-[#a3968a] hover:bg-white/10'
              }`}
            >
              <div className="text-sm">{k.label}</div>
              <div className="text-[11px] opacity-70">{k.hint}</div>
            </button>
          ))}
        </div>

        <Panel title={KINDS.find((k) => k.id === kind)!.label} className="flex-1">
          {kind === 'photo' && (
            <div className="flex h-full flex-col gap-3">
              <input
                type="file"
                accept="image/*"
                onChange={onFile}
                className="text-xs text-[#a3968a] file:mr-3 file:rounded file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:text-[#f2e9dc]"
              />
              {imageUrl && <p className="text-xs text-[#a3968a]">已保留：{imageName || '输入图片'}，可直接调整参数重新生成，或选择文件替换。</p>}
              <div className="flex flex-1 items-center justify-center rounded border border-dashed border-white/10 bg-[#14110f]">
                {imageUrl ? (
                  <img src={imageUrl} alt="输入照片" className="max-h-80 object-contain" />
                ) : (
                  <span className="text-xs text-[#7a6f66]">尚未选择图片</span>
                )}
              </div>
            </div>
          )}

          {kind === 'text' && (
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="例如：一只戴斗笠的熊猫，背景是祥云与松枝"
              className="h-40 w-full resize-none rounded border border-white/10 bg-[#14110f] p-3 text-sm text-[#f2e9dc] outline-none focus:border-[#c8102e]"
            />
          )}

          {kind === 'glyph' && (
            <div className="space-y-3"><div className="flex gap-3">{['福', '喜', '囍'].map(c => <button key={c} onClick={() => setGlyph(c)} className="rounded bg-white/10 px-4 py-2">{c}</button>)}</div><input maxLength={8}
              value={glyph}
              onChange={(e) => setGlyph(e.target.value)}
              placeholder="输入 1–8 个字符"
              className="w-full rounded border border-white/10 bg-[#14110f] p-3 text-lg text-[#f2e9dc] outline-none focus:border-[#c8102e]"
            /><select aria-label="字形边框" value={params.frame} onChange={e => setParam('frame', e.target.value as TransformParams['frame'])} className="rounded bg-[#14110f] p-2"><option value="none">无边框</option><option value="square">方框</option><option value="circle">圆框</option></select></div>
          )}
        </Panel>

        <button
          onClick={generate}
          disabled={!canGenerate || !!busy || kind === 'text'}
          className="rounded-md bg-[#c8102e] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#a50e26] disabled:cursor-not-allowed disabled:opacity-40"
        >
          生成剪纸 →
        </button>
      </div>

      <div className="flex flex-col gap-4">
        <Panel title="变换参数">
          <div className="flex flex-col gap-3">
            <label className="block text-xs text-[#a3968a]">
              模式
              <select
                value={params.mode}
                onChange={(e) => setParam('mode', e.target.value as TransformParams['mode'])}
                className="mt-1 w-full rounded border border-white/10 bg-[#14110f] p-1.5 text-sm text-[#f2e9dc]"
              >
                <option value="silhouette">剪影</option>
                <option value="lineart">线稿</option>
              </select>
            </label>
            <Slider
              label="细节层级"
              value={params.detail}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => setParam('detail', v)}
              format={(v) => v.toFixed(2)}
            />
            <Slider
              label="线条粗细"
              value={params.lineWidth}
              min={0.1}
              max={5}
              step={0.1}
              onChange={(v) => setParam('lineWidth', v)}
              format={(v) => `${v.toFixed(1)}×`}
            />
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

          </div>
        </Panel>

        <Panel title="说明">
          <p className="text-xs leading-relaxed text-[#a3968a]">
            这一步把输入变成<strong>二值掩码</strong>（255=纸，0=镂空）。
            图片支持简单背景剪影和线稿，汉字支持笔画加粗与边框。调整参数后点击生成；下一步可检查孤岛并补桥。文字描述生成尚未接入。
          </p>

        </Panel>
      </div>
    </div>
  )
}

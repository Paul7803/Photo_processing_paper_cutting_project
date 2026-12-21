/**
 * 通用「工作台处理中剪纸」可视化选择器（WorkbenchPicker）。
 *
 * 复用于所有下游应用场景：
 * - 窗花剪纸展览墙（ExhibitionPanel）
 * - 剪纸庭院 · 院墙围廊与院中小人（OutdoorHud）
 * - 纸雕灯制作工坊 · 相框纸雕灯与四面灯笼灯（LampCreatorModal）
 *
 * 核心能力：
 * 1. 可视化展示工作台中全部正在处理的剪纸缩略图，单击即选；
 * 2. 若某件作品包含多个图层，支持展开选择任意单层；
 * 3. 无作品或需要全新图案时，提供一键「从 0 开始剪一张新纸稿」入口，完成后可直接返回选用。
 */

import { Layers, Plus, Scissors, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { sourceKindLabel, WorkbenchThumb } from '../../components/WorkbenchThumb'
import { getPrimaryLayer, useProject, useWorkbenchProjects } from '../../store/useProject'
import type { Layer, Project } from '../../types/project'

export interface WorkbenchPickerProps {
  onPick: (project: Project, layer: Layer) => void
  onCreateFromScratch?: () => void
  disabled?: boolean
  variant?: 'compact' | 'standard'
  title?: string
  extraAction?: ReactNode
  highlightedProjectId?: string | null
  scratchLabel?: string
  emptyHint?: string
}

export function WorkbenchPicker({
  onPick,
  onCreateFromScratch,
  disabled = false,
  variant = 'standard',
  title = '工作台处理中的剪纸',
  extraAction,
  highlightedProjectId = null,
  scratchLabel = '从 0 开始剪一张新纸稿',
  emptyHint = '工作台暂无处理中的剪纸，可直接上传本地素材、选用内置范例，或从 0 开始剪一张新纸稿。',
}: WorkbenchPickerProps) {
  const projects = useWorkbenchProjects()
  const activeProjectId = useProject((s) => s.activeProjectId)
  const [expandedLayerProjectId, setExpandedLayerProjectId] = useState<string | null>(null)

  const expandedProject = expandedLayerProjectId
    ? projects.find((p) => p.meta.id === expandedLayerProjectId && p.layers.length > 1) ?? null
    : null

  const gridCols = variant === 'compact' ? 'grid-cols-3' : 'grid-cols-4'

  return (
    <div className="space-y-2 rounded-xl border border-[#ffe0c0]/14 bg-black/25 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#f5b95b]" />
          <span className="text-[11.5px] font-medium text-[#ffebd0]">{title}</span>
          <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] tabular-nums text-[#e6d2bc]">
            {projects.length} 张
          </span>
        </div>
        {extraAction}
      </div>

      {projects.length > 0 ? (
        <>
          <div className={`grid max-h-48 gap-1.5 overflow-y-auto pr-0.5 ${gridCols}`}>
            {projects.map((proj) => {
              const primary = getPrimaryLayer(proj)
              if (!primary) return null
              const isDeskActive = proj.meta.id === activeProjectId
              const isHighlighted = proj.meta.id === highlightedProjectId
              const multiLayer = proj.layers.length > 1
              return (
                <div
                  key={proj.meta.id}
                  className={`group relative flex flex-col overflow-hidden rounded-lg border transition ${
                    isHighlighted
                      ? 'border-[#f5b95b] bg-[#f5b95b]/15'
                      : isDeskActive
                        ? 'border-[#e85a52]/65 bg-[#c8102e]/14 hover:border-[#f5b95b]'
                        : 'border-[#ffe0c0]/14 bg-white/[0.04] hover:border-[#f5b95b]/60 hover:bg-white/[0.09]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(proj, primary)}
                    title={`选用「${proj.meta.name}」（${sourceKindLabel(proj.meta.source.kind)}${
                      multiLayer ? ` · ${proj.layers.length} 层` : ''
                    }）`}
                    className="wb-picker-btn flex w-full flex-col items-center gap-1 p-1.5 text-left disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-md border border-black/10 bg-[#f5efe6]">
                      <WorkbenchThumb
                        maskDataUrl={primary.maskDataUrl}
                        paperColor={primary.paperColor}
                        alt={proj.meta.name}
                        className="h-full w-full p-0.5"
                      />
                      {isDeskActive && (
                        <span className="absolute left-1 top-1 rounded bg-[#c8102e]/90 px-1 py-0.5 text-[9px] font-medium leading-none text-white shadow-sm">
                          当前
                        </span>
                      )}
                    </div>
                    <span className="w-full truncate text-center text-[10.5px] font-medium text-[#fff2e2]">
                      {proj.meta.name}
                    </span>
                  </button>
                  {multiLayer && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation()
                        setExpandedLayerProjectId((prev) =>
                          prev === proj.meta.id ? null : proj.meta.id,
                        )
                      }}
                      title="该作品包含多个图层，点击选择指定图层"
                      className="wb-picker-btn absolute right-1 top-1 inline-flex items-center gap-0.5 rounded bg-[#18120f]/85 px-1 py-0.5 text-[9px] text-[#ffe1a6] backdrop-blur-sm hover:bg-[#f5b95b] hover:text-[#1a120d]"
                    >
                      <Layers className="h-2.5 w-2.5" />
                      {proj.layers.length}
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {expandedProject && (
            <div className="space-y-1.5 rounded-lg border border-[#f5b95b]/30 bg-[#f5b95b]/[0.07] p-2">
              <div className="flex items-center justify-between text-[10.5px] text-[#ffe2ac]">
                <span className="truncate">选择「{expandedProject.meta.name}」的指定图层：</span>
                <button
                  type="button"
                  onClick={() => setExpandedLayerProjectId(null)}
                  className="wb-picker-btn shrink-0 text-[#e0cbb2]/70 hover:text-white"
                >
                  收起
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {expandedProject.layers.map((layer, idx) => (
                  <button
                    key={layer.layerId}
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(expandedProject, layer)}
                    className="wb-picker-btn inline-flex items-center gap-1.5 rounded-md border border-[#ffe0c0]/15 bg-black/30 px-2 py-1 text-[10.5px] text-[#f6e8d6] transition hover:border-[#f5b95b] hover:bg-white/10 disabled:opacity-50"
                  >
                    <WorkbenchThumb
                      maskDataUrl={layer.maskDataUrl}
                      paperColor={layer.paperColor}
                      alt={layer.name || `图层 ${idx + 1}`}
                      className="h-5 w-5 rounded-sm p-0.5"
                    />
                    <span className="max-w-[96px] truncate">{layer.name || `图层 ${idx + 1}`}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-lg border border-dashed border-[#ffe0c0]/15 bg-white/[0.02] px-2.5 py-2.5 text-[11px] leading-relaxed text-[#d6c2ac]/70">
          {emptyHint}
        </div>
      )}

      {onCreateFromScratch && (
        <button
          type="button"
          disabled={disabled}
          onClick={onCreateFromScratch}
          className="wb-picker-btn inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#f5b95b]/45 bg-[#f5b95b]/[0.09] px-2.5 py-1.5 text-[11px] font-medium text-[#ffe3ad] transition hover:border-[#f5b95b] hover:bg-[#f5b95b]/18 disabled:opacity-50"
        >
          <Scissors className="h-3 w-3" />
          <span>{scratchLabel}</span>
          <Plus className="h-3 w-3 opacity-80" />
        </button>
      )}
    </div>
  )
}

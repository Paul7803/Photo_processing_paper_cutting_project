import { useEffect, useRef, useState } from 'react'

interface Props {
  disabled?: boolean
  onPreview: (dx: number, dy: number) => void
  onCommit: (dx: number, dy: number) => void
  onCancel: () => void
}

const PAD_SIZE = 168
const PAD_HALF = PAD_SIZE / 2
const KNOB_SIZE = 44
const KNOB_HALF = KNOB_SIZE / 2
const MAX_TRAVEL = 56

const RANGE_OPTIONS = [
  { label: '微调 ±64', value: 64 },
  { label: '标准 ±256', value: 256 },
  { label: '大幅 ±512', value: 512 },
] as const

interface DragState {
  pointerId: number
  grabOffsetX: number
  grabOffsetY: number
  dx: number
  dy: number
}

function formatOffset(v: number): string {
  if (v > 0) return `+${v} px`
  return `${v} px`
}

/**
 * 圆形平移摇杆：
 * - 拖动摇杆实时回调 onPreview(dx, dy) 在画布上预览位移（不进入撤销栈）；
 * - 松手时自动回中并回调 onCommit(dx, dy) 提交为单次操作；
 * - 拖回中心点 (0, 0) 松手则不会产生多余操作记录。
 */
export function TranslateJoystick({ disabled = false, onPreview, onCommit, onCancel }: Props) {
  const padRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel

  const [maxRange, setMaxRange] = useState<number>(256)
  const [dragging, setDragging] = useState(false)
  const [knob, setKnob] = useState({ kx: 0, ky: 0, dx: 0, dy: 0 })

  // 组件卸载时清理未提交的预览
  useEffect(() => {
    return () => {
      if (dragRef.current) {
        dragRef.current = null
        cancelRef.current()
      }
    }
  }, [])

  const updateFromPointer = (clientX: number, clientY: number, grabOffsetX: number, grabOffsetY: number) => {
    const pad = padRef.current
    if (!pad) return { kx: 0, ky: 0, dx: 0, dy: 0 }
    const rect = pad.getBoundingClientRect()
    const rawX = clientX - (rect.left + rect.width / 2) - grabOffsetX
    const rawY = clientY - (rect.top + rect.height / 2) - grabOffsetY
    const dist = Math.hypot(rawX, rawY)
    const scale = dist > MAX_TRAVEL ? MAX_TRAVEL / dist : 1
    const kx = rawX * scale
    const ky = rawY * scale
    const dx = Math.round((kx / MAX_TRAVEL) * maxRange)
    const dy = Math.round((ky / MAX_TRAVEL) * maxRange)
    return { kx, ky, dx, dy }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    const pad = padRef.current
    if (!pad) return

    const rect = pad.getBoundingClientRect()
    const relX = e.clientX - (rect.left + rect.width / 2)
    const relY = e.clientY - (rect.top + rect.height / 2)
    const hitKnob = Math.hypot(relX, relY) <= KNOB_HALF
    const grabOffsetX = hitKnob ? relX : 0
    const grabOffsetY = hitKnob ? relY : 0

    const next = updateFromPointer(e.clientX, e.clientY, grabOffsetX, grabOffsetY)
    dragRef.current = {
      pointerId: e.pointerId,
      grabOffsetX,
      grabOffsetY,
      dx: next.dx,
      dy: next.dy,
    }
    setDragging(true)
    setKnob(next)
    onPreview(next.dx, next.dy)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const next = updateFromPointer(e.clientX, e.clientY, drag.grabOffsetX, drag.grabOffsetY)
    drag.dx = next.dx
    drag.dy = next.dy
    setKnob(next)
    onPreview(next.dx, next.dy)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragging(false)
    setKnob({ kx: 0, ky: 0, dx: 0, dy: 0 })
    onCommit(drag.dx, drag.dy)
  }

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragging(false)
    setKnob({ kx: 0, ky: 0, dx: 0, dy: 0 })
    onCancel()
  }

  const activeOffset = knob.dx !== 0 || knob.dy !== 0

  return (
    <div className="flex flex-col items-center gap-3">
      {/* 灵敏度 / 最大平移范围切换 */}
      <div className="grid w-full grid-cols-3 gap-1 rounded-md bg-[#14110f] p-1">
        {RANGE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            disabled={disabled || dragging}
            onClick={() => setMaxRange(opt.value)}
            className={`rounded px-1.5 py-1 text-[11px] transition ${
              maxRange === opt.value
                ? 'bg-[#c8102e]/30 text-[#ffd9d9]'
                : 'text-[#a3968a] hover:bg-white/5 hover:text-[#f2e9dc]'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* 圆形摇杆底座 */}
      <div
        ref={padRef}
        role="application"
        aria-label="平移圆形摇杆"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={{ width: PAD_SIZE, height: PAD_SIZE }}
        className={`relative select-none rounded-full border touch-none ${
          disabled
            ? 'cursor-not-allowed border-white/10 bg-[#14110f]/60 opacity-45'
            : dragging
              ? 'cursor-grabbing border-[#c8102e]/65 bg-[radial-gradient(circle_at_center,#281c1a_0%,#14110f_72%)] shadow-[inset_0_0_24px_rgba(200,16,46,0.22)]'
              : 'cursor-grab border-white/15 bg-[radial-gradient(circle_at_center,#221c18_0%,#14110f_72%)] hover:border-white/25'
        }`}
      >
        {/* 刻度环、十字轴与方向连线 */}
        <svg
          width={PAD_SIZE}
          height={PAD_SIZE}
          viewBox={`0 0 ${PAD_SIZE} ${PAD_SIZE}`}
          className="pointer-events-none absolute inset-0"
        >
          <circle
            cx={PAD_HALF}
            cy={PAD_HALF}
            r={MAX_TRAVEL}
            fill="none"
            stroke="rgba(242,233,220,0.14)"
            strokeDasharray="3 4"
          />
          <circle
            cx={PAD_HALF}
            cy={PAD_HALF}
            r={MAX_TRAVEL / 2}
            fill="none"
            stroke="rgba(242,233,220,0.08)"
          />
          <line
            x1={PAD_HALF - MAX_TRAVEL - 10}
            y1={PAD_HALF}
            x2={PAD_HALF + MAX_TRAVEL + 10}
            y2={PAD_HALF}
            stroke="rgba(242,233,220,0.1)"
          />
          <line
            x1={PAD_HALF}
            y1={PAD_HALF - MAX_TRAVEL - 10}
            x2={PAD_HALF}
            y2={PAD_HALF + MAX_TRAVEL + 10}
            stroke="rgba(242,233,220,0.1)"
          />
          {dragging && activeOffset && (
            <line
              x1={PAD_HALF}
              y1={PAD_HALF}
              x2={PAD_HALF + knob.kx}
              y2={PAD_HALF + knob.ky}
              stroke="#c8102e"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          )}
          <circle cx={PAD_HALF} cy={PAD_HALF} r={2.5} fill="rgba(242,233,220,0.35)" />
        </svg>

        {/* 四向提示标识 */}
        <span className="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 text-[10px] leading-none text-[#7a6f66]">
          ↑
        </span>
        <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] leading-none text-[#7a6f66]">
          ↓
        </span>
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] leading-none text-[#7a6f66]">
          ←
        </span>
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] leading-none text-[#7a6f66]">
          →
        </span>

        {/* 摇杆手柄 */}
        <div
          style={{
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            transform: `translate(${knob.kx}px, ${knob.ky}px)`,
          }}
          className={`pointer-events-none absolute left-1/2 top-1/2 -ml-[22px] -mt-[22px] flex items-center justify-center rounded-full border ${
            dragging
              ? 'border-[#ff8a98] bg-[radial-gradient(circle_at_35%_35%,#e62e49_0%,#9e0b22_75%)] shadow-[0_0_16px_rgba(200,16,46,0.65)] transition-none'
              : 'border-white/25 bg-[radial-gradient(circle_at_35%_35%,#4a3e38_0%,#251f1c_78%)] shadow-[0_4px_10px_rgba(0,0,0,0.5)] transition-transform duration-150 ease-out'
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              dragging ? 'bg-[#ffe4e6]' : 'bg-[#f2e9dc]/50'
            }`}
          />
        </div>
      </div>

      {/* 实时偏移读数 */}
      <div className="grid w-full grid-cols-2 gap-2 font-mono text-xs tabular-nums">
        <div className="flex items-center justify-between rounded border border-white/10 bg-[#14110f] px-2.5 py-1.5">
          <span className="text-[#a3968a]">dx</span>
          <span className={dragging && knob.dx !== 0 ? 'text-[#ffd9d9]' : 'text-[#f2e9dc]'}>
            {formatOffset(knob.dx)}
          </span>
        </div>
        <div className="flex items-center justify-between rounded border border-white/10 bg-[#14110f] px-2.5 py-1.5">
          <span className="text-[#a3968a]">dy</span>
          <span className={dragging && knob.dy !== 0 ? 'text-[#ffd9d9]' : 'text-[#f2e9dc]'}>
            {formatOffset(knob.dy)}
          </span>
        </div>
      </div>

      <p className="w-full text-[11px] leading-relaxed text-[#7a6f66]">
        按住摇杆拖动实时预览，拖回圆心可取消，松手即提交为一次平移操作。
      </p>
    </div>
  )
}

interface Props {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
}

export function Slider({ label, value, min, max, step, onChange, format }: Props) {
  const span = Math.max(1e-6, max - min)
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100))

  return (
    <label className="block">
      <div className="mb-1.5 flex items-center justify-between text-xs text-[#d6c2ac]/80">
        <span>{label}</span>
        <span className="font-mono text-[11.5px] tabular-nums text-[#ffebd0]">
          {format ? format(value) : value}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(to right, #df3f38 0%, #f09a4b ${pct}%, rgba(255, 224, 192, 0.14) ${pct}%)`,
        }}
        className="studio-range-slider h-1.5 w-full cursor-pointer appearance-none rounded-full"
      />
    </label>
  )
}

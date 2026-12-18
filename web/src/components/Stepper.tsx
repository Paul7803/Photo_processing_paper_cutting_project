import { STEPS, useProject, type StepId } from '../store/useProject'

export function Stepper() {
  const step = useProject((s) => s.step)
  const setStep = useProject((s) => s.setStep)

  return (
    <nav
      aria-label="创作流程步骤"
      className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-[#ffe0c0]/15 bg-[#120d0a]/85 p-1 shadow-[inset_0_1px_0_rgba(255,224,192,0.06)]"
    >
      {STEPS.map((s, i) => {
        const active = s.id === step
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => setStep(s.id as StepId)}
            title={s.hint}
            className={`group flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition ${
              active
                ? 'bg-gradient-to-b from-[#df3f38] to-[#c22c26] font-medium text-white shadow-[0_2px_10px_rgba(208,52,45,0.45)]'
                : 'text-[#f0e0cc]/72 hover:bg-[#ffe6c8]/10 hover:text-[#faf2e8]'
            }`}
          >
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums ${
                active
                  ? 'bg-white/20 text-[#fff6ea]'
                  : 'bg-[#ffe6c8]/10 text-[#d8c1a8] group-hover:bg-[#ffe6c8]/18'
              }`}
            >
              {i + 1}
            </span>
            <span className="tracking-wide">{s.label.replace(/^[①-⑤]\s*/, '')}</span>
          </button>
        )
      })}
    </nav>
  )
}

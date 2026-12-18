import type { ReactNode } from 'react'

interface Props {
  title: string
  icon?: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
}

export function Panel({ title, icon, right, children, className = '' }: Props) {
  return (
    <section
      className={`rounded-2xl border border-[#ffe0c0]/14 bg-[#18120f]/90 p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.36)] ${className}`}
    >
      <header className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {icon}
          <h3 className="font-serif-cn text-[13px] font-semibold tracking-wider text-[#ffebd0]">
            {title}
          </h3>
        </div>
        {right}
      </header>
      {children}
    </section>
  )
}

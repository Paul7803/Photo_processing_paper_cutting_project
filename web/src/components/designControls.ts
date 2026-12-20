import type { ReactNode } from 'react'
export const chip = 'rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-[#d6c2ac] hover:bg-white/10 aria-pressed:border-[#c8102e] aria-pressed:bg-[#c8102e]/20 aria-pressed:text-[#ffd9d9] disabled:opacity-40'
export type Actions = (canvas: HTMLCanvasElement | null, name: string, svg?: () => string, parts?: import("../lib/motifs").Part[]) => ReactNode

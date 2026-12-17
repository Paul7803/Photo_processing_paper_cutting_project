import { useEffect, useRef } from 'react'
import { maskFromDataUrl, maskToImageData } from '../lib/mask'

interface Props {
  dataUrl: string
  color: string
  className?: string
}

/** 把掩码按纸色渲染成预览图（灰度掩码 → 红纸 + 透明镂空）。 */
export function MaskPreview({ dataUrl, color, className = '' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let cancelled = false
    maskFromDataUrl(dataUrl)
      .then((buf) => {
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = buf.width
        canvas.height = buf.height
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.clearRect(0, 0, buf.width, buf.height)
        ctx.putImageData(maskToImageData(buf, color), 0, 0)
      })
      .catch((err) => console.error(err))
    return () => {
      cancelled = true
    }
  }, [dataUrl, color])

  return (
    <canvas
      ref={canvasRef}
      className={`bg-[#f5efe6] object-contain ${className}`}
    />
  )
}

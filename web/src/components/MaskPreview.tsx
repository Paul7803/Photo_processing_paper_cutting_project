import { useEffect, useRef } from 'react'
import { maskFromDataUrl, maskToImageData } from '../lib/mask'

interface Props {
  dataUrl: string
  color: string
  className?: string
  fitInk?: boolean
}

/** 把掩码按纸色渲染成预览图（灰度掩码 → 红纸 + 透明镂空）。 */
export function MaskPreview({ dataUrl, color, fitInk = false, className = '' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let cancelled = false
    maskFromDataUrl(dataUrl)
      .then((buf) => {
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        // Trim only the display canvas. Keep the source mask in project coordinates.
        let left = 0, top = 0, right = buf.width, bottom = buf.height
        if (fitInk) {
          const { mask, width, height } = buf
          left = width
          top = height
          right = bottom = 0
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (!mask[y * width + x]) continue
              left = Math.min(left, x)
              top = Math.min(top, y)
              right = Math.max(right, x + 1)
              bottom = y + 1
            }
          }
          if (!right) {
            left = top = 0
            right = width
            bottom = height
          }
        }
        canvas.width = right - left
        canvas.height = bottom - top
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.putImageData(maskToImageData(buf, color), -left, -top)
      })
      .catch((err) => console.error(err))
    return () => {
      cancelled = true
    }
  }, [dataUrl, color, fitInk])

  return (
    <canvas
      ref={canvasRef}
      className={`bg-[#f5efe6] object-contain ${className}`}
    />
  )
}

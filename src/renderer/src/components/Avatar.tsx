import { useEffect, useRef } from 'react'
import type { Palette } from '../world/palette'
import { bake, SPRITES } from '../world/sprites'

interface Props {
  accent: number
  palette: Palette
  size?: number
  color?: string
  crown?: boolean
}

export function Avatar({ accent, palette, size = 32, color, crown }: Props): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, 16, 16)
    const fill = color ?? palette.accents[accent % palette.accents.length]
    ctx.drawImage(bake('down', SPRITES.down, palette, fill), 0, crown ? 1 : 0)
    if (crown) {
      ctx.fillStyle = palette.boss
      ctx.fillRect(5, 1, 6, 1)
      ctx.fillRect(5, 0, 1, 1)
      ctx.fillRect(7, 0, 2, 1)
      ctx.fillRect(10, 0, 1, 1)
    }
  }, [accent, palette, color, crown])

  return (
    <canvas
      ref={ref}
      width={16}
      height={16}
      className="avatar"
      style={{ width: size, height: size }}
      aria-hidden
    />
  )
}

import { useEffect, useRef } from 'react'
import type { Palette } from '../world/palette'
import { bake, SPRITES } from '../world/sprites'

interface Props {
  accent: number
  palette: Palette
  size?: number
}

export function Avatar({ accent, palette, size = 32 }: Props): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, 16, 16)
    const color = palette.accents[accent % palette.accents.length]
    ctx.drawImage(bake('down', SPRITES.down, palette, color), 0, 0)
  }, [accent, palette])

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

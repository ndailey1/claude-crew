import { useEffect, useRef } from 'react'
import type { Palette } from '../world/palette'
import { bake, FIGURES, type Look } from '../world/sprites'

interface Props {
  accent: number
  look: Look
  palette: Palette
  size?: number
  // Skin tone (an index into SKIN_TONES); the lightest when absent.
  skin?: number
}

// A character's face. The CEO's look always comes with the crown and the CEO colour, and the
// Owner's with the Owner colour, so callers only pass lookOf(agent).
export function Avatar({ accent, look, palette, size = 32, skin = 0 }: Props): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, 16, 16)
    const crown = look === 'ceo'
    const fill =
      look === 'ceo'
        ? palette.ceo
        : look === 'owner'
          ? palette.owner
          : palette.accents[accent % palette.accents.length]
    ctx.drawImage(
      bake(`${look}:down`, FIGURES[look].down, palette, fill, false, skin),
      0,
      crown ? 1 : 0
    )
    if (crown) {
      ctx.fillStyle = palette.boss
      ctx.fillRect(5, 1, 6, 1)
      ctx.fillRect(5, 0, 1, 1)
      ctx.fillRect(7, 0, 2, 1)
      ctx.fillRect(10, 0, 1, 1)
    }
  }, [accent, look, palette, skin])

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

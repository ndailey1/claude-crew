import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GAME_NAMES, type GameId } from '../world/office'
import { mapHasKeys, overlayOpen, typingIn } from '../world/keys'
import type { Palette } from '../world/palette'
import { asteroids } from './asteroids'
import { H, W, type GameColors, type GameFactory, type GameResult } from './common'
import { pong } from './pong'
import { pool } from './pool'
import { tetris } from './tetris'
import { play } from '../sfx'

const GAMES: Record<GameId, GameFactory> = { pong, tetris, asteroids, pool }
// Largest on-screen size, in CSS pixels per game pixel.
const MAX_CSS_SCALE = 4

function gameColors(palette: Palette): GameColors {
  const [s0, s1, s2, s3] = palette.shades
  return {
    bg: s3,
    fg: s0,
    mid: s1,
    dim: s2,
    accent: palette.brand,
    gold: palette.boss,
    felt: palette.pongTable
  }
}

interface Props {
  game: GameId
  opponent: string
  palette: Palette
  onExit: (result: GameResult | null) => void
}

export function GameOverlay({ game, opponent, palette, onExit }: Props): React.JSX.Element {
  const overlayRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState<GameResult | null>(null)
  const [size, setSize] = useState({ width: W * 3, height: H * 3 })
  const ended = useRef(false)
  // One colours object for the whole game: cycling the palette recolours it in place
  // instead of restarting the game.
  const colors = useRef<GameColors | null>(null)
  colors.current ??= gameColors(palette)
  useEffect(() => {
    Object.assign(colors.current!, gameColors(palette))
  }, [palette])

  // The game takes the keys from wherever the click landed (a menu, the footer); a click into
  // the composer or a dialog takes them back (see mapHasKeys).
  useEffect(() => {
    overlayRef.current?.focus({ preventScroll: true })
  }, [])

  // Scales the canvas by a whole number of device pixels per game pixel, so every game
  // pixel comes out the same size.
  useLayoutEffect(() => {
    const overlay = overlayRef.current!
    const fit = (): void => {
      const dpr = window.devicePixelRatio || 1
      const room = Math.min(
        (overlay.clientWidth * 0.9) / W,
        (overlay.clientHeight * 0.8) / H,
        MAX_CSS_SCALE
      )
      const k = Math.max(1, Math.floor(room * dpr))
      setSize({ width: (W * k) / dpr, height: (H * k) / dpr })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(overlay)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const ctx = canvasRef.current!.getContext('2d')!
    const instance = GAMES[game]({
      ctx,
      opponent,
      colors: colors.current!,
      end: (r) => {
        play(r.won ? 'win' : 'lose')
        ended.current = true
        setResult(r)
      }
    })
    let raf = 0
    let last = performance.now()
    const frame = (t: number): void => {
      const dt = Math.min((t - last) / 1000, 0.05)
      last = t
      instance.update(dt)
      instance.draw()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    const GAME_KEYS = [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      ' ',
      'w',
      'a',
      's',
      'd',
      'z',
      'Enter'
    ]
    const handle = (down: boolean) => (e: KeyboardEvent) => {
      if (ended.current || !GAME_KEYS.includes(e.key)) return
      // Keys typed elsewhere (the composer, a dialog) are not the game's. A release still
      // counts, so a key held while the focus moved never stays down.
      if (typingIn(e.target) || !mapHasKeys()) {
        if (!down) instance.key(e.key, false)
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      instance.key(e.key, down)
    }
    const onDown = handle(true)
    const onUp = handle(false)
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
    }
  }, [game, opponent])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Escape leaves from anywhere (it types nothing, so a field loses nothing) unless a
      // dialog or popover over the app has it; X and the keys that close the result never
      // fire from a field.
      if (overlayOpen()) return
      const typing = typingIn(e.target)
      if (e.key === 'Escape' || (e.key === 'x' && !typing)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        onExit(result)
      } else if (result && !typing && (e.key === 'Enter' || e.key === 'z' || e.key === ' ')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        onExit(result)
      }
    }
    // Capture phase so the world's own key handlers never see game input.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [result, onExit])

  return (
    <div
      ref={overlayRef}
      className="game-overlay"
      role="dialog"
      aria-label={`${GAME_NAMES[game]} with ${opponent}`}
      tabIndex={-1}
    >
      <div className="game-head" style={{ width: size.width }}>
        <span>
          {GAME_NAMES[game]} · vs {opponent}
        </span>
        <button type="button" className="game-quit" onClick={() => onExit(result)}>
          Esc to leave
        </button>
      </div>
      <canvas ref={canvasRef} width={W} height={H} className="game-canvas" style={size} />
      {result && (
        <div className="game-result">
          <div className={result.won ? 'won' : 'lost'}>{result.won ? 'You win!' : 'You lose!'}</div>
          <div>{result.headline}</div>
          <div className="muted">Press Z to continue</div>
        </div>
      )}
    </div>
  )
}

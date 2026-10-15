import { useEffect, useRef, useState } from 'react'
import { GAME_NAMES, type GameId } from '../world/office'
import type { Palette } from '../world/palette'
import { asteroids } from './asteroids'
import { H, W, type GameFactory, type GameResult } from './common'
import { pong } from './pong'
import { pool } from './pool'
import { tetris } from './tetris'

const GAMES: Record<GameId, GameFactory> = { pong, tetris, asteroids, pool }

interface Props {
  game: GameId
  opponent: string
  palette: Palette
  onExit: (result: GameResult | null) => void
}

export function GameOverlay({ game, opponent, palette, onExit }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState<GameResult | null>(null)
  const ended = useRef(false)

  useEffect(() => {
    const ctx = canvasRef.current!.getContext('2d')!
    const [s0, s1, s2, s3] = palette.shades
    const instance = GAMES[game]({
      ctx,
      opponent,
      colors: {
        bg: s3,
        fg: s0,
        mid: s1,
        dim: s2,
        accent: palette.brand,
        gold: palette.boss,
        felt: palette.pongTable
      },
      end: (r) => {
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
      'z'
    ]
    const handle = (down: boolean) => (e: KeyboardEvent) => {
      if (ended.current || !GAME_KEYS.includes(e.key)) return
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
  }, [game, opponent, palette])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === 'x') {
        e.preventDefault()
        e.stopImmediatePropagation()
        onExit(result)
      } else if (result && (e.key === 'Enter' || e.key === 'z' || e.key === ' ')) {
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
    <div className="game-overlay" role="dialog" aria-label={`${GAME_NAMES[game]} with ${opponent}`}>
      <div className="game-head">
        <span>
          {GAME_NAMES[game]} · vs {opponent}
        </span>
        <span className="muted">Esc to quit</span>
      </div>
      <canvas ref={canvasRef} width={W} height={H} className="game-canvas" />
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

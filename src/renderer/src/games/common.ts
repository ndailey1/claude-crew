import { drawText, textWidth } from '../world/font'

export const W = 160
export const H = 144

export interface GameColors {
  bg: string
  fg: string
  mid: string
  dim: string
  accent: string
  gold: string
  felt: string
}

export interface GameResult {
  won: boolean
  headline: string
}

export interface GameContext {
  ctx: CanvasRenderingContext2D
  colors: GameColors
  opponent: string
  end: (result: GameResult) => void
}

export interface Game {
  update(dt: number): void
  draw(): void
  key(key: string, down: boolean): void
}

export type GameFactory = (g: GameContext) => Game

export function rect(
  g: GameContext,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  g.ctx.fillStyle = color
  g.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}

export function text(g: GameContext, s: string, x: number, y: number, color: string): void {
  drawText(g.ctx, s, Math.round(x), Math.round(y), color)
}

export function centered(g: GameContext, s: string, y: number, color: string): void {
  text(g, s, (W - textWidth(s)) / 2, y, color)
}

// Bresenham line so vector games stay pixel-crisp.
export function line(
  g: GameContext,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string
): void {
  g.ctx.fillStyle = color
  let ax = Math.round(x0)
  let ay = Math.round(y0)
  const bx = Math.round(x1)
  const by = Math.round(y1)
  const dx = Math.abs(bx - ax)
  const dy = -Math.abs(by - ay)
  const sx = ax < bx ? 1 : -1
  const sy = ay < by ? 1 : -1
  let err = dx + dy
  for (;;) {
    g.ctx.fillRect(ax, ay, 1, 1)
    if (ax === bx && ay === by) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      ax += sx
    }
    if (e2 <= dx) {
      err += dx
      ay += sy
    }
  }
}

// A score the agent "set" for single-player games, scaled to feel beatable.
export function rivalScore(min: number, max: number): number {
  return Math.round((min + Math.random() * (max - min)) / 10) * 10
}

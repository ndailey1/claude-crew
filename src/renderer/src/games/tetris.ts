import { H, rect, rivalScore, text, type GameFactory } from './common'
import { play } from '../sfx'

const COLS = 10
const ROWS = 18
const CELL = 7
const OX = 8
const OY = (H - ROWS * CELL) / 2
const LINE_POINTS = [0, 40, 100, 300, 1200]

const SHAPES: number[][][] = [
  [[1, 1, 1, 1]],
  [
    [1, 1],
    [1, 1]
  ],
  [
    [0, 1, 0],
    [1, 1, 1]
  ],
  [
    [1, 0, 0],
    [1, 1, 1]
  ],
  [
    [0, 0, 1],
    [1, 1, 1]
  ],
  [
    [1, 1, 0],
    [0, 1, 1]
  ],
  [
    [0, 1, 1],
    [1, 1, 0]
  ]
]

interface Piece {
  shape: number[][]
  kind: number
  x: number
  y: number
}

const rotate = (m: number[][]): number[][] => m[0].map((_, i) => m.map((row) => row[i]).reverse())

export const tetris: GameFactory = (g) => {
  const c = g.colors
  // Read at draw time: the colours change when the palette is cycled mid-game.
  const shade = (kind: number): string => [c.gold, c.accent, c.mid, c.fg][kind % 4]
  const board: (number | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null))
  const target = rivalScore(300, 900)
  let score = 0
  let lines = 0
  let fallTimer = 0
  let over = false
  let soft = false

  const spawn = (): Piece => {
    const kind = Math.floor(Math.random() * SHAPES.length)
    const shape = SHAPES[kind]
    return { shape, kind, x: Math.floor((COLS - shape[0].length) / 2), y: 0 }
  }
  let piece = spawn()
  let next = spawn()

  const fits = (p: Piece): boolean =>
    p.shape.every((row, dy) =>
      row.every((cell, dx) => {
        if (!cell) return true
        const x = p.x + dx
        const y = p.y + dy
        return x >= 0 && x < COLS && y < ROWS && (y < 0 || board[y][x] === null)
      })
    )

  const lock = (): void => {
    piece.shape.forEach((row, dy) =>
      row.forEach((cell, dx) => {
        if (cell && piece.y + dy >= 0) board[piece.y + dy][piece.x + dx] = piece.kind
      })
    )
    let cleared = 0
    for (let y = ROWS - 1; y >= 0; y--) {
      if (board[y].every((v) => v !== null)) {
        board.splice(y, 1)
        board.unshift(Array(COLS).fill(null))
        cleared++
        y++
      }
    }
    lines += cleared
    play(cleared ? 'clear' : 'hit')
    score += LINE_POINTS[cleared] * (1 + Math.floor(lines / 10))
    piece = { ...next, x: Math.floor((COLS - next.shape[0].length) / 2), y: 0 }
    next = spawn()
    if (!fits(piece)) {
      over = true
      g.end({ won: score > target, headline: `${score} vs ${target}` })
    }
  }

  const tryMove = (dx: number, dy: number, shape = piece.shape): boolean => {
    const moved = { ...piece, x: piece.x + dx, y: piece.y + dy, shape }
    if (!fits(moved)) return false
    piece = moved
    return true
  }

  return {
    key(key, down) {
      if (key === 'ArrowDown' || key === 's') soft = down
      if (!down || over) return
      if (key === 'ArrowLeft' || key === 'a') tryMove(-1, 0)
      else if (key === 'ArrowRight' || key === 'd') tryMove(1, 0)
      else if (key === 'ArrowUp' || key === 'w' || key === 'z') {
        const turned = rotate(piece.shape)
        if (!tryMove(0, 0, turned) && !tryMove(-1, 0, turned)) tryMove(1, 0, turned)
        play('cursor')
      } else if (key === ' ') {
        while (tryMove(0, 1)) score += 2
        lock()
      }
    },
    update(dt) {
      if (over) return
      const interval = soft ? 0.04 : Math.max(0.1, 0.6 - Math.floor(lines / 10) * 0.05)
      fallTimer += dt
      if (fallTimer < interval) return
      fallTimer = 0
      if (!tryMove(0, 1)) lock()
      else if (soft) score += 1
    },
    draw() {
      rect(g, 0, 0, 160, H, c.bg)
      rect(g, OX - 2, OY - 2, COLS * CELL + 4, ROWS * CELL + 4, c.dim)
      rect(g, OX, OY, COLS * CELL, ROWS * CELL, c.bg)
      const cell = (x: number, y: number, kind: number): void => {
        rect(g, OX + x * CELL, OY + y * CELL, CELL - 1, CELL - 1, shade(kind))
      }
      board.forEach((row, y) => row.forEach((v, x) => v !== null && cell(x, y, v)))
      if (!over)
        piece.shape.forEach((row, dy) =>
          row.forEach((v, dx) => v && cell(piece.x + dx, piece.y + dy, piece.kind))
        )

      const px = OX + COLS * CELL + 10
      text(g, 'NEXT', px, 8, c.mid)
      next.shape.forEach((row, dy) =>
        row.forEach((v, dx) => v && rect(g, px + dx * 6, 18 + dy * 6, 5, 5, shade(next.kind)))
      )
      text(g, 'SCORE', px, 44, c.mid)
      text(g, String(score), px, 52, c.fg)
      text(g, 'LINES', px, 66, c.mid)
      text(g, String(lines), px, 74, c.fg)
      text(g, `BEAT ${g.opponent.toUpperCase()}`, px, 92, c.gold)
      text(g, String(target), px, 100, c.gold)
      text(g, 'SPACE DROP', px, 124, c.dim)
      text(g, 'UP ROTATE', px, 132, c.dim)
    }
  }
}

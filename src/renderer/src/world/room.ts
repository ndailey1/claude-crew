import type { Palette } from './palette'
import { bake, SPRITES } from './sprites'

export const TILE = 16
export const COLS = 10
export const ROWS = 7
export const WIDTH = COLS * TILE
export const HEIGHT = ROWS * TILE

export type Dir = 'down' | 'up' | 'left' | 'right'
export type StationId = 'read' | 'plan' | 'write' | 'web' | 'bash' | 'think' | 'approval'
export interface Slot {
  x: number
  y: number
  dir: Dir
}

// # blocked, . floor
const WALKABLE = [
  '##########',
  '##...#####',
  '..........',
  '..........',
  '..........',
  '..........',
  '#........#'
]

export function isWalkable(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS && WALKABLE[y][x] === '.'
}

export const STATIONS: Record<StationId, Slot[]> = {
  read: [
    { x: 1, y: 2, dir: 'up' },
    { x: 0, y: 2, dir: 'up' }
  ],
  plan: [
    { x: 3, y: 1, dir: 'up' },
    { x: 4, y: 1, dir: 'up' }
  ],
  write: [
    { x: 5, y: 2, dir: 'up' },
    { x: 6, y: 2, dir: 'up' }
  ],
  web: [{ x: 7, y: 2, dir: 'up' }],
  bash: [
    { x: 8, y: 2, dir: 'up' },
    { x: 9, y: 2, dir: 'up' }
  ],
  think: [
    { x: 4, y: 4, dir: 'down' },
    { x: 5, y: 4, dir: 'down' },
    { x: 3, y: 4, dir: 'down' },
    { x: 6, y: 4, dir: 'down' }
  ],
  approval: [
    { x: 4, y: 6, dir: 'down' },
    { x: 5, y: 6, dir: 'down' },
    { x: 3, y: 6, dir: 'down' },
    { x: 6, y: 6, dir: 'down' }
  ]
}

const TOOL_STATIONS: Record<string, StationId> = {
  Read: 'read',
  Grep: 'read',
  Glob: 'read',
  LS: 'read',
  NotebookRead: 'read',
  Write: 'write',
  Edit: 'write',
  MultiEdit: 'write',
  NotebookEdit: 'write',
  Bash: 'bash',
  BashOutput: 'bash',
  KillShell: 'bash',
  KillBash: 'bash',
  TodoWrite: 'plan',
  Task: 'plan',
  Agent: 'plan',
  ExitPlanMode: 'plan'
}

export function stationForTool(tool: string): StationId {
  return TOOL_STATIONS[tool] ?? 'web'
}

// Deterministic book layout so the shelf doesn't reshuffle every frame.
const BOOKS: { shelf: number; x: number; w: number; h: number; color: number }[] = []
{
  let seed = 7
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let shelf = 0; shelf < 3; shelf++) {
    let x = 4
    while (x < 28) {
      const w = rand() < 0.5 ? 2 : 3
      if (x + w > 28) break
      BOOKS.push({ shelf, x, w, h: 4 + Math.floor(rand() * 3), color: Math.floor(rand() * 5) })
      x += w + (rand() < 0.25 ? 1 : 0)
    }
  }
}

const SCRIBBLES = [
  [52, 4, 10],
  [52, 6, 16],
  [52, 8, 7],
  [65, 4, 9],
  [66, 8, 9],
  [62, 10, 6]
]

export function drawRoom(
  ctx: CanvasRenderingContext2D,
  pal: Palette,
  now: number,
  active: Set<StationId>
): void {
  const r = (x: number, y: number, w: number, h: number, color: string): void => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const [, , c2, c3] = pal.shades
  const tick = (ms: number): number => Math.floor(now / ms)

  // Floor planks
  for (let ty = 1; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const x = tx * TILE
      const y = ty * TILE
      r(x, y, TILE, TILE, pal.floor)
      r(x, y + 15, TILE, 1, pal.floorLine)
      r(x + (ty % 2 ? 4 : 12), y, 1, 15, pal.floorLine)
    }
  }

  // Wall
  r(0, 0, WIDTH, 16, pal.wall)
  for (let x = 15; x < WIDTH; x += 16) r(x, 0, 1, 12, pal.wallDark)
  r(0, 12, WIDTH, 3, pal.wallDark)
  r(0, 15, WIDTH, 1, c3)

  // Rug
  r(50, 51, 60, 42, pal.rugDark)
  r(52, 53, 56, 38, pal.rug)
  r(55, 56, 50, 1, pal.rugLight)
  r(55, 87, 50, 1, pal.rugLight)
  r(55, 56, 1, 32, pal.rugLight)
  r(104, 56, 1, 32, pal.rugLight)
  for (let i = 0; i < 5; i++) {
    r(80 - i, 66 + i, 1 + i * 2, 1, pal.rugLight)
    r(80 - i, 76 - i, 1 + i * 2, 1, pal.rugLight)
  }

  // Door mat
  r(66, 99, 28, 11, pal.rugDark)
  for (let i = 0; i < 3; i++) r(68, 101 + i * 3, 24, 1, pal.rugLight)

  // Bookshelf (read)
  r(0, 0, 32, 32, c3)
  r(1, 1, 30, 31, pal.woodDark)
  for (let shelf = 0; shelf < 3; shelf++) {
    const top = 3 + shelf * 9
    r(3, top, 26, 7, c3)
    r(2, top + 7, 28, 2, pal.wood)
  }
  const lifted = active.has('read') ? tick(500) % BOOKS.length : -1
  BOOKS.forEach((b, i) => {
    const floor = 3 + b.shelf * 9 + 7
    const lift = i === lifted ? 2 : 0
    r(3 + b.x - 3, floor - b.h - lift, b.w, b.h, pal.books[b.color % pal.books.length])
    r(3 + b.x - 3, floor - b.h - lift, b.w, 1, pal.shades[0])
  })

  // Window
  r(34, 1, 12, 11, c3)
  r(35, 2, 10, 9, pal.sky)
  r(39, 2, 2, 9, pal.woodDark)
  r(35, 6, 10, 1, pal.woodDark)
  r(33, 11, 14, 2, pal.wood)

  // Whiteboard (plan)
  r(49, 1, 30, 12, c3)
  r(50, 2, 28, 10, pal.board)
  r(52, 12, 24, 1, pal.metal)
  const shown = active.has('plan') ? 1 + (tick(250) % SCRIBBLES.length) : SCRIBBLES.length
  SCRIBBLES.slice(0, shown).forEach(([x, y, w], i) => r(x, y, w, 1, i === 1 ? pal.accents[0] : c2))

  // Desk with monitor (write)
  const writing = active.has('write')
  r(80, 19, 32, 13, c3)
  r(81, 20, 30, 4, pal.wood)
  r(81, 24, 30, 7, pal.woodDark)
  r(83, 27, 11, 1, c3)
  r(98, 27, 11, 1, c3)
  r(87, 29, 3, 1, pal.wood)
  r(102, 29, 3, 1, pal.wood)
  r(87, 3, 18, 14, c3)
  r(88, 4, 16, 12, pal.metal)
  r(89, 5, 14, 10, writing ? pal.screenOn : pal.screenOff)
  if (writing) {
    for (let i = 0; i < 4; i++) {
      const w = 3 + ((i * 5 + tick(140)) % 9)
      r(90, 6 + i * 2, w, 1, c3)
    }
  }
  r(94, 17, 4, 3, c3)
  r(84, 21, 14, 2, pal.metal)
  r(84, 23, 14, 1, c3)

  // PC (web / other tools)
  const browsing = active.has('web')
  r(113, 6, 14, 26, c3)
  r(114, 7, 12, 24, pal.pcBody)
  r(116, 9, 8, 7, c3)
  r(117, 10, 6, 5, browsing ? pal.screenOn : pal.screenOff)
  if (browsing) r(117, 10 + (tick(180) % 5), 6, 1, c2)
  r(116, 19, 8, 1, c3)
  r(116, 22, 8, 1, c3)
  r(122, 27, 2, 1, browsing && tick(300) % 2 ? pal.led : pal.ledOff)

  // Server racks (bash)
  const running = active.has('bash')
  for (let k = 0; k < 2; k++) {
    const x0 = 129 + k * 16
    r(x0, 0, 14, 32, c3)
    r(x0 + 1, 1, 12, 30, pal.rack)
    for (let u = 0; u < 6; u++) {
      const y = 2 + u * 5
      r(x0 + 2, y, 10, 4, c3)
      for (let l = 0; l < 3; l++) {
        const lit = running
          ? Math.sin(u * 12.9 + l * 78.2 + k * 37.7 + tick(110) * 3.1) > 0.1
          : (u + l + k) % 3 === 0
        r(x0 + 3 + l * 3, y + 1, 2, 2, lit ? pal.led : pal.ledOff)
      }
    }
  }

  // Plants
  ctx.drawImage(bake('plant', SPRITES.plant, pal), 0, 96)
  ctx.drawImage(bake('plant', SPRITES.plant, pal), 144, 96)
}

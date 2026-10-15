import type { TeamId } from '../../../shared/types'
import type { Palette, RoomTheme } from './palette'
import { drawText } from './font'
import { bake, SPRITES } from './sprites'

export const TILE = 16
export const ROOM_W = 10
export const ROOM_H = 7
export const COLS = ROOM_W * 3
export const ROWS = ROOM_H * 3
export const WIDTH = COLS * TILE
export const HEIGHT = ROWS * TILE

export type Dir = 'down' | 'up' | 'left' | 'right'
export type RoomId = TeamId | 'hangout' | 'lobby' | 'ceo' | 'briefing'
export type StationId =
  | 'read'
  | 'plan'
  | 'write'
  | 'web'
  | 'bash'
  | 'think'
  | 'approval'
  | 'fun'
  | 'entrance'
  | 'meeting'
  | 'home'
export type GameId = 'pong' | 'tetris' | 'asteroids' | 'pool'

type RoomKind = 'team' | 'hangout' | 'lobby' | 'ceo' | 'briefing'
type FloorStyle = 'planks' | 'carpet' | 'tiles' | 'checker'

export interface Room {
  id: RoomId
  name: string
  kind: RoomKind
  cx: number
  cy: number
  topDoor: boolean
  floor: FloorStyle
}

export interface Slot {
  x: number
  y: number
  dir: Dir
  tag: string
}

export const ROOMS: Room[] = [
  { id: 'research', name: 'Research', kind: 'team', cx: 0, cy: 0, topDoor: false, floor: 'planks' },
  {
    id: 'engineering',
    name: 'Engineering',
    kind: 'team',
    cx: 1,
    cy: 0,
    topDoor: false,
    floor: 'planks'
  },
  { id: 'product', name: 'Product', kind: 'team', cx: 2, cy: 0, topDoor: false, floor: 'carpet' },
  { id: 'ops', name: 'Ops', kind: 'team', cx: 0, cy: 1, topDoor: true, floor: 'tiles' },
  { id: 'hangout', name: 'Hangout', kind: 'hangout', cx: 1, cy: 1, topDoor: true, floor: 'carpet' },
  { id: 'design', name: 'Design', kind: 'team', cx: 2, cy: 1, topDoor: true, floor: 'planks' },
  { id: 'ceo', name: 'CEO Office', kind: 'ceo', cx: 0, cy: 2, topDoor: true, floor: 'carpet' },
  { id: 'lobby', name: 'Lobby', kind: 'lobby', cx: 1, cy: 2, topDoor: true, floor: 'checker' },
  {
    id: 'briefing',
    name: 'Briefing',
    kind: 'briefing',
    cx: 2,
    cy: 2,
    topDoor: false,
    floor: 'tiles'
  }
]

const ROOM_GRID: Room[][] = [0, 1, 2].map((cy) =>
  [0, 1, 2].map((cx) => ROOMS.find((r) => r.cx === cx && r.cy === cy)!)
)

const SIDE_DOORS = new Set([
  'research|engineering',
  'engineering|product',
  'ops|hangout',
  'hangout|design',
  'ceo|lobby',
  'lobby|briefing'
])
const DOOR_ROWS = [3, 4]

// # blocked, . floor, D doorway (floor only when the room has a top door)
const WALK: Record<RoomKind, string[]> = {
  team: [
    '####DD####',
    '##....####',
    '..........',
    '..........',
    '...####...',
    '..........',
    '#........#'
  ],
  hangout: [
    '####DD####',
    '##.....###',
    '..........',
    '...####...',
    '...####...',
    '###.......',
    '###....###'
  ],
  lobby: [
    '####DD####',
    '..........',
    '...####...',
    '..........',
    '..........',
    '##......##',
    '#........#'
  ],
  ceo: [
    '####DD####',
    '##........',
    '...####...',
    '..........',
    '..........',
    '.......###',
    '#.........'
  ],
  briefing: [
    '##########',
    '#........#',
    '..........',
    '..######..',
    '..######..',
    '..........',
    '#........#'
  ]
}

type LocalSlot = [number, number, Dir]

const TEAM_SLOTS: Partial<Record<StationId, LocalSlot[]>> = {
  read: [
    [1, 2, 'up'],
    [0, 2, 'up']
  ],
  plan: [
    [2, 1, 'up'],
    [3, 1, 'up']
  ],
  write: [
    [6, 2, 'up'],
    [7, 2, 'up']
  ],
  bash: [
    [8, 2, 'up'],
    [9, 2, 'up']
  ],
  web: [
    [4, 5, 'up'],
    [5, 5, 'up'],
    [3, 5, 'up'],
    [6, 5, 'up']
  ],
  think: [
    [4, 3, 'down'],
    [5, 3, 'down'],
    [3, 3, 'down'],
    [6, 3, 'down']
  ]
}

// Hangout spots; game spots are tagged with the game played there.
const FUN_SLOTS: [number, number, Dir, string][] = [
  [0, 2, 'up', 'tetris'],
  [1, 2, 'up', 'asteroids'],
  [7, 2, 'up', 'snacks'],
  [8, 2, 'up', 'coffee'],
  [2, 3, 'right', 'pong'],
  [7, 3, 'left', 'pong'],
  [1, 4, 'down', 'pool'],
  [3, 5, 'left', 'pool']
]

export const GAME_NAMES: Record<GameId, string> = {
  pong: 'Ping-Pong',
  tetris: 'Tetris',
  asteroids: 'Asteroids',
  pool: 'Pool'
}

const OTHER_SLOTS: Partial<Record<RoomKind, Partial<Record<StationId, LocalSlot[]>>>> = {
  lobby: {
    entrance: [
      [4, 6, 'down'],
      [5, 6, 'down']
    ]
  },
  ceo: {
    home: [[4, 1, 'down']],
    approval: [
      [4, 3, 'up'],
      [5, 3, 'up'],
      [3, 3, 'up'],
      [6, 3, 'up'],
      [2, 3, 'up'],
      [7, 3, 'up']
    ]
  },
  briefing: {
    meeting: [
      [2, 2, 'down'],
      [3, 2, 'down'],
      [4, 2, 'down'],
      [5, 2, 'down'],
      [6, 2, 'down'],
      [7, 2, 'down'],
      [2, 5, 'up'],
      [3, 5, 'up'],
      [4, 5, 'up'],
      [5, 5, 'up'],
      [6, 5, 'up'],
      [7, 5, 'up']
    ]
  }
}

export function room(id: RoomId): Room {
  return ROOMS.find((r) => r.id === id)!
}

export function roomAtTile(x: number, y: number): Room {
  return ROOM_GRID[Math.floor(y / ROOM_H)][Math.floor(x / ROOM_W)]
}

export function roomAtCell(cx: number, cy: number): Room | undefined {
  return ROOM_GRID[cy]?.[cx]
}

export function isWalkable(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false
  const r = roomAtTile(x, y)
  const ch = WALK[r.kind][y % ROOM_H][x % ROOM_W]
  return ch === 'D' ? r.topDoor : ch === '.'
}

export function canStep(x1: number, x2: number, y2: number): boolean {
  if (!isWalkable(x2, y2)) return false
  if (Math.floor(x1 / ROOM_W) === Math.floor(x2 / ROOM_W)) return true
  const a = roomAtTile(Math.min(x1, x2), y2)
  const b = roomAtTile(Math.max(x1, x2), y2)
  return SIDE_DOORS.has(`${a.id}|${b.id}`) && DOOR_ROWS.includes(y2 % ROOM_H)
}

export function slotsFor(roomId: RoomId, station: StationId): Slot[] {
  const r = room(roomId)
  const ox = r.cx * ROOM_W
  const oy = r.cy * ROOM_H
  if (station === 'fun') {
    return FUN_SLOTS.map(([x, y, dir, tag]) => ({ x: ox + x, y: oy + y, dir, tag }))
  }
  const table = r.kind === 'team' ? TEAM_SLOTS : (OTHER_SLOTS[r.kind] ?? {})
  return (table[station] ?? []).map(([x, y, dir]) => ({
    x: ox + x,
    y: oy + y,
    dir,
    tag: `${roomId}:${station}`
  }))
}

export function isBriefingScreen(x: number, y: number): boolean {
  const r = room('briefing')
  const lx = x - r.cx * ROOM_W
  const ly = y - r.cy * ROOM_H
  return ly === 0 && lx >= 2 && lx <= 7
}

// Which game the CEO plays by facing this (blocked) furniture tile in the hangout.
export function gameAt(x: number, y: number): GameId | null {
  const r = room('hangout')
  const lx = x - r.cx * ROOM_W
  const ly = y - r.cy * ROOM_H
  if (ly === 1 && lx === 0) return 'tetris'
  if (ly === 1 && lx === 1) return 'asteroids'
  if (ly >= 3 && ly <= 4 && lx >= 3 && lx <= 6) return 'pong'
  if (ly >= 5 && ly <= 6 && lx >= 0 && lx <= 2) return 'pool'
  return null
}

export function floorTiles(roomId: RoomId): [number, number][] {
  const r = room(roomId)
  const out: [number, number][] = []
  for (let y = 0; y < ROOM_H; y++)
    for (let x = 0; x < ROOM_W; x++) {
      const gx = r.cx * ROOM_W + x
      const gy = r.cy * ROOM_H + y
      if (isWalkable(gx, gy) && y > 0) out.push([gx, gy])
    }
  return out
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

// Deterministic layouts so decor doesn't reshuffle every frame.
function seeded(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

const BOOKS: { shelf: number; x: number; w: number; h: number; color: number }[] = []
{
  const rand = seeded(7)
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
  [4, 4, 10],
  [4, 6, 16],
  [4, 8, 7],
  [17, 4, 9],
  [18, 8, 9],
  [14, 10, 6]
]

export function drawOffice(
  ctx: CanvasRenderingContext2D,
  pal: Palette,
  now: number,
  active: Map<string, number>
): void {
  const r = (x: number, y: number, w: number, h: number, color: string): void => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const [c0, , c2, c3] = pal.shades
  const tick = (ms: number): number => Math.floor(now / ms)
  const on = (tag: string): boolean => (active.get(tag) ?? 0) > 0
  const accent = (i: number): string => pal.accents[i % pal.accents.length]
  const theme = (id: RoomId): RoomTheme =>
    pal.rooms[id] ?? {
      floor: pal.floor,
      floorLine: pal.floorLine,
      wall: pal.wall,
      wallDark: pal.wallDark
    }
  const plant = (x: number, y: number): void =>
    ctx.drawImage(bake('plant', SPRITES.plant, pal), x, y)

  const floorTile = (x: number, y: number, ty: number, style: FloorStyle, t: RoomTheme): void => {
    r(x, y, TILE, TILE, t.floor)
    if (style === 'planks') {
      r(x, y + 15, TILE, 1, t.floorLine)
      r(x + (ty % 2 ? 4 : 12), y, 1, 15, t.floorLine)
    } else if (style === 'carpet') {
      r(x + 3, y + 3, 1, 1, t.floorLine)
      r(x + 11, y + 11, 1, 1, t.floorLine)
    } else if (style === 'tiles') {
      r(x, y + 15, TILE, 1, t.floorLine)
      r(x + 15, y, 1, TILE, t.floorLine)
    } else {
      r(x, y, 8, 8, t.floorLine)
      r(x + 8, y + 8, 8, 8, t.floorLine)
    }
  }

  const backWall = (rm: Room, ox: number, oy: number, t: RoomTheme): void => {
    r(ox, oy, 160, 16, t.wall)
    for (let x = 15; x < 160; x += 16) r(ox + x, oy, 1, 12, t.wallDark)
    r(ox, oy + 12, 160, 3, t.wallDark)
    r(ox, oy + 15, 160, 1, c3)
    if (rm.topDoor) {
      floorTile(ox + 64, oy, 0, rm.floor, t)
      floorTile(ox + 80, oy, 0, rm.floor, t)
      r(ox + 62, oy, 2, 16, c3)
      r(ox + 96, oy, 2, 16, c3)
    }
  }

  const bookshelf = (x: number, y: number, reading: boolean): void => {
    r(x, y, 32, 32, c3)
    r(x + 1, y + 1, 30, 31, pal.woodDark)
    for (let shelf = 0; shelf < 3; shelf++) {
      const top = y + 3 + shelf * 9
      r(x + 3, top, 26, 7, c3)
      r(x + 2, top + 7, 28, 2, pal.wood)
    }
    const lifted = reading ? tick(500) % BOOKS.length : -1
    BOOKS.forEach((b, i) => {
      const floor = y + 3 + b.shelf * 9 + 7
      const lift = i === lifted ? 2 : 0
      r(x + b.x, floor - b.h - lift, b.w, b.h, pal.books[b.color % pal.books.length])
      r(x + b.x, floor - b.h - lift, b.w, 1, c0)
    })
  }

  const whiteboard = (x: number, y: number, planning: boolean): void => {
    r(x + 1, y + 1, 30, 12, c3)
    r(x + 2, y + 2, 28, 10, pal.board)
    r(x + 4, y + 12, 24, 1, pal.metal)
    const shown = planning ? 1 + (tick(250) % SCRIBBLES.length) : SCRIBBLES.length
    SCRIBBLES.slice(0, shown).forEach(([sx, sy, w], i) =>
      r(x + sx, y + sy, w, 1, i === 1 ? accent(0) : c2)
    )
  }

  const windowAndClock = (x: number, y: number): void => {
    r(x + 2, y + 1, 12, 11, c3)
    r(x + 3, y + 2, 10, 9, pal.sky)
    r(x + 7, y + 2, 2, 9, pal.woodDark)
    r(x + 3, y + 6, 10, 1, pal.woodDark)
    r(x + 1, y + 11, 14, 2, pal.wood)
    r(x + 20, y + 2, 9, 9, c3)
    r(x + 21, y + 3, 7, 7, pal.board)
    r(x + 24, y + 4, 1, 3, c3)
    r(x + 24, y + 6, 2, 1, c3)
  }

  const desk = (x: number, y: number, writing: boolean): void => {
    r(x, y + 19, 32, 13, c3)
    r(x + 1, y + 20, 30, 4, pal.wood)
    r(x + 1, y + 24, 30, 7, pal.woodDark)
    r(x + 3, y + 27, 11, 1, c3)
    r(x + 18, y + 27, 11, 1, c3)
    for (let i = 0; i < 2; i++) {
      const mx = x + 2 + i * 16
      r(mx, y + 4, 12, 12, c3)
      r(mx + 1, y + 5, 10, 9, writing ? pal.screenOn : pal.screenOff)
      if (writing) {
        for (let l = 0; l < 4; l++)
          r(mx + 2, y + 6 + l * 2, 2 + ((l * 5 + tick(140) + i * 3) % 7), 1, c3)
      }
      r(mx + 5, y + 16, 2, 4, c3)
      r(mx + 1, y + 21, 10, 2, pal.metal)
    }
  }

  const racks = (x: number, y: number, running: boolean): void => {
    for (let k = 0; k < 2; k++) {
      const x0 = x + 1 + k * 16
      r(x0, y, 14, 32, c3)
      r(x0 + 1, y + 1, 12, 30, pal.rack)
      for (let u = 0; u < 6; u++) {
        const uy = y + 2 + u * 5
        r(x0 + 2, uy, 10, 4, c3)
        for (let l = 0; l < 3; l++) {
          const lit = running
            ? Math.sin(u * 12.9 + l * 78.2 + k * 37.7 + x + tick(110) * 3.1) > 0.1
            : (u + l + k) % 3 === 0
          r(x0 + 3 + l * 3, uy + 1, 2, 2, lit ? pal.led : pal.ledOff)
        }
      }
    }
  }

  const table = (x: number, y: number, browsing: boolean): void => {
    r(x + 1, y + 2, 62, 12, c3)
    r(x + 2, y + 3, 60, 8, pal.wood)
    r(x + 2, y + 11, 60, 2, pal.woodDark)
    for (let i = 0; i < 4; i++) {
      const lx = x + 3 + i * 16
      r(lx + 2, y + 3, 8, 5, c3)
      const lit = browsing && (i === 1 || i === 2 || tick(400) % 2 === 0)
      r(lx + 3, y + 4, 6, 3, lit ? pal.screenOn : pal.screenOff)
      r(lx + 1, y + 8, 10, 2, pal.metal)
    }
  }

  const teamRoom = (rm: Room, ox: number, oy: number): void => {
    const tag = (s: StationId): boolean => on(`${rm.id}:${s}`)
    bookshelf(ox, oy, tag('read'))
    whiteboard(ox + 32, oy, tag('plan'))
    if (!rm.topDoor) windowAndClock(ox + 64, oy)
    desk(ox + 96, oy, tag('write'))
    racks(ox + 128, oy, tag('bash'))
    table(ox + 48, oy + 64, tag('web'))
    plant(ox, oy + 96)
    plant(ox + 144, oy + 96)
  }

  const hangout = (ox: number, oy: number): void => {
    // TV with a little platformer running
    r(ox + 34, oy + 2, 26, 11, c3)
    r(ox + 35, oy + 3, 24, 6, pal.sky)
    r(ox + 35, oy + 9, 24, 3, pal.grass)
    r(ox + 35 + (tick(120) % 21), oy + 6, 3, 3, accent(0))
    // Neon sign
    r(ox + 99, oy + 3, 30, 8, c3)
    const neon = tick(700) % 6 === 0 ? pal.brandDark : pal.brand
    drawText(ctx, 'CREW', ox + 106, oy + 4, neon)

    // Arcade cabinets
    for (let i = 0; i < 2; i++) {
      const ax = ox + 1 + i * 16
      const playing = on(i ? 'asteroids' : 'tetris')
      r(ax, oy + 3, 14, 29, c3)
      r(ax + 1, oy + 4, 12, 27, accent(i ? 3 : 1))
      r(ax + 2, oy + 5, 10, 3, pal.brand)
      r(ax + 2, oy + 10, 10, 8, c3)
      r(ax + 3, oy + 11, 8, 6, playing ? pal.screenOn : pal.screenOff)
      const t = playing ? tick(160) : tick(700)
      const ink = playing ? accent(i ? 1 : 0) : pal.ledOff
      if (i === 0) {
        r(ax + 3, oy + 16, 8, 1, ink)
        r(ax + 5, oy + 15, 3, 1, ink)
        r(ax + 4 + (t % 4), oy + 11 + (t % 4), 3, 1, ink)
        r(ax + 5 + (t % 4), oy + 12 + (t % 4), 1, 1, ink)
      } else {
        r(ax + 6, oy + 13, 2, 2, ink)
        r(ax + 3 + (t % 7), oy + 11 + ((t >> 1) % 2), 2, 1, ink)
        r(ax + 10 - (t % 7), oy + 16, 1, 1, ink)
      }
      r(ax + 1, oy + 19, 12, 4, c3)
      r(ax + 3, oy + 19, 2, 2, accent(0))
      r(ax + 8, oy + 20, 2, 1, pal.led)
      r(ax + 11, oy + 20, 1, 1, pal.led)
      r(ax + 5, oy + 25, 4, 3, c3)
    }

    // Coffee counter + fridge
    r(ox + 112, oy + 19, 32, 13, c3)
    r(ox + 113, oy + 20, 30, 4, pal.wood)
    r(ox + 113, oy + 24, 30, 7, pal.woodDark)
    r(ox + 131, oy + 6, 11, 15, c3)
    r(ox + 132, oy + 7, 9, 13, pal.metal)
    r(ox + 134, oy + 11, 5, 4, c3)
    r(ox + 135, oy + 16, 3, 3, pal.board)
    if (on('coffee')) {
      const s = tick(250) % 3
      r(ox + 135 + (s % 2), oy + 1 + s, 1, 2, c0)
      r(ox + 137 - (s % 2), oy + 2 + ((s + 1) % 3), 1, 2, c0)
    }
    r(ox + 116, oy + 17, 3, 3, accent(0))
    r(ox + 121, oy + 17, 3, 3, accent(1))
    r(ox + 145, oy + 1, 14, 31, c3)
    r(ox + 146, oy + 2, 12, 29, pal.pcBody)
    r(ox + 146, oy + 12, 12, 1, c3)
    r(ox + 148, oy + 5, 1, 4, c3)
    r(ox + 148, oy + 15, 1, 6, c3)

    // Ping-pong table
    r(ox + 50, oy + 51, 60, 27, c3)
    r(ox + 51, oy + 52, 58, 25, pal.pongTable)
    r(ox + 52, oy + 53, 56, 1, pal.board)
    r(ox + 52, oy + 75, 56, 1, pal.board)
    r(ox + 52, oy + 53, 1, 23, pal.board)
    r(ox + 107, oy + 53, 1, 23, pal.board)
    r(ox + 52, oy + 64, 56, 1, pal.board)
    r(ox + 79, oy + 49, 2, 30, c3)
    r(ox + 80, oy + 50, 1, 28, pal.board)
    r(ox + 52, oy + 78, 2, 2, c3)
    r(ox + 106, oy + 78, 2, 2, c3)
    if ((active.get('pong') ?? 0) >= 2) {
      const phase = (now % 1400) / 1400
      const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2
      const bx = Math.round(ox + 54 + tri * 50)
      const arc = Math.round(Math.abs(Math.sin(phase * Math.PI * 2)) * 6)
      r(bx, oy + 66, 2, 1, c3)
      r(bx, oy + 62 - arc, 2, 2, c0)
    }

    // Pool table
    r(ox + 2, oy + 82, 44, 28, c3)
    r(ox + 3, oy + 83, 42, 26, pal.woodDark)
    r(ox + 6, oy + 86, 36, 20, pal.pongTable)
    for (const [px, py] of [
      [5, 85],
      [23, 84],
      [41, 85],
      [5, 105],
      [23, 106],
      [41, 105]
    ])
      r(ox + px, oy + py, 2, 2, c3)
    for (const [bx, by, color] of [
      [30, 94, accent(0)],
      [33, 92, accent(1)],
      [33, 96, accent(4)],
      [36, 94, c3]
    ] as const)
      r(ox + bx, oy + by, 2, 2, color)
    const cue = on('pool') ? 12 + Math.round(Math.abs(Math.sin(now / 400)) * 8) : 12
    r(ox + cue, oy + 95, 2, 2, c0)
    if (on('pool')) r(ox + cue - 14, oy + 95, 12, 1, pal.wood)

    // Vending machine, water cooler, plant
    r(ox + 113, oy + 84, 14, 28, c3)
    r(ox + 114, oy + 85, 12, 26, accent(0))
    r(ox + 115, oy + 87, 7, 16, pal.sky)
    for (let i = 0; i < 4; i++) r(ox + 116, oy + 88 + i * 4, 5, 2, accent(i + 1))
    r(ox + 123, oy + 90, 2, 4, c3)
    r(ox + 115, oy + 105, 7, 3, c3)
    r(ox + 132, oy + 100, 10, 12, c3)
    r(ox + 133, oy + 101, 8, 10, pal.pcBody)
    r(ox + 133, oy + 90, 8, 10, c3)
    r(ox + 134, oy + 91, 6, 8, pal.sky)
    plant(ox + 144, oy + 96)
  }

  const lobby = (ox: number, oy: number): void => {
    for (const px of [ox + 18, ox + 114]) {
      r(px, oy + 2, 28, 10, c3)
      r(px + 1, oy + 3, 26, 8, pal.board)
      r(px + 5, oy + 6, 5, 4, pal.brandDark)
      r(px + 3, oy + 4, 5, 4, pal.brand)
      r(px + 13, oy + 5, 11, 1, c3)
      r(px + 13, oy + 8, 8, 1, c3)
    }
    // Front desk (the boss sits behind it)
    r(ox + 56, oy + 27, 10, 7, c3)
    r(ox + 49, oy + 33, 62, 15, c3)
    r(ox + 50, oy + 34, 60, 4, pal.wood)
    r(ox + 50, oy + 38, 60, 9, pal.woodDark)
    r(ox + 50, oy + 41, 60, 2, pal.brand)
    r(ox + 97, oy + 31, 4, 3, pal.metal)
    r(ox + 98, oy + 30, 2, 1, c3)
    // Waiting chairs
    for (const col of [0, 1, 8, 9]) {
      const cx = ox + col * 16
      r(cx + 2, oy + 82, 12, 5, c3)
      r(cx + 3, oy + 83, 10, 3, accent(2))
      r(cx + 2, oy + 87, 12, 7, c3)
      r(cx + 3, oy + 88, 10, 5, accent(2))
    }
    plant(ox, oy + 96)
    plant(ox + 144, oy + 96)
    // Entrance
    r(ox + 66, oy + 99, 28, 11, pal.rugDark)
    for (let i = 0; i < 3; i++) r(ox + 68, oy + 101 + i * 3, 24, 1, pal.rugLight)
    r(ox + 62, oy + 96, 2, 16, c3)
    r(ox + 96, oy + 96, 2, 16, c3)
    r(ox + 64, oy + 110, 32, 2, pal.metal)
  }

  const ceoOffice = (ox: number, oy: number): void => {
    bookshelf(ox, oy, false)
    // Awards and a big window overlooking the city
    for (let i = 0; i < 3; i++) {
      r(ox + 36 + i * 8, oy + 3, 5, 7, c3)
      r(ox + 37 + i * 8, oy + 4, 3, 5, pal.boss)
    }
    r(ox + 98, oy + 1, 60, 12, c3)
    r(ox + 99, oy + 2, 58, 10, pal.sky)
    for (let i = 0; i < 6; i++) {
      const h = 3 + ((i * 5) % 6)
      r(ox + 100 + i * 9, oy + 12 - h, 6, h, pal.wallDark)
    }
    r(ox + 127, oy + 2, 2, 10, c3)
    // Executive desk with a monitor, nameplate and a lamp
    r(ox + 49, oy + 33, 62, 15, c3)
    r(ox + 50, oy + 34, 60, 5, pal.wood)
    r(ox + 50, oy + 39, 60, 8, pal.woodDark)
    r(ox + 76, oy + 41, 8, 3, pal.boss)
    r(ox + 54, oy + 28, 12, 7, c3)
    r(ox + 55, oy + 29, 10, 5, pal.screenOn)
    r(ox + 100, oy + 29, 2, 5, c3)
    r(ox + 98, oy + 28, 6, 2, pal.boss)
    // Rug, visitor sofa, plant
    r(ox + 34, oy + 52, 92, 28, pal.rugDark)
    r(ox + 36, oy + 54, 88, 24, pal.rug)
    r(ox + 40, oy + 58, 80, 1, pal.rugLight)
    r(ox + 40, oy + 73, 80, 1, pal.rugLight)
    r(ox + 113, oy + 81, 46, 14, c3)
    r(ox + 114, oy + 82, 44, 12, accent(1))
    r(ox + 114, oy + 82, 44, 2, accent(5))
    r(ox + 128, oy + 85, 1, 8, c3)
    r(ox + 143, oy + 85, 1, 8, c3)
    plant(ox, oy + 96)
  }

  const briefingRoom = (ox: number, oy: number): void => {
    const live = on('briefing:screen')
    // Projector screen across the back wall
    r(ox + 30, oy + 1, 100, 13, c3)
    r(ox + 31, oy + 2, 98, 11, live ? pal.board : pal.screenOff)
    if (live) {
      for (let i = 0; i < 6; i++) {
        const h = 2 + ((i * 3 + tick(400)) % 7)
        r(ox + 40 + i * 9, oy + 11 - h, 5, h, accent(i))
      }
      r(ox + 100, oy + 4, 22, 1, c3)
      r(ox + 100, oy + 7, 16, 1, c2)
      r(ox + 100, oy + 10, 19, 1, c2)
    }
    // Conference table with chairs on both sides
    r(ox + 33, oy + 50, 94, 28, c3)
    r(ox + 34, oy + 51, 92, 24, pal.wood)
    r(ox + 34, oy + 75, 92, 2, pal.woodDark)
    for (let i = 0; i < 6; i++) {
      const cx = ox + 32 + i * 16
      r(cx + 3, oy + 34, 10, 4, c3)
      r(cx + 4, oy + 35, 8, 2, accent(2))
      r(cx + 3, oy + 92, 10, 4, c3)
      r(cx + 4, oy + 93, 8, 2, accent(2))
      r(cx + 5, oy + 56, 6, 4, pal.board)
    }
    plant(ox, oy + 16)
    plant(ox + 144, oy + 16)
    plant(ox, oy + 96)
    plant(ox + 144, oy + 96)
  }

  for (const rm of ROOMS) {
    const ox = rm.cx * ROOM_W * TILE
    const oy = rm.cy * ROOM_H * TILE
    const t = theme(rm.id)
    for (let ty = 1; ty < ROOM_H; ty++)
      for (let tx = 0; tx < ROOM_W; tx++) floorTile(ox + tx * TILE, oy + ty * TILE, ty, rm.floor, t)
    backWall(rm, ox, oy, t)
    if (rm.kind === 'team') teamRoom(rm, ox, oy)
    else if (rm.kind === 'hangout') hangout(ox, oy)
    else if (rm.kind === 'ceo') ceoOffice(ox, oy)
    else if (rm.kind === 'briefing') briefingRoom(ox, oy)
    else lobby(ox, oy)
  }

  // Interior partitions with doorways, plus the building's outer walls
  for (let cy = 0; cy < 3; cy++) {
    for (let bx = 0; bx <= 3; bx++) {
      const left = roomAtCell(bx - 1, cy)
      const right = roomAtCell(bx, cy)
      const x = Math.min(Math.max(bx * 160 - 2, 0), WIDTH - 4)
      const y = cy * 112
      if (left && right && SIDE_DOORS.has(`${left.id}|${right.id}`)) {
        r(x, y, 4, 48, c3)
        r(x, y + 80, 4, 32, c3)
      } else r(x, y, 4, 112, c3)
    }
  }
  r(0, HEIGHT - 2, 224, 2, c3)
  r(256, HEIGHT - 2, WIDTH - 256, 2, c3)
}

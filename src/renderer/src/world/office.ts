import type { OfficeLayout, RoomKind, RoomSpec } from '../../../shared/types'
import { deskRows } from '../../../shared/layout'
import { drawText } from './font'
import type { Palette, RoomTheme } from './palette'
import { bake, SPRITES } from './sprites'

export const TILE = 16

export type Dir = 'down' | 'up' | 'left' | 'right'
export type RoomId = string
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
  | 'desk'
export type GameId = 'pong' | 'tetris' | 'asteroids' | 'pool'

export const GAME_NAMES: Record<GameId, string> = {
  pong: 'Ping-Pong',
  tetris: 'Tetris',
  asteroids: 'Asteroids',
  pool: 'Pool'
}

export interface Slot {
  x: number
  y: number
  dir: Dir
  tag: string
}

type FloorStyle = 'planks' | 'carpet' | 'tiles' | 'checker'
type Side = 'top' | 'bottom' | 'left' | 'right'

interface LocalSlot {
  station: StationId
  x: number
  y: number
  dir: Dir
  tag?: string
}

interface Item {
  type: string
  x: number
  y: number
  w: number
  h: number
  blocks: [number, number][]
  slots?: LocalSlot[]
  soft?: boolean
  game?: GameId
  variant?: number
}

interface DoorSpan {
  side: Side
  from: number
  to: number
}

export interface BuiltRoom {
  spec: RoomSpec
  items: Item[]
  doors: DoorSpan[]
  walkable: boolean[][]
  slots: Map<StationId, Slot[]>
}

const FLOORS: Record<string, FloorStyle> = {
  research: 'planks',
  engineering: 'planks',
  product: 'carpet',
  ops: 'tiles',
  design: 'planks',
  hangout: 'carpet',
  lobby: 'checker',
  office: 'carpet',
  ceo: 'carpet',
  briefing: 'tiles',
  hall: 'carpet'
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

const hasWall = (kind: RoomKind): boolean => kind !== 'hall'
const key = (x: number, y: number): string => `${x},${y}`

function item(
  type: string,
  x: number,
  y: number,
  w: number,
  h: number,
  blocks: [number, number][] = [],
  extra: Partial<Item> = {}
): Item {
  return { type, x, y, w, h, blocks, ...extra }
}

const row = (n: number, y = 0): [number, number][] => Array.from({ length: n }, (_, i) => [i, y])

// Furniture for each kind of room, laid out from its size. Coordinates are room-local tiles.
// The manager's stations along the back wall, used by team rooms and private offices.
function wallStations(w: number): Item[] {
  return [
    item('bookshelf', 0, 0, 2, 2, row(2, 1), {
      slots: [
        { station: 'read', x: 1, y: 2, dir: 'up' },
        { station: 'read', x: 0, y: 2, dir: 'up' }
      ]
    }),
    item('whiteboard', 2, 0, 2, 1, [], {
      slots: [
        { station: 'plan', x: 2, y: 1, dir: 'up' },
        { station: 'plan', x: 3, y: 1, dir: 'up' }
      ]
    }),
    item('window', Math.floor(w / 2) - 1, 0, 2, 1),
    item('desk', w - 4, 0, 2, 2, row(2, 1), {
      slots: [
        { station: 'write', x: w - 4, y: 2, dir: 'up' },
        { station: 'write', x: w - 3, y: 2, dir: 'up' }
      ]
    }),
    item('racks', w - 2, 0, 2, 2, row(2, 1), {
      slots: [
        { station: 'bash', x: w - 2, y: 2, dir: 'up' },
        { station: 'bash', x: w - 1, y: 2, dir: 'up' }
      ]
    })
  ]
}

function centerTable(w: number, ty: number): Item {
  const tx = Math.floor(w / 2) - 2
  return item('table', tx, ty, 4, 1, row(4), {
    slots: [1, 2, 0, 3].flatMap((i) => [
      { station: 'web' as StationId, x: tx + i, y: ty + 1, dir: 'up' as Dir },
      { station: 'think' as StationId, x: tx + i, y: ty - 1, dir: 'down' as Dir }
    ])
  })
}

function furnish(kind: RoomKind, w: number, h: number, seats = 0): Item[] {
  switch (kind) {
    case 'office': {
      const { perRow, rows } = deskRows(seats, w)
      const desks = Array.from({ length: seats }, (_, i) => {
        const x = 1 + (i % perRow) * 3
        const y = 3 + Math.floor(i / perRow) * 3
        return item('staffDesk', x, y, 2, 1, row(2), {
          variant: i,
          slots: [{ station: 'desk', x, y: y + 1, dir: 'up', tag: `desk:${i}` }]
        })
      })
      return [
        ...wallStations(w),
        ...desks,
        centerTable(w, 3 + rows * 3),
        item('plant', 0, h - 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]])
      ]
    }
    case 'team':
      return [
        ...wallStations(w),
        centerTable(w, h - 3),
        item('plant', 0, h - 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]])
      ]
    case 'hangout': {
      const px = Math.floor(w / 2) - 2
      const py = Math.floor(h / 2) - 1
      return [
        item('arcades', 0, 0, 2, 2, row(2, 1), {
          slots: [
            { station: 'fun', x: 0, y: 2, dir: 'up', tag: 'tetris' },
            { station: 'fun', x: 1, y: 2, dir: 'up', tag: 'asteroids' }
          ]
        }),
        item('tv', 2, 0, 2, 1),
        item('neon', w - 5, 0, 2, 1),
        item('counter', w - 3, 0, 3, 2, row(3, 1), {
          slots: [
            { station: 'fun', x: w - 3, y: 2, dir: 'up', tag: 'snacks' },
            { station: 'fun', x: w - 2, y: 2, dir: 'up', tag: 'coffee' }
          ]
        }),
        item('pong', px, py, 4, 2, [...row(4, 0), ...row(4, 1)], {
          game: 'pong',
          slots: [
            { station: 'fun', x: px - 1, y: py, dir: 'right', tag: 'pong' },
            { station: 'fun', x: px + 4, y: py, dir: 'left', tag: 'pong' }
          ]
        }),
        item('pool', 0, h - 2, 3, 2, [...row(3, 0), ...row(3, 1)], {
          game: 'pool',
          slots: [
            { station: 'fun', x: 1, y: h - 3, dir: 'down', tag: 'pool' },
            { station: 'fun', x: 3, y: h - 2, dir: 'left', tag: 'pool' }
          ]
        }),
        item('vending', w - 3, h - 1, 1, 1, [[0, 0]]),
        item('cooler', w - 2, h - 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]])
      ]
    }
    case 'lobby': {
      const dx = Math.floor(w / 2) - 2
      const mx = Math.floor(w / 2)
      return [
        item('logo', 1, 0, 2, 1),
        item('logo', w - 3, 0, 2, 1),
        item('reception', dx, 2, 4, 1, row(4)),
        item('chairs', 0, h - 2, 2, 1, row(2)),
        item('chairs', w - 2, h - 2, 2, 1, row(2)),
        item('plant', 0, h - 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]]),
        item('mat', mx - 1, h - 1, 2, 1, [], {
          soft: true,
          slots: [
            { station: 'entrance', x: mx - 1, y: h - 1, dir: 'down' },
            { station: 'entrance', x: mx, y: h - 1, dir: 'down' }
          ]
        })
      ]
    }
    case 'ceo': {
      const dx = Math.floor(w / 2) - 2
      return [
        item('bookshelf', 0, 0, 2, 2, row(2, 1)),
        item('awards', 2, 0, 2, 1),
        item('cityWindow', w - 4, 0, 4, 1),
        item('rug', dx - 1, 3, 6, 2, [], { soft: true }),
        item('execDesk', dx, 2, 4, 1, row(4), {
          slots: [
            { station: 'home', x: dx + 1, y: 1, dir: 'down' },
            ...[1, 2, 0, 3, -1, 4].map((i) => ({
              station: 'approval' as StationId,
              x: dx + i,
              y: 3,
              dir: 'up' as Dir
            }))
          ]
        }),
        item('sofa', w - 3, h - 2, 3, 1, row(3)),
        item('plant', 0, h - 1, 1, 1, [[0, 0]])
      ]
    }
    case 'briefing': {
      const ty = Math.floor(h / 2)
      const seats = Array.from({ length: w - 4 }, (_, i) => i + 2)
      return [
        item('screen', 2, 0, w - 4, 1),
        ...seats.flatMap((x) => [
          item('chair', x, ty - 1, 1, 1, [], { soft: true, variant: 0 }),
          item('chair', x, ty + 2, 1, 1, [], { soft: true, variant: 1 })
        ]),
        item('confTable', 2, ty, w - 4, 2, [...row(w - 4, 0), ...row(w - 4, 1)], {
          slots: seats.flatMap((x) => [
            { station: 'meeting' as StationId, x, y: ty - 1, dir: 'down' as Dir },
            { station: 'meeting' as StationId, x, y: ty + 2, dir: 'up' as Dir }
          ])
        }),
        item('plant', 0, 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, 1, 1, 1, [[0, 0]]),
        item('plant', 0, h - 1, 1, 1, [[0, 0]]),
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]])
      ]
    }
    case 'hall':
      return []
  }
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

export class Office {
  readonly rooms: BuiltRoom[]
  readonly cols: number
  readonly rows: number
  readonly width: number
  readonly height: number
  private cells: (BuiltRoom | undefined)[][]
  private doorPairs = new Set<string>()

  constructor(layout: OfficeLayout) {
    this.cols = Math.max(...layout.rooms.map((r) => r.x + r.w))
    this.rows = Math.max(...layout.rooms.map((r) => r.y + r.h))
    this.width = this.cols * TILE
    this.height = this.rows * TILE
    this.cells = Array.from({ length: this.rows }, () => Array(this.cols).fill(undefined))

    const doors = new Map<string, DoorSpan[]>(layout.rooms.map((r) => [r.id, []]))
    const reserved = new Map<string, Set<string>>(layout.rooms.map((r) => [r.id, new Set()]))
    const reserve = (r: RoomSpec, lx: number, ly: number): void => {
      if (lx >= 0 && ly >= 0 && lx < r.w && ly < r.h) reserved.get(r.id)!.add(key(lx, ly))
    }
    const middle = (from: number, to: number): [number, number] => {
      const start = from + Math.max(0, Math.floor((to - from - 2) / 2))
      return [start, Math.min(start + 2, to)]
    }

    // Doors wherever two rooms share an edge.
    for (const a of layout.rooms)
      for (const b of layout.rooms) {
        if (a === b) continue
        if (a.x + a.w === b.x) {
          let lo = Math.max(a.y, b.y)
          const hi = Math.min(a.y + a.h, b.y + b.h)
          if (hasWall(a.kind) && lo === a.y) lo++
          if (hasWall(b.kind) && lo === b.y) lo++
          if (hi - lo >= 1) {
            const [from, to] = middle(lo, hi)
            doors.get(a.id)!.push({ side: 'right', from: from - a.y, to: to - a.y })
            doors.get(b.id)!.push({ side: 'left', from: from - b.y, to: to - b.y })
            for (let y = from; y < to; y++) {
              this.doorPairs.add(`${a.x + a.w - 1},${y}>${b.x},${y}`)
              this.doorPairs.add(`${b.x},${y}>${a.x + a.w - 1},${y}`)
              reserve(a, a.w - 1, y - a.y)
              reserve(a, a.w - 2, y - a.y)
              reserve(b, 0, y - b.y)
              reserve(b, 1, y - b.y)
            }
          }
        }
        if (a.y + a.h === b.y) {
          const lo = Math.max(a.x, b.x)
          const hi = Math.min(a.x + a.w, b.x + b.w)
          if (hi - lo >= 1) {
            const [from, to] = middle(lo, hi)
            doors.get(a.id)!.push({ side: 'bottom', from: from - a.x, to: to - a.x })
            doors.get(b.id)!.push({ side: 'top', from: from - b.x, to: to - b.x })
            for (let x = from; x < to; x++) {
              this.doorPairs.add(`${x},${b.y - 1}>${x},${b.y}`)
              this.doorPairs.add(`${x},${b.y}>${x},${b.y - 1}`)
              reserve(a, x - a.x, a.h - 1)
              reserve(a, x - a.x, a.h - 2)
              reserve(b, x - b.x, 0)
              reserve(b, x - b.x, 1)
            }
          }
        }
      }

    this.rooms = layout.rooms.map((spec) => {
      const keep = reserved.get(spec.id)!
      const items = furnish(spec.kind, spec.w, spec.h, spec.seats).filter((it) => {
        if (it.soft) return true
        for (let y = it.y; y < it.y + it.h; y++)
          for (let x = it.x; x < it.x + it.w; x++) if (keep.has(key(x, y))) return false
        return true
      })
      const roomDoors = doors.get(spec.id)!
      const walkable = Array.from({ length: spec.h }, (_, y) =>
        Array.from({ length: spec.w }, () => !(hasWall(spec.kind) && y === 0))
      )
      for (const d of roomDoors)
        if (d.side === 'top') for (let x = d.from; x < d.to; x++) walkable[0][x] = true
      for (const it of items)
        for (const [bx, by] of it.blocks) {
          const x = it.x + bx
          const y = it.y + by
          if (walkable[y]?.[x] !== undefined) walkable[y][x] = false
        }
      const slots = new Map<StationId, Slot[]>()
      for (const it of items)
        for (const s of it.slots ?? []) {
          if (!walkable[s.y]?.[s.x]) continue
          const list = slots.get(s.station) ?? []
          list.push({
            x: spec.x + s.x,
            y: spec.y + s.y,
            dir: s.dir,
            tag: s.station === 'desk' ? `${spec.id}:${s.tag}` : (s.tag ?? `${spec.id}:${s.station}`)
          })
          slots.set(s.station, list)
        }
      return { spec, items, doors: roomDoors, walkable, slots }
    })

    for (const room of this.rooms) {
      const { x, y, w, h } = room.spec
      for (let dy = 0; dy < h; dy++)
        for (let dx = 0; dx < w; dx++) this.cells[y + dy][x + dx] = room
    }
  }

  room(id: RoomId): BuiltRoom | undefined {
    return this.rooms.find((r) => r.spec.id === id)
  }

  officeOf(owner: string): BuiltRoom | undefined {
    return this.rooms.find((r) => r.spec.kind === 'office' && r.spec.owner === owner)
  }

  roomAt(x: number, y: number): BuiltRoom | undefined {
    return this.cells[y]?.[x]
  }

  isWalkable(x: number, y: number): boolean {
    const r = this.roomAt(x, y)
    return !!r && r.walkable[y - r.spec.y][x - r.spec.x]
  }

  canStep(x1: number, y1: number, x2: number, y2: number): boolean {
    if (!this.isWalkable(x2, y2)) return false
    if (this.roomAt(x1, y1) === this.roomAt(x2, y2)) return true
    return this.doorPairs.has(`${x1},${y1}>${x2},${y2}`)
  }

  // Station spots in a room; falls back to open floor if the furniture didn't fit.
  slots(roomId: RoomId, station: StationId): Slot[] {
    const r = this.room(roomId) ?? this.room('hangout')!
    const list = r.slots.get(station)
    if (list?.length) return list
    return this.floorTiles(r.spec.id)
      .slice(0, 6)
      .map(([x, y]) => ({ x, y, dir: 'down' as Dir, tag: `${r.spec.id}:${station}` }))
  }

  floorTiles(roomId: RoomId): [number, number][] {
    const r = this.room(roomId)
    if (!r) return []
    const out: [number, number][] = []
    r.walkable.forEach((cols, ly) =>
      cols.forEach((ok, lx) => {
        if (ok && !(hasWall(r.spec.kind) && ly === 0)) out.push([r.spec.x + lx, r.spec.y + ly])
      })
    )
    return out
  }

  isBriefingScreen(x: number, y: number): boolean {
    const r = this.roomAt(x, y)
    if (r?.spec.kind !== 'briefing') return false
    const screen = r.items.find((it) => it.type === 'screen')
    const lx = x - r.spec.x
    return !!screen && y === r.spec.y && lx >= screen.x && lx < screen.x + screen.w
  }

  gameAt(x: number, y: number): GameId | null {
    const r = this.roomAt(x, y)
    if (r?.spec.kind !== 'hangout') return null
    const lx = x - r.spec.x
    const ly = y - r.spec.y
    for (const it of r.items) {
      const inside = lx >= it.x && lx < it.x + it.w && ly >= it.y && ly < it.y + it.h
      if (!inside) continue
      if (it.game) return it.game
      if (it.type === 'arcades') return lx === it.x ? 'tetris' : 'asteroids'
    }
    return null
  }

  // 'static' paints floors, walls and furniture at rest (cached by the engine); 'live' repaints
  // only the furniture that is animating right now, on top of that cache.
  draw(
    ctx: CanvasRenderingContext2D,
    pal: Palette,
    now: number,
    active: Map<string, number>,
    layer: 'static' | 'live'
  ): void {
    const r = (x: number, y: number, w: number, h: number, color: string): void => {
      ctx.fillStyle = color
      ctx.fillRect(x, y, w, h)
    }
    const [c0, , c2, c3] = pal.shades
    const tick = (ms: number): number => Math.floor(now / ms)
    const on = (tag: string): boolean => (active.get(tag) ?? 0) > 0
    const accent = (i: number): string => pal.accents[i % pal.accents.length]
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

    const drawItem = (room: BuiltRoom, it: Item, X: number, Y: number): void => {
      const id = room.spec.id
      const W = it.w * TILE
      switch (it.type) {
        case 'bookshelf': {
          const reading = on(`${id}:read`)
          r(X, Y, 32, 32, c3)
          r(X + 1, Y + 1, 30, 31, pal.woodDark)
          for (let shelf = 0; shelf < 3; shelf++) {
            const top = Y + 3 + shelf * 9
            r(X + 3, top, 26, 7, c3)
            r(X + 2, top + 7, 28, 2, pal.wood)
          }
          const lifted = reading ? tick(500) % BOOKS.length : -1
          BOOKS.forEach((b, i) => {
            const floor = Y + 3 + b.shelf * 9 + 7
            const lift = i === lifted ? 2 : 0
            r(X + b.x, floor - b.h - lift, b.w, b.h, pal.books[b.color % pal.books.length])
            r(X + b.x, floor - b.h - lift, b.w, 1, c0)
          })
          return
        }
        case 'whiteboard': {
          r(X + 1, Y + 1, 30, 12, c3)
          r(X + 2, Y + 2, 28, 10, pal.board)
          r(X + 4, Y + 12, 24, 1, pal.metal)
          const shown = on(`${id}:plan`) ? 1 + (tick(250) % SCRIBBLES.length) : SCRIBBLES.length
          SCRIBBLES.slice(0, shown).forEach(([sx, sy, w], i) =>
            r(X + sx, Y + sy, w, 1, i === 1 ? accent(0) : c2)
          )
          return
        }
        case 'window':
          r(X + 2, Y + 1, 12, 11, c3)
          r(X + 3, Y + 2, 10, 9, pal.sky)
          r(X + 7, Y + 2, 2, 9, pal.woodDark)
          r(X + 3, Y + 6, 10, 1, pal.woodDark)
          r(X + 1, Y + 11, 14, 2, pal.wood)
          r(X + 20, Y + 2, 9, 9, c3)
          r(X + 21, Y + 3, 7, 7, pal.board)
          r(X + 24, Y + 4, 1, 3, c3)
          r(X + 24, Y + 6, 2, 1, c3)
          return
        case 'desk': {
          const writing = on(`${id}:write`)
          r(X, Y + 19, 32, 13, c3)
          r(X + 1, Y + 20, 30, 4, pal.wood)
          r(X + 1, Y + 24, 30, 7, pal.woodDark)
          r(X + 3, Y + 27, 11, 1, c3)
          r(X + 18, Y + 27, 11, 1, c3)
          for (let i = 0; i < 2; i++) {
            const mx = X + 2 + i * 16
            r(mx, Y + 4, 12, 12, c3)
            r(mx + 1, Y + 5, 10, 9, writing ? pal.screenOn : pal.screenOff)
            if (writing)
              for (let l = 0; l < 4; l++)
                r(mx + 2, Y + 6 + l * 2, 2 + ((l * 5 + tick(140) + i * 3) % 7), 1, c3)
            r(mx + 5, Y + 16, 2, 4, c3)
            r(mx + 1, Y + 21, 10, 2, pal.metal)
          }
          return
        }
        case 'racks': {
          const running = on(`${id}:bash`)
          for (let k = 0; k < 2; k++) {
            const x0 = X + 1 + k * 16
            r(x0, Y, 14, 32, c3)
            r(x0 + 1, Y + 1, 12, 30, pal.rack)
            for (let u = 0; u < 6; u++) {
              const uy = Y + 2 + u * 5
              r(x0 + 2, uy, 10, 4, c3)
              for (let l = 0; l < 3; l++) {
                const lit = running
                  ? Math.sin(u * 12.9 + l * 78.2 + k * 37.7 + X + tick(110) * 3.1) > 0.1
                  : (u + l + k) % 3 === 0
                r(x0 + 3 + l * 3, uy + 1, 2, 2, lit ? pal.led : pal.ledOff)
              }
            }
          }
          return
        }
        case 'staffDesk': {
          const working = on(`${id}:desk:${it.variant}`)
          r(X + 1, Y + 6, 30, 10, c3)
          r(X + 2, Y + 7, 28, 4, pal.wood)
          r(X + 2, Y + 11, 28, 4, pal.woodDark)
          r(X + 10, Y - 4, 12, 10, c3)
          r(X + 11, Y - 3, 10, 7, working ? pal.screenOn : pal.screenOff)
          if (working)
            for (let l = 0; l < 3; l++)
              r(X + 12, Y - 2 + l * 2, 2 + ((l * 5 + tick(140) + (it.variant ?? 0)) % 6), 1, c3)
          r(X + 4, Y + 8, 5, 2, pal.metal)
          return
        }
        case 'table': {
          const browsing = on(`${id}:web`)
          r(X + 1, Y + 2, 62, 12, c3)
          r(X + 2, Y + 3, 60, 8, pal.wood)
          r(X + 2, Y + 11, 60, 2, pal.woodDark)
          for (let i = 0; i < 4; i++) {
            const lx = X + 3 + i * 16
            r(lx + 2, Y + 3, 8, 5, c3)
            const lit = browsing && (i === 1 || i === 2 || tick(400) % 2 === 0)
            r(lx + 3, Y + 4, 6, 3, lit ? pal.screenOn : pal.screenOff)
            r(lx + 1, Y + 8, 10, 2, pal.metal)
          }
          return
        }
        case 'plant':
          plant(X, Y)
          return
        case 'arcades':
          for (let i = 0; i < 2; i++) {
            const ax = X + 1 + i * 16
            const playing = on(i ? 'asteroids' : 'tetris')
            r(ax, Y + 3, 14, 29, c3)
            r(ax + 1, Y + 4, 12, 27, accent(i ? 3 : 1))
            r(ax + 2, Y + 5, 10, 3, pal.brand)
            r(ax + 2, Y + 10, 10, 8, c3)
            r(ax + 3, Y + 11, 8, 6, playing ? pal.screenOn : pal.screenOff)
            const t = playing ? tick(160) : tick(700)
            const ink = playing ? accent(i ? 1 : 0) : pal.ledOff
            if (i === 0) {
              r(ax + 3, Y + 16, 8, 1, ink)
              r(ax + 5, Y + 15, 3, 1, ink)
              r(ax + 4 + (t % 4), Y + 11 + (t % 4), 3, 1, ink)
              r(ax + 5 + (t % 4), Y + 12 + (t % 4), 1, 1, ink)
            } else {
              r(ax + 6, Y + 13, 2, 2, ink)
              r(ax + 3 + (t % 7), Y + 11 + ((t >> 1) % 2), 2, 1, ink)
              r(ax + 10 - (t % 7), Y + 16, 1, 1, ink)
            }
            r(ax + 1, Y + 19, 12, 4, c3)
            r(ax + 3, Y + 19, 2, 2, accent(0))
            r(ax + 8, Y + 20, 2, 1, pal.led)
            r(ax + 11, Y + 20, 1, 1, pal.led)
            r(ax + 5, Y + 25, 4, 3, c3)
          }
          return
        case 'tv':
          r(X + 2, Y + 2, 26, 11, c3)
          r(X + 3, Y + 3, 24, 6, pal.sky)
          r(X + 3, Y + 9, 24, 3, pal.grass)
          r(X + 3 + (tick(120) % 21), Y + 6, 3, 3, accent(0))
          return
        case 'neon': {
          r(X + 3, Y + 3, 30, 8, c3)
          const neon = tick(700) % 6 === 0 ? pal.brandDark : pal.brand
          drawText(ctx, 'CREW', X + 10, Y + 4, neon)
          return
        }
        case 'counter':
          r(X, Y + 19, 32, 13, c3)
          r(X + 1, Y + 20, 30, 4, pal.wood)
          r(X + 1, Y + 24, 30, 7, pal.woodDark)
          r(X + 19, Y + 6, 11, 15, c3)
          r(X + 20, Y + 7, 9, 13, pal.metal)
          r(X + 22, Y + 11, 5, 4, c3)
          r(X + 23, Y + 16, 3, 3, pal.board)
          if (on('coffee')) {
            const s = tick(250) % 3
            r(X + 23 + (s % 2), Y + 1 + s, 1, 2, c0)
            r(X + 25 - (s % 2), Y + 2 + ((s + 1) % 3), 1, 2, c0)
          }
          r(X + 4, Y + 17, 3, 3, accent(0))
          r(X + 9, Y + 17, 3, 3, accent(1))
          r(X + 33, Y + 1, 14, 31, c3)
          r(X + 34, Y + 2, 12, 29, pal.pcBody)
          r(X + 34, Y + 12, 12, 1, c3)
          r(X + 36, Y + 5, 1, 4, c3)
          r(X + 36, Y + 15, 1, 6, c3)
          return
        case 'pong':
          r(X + 2, Y + 3, 60, 27, c3)
          r(X + 3, Y + 4, 58, 25, pal.pongTable)
          r(X + 4, Y + 5, 56, 1, pal.board)
          r(X + 4, Y + 27, 56, 1, pal.board)
          r(X + 4, Y + 5, 1, 23, pal.board)
          r(X + 59, Y + 5, 1, 23, pal.board)
          r(X + 4, Y + 16, 56, 1, pal.board)
          r(X + 31, Y + 1, 2, 30, c3)
          r(X + 32, Y + 2, 1, 28, pal.board)
          r(X + 4, Y + 30, 2, 2, c3)
          r(X + 58, Y + 30, 2, 2, c3)
          if ((active.get('pong') ?? 0) >= 2) {
            const phase = (now % 1400) / 1400
            const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2
            const bx = Math.round(X + 6 + tri * 50)
            const arc = Math.round(Math.abs(Math.sin(phase * Math.PI * 2)) * 6)
            r(bx, Y + 18, 2, 1, c3)
            r(bx, Y + 14 - arc, 2, 2, c0)
          }
          return
        case 'pool': {
          r(X + 2, Y + 2, 44, 28, c3)
          r(X + 3, Y + 3, 42, 26, pal.woodDark)
          r(X + 6, Y + 6, 36, 20, pal.pongTable)
          for (const [px, py] of [
            [5, 5],
            [23, 4],
            [41, 5],
            [5, 25],
            [23, 26],
            [41, 25]
          ])
            r(X + px, Y + py, 2, 2, c3)
          for (const [bx, by, color] of [
            [30, 14, accent(0)],
            [33, 12, accent(1)],
            [33, 16, accent(4)],
            [36, 14, c3]
          ] as const)
            r(X + bx, Y + by, 2, 2, color)
          const cue = on('pool') ? 12 + Math.round(Math.abs(Math.sin(now / 400)) * 8) : 12
          r(X + cue, Y + 15, 2, 2, c0)
          if (on('pool')) r(X + cue - 14, Y + 15, 12, 1, pal.wood)
          return
        }
        case 'vending':
          r(X + 1, Y - 12, 14, 28, c3)
          r(X + 2, Y - 11, 12, 26, accent(0))
          r(X + 3, Y - 9, 7, 16, pal.sky)
          for (let i = 0; i < 4; i++) r(X + 4, Y - 8 + i * 4, 5, 2, accent(i + 1))
          r(X + 11, Y - 6, 2, 4, c3)
          r(X + 3, Y + 9, 7, 3, c3)
          return
        case 'cooler':
          r(X + 4, Y + 4, 10, 12, c3)
          r(X + 5, Y + 5, 8, 10, pal.pcBody)
          r(X + 5, Y - 6, 8, 10, c3)
          r(X + 6, Y - 5, 6, 8, pal.sky)
          return
        case 'logo':
          r(X + 2, Y + 2, 28, 10, c3)
          r(X + 3, Y + 3, 26, 8, pal.board)
          r(X + 7, Y + 6, 5, 4, pal.brandDark)
          r(X + 5, Y + 4, 5, 4, pal.brand)
          r(X + 15, Y + 5, 11, 1, c3)
          r(X + 15, Y + 8, 8, 1, c3)
          return
        case 'reception':
          r(X + 8, Y - 5, 10, 7, c3)
          r(X + 1, Y + 1, 62, 15, c3)
          r(X + 2, Y + 2, 60, 4, pal.wood)
          r(X + 2, Y + 6, 60, 9, pal.woodDark)
          r(X + 2, Y + 9, 60, 2, pal.brand)
          r(X + 49, Y - 1, 4, 3, pal.metal)
          r(X + 50, Y - 2, 2, 1, c3)
          return
        case 'chairs':
          for (let i = 0; i < 2; i++) {
            const cx = X + i * 16
            r(cx + 2, Y + 2, 12, 5, c3)
            r(cx + 3, Y + 3, 10, 3, accent(2))
            r(cx + 2, Y + 7, 12, 7, c3)
            r(cx + 3, Y + 8, 10, 5, accent(2))
          }
          return
        case 'mat':
          r(X + 2, Y + 3, 28, 11, pal.rugDark)
          for (let i = 0; i < 3; i++) r(X + 4, Y + 5 + i * 3, 24, 1, pal.rugLight)
          r(X - 2, Y, 2, 16, c3)
          r(X + 32, Y, 2, 16, c3)
          r(X, Y + 14, 32, 2, pal.metal)
          return
        case 'awards':
          for (let i = 0; i < 3; i++) {
            r(X + 4 + i * 8, Y + 3, 5, 7, c3)
            r(X + 5 + i * 8, Y + 4, 3, 5, pal.boss)
          }
          return
        case 'cityWindow':
          r(X + 2, Y + 1, 60, 12, c3)
          r(X + 3, Y + 2, 58, 10, pal.sky)
          for (let i = 0; i < 6; i++) {
            const h = 3 + ((i * 5) % 6)
            r(X + 4 + i * 9, Y + 12 - h, 6, h, pal.wallDark)
          }
          r(X + 31, Y + 2, 2, 10, c3)
          return
        case 'execDesk':
          r(X + 1, Y + 1, 62, 15, c3)
          r(X + 2, Y + 2, 60, 5, pal.wood)
          r(X + 2, Y + 7, 60, 8, pal.woodDark)
          r(X + 28, Y + 9, 8, 3, pal.boss)
          r(X + 6, Y - 4, 12, 7, c3)
          r(X + 7, Y - 3, 10, 5, pal.screenOn)
          r(X + 52, Y - 3, 2, 5, c3)
          r(X + 50, Y - 4, 6, 2, pal.boss)
          return
        case 'rug':
          r(X + 2, Y + 4, W - 4, 28, pal.rugDark)
          r(X + 4, Y + 6, W - 8, 24, pal.rug)
          r(X + 8, Y + 10, W - 16, 1, pal.rugLight)
          r(X + 8, Y + 25, W - 16, 1, pal.rugLight)
          return
        case 'sofa':
          r(X + 1, Y + 1, 46, 14, c3)
          r(X + 2, Y + 2, 44, 12, accent(1))
          r(X + 2, Y + 2, 44, 2, accent(5))
          r(X + 16, Y + 5, 1, 8, c3)
          r(X + 31, Y + 5, 1, 8, c3)
          return
        case 'screen': {
          const live = on('briefing:screen')
          const sw = W + 4
          r(X - 2, Y + 1, sw, 13, c3)
          r(X - 1, Y + 2, sw - 2, 11, live ? pal.board : pal.screenOff)
          if (live) {
            for (let i = 0; i < 6; i++) {
              const h = 2 + ((i * 3 + tick(400)) % 7)
              r(X + 8 + i * 9, Y + 11 - h, 5, h, accent(i))
            }
            r(X + sw - 32, Y + 4, 22, 1, c3)
            r(X + sw - 32, Y + 7, 16, 1, c2)
            r(X + sw - 32, Y + 10, 19, 1, c2)
          }
          return
        }
        case 'chair':
          r(X + 3, Y + (it.variant ? 12 : 2), 10, 4, c3)
          r(X + 4, Y + (it.variant ? 13 : 3), 8, 2, accent(2))
          return
        case 'confTable':
          r(X + 1, Y + 2, W - 2, 28, c3)
          r(X + 2, Y + 3, W - 4, 24, pal.wood)
          r(X + 2, Y + 27, W - 4, 2, pal.woodDark)
          for (let i = 0; i < it.w; i++) r(X + i * TILE + 5, Y + 8, 6, 4, pal.board)
          return
      }
    }

    // Furniture whose look depends on the time or on someone using it.
    const animating = (room: BuiltRoom, it: Item): boolean => {
      const id = room.spec.id
      switch (it.type) {
        case 'bookshelf':
          return on(`${id}:read`)
        case 'whiteboard':
          return on(`${id}:plan`)
        case 'desk':
          return on(`${id}:write`)
        case 'racks':
          return on(`${id}:bash`)
        case 'staffDesk':
          return on(`${id}:desk:${it.variant}`)
        case 'table':
          return on(`${id}:web`)
        case 'arcades':
        case 'tv':
        case 'neon':
          return true
        case 'counter':
          return on('coffee')
        case 'pong':
          return (active.get('pong') ?? 0) >= 2
        case 'pool':
          return on('pool')
        case 'screen':
          return on('briefing:screen')
        default:
          return false
      }
    }

    if (layer === 'live') {
      for (const room of this.rooms)
        for (const it of room.items)
          if (animating(room, it))
            drawItem(room, it, (room.spec.x + it.x) * TILE, (room.spec.y + it.y) * TILE)
      this.drawEdges(ctx, c3)
      return
    }

    for (const room of this.rooms) {
      const { id, kind, x, y, w, h } = room.spec
      const X = x * TILE
      const Y = y * TILE
      const theme = pal.rooms[id] ??
        pal.rooms[kind] ?? {
          floor: pal.floor,
          floorLine: pal.floorLine,
          wall: pal.wall,
          wallDark: pal.wallDark
        }
      const style = FLOORS[id] ?? FLOORS[kind] ?? 'planks'
      for (let ty = 0; ty < h; ty++)
        for (let tx = 0; tx < w; tx++) floorTile(X + tx * TILE, Y + ty * TILE, ty, style, theme)

      if (hasWall(kind)) {
        r(X, Y, w * TILE, 16, theme.wall)
        for (let wx = 15; wx < w * TILE; wx += 16) r(X + wx, Y, 1, 12, theme.wallDark)
        r(X, Y + 12, w * TILE, 3, theme.wallDark)
        r(X, Y + 15, w * TILE, 1, c3)
        for (const d of room.doors) {
          if (d.side !== 'top') continue
          for (let dx = d.from; dx < d.to; dx++) floorTile(X + dx * TILE, Y, 0, style, theme)
          r(X + d.from * TILE - 2, Y, 2, 16, c3)
          r(X + d.to * TILE, Y, 2, 16, c3)
        }
      }
      for (const it of room.items) drawItem(room, it, X + it.x * TILE, Y + it.y * TILE)
    }
    this.drawEdges(ctx, c3)
  }

  // Walls around every room, open where there's a door. Drawn after furniture, so live
  // furniture repaints are followed by another pass to keep the outlines on top.
  private drawEdges(ctx: CanvasRenderingContext2D, color: string): void {
    ctx.fillStyle = color
    for (const room of this.rooms) {
      const { x, y, w, h } = room.spec
      const X = x * TILE
      const Y = y * TILE
      const edge = (side: Side, length: number, draw: (from: number, to: number) => void): void => {
        const gaps = room.doors.filter((d) => d.side === side).sort((a, b) => a.from - b.from)
        let at = 0
        for (const g of gaps) {
          if (g.from > at) draw(at, g.from)
          at = Math.max(at, g.to)
        }
        if (at < length) draw(at, length)
      }
      edge('top', w, (a, b) => ctx.fillRect(X + a * TILE, Y, (b - a) * TILE, 2))
      edge('bottom', w, (a, b) => ctx.fillRect(X + a * TILE, Y + h * TILE - 2, (b - a) * TILE, 2))
      edge('left', h, (a, b) => ctx.fillRect(X, Y + a * TILE, 2, (b - a) * TILE))
      edge('right', h, (a, b) => ctx.fillRect(X + w * TILE - 2, Y + a * TILE, 2, (b - a) * TILE))
    }
  }
}

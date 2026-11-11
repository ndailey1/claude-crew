import { TEAMS, type OfficeLayout, type RoomKind, type RoomSpec } from '../../../shared/types'
import { deskRows } from '../../../shared/layout'
import { drawText } from './font'
import type { Palette, RoomTheme } from './palette'
import { bake, SPRITES } from './sprites'

export const TILE = 16
// Tiles of grounds drawn around the building.
export const PAD = 4
// How far above its own tiles a piece of furniture is drawn at most (the vending machine).
const OVERHANG = 12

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
  | 'owner'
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
  research: 'tiles',
  engineering: 'tiles',
  product: 'carpet',
  ops: 'tiles',
  design: 'planks',
  hangout: 'planks',
  lobby: 'checker',
  office: 'carpet',
  ceo: 'planks',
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
// Furniture a door may push out of the way without anyone missing it.
const DECOR = new Set(['window', 'plant', 'logo', 'awards', 'tv', 'neon', 'cityWindow'])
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
        item('plant', w - 1, h - 1, 1, 1, [[0, 0]]),
        // A wide hangout gets a sofa corner too.
        ...(w >= 18
          ? [
              item('rug', w - 6, 3, 5, 2, [], { soft: true }),
              item('sofa', w - 5, 5, 3, 1, row(3)),
              item('plant', w - 1, 3, 1, 1, [[0, 0]])
            ]
          : [])
      ]
    }
    case 'lobby': {
      const dx = Math.floor(w / 2) - 2
      const mx = Math.floor(w / 2)
      return [
        item('logo', 1, 0, 2, 1),
        item('logo', w - 3, 0, 2, 1),
        // Guide works the front desk.
        item('reception', dx, 2, 4, 1, row(4), {
          slots: [{ station: 'home', x: dx + 1, y: 1, dir: 'down' }]
        }),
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
    // The CEO works at the big desk; the Owner has a desk of their own by the window, where
    // teammates come to ask for approval.
    case 'ceo': {
      const dx = Math.floor(w / 2) - 2
      const ox = w - 3
      const oy = h - 4
      return [
        item('bookshelf', 0, 0, 2, 2, row(2, 1)),
        item('awards', 2, 0, 2, 1),
        item('cityWindow', w - 4, 0, 4, 1),
        item('rug', dx - 1, 3, 6, 2, [], { soft: true }),
        item('execDesk', dx, 2, 4, 1, row(4), {
          slots: [{ station: 'home', x: dx + 1, y: 1, dir: 'down' }]
        }),
        item('ownerDesk', ox, oy, 2, 1, row(2), {
          slots: [
            { station: 'owner', x: ox + 1, y: oy - 1, dir: 'down' },
            ...(
              [
                [ox + 1, oy + 1, 'up'],
                [ox, oy + 1, 'up'],
                [ox + 2, oy - 1, 'left'],
                [ox - 1, oy, 'right'],
                [ox + 2, oy, 'left'],
                [ox - 1, oy + 1, 'up']
              ] as [number, number, Dir][]
            ).map(([x, y, dir]) => ({ station: 'approval' as StationId, x, y, dir }))
          ]
        }),
        item('sofa', 1, h - 2, 3, 1, row(3)),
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
  // World-pixel rectangle drawn around the rooms, grounds included.
  readonly bounds: { x: number; y: number; w: number; h: number }
  private cells: (BuiltRoom | undefined)[][]
  private doorPairs = new Set<string>()
  private walls = new Set<string>()
  private paths = new Set<string>()
  private decor: { type: 'tree' | 'flowers' | 'bench'; x: number; y: number; v: number }[] = []
  private entrance: { x: number; y: number } | null = null

  constructor(layout: OfficeLayout) {
    this.cols = Math.max(...layout.rooms.map((r) => r.x + r.w))
    this.rows = Math.max(...layout.rooms.map((r) => r.y + r.h))
    this.width = this.cols * TILE
    this.height = this.rows * TILE
    this.bounds = {
      x: -PAD * TILE,
      y: -PAD * TILE,
      w: (this.cols + PAD * 2) * TILE,
      h: (this.rows + PAD * 2) * TILE
    }
    this.cells = Array.from({ length: this.rows }, () => Array(this.cols).fill(undefined))

    const furniture = new Map(layout.rooms.map((r) => [r.id, furnish(r.kind, r.w, r.h, r.seats)]))
    // How much a door through this room-local tile would cost: something you use, a lot;
    // decoration, a little.
    const cost = (r: RoomSpec, lx: number, ly: number): number => {
      const it = furniture
        .get(r.id)!
        .find((it) => !it.soft && lx >= it.x && lx < it.x + it.w && ly >= it.y && ly < it.y + it.h)
      return !it ? 0 : DECOR.has(it.type) ? 1 : 10
    }
    // The door (two tiles where there's room) in [lo, hi) that clears the most furniture
    // from its approach, nearest the middle on a tie.
    const place = (lo: number, hi: number, price: (at: number) => number): [number, number] => {
      if (hi - lo <= 2) return [lo, hi]
      const mid = lo + Math.floor((hi - lo - 2) / 2)
      let best = mid
      let least = price(mid)
      for (let d = 1; d < hi - lo && least > 0; d++)
        for (const at of [mid - d, mid + d]) {
          if (at < lo || at + 2 > hi) continue
          const c = price(at)
          if (c < least) [best, least] = [at, c]
        }
      return [best, best + 2]
    }

    const doors = new Map<string, DoorSpan[]>(layout.rooms.map((r) => [r.id, []]))
    const reserved = new Map<string, Set<string>>(layout.rooms.map((r) => [r.id, new Set()]))
    const reserve = (r: RoomSpec, lx: number, ly: number): void => {
      if (lx >= 0 && ly >= 0 && lx < r.w && ly < r.h) reserved.get(r.id)!.add(key(lx, ly))
    }

    // Doors wherever two rooms share an edge; two halls that meet are simply one corridor.
    for (const a of layout.rooms)
      for (const b of layout.rooms) {
        if (a === b) continue
        const open = a.kind === 'hall' && b.kind === 'hall'
        if (a.x + a.w === b.x) {
          let lo = Math.max(a.y, b.y)
          const hi = Math.min(a.y + a.h, b.y + b.h)
          if (hasWall(a.kind) && lo === a.y) lo++
          if (hasWall(b.kind) && lo === b.y) lo++
          if (hi - lo >= 1) {
            const sum = (at: number): number => {
              let c = 0
              for (let y = at; y < at + 2; y++)
                c += cost(a, a.w - 1, y - a.y) + cost(a, a.w - 2, y - a.y)
              for (let y = at; y < at + 2; y++) c += cost(b, 0, y - b.y) + cost(b, 1, y - b.y)
              return c
            }
            const [from, to] = open ? [lo, hi] : place(lo, hi, sum)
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
            const sum = (at: number): number => {
              let c = 0
              for (let x = at; x < at + 2; x++)
                c +=
                  cost(a, x - a.x, a.h - 1) +
                  cost(a, x - a.x, a.h - 2) +
                  cost(b, x - b.x, 0) +
                  cost(b, x - b.x, 1)
              return c
            }
            const [from, to] = open ? [lo, hi] : place(lo, hi, sum)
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
      const items = furniture.get(spec.id)!.filter((it) => {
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
    this.planGrounds()
  }

  // The building around the rooms: a one-tile gap squeezed between two rooms is solid wall;
  // everything else outside the rooms is grounds, with the lobby's front door opening onto a
  // path, trees and flower beds.
  private planGrounds(): void {
    const filled = (x: number, y: number): boolean => !!this.cells[y]?.[x]
    for (let y = 0; y < this.rows; y++)
      for (let x = 0; x < this.cols; x++)
        if (
          !filled(x, y) &&
          ((filled(x - 1, y) && filled(x + 1, y)) || (filled(x, y - 1) && filled(x, y + 1)))
        )
          this.walls.add(key(x, y))

    const lobby = this.rooms.find((r) => r.spec.kind === 'lobby')
    const mat = lobby?.items.find((it) => it.type === 'mat')
    if (lobby && mat) {
      const { x, y, h } = lobby.spec
      const ex = x + mat.x
      if (!this.solid(ex, y + h) && !this.solid(ex + 1, y + h)) {
        lobby.doors.push({ side: 'bottom', from: mat.x, to: mat.x + 2 })
        this.entrance = { x: ex, y: y + h }
        for (let py = y + h; py < this.rows + PAD && !this.solid(ex, py); py++)
          for (const px of [ex - 1, ex, ex + 1, ex + 2]) this.paths.add(key(px, py))
      }
    }

    // Free grounds: not building, not path, not right under the building's front wall.
    const taken = new Set<string>()
    const clear = (x: number, y: number): boolean =>
      !this.solid(x, y) && !this.paths.has(key(x, y)) && !this.solid(x, y - 1)
    const roomy = (x: number, y: number, w: number, h: number, margin: number): boolean => {
      for (let dy = -margin; dy < h + margin; dy++)
        for (let dx = -margin; dx < w + margin; dx++) {
          if (!clear(x + dx, y + dy)) return false
          if (taken.has(key(x + dx, y + dy))) return false
        }
      return true
    }
    const claim = (x: number, y: number, w: number, h: number): void => {
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) taken.add(key(x + dx, y + dy))
    }
    const rand = seeded(this.cols * 31 + this.rows * 7 + this.rooms.length)
    // Benches along the front path.
    if (this.entrance) {
      const { x, y } = this.entrance
      for (let by = y + 3; by < this.rows + PAD - 2; by += 5)
        for (const bx of [x - 3, x + 3])
          if (roomy(bx, by, 2, 1, 0) && roomy(bx, by - 1, 2, 3, 0)) {
            this.decor.push({ type: 'bench', x: bx, y: by, v: 0 })
            claim(bx, by, 2, 1)
          }
    }
    // Trees on a loose grid, kept a tile clear of walls, paths and each other.
    for (let y = -PAD; y < this.rows + PAD - 1; y += 2)
      for (let x = -PAD + ((y / 2) % 2 ? 1 : 0); x < this.cols + PAD - 1; x += 3) {
        const tx = x + Math.floor(rand() * 2)
        if (rand() < 0.55 && roomy(tx, y, 2, 2, 1)) {
          this.decor.push({ type: 'tree', x: tx, y, v: Math.floor(rand() * 3) })
          claim(tx - 1, y - 1, 4, 4)
        }
      }
    // Flower beds along the front of the building and the edges of the path.
    for (let y = -PAD; y < this.rows + PAD; y++)
      for (let x = -PAD; x < this.cols + PAD; x++) {
        if (!clear(x, y) || taken.has(key(x, y))) continue
        const front = this.solid(x, y - 2) && !this.solid(x, y - 1)
        const byPath = this.paths.has(key(x - 1, y)) || this.paths.has(key(x + 1, y))
        if ((front && rand() < 0.7) || (byPath && rand() < 0.35)) {
          this.decor.push({ type: 'flowers', x, y, v: Math.floor(rand() * 6) })
          taken.add(key(x, y))
        }
      }
  }

  // Part of the building: a room or a wall between rooms.
  private solid(x: number, y: number): boolean {
    return !!this.cells[y]?.[x] || this.walls.has(key(x, y))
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

  // The furniture drawn on a tile, with its room. Rugs, mats and chairs don't count.
  itemAt(x: number, y: number): { room: RoomSpec; type: string } | null {
    const r = this.roomAt(x, y)
    if (!r) return null
    const lx = x - r.spec.x
    const ly = y - r.spec.y
    const it = r.items.find(
      (i) => !i.soft && lx >= i.x && lx < i.x + i.w && ly >= i.y && ly < i.y + i.h
    )
    return it ? { room: r.spec, type: it.type } : null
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
  // only the furniture that is animating right now, on top of that cache. 'front' repaints the
  // furniture standing in front of a character (one whose base is in a row below the
  // character's, and which reaches up over them), so they are seen behind it; the caller clips
  // the painting to the character.
  draw(
    ctx: CanvasRenderingContext2D,
    pal: Palette,
    now: number,
    active: Map<string, number>,
    layer: 'static' | 'live' | 'front',
    behind?: { px: number; py: number; row: number }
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

    // Soft shadow and highlight washes; the four-shade palettes go without.
    const sh = (x: number, y: number, w: number, h: number): void => {
      if (pal.shadow) r(x, y, w, h, pal.shadow)
    }
    const hi = (x: number, y: number, w: number, h: number): void => {
      if (pal.shine) r(x, y, w, h, pal.shine)
    }

    // tx, ty are the tile's place on the map, so patterns run on across rooms.
    const floorTile = (
      x: number,
      y: number,
      tx: number,
      ty: number,
      style: FloorStyle,
      t: RoomTheme
    ): void => {
      r(x, y, TILE, TILE, t.floor)
      if (style === 'planks') {
        // Two boards to a tile: a lit top edge, a dark seam, and the odd butt joint.
        for (let k = 0; k < 2; k++) {
          const py = y + k * 8
          const board = ty * 2 + k
          hi(x, py, TILE, 1)
          r(x, py + 7, TILE, 1, t.floorLine)
          if ((tx * 3 + board * 5) % 4 === 0) r(x + 1 + ((board * 7) % 13), py, 1, 7, t.floorLine)
        }
      } else if (style === 'carpet') {
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++) r(x + i * 4 + (j % 2) * 2, y + j * 4 + 2, 1, 1, t.floorLine)
      } else if (style === 'tiles') {
        r(x, y, TILE, 1, t.floorLine)
        r(x, y, 1, TILE, t.floorLine)
        hi(x + 1, y + 1, 15, 1)
        hi(x + 1, y + 2, 1, 14)
      } else {
        r(x, y, 8, 8, t.floorLine)
        r(x + 8, y + 8, 8, 8, t.floorLine)
        hi(x + 1, y + 1, 1, 1)
        hi(x + 9, y + 9, 1, 1)
      }
    }

    // A shadow cast on the floor. Only the resting layer paints these: a wash painted again by
    // the live layer would darken with every frame.
    const drop = (x: number, y: number, w: number, h: number): void => {
      if (layer === 'static') sh(x, y, w, h)
    }

    const drawItem = (room: BuiltRoom, it: Item, X: number, Y: number): void => {
      const id = room.spec.id
      const W = it.w * TILE
      switch (it.type) {
        case 'bookshelf': {
          const reading = on(`${id}:read`)
          drop(X + 2, Y + 32, 30, 2)
          r(X, Y + 1, 32, 31, c3)
          r(X + 1, Y + 2, 30, 29, pal.woodDark)
          r(X + 1, Y + 2, 30, 1, pal.wood)
          for (let shelf = 0; shelf < 3; shelf++) {
            const top = Y + 3 + shelf * 9
            r(X + 3, top, 26, 7, c3)
            r(X + 2, top + 7, 28, 2, pal.wood)
            r(X + 2, top + 7, 28, 1, pal.woodLight)
          }
          const lifted = reading ? tick(500) % BOOKS.length : -1
          BOOKS.forEach((b, i) => {
            const floor = Y + 3 + b.shelf * 9 + 7
            const lift = i === lifted ? 2 : 0
            r(X + b.x, floor - b.h - lift, b.w, b.h, pal.books[b.color % pal.books.length])
            r(X + b.x, floor - b.h - lift, 1, 1, c0)
          })
          return
        }
        case 'whiteboard': {
          r(X + 1, Y + 3, 30, 10, c3)
          r(X + 2, Y + 4, 28, 8, pal.board)
          r(X + 3, Y + 12, 26, 1, pal.metal)
          const shown = on(`${id}:plan`) ? 1 + (tick(250) % SCRIBBLES.length) : SCRIBBLES.length
          SCRIBBLES.slice(0, shown).forEach(([sx, sy, w], i) =>
            r(X + sx, Y + sy + 1, w, 1, i === 1 ? accent(0) : c2)
          )
          return
        }
        case 'window':
          r(X + 1, Y + 3, 14, 9, pal.woodDark)
          r(X + 2, Y + 4, 12, 7, pal.sky)
          r(X + 3, Y + 5, 2, 1, pal.board)
          r(X + 3, Y + 6, 1, 1, pal.board)
          r(X + 8, Y + 4, 1, 7, pal.board)
          r(X, Y + 12, 16, 1, pal.woodLight)
          // A wall clock beside it.
          r(X + 20, Y + 4, 8, 8, c3)
          r(X + 21, Y + 5, 6, 6, pal.board)
          r(X + 24, Y + 6, 1, 3, c3)
          r(X + 24, Y + 8, 2, 1, c3)
          return
        case 'desk': {
          const writing = on(`${id}:write`)
          drop(X + 2, Y + 32, 30, 2)
          r(X, Y + 19, 32, 13, c3)
          r(X + 1, Y + 20, 30, 4, pal.wood)
          r(X + 1, Y + 20, 30, 1, pal.woodLight)
          r(X + 1, Y + 24, 30, 7, pal.woodDark)
          sh(X + 1, Y + 29, 30, 2)
          r(X + 3, Y + 27, 11, 1, c3)
          r(X + 18, Y + 27, 11, 1, c3)
          for (let i = 0; i < 2; i++) {
            const mx = X + 2 + i * 16
            r(mx, Y + 4, 12, 12, c3)
            r(mx + 1, Y + 5, 10, 9, writing ? pal.screenOn : pal.screenOff)
            if (writing)
              for (let l = 0; l < 4; l++)
                r(mx + 2, Y + 6 + l * 2, 2 + ((l * 5 + tick(140) + i * 3) % 7), 1, c3)
            else hi(mx + 2, Y + 6, 2, 1)
            r(mx + 5, Y + 16, 2, 4, c3)
            r(mx + 1, Y + 21, 10, 2, pal.metal)
          }
          return
        }
        case 'racks': {
          const running = on(`${id}:bash`)
          drop(X + 2, Y + 32, 30, 2)
          for (let k = 0; k < 2; k++) {
            const x0 = X + 1 + k * 16
            r(x0, Y + 1, 14, 31, c3)
            r(x0 + 1, Y + 2, 12, 29, pal.rack)
            hi(x0 + 1, Y + 2, 12, 1)
            sh(x0 + 11, Y + 3, 2, 28)
            for (let u = 0; u < 6; u++) {
              const uy = Y + 3 + u * 5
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
          drop(X + 3, Y + 16, 28, 2)
          r(X + 1, Y + 6, 30, 10, c3)
          r(X + 2, Y + 7, 28, 4, pal.wood)
          r(X + 2, Y + 7, 28, 1, pal.woodLight)
          r(X + 2, Y + 11, 28, 4, pal.woodDark)
          sh(X + 2, Y + 14, 28, 1)
          r(X + 10, Y - 4, 12, 10, c3)
          r(X + 11, Y - 3, 10, 7, working ? pal.screenOn : pal.screenOff)
          if (working)
            for (let l = 0; l < 3; l++)
              r(X + 12, Y - 2 + l * 2, 2 + ((l * 5 + tick(140) + (it.variant ?? 0)) % 6), 1, c3)
          else hi(X + 12, Y - 2, 2, 1)
          r(X + 4, Y + 8, 5, 2, pal.metal)
          return
        }
        case 'table': {
          const browsing = on(`${id}:web`)
          drop(X + 3, Y + 14, 60, 2)
          r(X + 1, Y + 2, 62, 12, c3)
          r(X + 2, Y + 3, 60, 8, pal.wood)
          r(X + 2, Y + 3, 60, 1, pal.woodLight)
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
          drop(X + 3, Y + 14, 11, 2)
          plant(X, Y)
          return
        case 'arcades':
          drop(X + 2, Y + 32, 30, 2)
          for (let i = 0; i < 2; i++) {
            const ax = X + 1 + i * 16
            const playing = on(i ? 'asteroids' : 'tetris')
            r(ax, Y + 3, 14, 29, c3)
            r(ax + 1, Y + 4, 12, 27, accent(i ? 3 : 1))
            hi(ax + 1, Y + 4, 2, 27)
            sh(ax + 11, Y + 4, 2, 27)
            r(ax + 2, Y + 5, 10, 3, pal.brand)
            r(ax + 2, Y + 5, 10, 1, pal.boss)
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
            sh(ax + 1, Y + 29, 12, 2)
          }
          return
        case 'tv':
          r(X + 2, Y + 3, 26, 10, c3)
          r(X + 3, Y + 4, 24, 5, pal.sky)
          r(X + 3, Y + 9, 24, 3, pal.grass)
          r(X + 3 + (tick(120) % 21), Y + 6, 3, 3, accent(0))
          return
        case 'neon': {
          r(X + 2, Y + 3, 32, 10, pal.woodDark)
          r(X + 3, Y + 4, 30, 8, c3)
          const neon = tick(700) % 6 === 0 ? pal.brandDark : pal.boss
          drawText(ctx, 'CREW', X + 10, Y + 5, neon)
          return
        }
        case 'counter':
          drop(X + 2, Y + 32, 46, 2)
          r(X, Y + 19, 32, 13, c3)
          r(X + 1, Y + 20, 30, 4, pal.board)
          sh(X + 1, Y + 23, 30, 1)
          r(X + 1, Y + 24, 30, 7, pal.runner)
          r(X + 1, Y + 24, 30, 1, pal.runnerEdge)
          for (let d = 0; d < 3; d++) r(X + 3 + d * 10, Y + 27, 6, 1, pal.runnerEdge)
          sh(X + 1, Y + 29, 30, 2)
          r(X + 19, Y + 6, 11, 15, c3)
          r(X + 20, Y + 7, 9, 13, pal.metal)
          hi(X + 20, Y + 7, 9, 1)
          r(X + 22, Y + 11, 5, 4, c3)
          r(X + 23, Y + 16, 3, 3, pal.board)
          if (on('coffee')) {
            const s = tick(250) % 3
            r(X + 23 + (s % 2), Y + 1 + s, 1, 2, c0)
            r(X + 25 - (s % 2), Y + 2 + ((s + 1) % 3), 1, 2, c0)
          }
          r(X + 4, Y + 17, 3, 3, accent(0))
          r(X + 9, Y + 17, 3, 3, accent(1))
          // The fridge, with a couple of notes stuck on it.
          r(X + 33, Y + 1, 14, 31, c3)
          r(X + 34, Y + 2, 12, 29, pal.pcBody)
          hi(X + 34, Y + 2, 12, 1)
          sh(X + 43, Y + 3, 3, 28)
          r(X + 34, Y + 12, 12, 1, c3)
          r(X + 36, Y + 5, 1, 4, c3)
          r(X + 36, Y + 15, 1, 6, c3)
          r(X + 39, Y + 16, 2, 2, pal.boss)
          r(X + 40, Y + 20, 2, 2, accent(3))
          return
        case 'pong':
          drop(X + 4, Y + 30, 60, 2)
          r(X + 5, Y + 28, 2, 4, c3)
          r(X + 57, Y + 28, 2, 4, c3)
          r(X + 2, Y + 2, 60, 28, c3)
          r(X + 3, Y + 3, 58, 22, pal.pongTable)
          hi(X + 3, Y + 3, 58, 1)
          r(X + 3, Y + 25, 58, 4, pal.pongTable)
          sh(X + 3, Y + 25, 58, 4)
          sh(X + 3, Y + 27, 58, 2)
          r(X + 4, Y + 4, 56, 1, pal.board)
          r(X + 4, Y + 23, 56, 1, pal.board)
          r(X + 4, Y + 4, 1, 20, pal.board)
          r(X + 59, Y + 4, 1, 20, pal.board)
          r(X + 4, Y + 13, 56, 1, pal.board)
          r(X + 31, Y, 2, 29, c3)
          r(X + 32, Y + 1, 1, 27, pal.board)
          if ((active.get('pong') ?? 0) >= 2) {
            const phase = (now % 1400) / 1400
            const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2
            const bx = Math.round(X + 6 + tri * 50)
            const arc = Math.round(Math.abs(Math.sin(phase * Math.PI * 2)) * 6)
            r(bx, Y + 16, 2, 1, c3)
            r(bx, Y + 12 - arc, 2, 2, c0)
          }
          return
        case 'pool': {
          drop(X + 4, Y + 31, 44, 2)
          r(X + 5, Y + 29, 2, 3, c3)
          r(X + 41, Y + 29, 2, 3, c3)
          r(X + 2, Y + 2, 44, 28, c3)
          r(X + 3, Y + 3, 42, 22, pal.wood)
          r(X + 3, Y + 3, 42, 1, pal.woodLight)
          r(X + 3, Y + 25, 42, 4, pal.woodDark)
          sh(X + 3, Y + 27, 42, 2)
          r(X + 6, Y + 6, 36, 16, pal.pongTable)
          sh(X + 6, Y + 6, 36, 1)
          for (const [px, py] of [
            [5, 5],
            [23, 4],
            [41, 5],
            [5, 21],
            [23, 22],
            [41, 21]
          ])
            r(X + px, Y + py, 2, 2, c3)
          for (const [bx, by, color] of [
            [30, 13, accent(0)],
            [33, 11, accent(1)],
            [33, 15, accent(4)],
            [36, 13, c3]
          ] as const)
            r(X + bx, Y + by, 2, 2, color)
          const cue = on('pool') ? 12 + Math.round(Math.abs(Math.sin(now / 400)) * 8) : 12
          r(X + cue, Y + 13, 2, 2, c0)
          if (on('pool'))
            r(X + cue - 14 < X + 6 ? X + 6 : X + cue - 14, Y + 14, 8, 1, pal.woodLight)
          return
        }
        case 'vending':
          drop(X + 3, Y + 16, 13, 2)
          r(X + 1, Y - 12, 14, 28, c3)
          r(X + 2, Y - 11, 12, 26, accent(0))
          hi(X + 2, Y - 11, 12, 1)
          sh(X + 11, Y - 10, 3, 25)
          r(X + 3, Y - 9, 7, 16, pal.sky)
          for (let i = 0; i < 4; i++) {
            r(X + 4, Y - 8 + i * 4, 2, 2, accent(i + 1))
            r(X + 7, Y - 8 + i * 4, 2, 2, accent(i + 2))
            r(X + 3, Y - 6 + i * 4, 7, 1, pal.metal)
          }
          r(X + 11, Y - 6, 2, 4, pal.board)
          r(X + 3, Y + 9, 7, 3, c3)
          return
        case 'cooler':
          drop(X + 5, Y + 16, 10, 2)
          r(X + 4, Y + 4, 10, 12, c3)
          r(X + 5, Y + 5, 8, 10, pal.pcBody)
          sh(X + 11, Y + 5, 2, 10)
          r(X + 7, Y + 8, 3, 2, accent(1))
          r(X + 5, Y - 6, 8, 10, c3)
          r(X + 6, Y - 5, 6, 8, pal.sky)
          hi(X + 7, Y - 4, 1, 5)
          return
        case 'logo':
          r(X + 2, Y + 3, 28, 10, pal.woodDark)
          r(X + 3, Y + 4, 26, 8, pal.board)
          r(X + 7, Y + 7, 5, 4, pal.brandDark)
          r(X + 5, Y + 5, 5, 4, pal.brand)
          r(X + 15, Y + 6, 11, 1, c3)
          r(X + 15, Y + 9, 8, 1, c3)
          return
        case 'reception':
          drop(X + 3, Y + 16, 60, 2)
          r(X + 8, Y - 5, 10, 7, c3)
          r(X + 12, Y + 1, 2, 1, pal.metal)
          r(X + 1, Y + 1, 62, 15, c3)
          r(X + 2, Y + 2, 60, 4, pal.board)
          sh(X + 2, Y + 5, 60, 1)
          r(X + 2, Y + 6, 60, 9, pal.wood)
          r(X + 2, Y + 6, 60, 1, pal.woodLight)
          for (let px = X + 7; px < X + 60; px += 8) r(px, Y + 8, 1, 6, pal.woodDark)
          sh(X + 2, Y + 13, 60, 2)
          r(X + 27, Y + 8, 10, 4, pal.brand)
          r(X + 27, Y + 8, 10, 1, pal.boss)
          r(X + 49, Y - 1, 4, 3, pal.metal)
          r(X + 50, Y - 2, 2, 1, c3)
          return
        case 'chairs':
          for (let i = 0; i < 2; i++) {
            const cx = X + i * 16
            drop(cx + 3, Y + 14, 12, 2)
            r(cx + 2, Y + 1, 12, 6, c3)
            r(cx + 3, Y + 2, 10, 4, accent(2))
            hi(cx + 3, Y + 2, 10, 1)
            r(cx + 2, Y + 7, 12, 7, c3)
            r(cx + 3, Y + 8, 10, 5, accent(2))
            hi(cx + 5, Y + 8, 6, 2)
            sh(cx + 3, Y + 11, 10, 2)
            sh(cx + 3, Y + 8, 2, 3)
            sh(cx + 11, Y + 8, 2, 3)
          }
          return
        case 'mat':
          r(X + 2, Y + 3, 28, 11, pal.rugDark)
          r(X + 3, Y + 4, 26, 9, pal.rug)
          for (let i = 0; i < 3; i++) r(X + 5, Y + 5 + i * 3, 22, 1, pal.rugLight)
          r(X - 2, Y, 2, 16, c3)
          r(X + 32, Y, 2, 16, c3)
          r(X, Y + 14, 32, 2, pal.metal)
          return
        case 'awards':
          for (let i = 0; i < 3; i++) {
            r(X + 4 + i * 8, Y + 4, 5, 7, pal.woodDark)
            r(X + 5 + i * 8, Y + 5, 3, 5, pal.boss)
            hi(X + 5 + i * 8, Y + 5, 1, 2)
          }
          return
        case 'cityWindow':
          r(X + 2, Y + 3, 60, 10, pal.woodDark)
          r(X + 3, Y + 4, 58, 8, pal.sky)
          for (let i = 0; i < 6; i++) {
            const h = 3 + ((i * 5) % 5)
            r(X + 4 + i * 9, Y + 12 - h, 6, h, pal.wallDark)
            sh(X + 8 + i * 9, Y + 12 - h, 2, h)
            for (let wy = Y + 13 - h; wy < Y + 11; wy += 2) r(X + 5 + i * 9, wy, 1, 1, pal.board)
          }
          r(X + 4, Y + 5, 2, 1, pal.board)
          r(X + 4, Y + 6, 1, 1, pal.board)
          r(X + 22, Y + 4, 1, 8, pal.board)
          r(X + 41, Y + 4, 1, 8, pal.board)
          r(X + 1, Y + 12, 62, 1, pal.woodLight)
          return
        case 'execDesk':
          drop(X + 3, Y + 16, 60, 2)
          r(X + 1, Y + 1, 62, 15, c3)
          r(X + 2, Y + 2, 60, 5, pal.wood)
          r(X + 2, Y + 2, 60, 1, pal.woodLight)
          r(X + 2, Y + 7, 60, 8, pal.woodDark)
          sh(X + 2, Y + 13, 60, 2)
          r(X + 4, Y + 9, 22, 4, c3)
          r(X + 5, Y + 10, 20, 2, pal.woodDark)
          r(X + 38, Y + 9, 22, 4, c3)
          r(X + 39, Y + 10, 20, 2, pal.woodDark)
          r(X + 28, Y + 9, 8, 3, pal.boss)
          r(X + 22, Y + 3, 7, 3, pal.board)
          r(X + 23, Y + 4, 4, 1, pal.metal)
          r(X + 6, Y - 4, 12, 7, c3)
          r(X + 7, Y - 3, 10, 5, pal.screenOn)
          r(X + 52, Y - 3, 2, 5, c3)
          r(X + 49, Y - 5, 8, 3, pal.boss)
          hi(X + 49, Y - 5, 8, 1)
          return
        // The Owner's desk: a laptop, a mug and a small plant.
        case 'ownerDesk':
          drop(X + 3, Y + 16, 28, 2)
          r(X + 1, Y + 5, 30, 11, c3)
          r(X + 2, Y + 6, 28, 4, pal.wood)
          r(X + 2, Y + 6, 28, 1, pal.woodLight)
          r(X + 2, Y + 10, 28, 5, pal.woodDark)
          sh(X + 2, Y + 13, 28, 2)
          r(X + 5, Y - 1, 11, 8, c3)
          r(X + 6, Y, 9, 6, pal.screenOn)
          r(X + 4, Y + 6, 13, 1, pal.metal)
          r(X + 21, Y + 2, 5, 5, pal.brand)
          r(X + 26, Y + 3, 1, 3, pal.brand)
          r(X + 22, Y + 3, 3, 1, c0)
          r(X + 24, Y + 8, 4, 2, pal.leaf)
          r(X + 25, Y + 10, 2, 3, pal.woodDark)
          return
        case 'rug':
          r(X + 2, Y + 4, W - 4, 28, pal.rugDark)
          r(X + 4, Y + 6, W - 8, 24, pal.rug)
          r(X + 8, Y + 10, W - 16, 1, pal.rugLight)
          r(X + 8, Y + 25, W - 16, 1, pal.rugLight)
          r(X + 8, Y + 10, 1, 16, pal.rugLight)
          r(X + W - 9, Y + 10, 1, 16, pal.rugLight)
          for (let fx = X + 3; fx < X + W - 3; fx += 3) {
            r(fx, Y + 3, 1, 1, pal.rugLight)
            r(fx, Y + 32, 1, 1, pal.rugLight)
          }
          return
        case 'sofa':
          drop(X + 3, Y + 15, 44, 2)
          r(X + 1, Y + 1, 46, 14, c3)
          r(X + 2, Y + 2, 44, 12, accent(1))
          hi(X + 2, Y + 2, 44, 1)
          sh(X + 2, Y + 3, 44, 4)
          hi(X + 6, Y + 7, 36, 1)
          r(X + 16, Y + 7, 1, 6, c3)
          r(X + 31, Y + 7, 1, 6, c3)
          sh(X + 2, Y + 5, 4, 9)
          sh(X + 42, Y + 5, 4, 9)
          sh(X + 2, Y + 12, 44, 2)
          r(X + 8, Y + 3, 6, 5, pal.boss)
          hi(X + 8, Y + 3, 6, 1)
          return
        case 'screen': {
          const live = on('briefing:screen')
          const sw = W + 4
          r(X - 2, Y + 3, sw, 10, c3)
          r(X - 1, Y + 4, sw - 2, 8, live ? pal.board : pal.screenOff)
          if (live) {
            for (let i = 0; i < 6; i++) {
              const h = 1 + ((i * 3 + tick(400)) % 6)
              r(X + 8 + i * 9, Y + 11 - h, 5, h, accent(i))
            }
            r(X + sw - 32, Y + 5, 22, 1, c3)
            r(X + sw - 32, Y + 7, 16, 1, c2)
            r(X + sw - 32, Y + 9, 19, 1, c2)
          } else {
            hi(X + 1, Y + 5, 4, 1)
            hi(X + 1, Y + 6, 1, 1)
          }
          return
        }
        case 'chair':
          r(X + 3, Y + (it.variant ? 12 : 2), 10, 4, c3)
          r(X + 4, Y + (it.variant ? 13 : 3), 8, 2, accent(2))
          hi(X + 4, Y + (it.variant ? 13 : 3), 8, 1)
          return
        case 'confTable':
          drop(X + 3, Y + 30, W - 4, 2)
          r(X + 1, Y + 2, W - 2, 28, c3)
          r(X + 2, Y + 3, W - 4, 21, pal.wood)
          r(X + 2, Y + 3, W - 4, 1, pal.woodLight)
          r(X + 2, Y + 24, W - 4, 5, pal.woodDark)
          sh(X + 2, Y + 27, W - 4, 2)
          for (let i = 0; i < it.w; i++) {
            r(X + i * TILE + 5, Y + 8, 6, 4, pal.board)
            r(X + i * TILE + 6, Y + 9, 4, 1, pal.metal)
          }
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

    if (layer === 'front') {
      if (!behind) return
      for (const room of this.rooms)
        for (const it of room.items) {
          if (it.soft || !it.blocks.length) continue
          if (room.spec.y + it.y + it.h - 1 <= behind.row) continue
          const X = (room.spec.x + it.x) * TILE
          const Y = (room.spec.y + it.y) * TILE
          // Furniture is drawn up to OVERHANG pixels above its own tiles.
          if (X >= behind.px + TILE || X + it.w * TILE <= behind.px) continue
          if (Y - OVERHANG >= behind.py + TILE || Y + it.h * TILE <= behind.py) continue
          drawItem(room, it, X, Y)
        }
      return
    }
    if (layer === 'live') {
      for (const room of this.rooms)
        for (const it of room.items)
          if (animating(room, it))
            drawItem(room, it, (room.spec.x + it.x) * TILE, (room.spec.y + it.y) * TILE)
      this.drawEdges(ctx, pal)
      return
    }

    this.drawGrounds(ctx, pal)
    // Solid walls between rooms, seen from above: lit along the top, dark along the bottom.
    for (const k of this.walls) {
      const [x, y] = k.split(',').map(Number)
      r(x * TILE, y * TILE, TILE, TILE, pal.wallTop)
      if (!this.walls.has(key(x, y - 1))) r(x * TILE, y * TILE, TILE, 1, pal.wallTopLight)
      if (!this.walls.has(key(x, y + 1))) r(x * TILE, y * TILE + 15, TILE, 1, pal.wallTopDark)
    }
    for (const room of this.rooms) {
      const { id, kind, x, y, w, h } = room.spec
      const X = x * TILE
      const Y = y * TILE
      // Offices wear their department's colours.
      const team = kind === 'office' && TEAMS.some((t) => t.id === room.spec.team)
      const look = team ? room.spec.team! : kind
      const theme = pal.rooms[id] ??
        pal.rooms[look] ?? {
          floor: pal.floor,
          floorLine: pal.floorLine,
          wall: pal.wall,
          wallDark: pal.wallDark
        }
      const style = FLOORS[id] ?? FLOORS[look] ?? 'planks'
      for (let ty = 0; ty < h; ty++)
        for (let tx = 0; tx < w; tx++)
          floorTile(X + tx * TILE, Y + ty * TILE, x + tx, y + ty, style, theme)

      if (kind === 'hall') this.drawHall(ctx, pal, room, theme)
      if (hasWall(kind)) {
        // The back wall's face, under its cap (see drawEdges): plaster, a panelled dado and
        // a wooden skirting board.
        r(X, Y, w * TILE, 16, theme.wall)
        sh(X, Y + 3, w * TILE, 1)
        r(X, Y + 9, w * TILE, 4, theme.wallDark)
        hi(X, Y + 9, w * TILE, 1)
        for (let wx = 7; wx < w * TILE; wx += 8) sh(X + wx, Y + 10, 1, 3)
        r(X, Y + 13, w * TILE, 3, pal.woodDark)
        r(X, Y + 13, w * TILE, 1, pal.wood)
        // The wall's shadow on the floor.
        if (pal.shadow) sh(X, Y + 16, w * TILE, 2)
        else r(X, Y + 16, w * TILE, 2, theme.floorLine)
        // Windows where the wall is the outside of the building.
        const covered = new Set<number>()
        for (const it of room.items)
          if (it.y === 0) for (let i = it.x; i < it.x + it.w; i++) covered.add(i)
        for (let tx = 1; tx < w - 1; tx++) {
          if (covered.has(tx) || covered.has(tx - 1) || covered.has(tx + 1)) continue
          if ((x + tx) % 3 !== 1 || this.solid(x + tx, y - 1)) continue
          const wx = X + tx * TILE
          r(wx + 1, Y + 3, 14, 9, pal.woodDark)
          r(wx + 2, Y + 4, 12, 7, pal.sky)
          r(wx + 3, Y + 5, 2, 1, pal.board)
          r(wx + 3, Y + 6, 1, 1, pal.board)
          r(wx + 8, Y + 4, 1, 7, theme.wall)
          r(wx, Y + 12, 16, 1, pal.woodLight)
        }
        for (const d of room.doors) {
          if (d.side !== 'top') continue
          for (let dx = d.from; dx < d.to; dx++)
            floorTile(X + dx * TILE, Y, x + dx, y, style, theme)
          r(X + d.from * TILE - 2, Y, 2, 16, c3)
          r(X + d.to * TILE, Y, 2, 16, c3)
        }
      }
      for (const it of room.items) drawItem(room, it, X + it.x * TILE, Y + it.y * TILE)
    }
    this.drawEdges(ctx, pal)
    this.drawShell(ctx, pal)
  }

  // A corridor: a carpet runner down its length, and a low wall face along its top where a
  // room or wall backs onto it.
  private drawHall(
    ctx: CanvasRenderingContext2D,
    pal: Palette,
    room: BuiltRoom,
    t: RoomTheme
  ): void {
    const { x, y, w, h } = room.spec
    const X = x * TILE
    const Y = y * TILE
    const fill = (px: number, py: number, pw: number, ph: number, color: string): void => {
      ctx.fillStyle = color
      ctx.fillRect(px, py, pw, ph)
    }
    if (w >= h) {
      const ry = Y + Math.floor(h / 2) * TILE
      fill(X, ry + 2, w * TILE, 12, pal.runnerEdge)
      fill(X, ry + 4, w * TILE, 8, pal.runner)
      for (let px = X + 4; px < X + w * TILE; px += 8) fill(px, ry + 7, 3, 2, pal.runnerEdge)
    } else {
      // Where it meets a crosswise corridor, the runner carries on to join that one's.
      const rx = X + Math.floor(w / 2) * TILE
      const join = (ty: number): number => {
        const o = this.roomAt(x + Math.floor(w / 2), ty)?.spec
        return o?.kind === 'hall' && o.w >= o.h ? (o.y + Math.floor(o.h / 2)) * TILE + 8 : -1
      }
      const up = join(y - 1)
      const down = join(y + h)
      const top = up >= 0 ? up : Y
      const bottom = down >= 0 ? down : Y + h * TILE
      fill(rx + 2, top, 12, bottom - top, pal.runnerEdge)
      fill(rx + 4, top, 8, bottom - top, pal.runner)
      for (let py = top + 4; py < bottom; py += 8) fill(rx + 7, py, 2, 3, pal.runnerEdge)
    }
    const opening = new Set<number>()
    for (const d of room.doors)
      if (d.side === 'top') for (let i = d.from; i < d.to; i++) opening.add(i)
    for (let tx = 0; tx < w; tx++) {
      const above = this.roomAt(x + tx, y - 1)
      const backed = (above && above.spec.kind !== 'hall') || this.walls.has(key(x + tx, y - 1))
      if (!backed || opening.has(tx)) continue
      fill(X + tx * TILE, Y, TILE, 5, t.wall)
      fill(X + tx * TILE, Y + 5, TILE, 2, pal.woodDark)
      fill(X + tx * TILE, Y + 5, TILE, 1, pal.wood)
      fill(X + tx * TILE, Y + 7, TILE, 2, pal.shadow ?? t.floorLine)
    }
  }

  // Lawn decorations: the front path, benches, trees and flower beds.
  private drawGrounds(ctx: CanvasRenderingContext2D, pal: Palette): void {
    const [, , , c3] = pal.shades
    const fill = (px: number, py: number, pw: number, ph: number, color: string): void => {
      ctx.fillStyle = color
      ctx.fillRect(px, py, pw, ph)
    }
    for (const k of this.paths) {
      const [x, y] = k.split(',').map(Number)
      const X = x * TILE
      const Y = y * TILE
      // Paving stones in two staggered courses, each with a lit corner.
      fill(X, Y, TILE, TILE, pal.pathDark)
      fill(X, Y, 15, 7, pal.path)
      fill(X, Y + 8, 7, 7, pal.path)
      fill(X + 8, Y + 8, 8, 7, pal.path)
      if (pal.shine) {
        fill(X, Y, 1, 1, pal.shine)
        fill(X + 8, Y + 8, 1, 1, pal.shine)
      }
      if (!this.paths.has(key(x - 1, y))) fill(X, Y, 1, TILE, pal.pathEdge)
      if (!this.paths.has(key(x + 1, y))) fill(X + 15, Y, 1, TILE, pal.pathEdge)
    }
    // A filled ellipse, a row at a time so its edge stays crisp.
    const disc = (cx: number, cy: number, rx: number, ry: number, color: string): void => {
      for (let py = Math.ceil(cy - ry - 0.5); py <= cy + ry - 0.5; py++) {
        const dy = (py + 0.5 - cy) / ry
        const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - dy * dy)))
        if (half > 0) fill(cx - half, py, half * 2, 1, color)
      }
    }
    for (const d of this.decor) {
      const X = d.x * TILE
      const Y = d.y * TILE
      if (d.type === 'tree') {
        // A round canopy on a short trunk, two tiles square, lit from the top left.
        if (pal.shadow) disc(X + 17, Y + 29, 14, 3, pal.shadow)
        else fill(X + 6, Y + 28, 20, 3, pal.groundDark)
        fill(X + 13, Y + 20, 6, 10, c3)
        fill(X + 14, Y + 20, 4, 9, pal.woodDark)
        fill(X + 14, Y + 20, 2, 9, pal.wood)
        const radius = 12 - d.v * 0.5
        disc(X + 16, Y + 12, radius, radius, c3)
        disc(X + 16, Y + 12, radius - 1, radius - 1, pal.leafDark)
        disc(X + 15, Y + 11, radius - 3, radius - 3, pal.leaf)
        disc(X + 13, Y + 8, radius - 7, radius - 8, pal.groundLight)
        for (const [lx, ly] of [
          [9, 5],
          [14, 3],
          [19, 9],
          [11, 15],
          [22, 16]
        ])
          fill(X + lx, Y + ly, 2, 1, (lx + d.v) % 2 ? pal.groundLight : pal.leafDark)
      } else if (d.type === 'flowers') {
        for (const [fx, fy, i] of [
          [3, 4, 0],
          [10, 2, 1],
          [7, 10, 2],
          [12, 11, 0]
        ]) {
          const petal = pal.accents[(d.v + i) % pal.accents.length]
          fill(X + fx, Y + fy + 3, 1, 2, pal.leafDark)
          fill(X + fx - 1, Y + fy, 3, 3, petal)
          fill(X + fx, Y + fy + 1, 1, 1, pal.boss)
        }
      } else {
        if (pal.shadow) fill(X + 3, Y + 13, 28, 3, pal.shadow)
        fill(X + 1, Y + 3, 30, 4, c3)
        fill(X + 2, Y + 4, 28, 2, pal.wood)
        fill(X + 2, Y + 4, 28, 1, pal.woodLight)
        fill(X + 1, Y + 8, 30, 5, c3)
        fill(X + 2, Y + 9, 28, 3, pal.wood)
        fill(X + 2, Y + 9, 28, 1, pal.woodLight)
        fill(X + 3, Y + 13, 2, 3, c3)
        fill(X + 27, Y + 13, 2, 3, c3)
      }
    }
  }

  // The building's outer walls: a thick cap all round, and along the front a strip of
  // facade with windows, open at the lobby's front door.
  private drawShell(ctx: CanvasRenderingContext2D, pal: Palette): void {
    const T = 4
    const F = 9
    const fill = (px: number, py: number, pw: number, ph: number, color: string): void => {
      ctx.fillStyle = color
      ctx.fillRect(px, py, pw, ph)
    }
    const door = this.entrance
    const room = (x: number, y: number): boolean => !!this.cells[y]?.[x]
    // Below a room's top wall, where a side window can go.
    const inside = (x: number, y: number): boolean => {
      const r = this.cells[y]?.[x]
      return !!r && y > r.spec.y
    }
    for (let y = -1; y <= this.rows; y++)
      for (let x = -1; x <= this.cols; x++) {
        if (this.solid(x, y)) continue
        const X = x * TILE
        const Y = y * TILE
        const s = (dx: number, dy: number): boolean => this.solid(x + dx, y + dy)
        const atDoor = door && y === door.y && (x === door.x || x === door.x + 1)
        if (s(0, 1)) {
          fill(X, Y + TILE - T, TILE, T, pal.wallTop)
          fill(X, Y + TILE - T, TILE, 1, pal.wallTopLight)
        }
        if (s(0, -1) && !atDoor) {
          fill(X, Y, TILE, T, pal.wallTop)
          fill(X, Y + T - 1, TILE, 1, pal.wallTopDark)
          // The front of the building: boards, each lit along its top.
          fill(X, Y + T, TILE, F, pal.facade)
          for (let k = 0; k < F; k += 3) fill(X, Y + T + k, TILE, 1, pal.facadeLight)
          fill(X, Y + T + F - 1, TILE, 1, pal.facadeDark)
          if (x % 3 === 1 && room(x, y - 1)) {
            fill(X + 3, Y + T + 1, 10, 6, pal.facadeDark)
            fill(X + 4, Y + T + 2, 8, 4, pal.sky)
            fill(X + 8, Y + T + 2, 1, 4, pal.facadeDark)
            fill(X + 5, Y + T + 3, 1, 1, pal.board)
          }
          if (pal.shadow) fill(X, Y + T + F, TILE, 3, pal.shadow)
        }
        if (s(-1, 0)) {
          fill(X, Y, T, TILE, pal.wallTop)
          fill(X + T - 1, Y, 1, TILE, pal.wallTopDark)
          if (y % 3 === 1 && inside(x - 1, y)) fill(X + 1, Y + 3, 2, 10, pal.sky)
          if (pal.shadow) fill(X + T, Y, 3, TILE, pal.shadow)
        }
        if (s(1, 0)) {
          fill(X + TILE - T, Y, T, TILE, pal.wallTop)
          fill(X + TILE - T, Y, 1, TILE, pal.wallTopLight)
          if (y % 3 === 1 && inside(x + 1, y)) fill(X + TILE - 3, Y + 3, 2, 10, pal.sky)
        }
        // Outside corners.
        if (s(1, 1) && !s(1, 0) && !s(0, 1)) fill(X + TILE - T, Y + TILE - T, T, T, pal.wallTop)
        if (s(-1, 1) && !s(-1, 0) && !s(0, 1)) fill(X, Y + TILE - T, T, T, pal.wallTop)
        if (s(1, -1) && !s(1, 0) && !s(0, -1)) fill(X + TILE - T, Y, T, T + F, pal.wallTop)
        if (s(-1, -1) && !s(-1, 0) && !s(0, -1)) fill(X, Y, T, T + F, pal.wallTop)
      }
    if (door) {
      const X = door.x * TILE
      const Y = door.y * TILE
      fill(X - 2, Y, 2, T + F, pal.wallTop)
      fill(X + 2 * TILE, Y, 2, T + F, pal.wallTop)
      fill(X, Y + 2, 2 * TILE, 3, pal.pathDark)
      fill(X, Y + 7, 2 * TILE, 2, pal.pathDark)
    }
  }

  // Walls around every room, open where there's a door. Drawn after furniture, so live
  // furniture repaints are followed by another pass to keep the outlines on top.
  private drawEdges(ctx: CanvasRenderingContext2D, pal: Palette): void {
    // Each wall is seen from above as a thin cap: lit on its top and left, dark on the others.
    const strip = (x: number, y: number, w: number, h: number, color: string): void => {
      ctx.fillStyle = color
      ctx.fillRect(x, y, w, h)
    }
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
      const B = Y + h * TILE
      const R = X + w * TILE
      edge('left', h, (a, b) => {
        strip(X, Y + a * TILE, 2, (b - a) * TILE, pal.wallTop)
        strip(X + 1, Y + a * TILE, 1, (b - a) * TILE, pal.wallTopDark)
      })
      edge('right', h, (a, b) => {
        strip(R - 2, Y + a * TILE, 2, (b - a) * TILE, pal.wallTop)
        strip(R - 2, Y + a * TILE, 1, (b - a) * TILE, pal.wallTopLight)
      })
      edge('bottom', w, (a, b) => {
        strip(X + a * TILE, B - 2, (b - a) * TILE, 2, pal.wallTop)
        strip(X + a * TILE, B - 2, (b - a) * TILE, 1, pal.wallTopLight)
      })
      // A walled room's back wall has a thicker cap, over its face.
      const cap = hasWall(room.spec.kind) ? 3 : 2
      edge('top', w, (a, b) => {
        strip(X + a * TILE, Y, (b - a) * TILE, cap, pal.wallTop)
        if (cap === 3) strip(X + a * TILE, Y, (b - a) * TILE, 1, pal.wallTopLight)
        strip(X + a * TILE, Y + cap - 1, (b - a) * TILE, 1, pal.wallTopDark)
      })
    }
  }
}

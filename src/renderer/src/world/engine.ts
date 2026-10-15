import type { AgentInfo } from '../../../shared/types'
import { PALETTES, type Palette } from './palette'
import { bake, EMOTES, SPRITES, type Emote } from './sprites'
import {
  COLS,
  drawRoom,
  HEIGHT,
  isWalkable,
  ROWS,
  STATIONS,
  stationForTool,
  TILE,
  WIDTH,
  type Dir,
  type Slot,
  type StationId
} from './room'

export type ActionKind = 'idle' | 'think' | 'tool' | 'approval' | 'done' | 'failed'

export interface WorldAction {
  kind: ActionKind
  tool?: string
  summary?: string
}

interface Character {
  id: string
  name: string
  accent: number
  info: AgentInfo
  statusSince: number
  x: number
  y: number
  nx: number
  ny: number
  progress: number
  dir: Dir
  step: number
  path: [number, number][]
  action: WorldAction & { key: string }
  station: StationId | null
  slot: Slot | null
  arrived: boolean
  dwellUntil: number
  emote: Emote | null
  emoteUntil: number
  nextWander: number
  lastChange: number
}

const TILES_PER_SEC = 5
const THINK_DEBOUNCE_MS = 1500
const STATION_DWELL_MS = 1000
const SLEEP_AFTER_MS = 60_000
const URGENT: ActionKind[] = ['approval', 'done', 'failed', 'idle']
const WANDERS: ActionKind[] = ['idle', 'done', 'failed']

function desiredAction(info: AgentInfo): WorldAction {
  switch (info.status) {
    case 'waiting_approval':
      return { kind: 'approval', tool: info.tool?.name, summary: info.tool?.summary }
    case 'running_tool':
      return { kind: 'tool', tool: info.tool?.name ?? 'Tool', summary: info.tool?.summary }
    case 'thinking':
      return { kind: 'think' }
    case 'done':
      return { kind: 'done' }
    case 'failed':
      return { kind: 'failed' }
    default:
      return { kind: 'idle' }
  }
}

const keyOf = (a: WorldAction): string => `${a.kind}|${a.tool ?? ''}|${a.summary ?? ''}`

export class WorldEngine {
  private ctx: CanvasRenderingContext2D
  private chars = new Map<string, Character>()
  private palette: Palette = PALETTES[0]
  private raf = 0
  private last = 0

  constructor(
    canvas: HTMLCanvasElement,
    private onAction: (agent: AgentInfo, action: WorldAction) => void
  ) {
    canvas.width = WIDTH
    canvas.height = HEIGHT
    this.ctx = canvas.getContext('2d')!
    this.ctx.imageSmoothingEnabled = false
  }

  start(): void {
    const frame = (t: number): void => {
      const dt = Math.min((t - (this.last || t)) / 1000, 0.05)
      this.last = t
      this.update(dt, performance.now())
      this.draw(performance.now())
      this.raf = requestAnimationFrame(frame)
    }
    this.raf = requestAnimationFrame(frame)
  }

  stop(): void {
    cancelAnimationFrame(this.raf)
  }

  setPalette(palette: Palette): void {
    this.palette = palette
  }

  sync(agents: AgentInfo[]): void {
    const now = performance.now()
    const seen = new Set<string>()
    agents.forEach((info, i) => {
      seen.add(info.id)
      const existing = this.chars.get(info.id)
      if (existing) {
        if (existing.info.status !== info.status || existing.info.tool?.name !== info.tool?.name) {
          existing.statusSince = now
          existing.lastChange = now
        }
        existing.info = info
        return
      }
      const start = STATIONS.think[i % STATIONS.think.length]
      const idle: WorldAction = { kind: 'idle' }
      this.chars.set(info.id, {
        id: info.id,
        name: info.name,
        accent: i,
        info,
        statusSince: now,
        x: start.x,
        y: start.y,
        nx: start.x,
        ny: start.y,
        progress: 0,
        dir: 'down',
        step: 0,
        path: [],
        action: { ...idle, key: '' },
        station: null,
        slot: null,
        arrived: true,
        dwellUntil: 0,
        emote: null,
        emoteUntil: 0,
        nextWander: now + 1500,
        lastChange: now
      })
    })
    for (const id of this.chars.keys()) if (!seen.has(id)) this.chars.delete(id)
  }

  private moving(c: Character): boolean {
    return c.nx !== c.x || c.ny !== c.y
  }

  private occupied(x: number, y: number, self: Character): boolean {
    for (const c of this.chars.values()) {
      if (c === self) continue
      if ((c.x === x && c.y === y) || (c.nx === x && c.ny === y)) return true
    }
    return false
  }

  private findPath(c: Character, gx: number, gy: number): [number, number][] {
    const sx = c.nx
    const sy = c.ny
    if (sx === gx && sy === gy) return []
    const prev = new Map<number, number>()
    const idx = (x: number, y: number): number => y * COLS + x
    const queue: [number, number][] = [[sx, sy]]
    prev.set(idx(sx, sy), -1)
    while (queue.length) {
      const [x, y] = queue.shift()!
      if (x === gx && y === gy) break
      for (const [dx, dy] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0]
      ]) {
        const nx = x + dx
        const ny = y + dy
        if (!isWalkable(nx, ny) || prev.has(idx(nx, ny))) continue
        prev.set(idx(nx, ny), idx(x, y))
        queue.push([nx, ny])
      }
    }
    if (!prev.has(idx(gx, gy))) return []
    const path: [number, number][] = []
    for (let cur = idx(gx, gy); cur !== idx(sx, sy); cur = prev.get(cur)!) {
      path.unshift([cur % COLS, Math.floor(cur / COLS)])
    }
    return path
  }

  private pickSlot(c: Character, station: StationId): Slot {
    const taken = [...this.chars.values()].filter((o) => o !== c).map((o) => o.slot)
    return (
      STATIONS[station].find((s) => !taken.some((t) => t && t.x === s.x && t.y === s.y)) ??
      STATIONS[station][0]
    )
  }

  private commit(c: Character, action: WorldAction, now: number): void {
    c.action = { ...action, key: keyOf(action) }
    c.station =
      action.kind === 'tool'
        ? stationForTool(action.tool!)
        : action.kind === 'think'
          ? 'think'
          : action.kind === 'approval'
            ? 'approval'
            : null
    c.slot = c.station ? this.pickSlot(c, c.station) : null
    c.path = c.slot ? this.findPath(c, c.slot.x, c.slot.y) : []
    c.arrived = false
    c.dwellUntil = now + 600
    c.emote = action.kind === 'approval' ? '!' : null
    c.emoteUntil = 0
    if (action.kind === 'done' || action.kind === 'failed') {
      c.emote = action.kind === 'done' ? '♪' : '?'
      c.emoteUntil = now + 3000
      c.nextWander = now + 3000
    }
    this.onAction(c.info, action)
  }

  private update(dt: number, now: number): void {
    for (const c of this.chars.values()) {
      const want = desiredAction(c.info)
      const key = keyOf(want)
      if (key !== c.action.key) {
        const urgent = URGENT.includes(want.kind)
        const thinkingTooSoon = want.kind === 'think' && now - c.statusSince < THINK_DEBOUNCE_MS
        if (urgent || (!thinkingTooSoon && now >= c.dwellUntil)) this.commit(c, want, now)
      }

      if (this.moving(c)) {
        c.progress += dt * TILES_PER_SEC
        if (c.progress >= 1) {
          c.x = c.nx
          c.y = c.ny
          c.progress = 0
          c.step ^= 1
        }
      }

      if (!this.moving(c) && c.path.length) {
        const [tx, ty] = c.path[0]
        if (!this.occupied(tx, ty, c)) {
          c.path.shift()
          c.dir = tx > c.x ? 'right' : tx < c.x ? 'left' : ty > c.y ? 'down' : 'up'
          c.nx = tx
          c.ny = ty
        }
      }

      if (!this.moving(c) && !c.path.length && c.slot && !c.arrived) {
        c.arrived = true
        c.dir = c.slot.dir
        c.dwellUntil = Math.max(c.dwellUntil, now + STATION_DWELL_MS)
        if (c.action.kind === 'think') c.emote = '…'
      }

      if (WANDERS.includes(c.action.kind)) this.wander(c, now)
      if (c.emote && c.emoteUntil && now > c.emoteUntil) {
        c.emote = null
        c.emoteUntil = 0
      }
    }
  }

  private wander(c: Character, now: number): void {
    if (now - c.lastChange > SLEEP_AFTER_MS) {
      c.emote = 'z'
      c.emoteUntil = 0
      return
    }
    if (c.emote === 'z') c.emote = null
    if (this.moving(c) || c.path.length || now < c.nextWander) return
    c.nextWander = now + 1500 + Math.random() * 3000
    if (Math.random() < 0.4) {
      const dirs: Dir[] = ['down', 'up', 'left', 'right']
      c.dir = dirs[Math.floor(Math.random() * 4)]
      return
    }
    const options: [number, number][] = []
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        const d = Math.abs(x - c.x) + Math.abs(y - c.y)
        if (d > 0 && d <= 3 && isWalkable(x, y) && !this.occupied(x, y, c)) options.push([x, y])
      }
    if (!options.length) return
    const [gx, gy] = options[Math.floor(Math.random() * options.length)]
    c.path = this.findPath(c, gx, gy)
  }

  private draw(now: number): void {
    const ctx = this.ctx
    const pal = this.palette
    const active = new Set<StationId>()
    for (const c of this.chars.values()) {
      if (c.arrived && c.action.kind === 'tool' && c.station) active.add(c.station)
    }
    drawRoom(ctx, pal, now, active)

    const sorted = [...this.chars.values()].sort(
      (a, b) => a.y + (a.ny - a.y) * a.progress - (b.y + (b.ny - b.y) * b.progress)
    )
    for (const c of sorted) {
      const px = Math.round((c.x + (c.nx - c.x) * c.progress) * TILE)
      const working = c.arrived && c.action.kind === 'tool'
      const bob = working && Math.floor(now / 250) % 2 ? -1 : 0
      const py = Math.round((c.y + (c.ny - c.y) * c.progress) * TILE) - 4 + bob

      const stepping = this.moving(c) && c.progress > 0.2 && c.progress < 0.8
      const accent = pal.accents[c.accent % pal.accents.length]
      let sprite: HTMLCanvasElement
      if (c.dir === 'down' || c.dir === 'up') {
        sprite = stepping
          ? bake(`${c.dir}Step`, SPRITES[`${c.dir}Step`], pal, accent, c.step === 1)
          : bake(c.dir, SPRITES[c.dir], pal, accent)
      } else {
        const name = stepping ? 'leftStep' : 'left'
        sprite = bake(name, SPRITES[name], pal, accent, c.dir === 'right')
      }
      ctx.drawImage(sprite, px, py)

      if (c.emote) {
        const lift = c.emote === '!' && Math.floor(now / 200) % 2 ? 1 : 0
        const bx = px + 1
        const by = py - 13 - lift
        ctx.drawImage(bake('bubble', SPRITES.bubble, pal), bx, by)
        ctx.drawImage(bake(`emote${c.emote}`, EMOTES[c.emote], pal), bx + 3, by + 1)
      }
    }
  }
}

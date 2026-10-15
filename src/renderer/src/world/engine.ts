import type { AgentInfo } from '../../../shared/types'
import { PALETTES, type Palette } from './palette'
import { drawText, textWidth } from './font'
import { bake, EMOTES, SPRITES, type Emote } from './sprites'
import {
  BOSS,
  canStep,
  COLS,
  drawOffice,
  floorTiles,
  HEIGHT,
  room,
  ROOM_H,
  ROOM_W,
  roomAtCell,
  roomAtTile,
  slotsFor,
  stationForTool,
  TILE,
  WIDTH,
  type Dir,
  type RoomId,
  type Slot,
  type StationId
} from './office'

export type ActionKind =
  'idle' | 'think' | 'tool' | 'approval' | 'done' | 'failed' | 'arrive' | 'leave'

export interface WorldAction {
  kind: ActionKind
  tool?: string
  summary?: string
}

export type View = { mode: 'map' } | { mode: 'follow' } | { mode: 'room'; room: RoomId }

interface Character {
  id: string
  name: string
  accent: number
  info: AgentInfo
  statusSince: number
  lastChange: number
  x: number
  y: number
  nx: number
  ny: number
  progress: number
  dir: Dir
  step: number
  path: [number, number][]
  action: WorldAction & { key: string }
  slot: Slot | null
  arrived: boolean
  dwellUntil: number
  emote: Emote | null
  emoteUntil: number
  funUntil: number
  blockedSince: number
  leaving: boolean
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const WALK_SPEED = 5
const RUN_SPEED = 8
const RUN_AFTER_TILES = 5
const THINK_DEBOUNCE_MS = 1500
const STATION_DWELL_MS = 1000
const ARRIVE_PAUSE_MS = 1200
const SLEEP_AFTER_MS = 60_000
const UNBLOCK_AFTER_MS = 1200
const URGENT: ActionKind[] = ['approval', 'done', 'failed', 'idle']
const OFF_DUTY: ActionKind[] = ['idle', 'done', 'failed']
const FULL_MAP: Rect = { x: 0, y: 0, w: WIDTH, h: HEIGHT }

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

function roomRect(id: RoomId): Rect {
  const r = room(id)
  return { x: r.cx * ROOM_W * TILE, y: r.cy * ROOM_H * TILE, w: ROOM_W * TILE, h: ROOM_H * TILE }
}

export class WorldEngine {
  private view: CanvasRenderingContext2D
  private world: CanvasRenderingContext2D
  private selected: string | null = null
  private hovered: string | null = null
  private chars = new Map<string, Character>()
  private palette: Palette = PALETTES[0]
  private mode: View = { mode: 'map' }
  private cam: Rect = { ...FULL_MAP }
  private shownRoom: RoomId | null | undefined = undefined
  private raf = 0
  private last = 0

  constructor(
    canvas: HTMLCanvasElement,
    private onAction: (agent: AgentInfo, action: WorldAction) => void,
    private onRoom: (room: RoomId | null) => void
  ) {
    this.view = canvas.getContext('2d')!
    const offscreen = document.createElement('canvas')
    offscreen.width = WIDTH
    offscreen.height = HEIGHT
    this.world = offscreen.getContext('2d')!
  }

  start(): void {
    const frame = (t: number): void => {
      const dt = Math.min((t - (this.last || t)) / 1000, 0.05)
      this.last = t
      const now = performance.now()
      this.update(dt, now)
      this.updateCamera(dt)
      this.draw(now)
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

  setView(view: View): void {
    this.mode = view
  }

  setSelected(id: string | null): void {
    this.selected = id
  }

  setHovered(id: string | null): void {
    this.hovered = id
  }

  // Fill the stage; snap to whole device pixels per world pixel when that costs <10% of the size.
  resize(availW: number, availH: number): { width: number; height: number } {
    const dpr = window.devicePixelRatio || 1
    const fit = Math.min(availW / WIDTH, availH / HEIGHT)
    const whole = Math.floor(fit * dpr)
    const snap = whole >= 1 && whole / (fit * dpr) >= 0.9
    const scale = snap ? whole / dpr : fit
    const k = Math.max(1, snap ? whole : Math.ceil(fit * dpr))
    const canvas = this.view.canvas
    canvas.width = WIDTH * k
    canvas.height = HEIGHT * k
    return { width: Math.floor(WIDTH * scale), height: Math.floor(HEIGHT * scale) }
  }

  characterAt(fx: number, fy: number): AgentInfo | null {
    const wx = this.cam.x + fx * this.cam.w
    const wy = this.cam.y + fy * this.cam.h
    let hit: Character | null = null
    for (const c of this.chars.values()) {
      const { px, py } = this.position(c)
      if (wx >= px && wx < px + TILE && wy >= py && wy < py + TILE + 8) {
        if (!hit || this.position(hit).py < py) hit = c
      }
    }
    return hit?.info ?? null
  }

  roomAtPoint(fx: number, fy: number): RoomId | null {
    const r = roomAtCell(Math.floor(fx * 3), Math.floor(fy * 3))
    return r && r.kind !== 'garden' ? r.id : null
  }

  sync(agents: AgentInfo[]): void {
    const now = performance.now()
    const seen = new Set<string>()
    agents.forEach((info) => {
      seen.add(info.id)
      const existing = this.chars.get(info.id)
      if (existing) {
        if (existing.info.status !== info.status || existing.info.tool?.name !== info.tool?.name) {
          existing.statusSince = now
          existing.lastChange = now
        }
        existing.info = info
      } else {
        this.spawn(info, now)
      }
    })
    for (const c of this.chars.values()) {
      if (seen.has(c.id) || c.leaving) continue
      if (!c.info.parentId) {
        this.chars.delete(c.id)
        continue
      }
      c.leaving = true
      this.goTo(c, this.pickSlot(c, slotsFor('lobby', 'entrance')))
      c.emote = null
      this.onAction(c.info, { kind: 'leave' })
    }
  }

  private spawn(info: AgentInfo, now: number): void {
    const accent = info.accent
    const c: Character = {
      id: info.id,
      name: info.name,
      accent,
      info,
      statusSince: now,
      lastChange: now,
      x: 0,
      y: 0,
      nx: 0,
      ny: 0,
      progress: 0,
      dir: 'down',
      step: 0,
      path: [],
      action: { kind: 'idle', key: '' },
      slot: null,
      arrived: true,
      dwellUntil: 0,
      emote: null,
      emoteUntil: 0,
      funUntil: 0,
      blockedSince: 0,
      leaving: false
    }
    const start = info.parentId
      ? this.pickSlot(c, slotsFor('lobby', 'entrance'))
      : { x: ROOM_W + 2 + (accent % 6), y: ROOM_H + 2, dir: 'down' as Dir, tag: '' }
    c.x = c.nx = start.x
    c.y = c.ny = start.y
    this.chars.set(info.id, c)
    if (info.parentId) {
      c.dir = 'up'
      c.dwellUntil = now + ARRIVE_PAUSE_MS
      c.action = { kind: 'arrive', key: 'arrive' }
      this.onAction(info, { kind: 'arrive' })
    }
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
    const idx = (x: number, y: number): number => y * COLS + x
    const prev = new Map<number, number>([[idx(sx, sy), -1]])
    const queue: [number, number][] = [[sx, sy]]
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
        if (prev.has(idx(nx, ny)) || !canStep(x, nx, ny)) continue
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

  private pickSlot(c: Character, slots: Slot[], random = false): Slot {
    const taken = [...this.chars.values()].filter((o) => o !== c).map((o) => o.slot)
    const free = slots.filter((s) => !taken.some((t) => t && t.x === s.x && t.y === s.y))
    const pool = free.length ? free : slots
    return random ? pool[Math.floor(Math.random() * pool.length)] : pool[0]
  }

  private goTo(c: Character, slot: Slot): void {
    c.slot = slot
    c.path = this.findPath(c, slot.x, slot.y)
    c.arrived = false
  }

  private commit(c: Character, action: WorldAction, now: number): void {
    c.action = { ...action, key: keyOf(action) }
    c.emote = action.kind === 'approval' ? '!' : null
    c.emoteUntil = 0
    c.dwellUntil = now + 600
    const station: [RoomId, StationId] | null =
      action.kind === 'tool'
        ? [c.info.team, stationForTool(action.tool!)]
        : action.kind === 'think'
          ? [c.info.team, 'think']
          : action.kind === 'approval'
            ? ['lobby', 'approval']
            : null
    if (station) {
      this.goTo(c, this.pickSlot(c, slotsFor(...station)))
    } else {
      c.slot = null
      c.path = []
      c.arrived = true
      c.funUntil = now
      if (action.kind === 'done' || action.kind === 'failed') {
        c.emote = action.kind === 'done' ? '♪' : '?'
        c.emoteUntil = now + 2500
        c.funUntil = now + 2500
      }
    }
    this.onAction(c.info, action)
  }

  private update(dt: number, now: number): void {
    for (const c of [...this.chars.values()]) {
      if (!c.leaving) {
        const want = desiredAction(c.info)
        const key = keyOf(want)
        if (key !== c.action.key) {
          const urgent = URGENT.includes(want.kind) && c.action.kind !== 'arrive'
          const thinkingTooSoon = want.kind === 'think' && now - c.statusSince < THINK_DEBOUNCE_MS
          if (urgent || (!thinkingTooSoon && now >= c.dwellUntil)) this.commit(c, want, now)
        }
      }

      if (this.moving(c)) {
        c.progress += dt * (c.path.length >= RUN_AFTER_TILES ? RUN_SPEED : WALK_SPEED)
        if (c.progress >= 1) {
          c.x = c.nx
          c.y = c.ny
          c.progress = 0
          c.step ^= 1
        }
      }

      if (!this.moving(c) && c.path.length) {
        const [tx, ty] = c.path[0]
        const blocked = this.occupied(tx, ty, c)
        if (blocked && !c.blockedSince) c.blockedSince = now
        if (!blocked || now - c.blockedSince > UNBLOCK_AFTER_MS) {
          c.blockedSince = 0
          c.path.shift()
          c.dir = tx > c.x ? 'right' : tx < c.x ? 'left' : ty > c.y ? 'down' : 'up'
          c.nx = tx
          c.ny = ty
        }
      }

      if (!this.moving(c) && !c.path.length && !c.arrived) {
        c.arrived = true
        if (c.slot) c.dir = c.slot.dir
        if (c.leaving) {
          this.chars.delete(c.id)
          continue
        }
        c.dwellUntil = Math.max(c.dwellUntil, now + STATION_DWELL_MS)
        if (c.action.kind === 'think') c.emote = '…'
        if (OFF_DUTY.includes(c.action.kind)) c.funUntil = now + 6000 + Math.random() * 8000
      }

      if (!c.leaving && OFF_DUTY.includes(c.action.kind)) this.hangOut(c, now)
      if (c.emote && c.emoteUntil && now > c.emoteUntil) {
        c.emote = null
        c.emoteUntil = 0
      }
    }
  }

  private hangOut(c: Character, now: number): void {
    if (now - c.lastChange > SLEEP_AFTER_MS && c.arrived) {
      c.emote = 'z'
      c.emoteUntil = 0
      return
    }
    if (c.emote === 'z') c.emote = null
    if (this.moving(c) || c.path.length || !c.arrived || now < c.funUntil) return
    if (Math.random() < 0.65) {
      this.goTo(c, this.pickSlot(c, slotsFor('hangout', 'fun'), true))
    } else {
      const tiles = floorTiles('hangout').filter(([x, y]) => !this.occupied(x, y, c))
      const [x, y] = tiles[Math.floor(Math.random() * tiles.length)]
      const dirs: Dir[] = ['down', 'up', 'left', 'right']
      this.goTo(c, { x, y, dir: dirs[Math.floor(Math.random() * 4)], tag: '' })
    }
  }

  private focusRoom(): RoomId {
    let best: Character | undefined
    for (const c of this.chars.values()) {
      const busy = !OFF_DUTY.includes(c.action.kind)
      const bestBusy = best && !OFF_DUTY.includes(best.action.kind)
      if (!best || (busy && !bestBusy) || (busy === bestBusy && c.statusSince > best.statusSince))
        best = c
    }
    if (!best) return 'hangout'
    const r = roomAtTile(best.nx, best.ny)
    return r.kind === 'garden' ? 'lobby' : r.id
  }

  private updateCamera(dt: number): void {
    const target =
      this.mode.mode === 'map'
        ? null
        : this.mode.mode === 'room'
          ? this.mode.room
          : this.focusRoom()
    if (target !== this.shownRoom) {
      this.shownRoom = target
      this.onRoom(target)
    }
    const goal = target ? roomRect(target) : FULL_MAP
    const k = 1 - Math.exp(-dt * 9)
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      this.cam[key] += (goal[key] - this.cam[key]) * k
      if (Math.abs(goal[key] - this.cam[key]) < 0.3) this.cam[key] = goal[key]
    }
  }

  private draw(now: number): void {
    const ctx = this.world
    const pal = this.palette
    const active = new Map<string, number>()
    for (const c of this.chars.values()) {
      if (!c.arrived || !c.slot?.tag) continue
      if (c.action.kind === 'tool' || OFF_DUTY.includes(c.action.kind)) {
        active.set(c.slot.tag, (active.get(c.slot.tag) ?? 0) + 1)
      }
    }
    drawOffice(ctx, pal, now, active)

    type Sprite = { y: number; draw: () => void }
    const sprites: Sprite[] = [
      {
        y: BOSS.y,
        draw: () =>
          ctx.drawImage(bake('down', SPRITES.down, pal, pal.boss), BOSS.x * TILE, BOSS.y * TILE - 4)
      }
    ]
    for (const c of this.chars.values()) {
      const fy = c.y + (c.ny - c.y) * c.progress
      sprites.push({ y: fy, draw: () => this.drawCharacter(c, now) })
    }
    sprites.sort((a, b) => a.y - b.y).forEach((s) => s.draw())
    for (const c of this.chars.values()) this.drawTag(c, now)

    const v = this.view
    v.imageSmoothingEnabled = false
    v.drawImage(
      ctx.canvas,
      this.cam.x,
      this.cam.y,
      this.cam.w,
      this.cam.h,
      0,
      0,
      v.canvas.width,
      v.canvas.height
    )
  }

  private position(c: Character, now = performance.now()): { px: number; py: number } {
    const working = c.arrived && c.action.kind === 'tool'
    const bob = working && Math.floor(now / 250) % 2 ? -1 : 0
    return {
      px: Math.round((c.x + (c.nx - c.x) * c.progress) * TILE),
      py: Math.round((c.y + (c.ny - c.y) * c.progress) * TILE) - 4 + bob
    }
  }

  private drawTag(c: Character, now: number): void {
    const ctx = this.world
    const pal = this.palette
    const { px, py } = this.position(c, now)
    const focused = c.id === this.selected || c.id === this.hovered
    const label = c.name.toUpperCase()
    const w = textWidth(label) + 4
    const tx = px + 8 - Math.floor(w / 2)
    const ty = py + 17
    ctx.fillStyle = focused ? pal.brand : pal.shades[3]
    ctx.fillRect(tx, ty, w, 9)
    drawText(ctx, label, tx + 2, ty + 2, pal.shades[0])

    if (c.id === this.selected) {
      const lift = Math.floor(now / 300) % 2
      const top = (c.emote ? py - 13 : py) - 6 - lift
      ctx.fillStyle = pal.brand
      ctx.fillRect(px + 5, top, 6, 1)
      ctx.fillRect(px + 6, top + 1, 4, 1)
      ctx.fillRect(px + 7, top + 2, 2, 1)
    }
  }

  private drawCharacter(c: Character, now: number): void {
    const ctx = this.world
    const pal = this.palette
    const { px, py } = this.position(c, now)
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

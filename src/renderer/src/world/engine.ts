import type { AgentInfo } from '../../../shared/types'
import { PALETTES, type Palette } from './palette'
import { drawText, textWidth } from './font'
import { bake, EMOTES, SPRITES, type Emote } from './sprites'
import {
  canStep,
  COLS,
  drawOffice,
  floorTiles,
  gameAt,
  HEIGHT,
  isBriefingScreen,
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
  type GameId,
  type RoomId,
  type Slot
} from './office'

export const CEO_ID = '__ceo'

export type ActionKind =
  | 'idle'
  | 'think'
  | 'tool'
  | 'approval'
  | 'done'
  | 'failed'
  | 'arrive'
  | 'leave'
  | 'meeting'
  | 'game'

export interface WorldAction {
  kind: ActionKind
  tool?: string
  summary?: string
}

export type View =
  { mode: 'map' } | { mode: 'follow' } | { mode: 'play' } | { mode: 'room'; room: RoomId }

export type Facing =
  { kind: 'agent'; info: AgentInfo } | { kind: 'screen' } | { kind: 'game'; game: GameId } | null

export interface WorldCallbacks {
  onAction: (agent: AgentInfo, action: WorldAction) => void
  onRoom: (room: RoomId | null) => void
  onInvite: (agent: AgentInfo, game: GameId | null) => void
}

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
  retargetAt: number
  leaving: boolean
  invite: GameId | null
  inviteUntil: number
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const WALK_SPEED = 5
const RUN_SPEED = 8
const CEO_SPEED = 6
const RUN_AFTER_TILES = 5
const THINK_DEBOUNCE_MS = 1500
const STATION_DWELL_MS = 1000
const ARRIVE_PAUSE_MS = 1200
const SLEEP_AFTER_MS = 60_000
const UNBLOCK_AFTER_MS = 1200
const INVITE_EVERY_MS = 4 * 60_000
const INVITE_LASTS_MS = 90_000
const GAMES: GameId[] = ['pong', 'tetris', 'asteroids', 'pool']
const URGENT: ActionKind[] = ['approval', 'done', 'failed', 'idle', 'meeting', 'game']
const OFF_DUTY: ActionKind[] = ['idle', 'done', 'failed']
const OFF_DUTY_STATUS = ['idle', 'done', 'failed']
const FULL_MAP: Rect = { x: 0, y: 0, w: WIDTH, h: HEIGHT }
const VIEW_W = ROOM_W * TILE
const VIEW_H = ROOM_H * TILE
const DELTA: Record<Dir, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0]
}

const keyOf = (a: WorldAction): string => `${a.kind}|${a.tool ?? ''}|${a.summary ?? ''}`

function roomRect(id: RoomId): Rect {
  const r = room(id)
  return { x: r.cx * ROOM_W * TILE, y: r.cy * ROOM_H * TILE, w: VIEW_W, h: VIEW_H }
}

function facingDir(fromX: number, fromY: number, toX: number, toY: number): Dir {
  if (toX > fromX) return 'right'
  if (toX < fromX) return 'left'
  return toY > fromY ? 'down' : 'up'
}

const CEO_INFO: AgentInfo = {
  id: CEO_ID,
  name: 'CEO',
  role: 'Chief Executive Officer',
  workdir: '',
  model: null,
  sessionId: null,
  status: 'idle',
  running: false,
  tool: null,
  activity: 'Overseeing the crew',
  team: 'engineering',
  parentId: null,
  accent: -1,
  queued: 0
}

export class WorldEngine {
  private view: CanvasRenderingContext2D
  private world: CanvasRenderingContext2D
  private selected: string | null = null
  private hovered: string | null = null
  private chars = new Map<string, Character>()
  private ceo: Character
  private palette: Palette = PALETTES[0]
  private mode: View = { mode: 'map' }
  private cam: Rect = { ...FULL_MAP }
  private shownRoom: RoomId | null | undefined = undefined
  private held: Dir[] = []
  private talking: string | null = null
  private briefing = { active: false, speakingId: null as string | null }
  private nextInviteAt = performance.now() + 60_000 + Math.random() * 60_000
  private raf = 0
  private last = 0

  constructor(
    canvas: HTMLCanvasElement,
    private callbacks: WorldCallbacks
  ) {
    this.view = canvas.getContext('2d')!
    const offscreen = document.createElement('canvas')
    offscreen.width = WIDTH
    offscreen.height = HEIGHT
    this.world = offscreen.getContext('2d')!
    const home = slotsFor('ceo', 'home')[0]
    this.ceo = this.makeCharacter(CEO_INFO, home.x, home.y, performance.now())
    this.ceo.slot = home
    this.chars.set(CEO_ID, this.ceo)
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
    if (view.mode !== 'play') {
      this.held = []
      this.talking = null
    }
  }

  setSelected(id: string | null): void {
    this.selected = id
  }

  setHovered(id: string | null): void {
    this.hovered = id
  }

  setTalking(id: string | null): void {
    this.talking = id
  }

  setBriefing(active: boolean, speakingId: string | null): void {
    this.briefing = { active, speakingId }
  }

  press(dir: Dir): void {
    this.held = [...this.held.filter((d) => d !== dir), dir]
  }

  release(dir: Dir): void {
    this.held = this.held.filter((d) => d !== dir)
  }

  clearInvite(id: string): void {
    const c = this.chars.get(id)
    if (!c?.invite) return
    c.invite = null
    this.callbacks.onInvite(c.info, null)
  }

  inviteOf(id: string): GameId | null {
    return this.chars.get(id)?.invite ?? null
  }

  // What the CEO is facing right now (play mode only).
  facing(): Facing {
    if (!this.playing || this.moving(this.ceo)) return null
    const [dx, dy] = DELTA[this.ceo.dir]
    const tx = this.ceo.x + dx
    const ty = this.ceo.y + dy
    for (const c of this.chars.values()) {
      if (c === this.ceo || c.leaving) continue
      if ((c.x === tx && c.y === ty) || (c.nx === tx && c.ny === ty))
        return { kind: 'agent', info: c.info }
    }
    if (isBriefingScreen(tx, ty)) return { kind: 'screen' }
    const game = gameAt(tx, ty)
    return game ? { kind: 'game', game } : null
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
    return roomAtCell(Math.floor(fx * 3), Math.floor(fy * 3))?.id ?? null
  }

  sync(agents: AgentInfo[]): void {
    const now = performance.now()
    const seen = new Set<string>([CEO_ID])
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
      this.callbacks.onAction(c.info, { kind: 'leave' })
    }
  }

  private get playing(): boolean {
    return this.mode.mode === 'play'
  }

  private makeCharacter(info: AgentInfo, x: number, y: number, now: number): Character {
    return {
      id: info.id,
      name: info.name,
      accent: info.accent,
      info,
      statusSince: now,
      lastChange: now,
      x,
      y,
      nx: x,
      ny: y,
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
      retargetAt: 0,
      leaving: false,
      invite: null,
      inviteUntil: 0
    }
  }

  private spawn(info: AgentInfo, now: number): void {
    const start = info.parentId
      ? slotsFor('lobby', 'entrance')[0]
      : { x: ROOM_W + 2 + (info.accent % 6), y: ROOM_H + 2 }
    const c = this.makeCharacter(info, start.x, start.y, now)
    this.chars.set(info.id, c)
    if (info.parentId) {
      c.dir = 'up'
      c.dwellUntil = now + ARRIVE_PAUSE_MS
      c.action = { kind: 'arrive', key: 'arrive' }
      this.callbacks.onAction(info, { kind: 'arrive' })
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
      for (const [dx, dy] of Object.values(DELTA)) {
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

  // Free tile next to the CEO, closest to the agent, facing the CEO.
  private besideCeo(c: Character): Slot | null {
    const { nx: cx, ny: cy } = this.ceo
    let best: Slot | null = null
    let bestDist = Infinity
    for (const [dx, dy] of Object.values(DELTA)) {
      const x = cx + dx
      const y = cy + dy
      if (!canStep(cx, x, y)) continue
      if (!(c.nx === x && c.ny === y) && this.occupied(x, y, c)) continue
      const dist = Math.abs(c.nx - x) + Math.abs(c.ny - y)
      if (dist < bestDist) {
        bestDist = dist
        best = { x, y, dir: facingDir(x, y, cx, cy), tag: '' }
      }
    }
    return best
  }

  private desired(c: Character): WorldAction {
    const info = c.info
    const offDuty = OFF_DUTY_STATUS.includes(info.status)
    if (offDuty && !info.parentId && this.briefing.active) return { kind: 'meeting' }
    if (offDuty && c.invite) return { kind: 'game', tool: c.invite }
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

  private commit(c: Character, action: WorldAction, now: number): void {
    c.action = { ...action, key: keyOf(action) }
    c.emote = action.kind === 'approval' ? '!' : null
    c.emoteUntil = 0
    c.dwellUntil = now + 600
    let slot: Slot | null = null
    if (action.kind === 'tool') {
      slot = this.pickSlot(c, slotsFor(c.info.team, stationForTool(action.tool!)))
    } else if (action.kind === 'think') {
      slot = this.pickSlot(c, slotsFor(c.info.team, 'think'))
    } else if (action.kind === 'approval') {
      slot = (this.playing && this.besideCeo(c)) || this.pickSlot(c, slotsFor('ceo', 'approval'))
    } else if (action.kind === 'meeting') {
      slot = this.pickSlot(c, slotsFor('briefing', 'meeting'))
    } else if (action.kind === 'game') {
      const spots = slotsFor('hangout', 'fun').filter((s) => s.tag === action.tool)
      slot = this.pickSlot(c, spots)
    }
    if (slot) {
      this.goTo(c, slot)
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
    if (action.kind !== 'game') this.callbacks.onAction(c.info, action)
  }

  private advance(c: Character, dt: number, speed: number): void {
    if (!this.moving(c)) return
    c.progress += dt * speed
    if (c.progress >= 1) {
      c.x = c.nx
      c.y = c.ny
      c.progress = 0
      c.step ^= 1
    }
  }

  private stepPath(c: Character, now: number): void {
    if (this.moving(c) || !c.path.length) return
    const [tx, ty] = c.path[0]
    const blocked = this.occupied(tx, ty, c)
    if (blocked && !c.blockedSince) c.blockedSince = now
    if (!blocked || now - c.blockedSince > UNBLOCK_AFTER_MS) {
      c.blockedSince = 0
      c.path.shift()
      c.dir = facingDir(c.x, c.y, tx, ty)
      c.nx = tx
      c.ny = ty
    }
  }

  private update(dt: number, now: number): void {
    this.updateCeo(dt, now)
    this.maybeInvite(now)
    for (const c of [...this.chars.values()]) {
      if (c === this.ceo) continue

      if (c.invite && now > c.inviteUntil) {
        c.invite = null
        this.callbacks.onInvite(c.info, null)
      }

      if (!c.leaving) {
        const want = this.desired(c)
        const key = keyOf(want)
        if (key !== c.action.key) {
          const urgent = URGENT.includes(want.kind) && c.action.kind !== 'arrive'
          const thinkingTooSoon = want.kind === 'think' && now - c.statusSince < THINK_DEBOUNCE_MS
          if (urgent || (!thinkingTooSoon && now >= c.dwellUntil)) this.commit(c, want, now)
        }
      }

      if (c.action.kind === 'approval' && this.playing && now > c.retargetAt) {
        c.retargetAt = now + 400
        const next = this.besideCeo(c)
        const adjacent = Math.abs(c.nx - this.ceo.nx) + Math.abs(c.ny - this.ceo.ny) === 1
        if (!adjacent && next && (next.x !== c.slot?.x || next.y !== c.slot?.y)) this.goTo(c, next)
      }

      this.advance(c, dt, c.path.length >= RUN_AFTER_TILES ? RUN_SPEED : WALK_SPEED)

      if (c.id === this.talking) {
        if (!this.moving(c)) c.dir = facingDir(c.x, c.y, this.ceo.x, this.ceo.y)
        continue
      }

      this.stepPath(c, now)

      if (!this.moving(c) && !c.path.length && !c.arrived) {
        c.arrived = true
        if (c.slot) c.dir = c.slot.dir
        if (c.leaving) {
          this.chars.delete(c.id)
          continue
        }
        c.dwellUntil = Math.max(c.dwellUntil, now + STATION_DWELL_MS)
        if (c.action.kind === 'think') c.emote = '…'
        if (c.action.kind === 'approval' && this.playing) {
          c.dir = facingDir(c.x, c.y, this.ceo.x, this.ceo.y)
        }
        if (OFF_DUTY.includes(c.action.kind)) c.funUntil = now + 6000 + Math.random() * 8000
      }

      if (c.action.kind === 'meeting') {
        c.emote = c.arrived && c.id === this.briefing.speakingId ? '…' : null
      }

      if (!c.leaving && OFF_DUTY.includes(c.action.kind)) this.hangOut(c, now)
      if (c.emote && c.emoteUntil && now > c.emoteUntil) {
        c.emote = null
        c.emoteUntil = 0
      }
    }
  }

  private updateCeo(dt: number, now: number): void {
    const c = this.ceo
    this.advance(c, dt, this.playing ? CEO_SPEED : RUN_SPEED)
    if (this.moving(c)) return
    if (this.playing) {
      c.path = []
      const dir = this.held[this.held.length - 1]
      if (!dir || this.talking) return
      c.dir = dir
      const [dx, dy] = DELTA[dir]
      const tx = c.x + dx
      const ty = c.y + dy
      if (canStep(c.x, tx, ty) && !this.occupied(tx, ty, c)) {
        c.nx = tx
        c.ny = ty
      }
      return
    }
    const home = slotsFor('ceo', 'home')[0]
    if (c.path.length) this.stepPath(c, now)
    else if (c.x !== home.x || c.y !== home.y) c.path = this.findPath(c, home.x, home.y)
    else c.dir = home.dir
  }

  private maybeInvite(now: number): void {
    if (now < this.nextInviteAt) return
    this.nextInviteAt = now + INVITE_EVERY_MS * (0.75 + Math.random() * 0.5)
    const crew = [...this.chars.values()].filter(
      (c) =>
        c !== this.ceo &&
        !c.leaving &&
        !c.info.parentId &&
        c.info.status !== 'waiting_approval' &&
        c.action.kind !== 'meeting'
    )
    if (!crew.length || crew.some((c) => c.invite)) return
    const c = crew[Math.floor(Math.random() * crew.length)]
    c.invite = GAMES[Math.floor(Math.random() * GAMES.length)]
    c.inviteUntil = now + INVITE_LASTS_MS
    this.callbacks.onInvite(c.info, c.invite)
  }

  private hangOut(c: Character, now: number): void {
    if (now - c.lastChange > SLEEP_AFTER_MS && c.arrived && !c.invite) {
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
      if (c === this.ceo) continue
      const busy = !OFF_DUTY.includes(c.action.kind)
      const bestBusy = best && !OFF_DUTY.includes(best.action.kind)
      if (!best || (busy && !bestBusy) || (busy === bestBusy && c.statusSince > best.statusSince))
        best = c
    }
    const target = best ?? this.ceo
    return roomAtTile(target.nx, target.ny).id
  }

  private cameraGoal(): { rect: Rect; room: RoomId | null } {
    switch (this.mode.mode) {
      case 'map':
        return { rect: FULL_MAP, room: null }
      case 'room':
        return { rect: roomRect(this.mode.room), room: this.mode.room }
      case 'follow': {
        const id = this.focusRoom()
        return { rect: roomRect(id), room: id }
      }
      case 'play': {
        const { px, py } = this.position(this.ceo)
        const x = Math.min(Math.max(px + 8 - VIEW_W / 2, 0), WIDTH - VIEW_W)
        const y = Math.min(Math.max(py + 12 - VIEW_H / 2, 0), HEIGHT - VIEW_H)
        return {
          rect: { x, y, w: VIEW_W, h: VIEW_H },
          room: roomAtTile(this.ceo.nx, this.ceo.ny).id
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const { rect: goal, room: target } = this.cameraGoal()
    if (target !== this.shownRoom) {
      this.shownRoom = target
      this.callbacks.onRoom(target)
    }
    const k = 1 - Math.exp(-dt * (this.playing ? 12 : 9))
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      this.cam[key] += (goal[key] - this.cam[key]) * k
      if (Math.abs(goal[key] - this.cam[key]) < 0.3) this.cam[key] = goal[key]
    }
  }

  private draw(now: number): void {
    const ctx = this.world
    const pal = this.palette
    const active = new Map<string, number>()
    const bump = (tag: string): void => {
      active.set(tag, (active.get(tag) ?? 0) + 1)
    }
    if (this.briefing.active) bump('briefing:screen')
    for (const c of this.chars.values()) {
      if (!c.arrived || !c.slot?.tag) continue
      if (['tool', 'game', ...OFF_DUTY].includes(c.action.kind)) bump(c.slot.tag)
    }
    drawOffice(ctx, pal, now, active)

    const sorted = [...this.chars.values()].sort(
      (a, b) => a.y + (a.ny - a.y) * a.progress - (b.y + (b.ny - b.y) * b.progress)
    )
    for (const c of sorted) this.drawCharacter(c, now)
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
    const working = c.arrived && (c.action.kind === 'tool' || c.action.kind === 'game')
    const bob = working && Math.floor(now / 250) % 2 ? -1 : 0
    return {
      px: Math.round((c.x + (c.nx - c.x) * c.progress) * TILE),
      py: Math.round((c.y + (c.ny - c.y) * c.progress) * TILE) - 4 + bob
    }
  }

  private emoteOf(c: Character): Emote | null {
    return c.emote ?? (c.invite ? '♥' : null)
  }

  private drawTag(c: Character, now: number): void {
    const ctx = this.world
    const pal = this.palette
    const { px, py } = this.position(c, now)
    const isCeo = c === this.ceo
    const focused = c.id === this.selected || c.id === this.hovered
    const label = c.name.toUpperCase()
    const w = textWidth(label) + 4
    const tx = px + 8 - Math.floor(w / 2)
    const ty = py + 17
    ctx.fillStyle = isCeo ? pal.boss : focused ? pal.brand : pal.shades[3]
    ctx.fillRect(tx, ty, w, 9)
    drawText(ctx, label, tx + 2, ty + 2, isCeo ? pal.shades[3] : pal.shades[0])

    if (c.id === this.selected) {
      const lift = Math.floor(now / 300) % 2
      const top = (this.emoteOf(c) ? py - 14 : py) - 6 - lift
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
    const isCeo = c === this.ceo
    const accent = isCeo ? pal.ceo : pal.accents[c.accent % pal.accents.length]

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

    if (isCeo) {
      ctx.fillStyle = pal.boss
      ctx.fillRect(px + 5, py, 6, 1)
      ctx.fillRect(px + 5, py - 1, 1, 1)
      ctx.fillRect(px + 7, py - 1, 2, 1)
      ctx.fillRect(px + 10, py - 1, 1, 1)
    }

    const emote = this.emoteOf(c)
    if (emote) {
      const lift = (emote === '!' || emote === '♥') && Math.floor(now / 200) % 2 ? 1 : 0
      const bx = px + 1
      const by = py - 14 - lift
      ctx.drawImage(bake('bubble', SPRITES.bubble, pal), bx, by)
      ctx.drawImage(bake(`emote${emote}`, EMOTES[emote], pal), bx + 3, by + 1)
    }
  }
}

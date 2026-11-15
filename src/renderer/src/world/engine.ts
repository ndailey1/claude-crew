import {
  CEO_ID,
  GUIDE_ID,
  type AgentInfo,
  type OfficeLayout,
  type RoomSpec,
  type VisitReason
} from '../../../shared/types'
import { PALETTES, type Palette } from './palette'
import type { Weather } from './ambience'
import { drawText, textWidth } from './font'
import { bake, EMOTES, FIGURES, lookOf, SPRITES, type Emote } from './sprites'
import {
  Office,
  stationForTool,
  TILE,
  type Dir,
  type GameId,
  type RoomId,
  type Slot
} from './office'

// The Owner: the user's own character, the one the arrow keys walk. Not an agent.
export const OWNER_ID = '__owner'

export type ActionKind =
  | 'idle'
  | 'think'
  | 'tool'
  // Waiting for the Owner's approval: 'ask' where they are, 'approval' walked over to the Owner.
  | 'ask'
  | 'approval'
  | 'done'
  | 'failed'
  | 'arrive'
  | 'leave'
  | 'meeting'
  | 'game'
  | 'visit'
  // A held queue (restart, plan, rollout step, usage limit) or waiting for a run slot: each
  // sits at its desk with its own bubble.
  | 'paused'
  | 'slot'

export interface WorldAction {
  kind: ActionKind
  tool?: string
  summary?: string
  // A command's description, as the teammate wrote it (see ToolRef).
  about?: string
}

export type View =
  | { mode: 'map' }
  | { mode: 'follow' }
  | { mode: 'play' }
  | { mode: 'build' }
  | { mode: 'free' }
  | { mode: 'agent'; id: string }
  | { mode: 'room'; room: RoomId }

export type Facing =
  { kind: 'agent'; info: AgentInfo } | { kind: 'screen' } | { kind: 'game'; game: GameId } | null

// A piece of furniture on the map: clicking some of them opens a part of the app.
export interface Thing {
  room: RoomSpec
  type: string
  game: GameId | null
}

// A bit of smoke over a teammate, in world pixels and pixels per second.
interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  gravity: number
  color: string
  born: number
  life: number
}

export interface BuildOverlay {
  rooms: RoomSpec[]
  selected: string | null
  // Why the selected room can't stay where it is being dragged, if it can't.
  invalid: string | null
}

export interface WorldCallbacks {
  onAction: (agent: AgentInfo, action: WorldAction) => void
  onRoom: (room: { id: RoomId; name: string } | null) => void
  onInvite: (agent: AgentInfo, game: GameId | null) => void
  // The Owner walked into a wall or someone (play mode).
  onBump?: () => void
}

// A trip to another agent to talk (a job handed over, a report back, a message).
interface Visit {
  to: string
  why: VisitReason
  at: number
  // When they set off, and when they stop talking once there (0 until then).
  started: number
  talkUntil: number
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
  deskIndex: number
  visits: Visit[]
  // Tiles per second for the current trip, picked when the trip starts.
  speed: number
  // When they last walked over to the Owner for an approval.
  walkedForApproval: number
  // Offsets the working bob so a room full of people doesn't bob in unison.
  phase: number
}

interface Camera {
  cx: number
  cy: number
  z: number
}

// Tiles per second.
const WALK_SPEED = 6.5
const RUN_SPEED = 10
const SPRINT_SPEED = 14
const OWNER_SPEED = 7.5
const RUN_AFTER_TILES = 5
const THINK_DEBOUNCE_MS = 1500
const STATION_DWELL_MS = 1000
const ARRIVE_PAUSE_MS = 1200
const SLEEP_AFTER_MS = 60_000
const UNBLOCK_AFTER_MS = 1200
// Games are a rare break, not a nag: the first ask comes after a good while, then well apart.
const INVITE_EVERY_MS = 45 * 60_000
const INVITE_LASTS_MS = 90_000
// A visit waits at most this long to start, talks this long once there, and gives up after
// VISIT_MAX_MS in all (a target that keeps walking away).
const VISIT_STALE_MS = 20_000
const VISIT_TALK_MS = 3000
const VISIT_MAX_MS = 20_000
const MAX_VISITS = 3
// Everything about a layout except room names.
const layoutShape = (l: OfficeLayout): string =>
  JSON.stringify(l.rooms.map((r) => [r.id, r.kind, r.x, r.y, r.w, r.h, r.owner, r.seats]))
const PLAY_VIEW_TILES = { w: 14, h: 10 }
// Close-up cameras never zoom past this many CSS pixels per world pixel, and always keep
// at least this many tiles in view, so a big window shows more office, not bigger sprites.
const MAX_CSS_ZOOM = 4
const MIN_VIEW_TILES = { w: 20, h: 13 }
// Map view shows this many tiles of grounds around the building, and never zooms out past
// one CSS pixel per world pixel (16px characters stay 16px tall); a building too big for
// that is shown in part, centred on whoever is busy, and can be dragged around.
const MAP_EDGE_TILES = 1.5
const MIN_MAP_CSS = 1
// Close-up cameras stop this many tiles of grounds past the building's edge.
const CLOSE_EDGE_TILES = 2
const FOLLOW_HOLD_MS = 4000
const EMPTY_ROOM_DIM = 0.3
const HALL_DIM = 0.12
const BOB_MS = 300
const MIN_LABEL_CSS = 60
const BUSY_STATUS = ['running_tool', 'thinking', 'waiting_approval']
// Someone waiting for an approval asks from where they are, with a "!". Only when it has waited
// this long do they walk over to the Owner, and then not again for a while, so nobody runs
// back and forth for every approval.
const APPROVAL_WALK_AFTER_MS = 45_000
const APPROVAL_WALK_EVERY_MS = 10 * 60_000
// Frame interval when nothing is moving; the furniture animations still tick at this rate.
const CALM_FRAME_MS = 50
const BUILD_PANEL_CSS = 270
const GAMES: GameId[] = ['pong', 'tetris', 'asteroids', 'pool']
const URGENT: ActionKind[] = [
  'ask',
  'approval',
  'done',
  'failed',
  'idle',
  'meeting',
  'game',
  'visit',
  'paused',
  'slot'
]
// A failed manager stays put with its red "?" until its next task, instead of hanging out.
const OFF_DUTY: ActionKind[] = ['idle', 'done']
// Who sits at the desk, and the bubble it shows.
const AT_DESK: Partial<Record<ActionKind, Emote>> = {
  paused: '‖',
  slot: '⌛'
}
const OFF_DUTY_STATUS = ['idle', 'done', 'failed']
const DELTA: Record<Dir, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0]
}

const keyOf = (a: WorldAction): string => `${a.kind}|${a.tool ?? ''}|${a.summary ?? ''}`

// Bright fills (yellows, teals) take dark text; the rest take light.
function isLight(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 0.52 * 255
}

function facingDir(fromX: number, fromY: number, toX: number, toY: number): Dir {
  if (toX > fromX) return 'right'
  if (toX < fromX) return 'left'
  return toY > fromY ? 'down' : 'up'
}

const OWNER_INFO: AgentInfo = {
  id: OWNER_ID,
  name: 'You',
  role: 'Owner',
  workdir: '',
  model: null,
  sessionId: null,
  status: 'idle',
  running: false,
  tool: null,
  activity: 'In the office',
  team: 'product',
  parentId: null,
  accent: -1,
  queued: 0,
  kind: 'manager'
}

export class WorldEngine {
  private view: CanvasRenderingContext2D
  private world: CanvasRenderingContext2D
  private office: Office
  private selected: string | null = null
  private hovered: string | null = null
  private chars = new Map<string, Character>()
  private owner: Character
  private palette: Palette = PALETTES[0]
  private mode: View = { mode: 'map' }
  private cam: Camera = { cx: 0, cy: 0, z: 1 }
  private camReady = false
  private freeCam: Camera | null = null
  private zoomScale = 1
  private layoutShape = ''
  private shownRoom: RoomId | null | undefined = undefined
  private held: Dir[] = []
  private bumpedAt = 0
  private talking: string | null = null
  private briefing = { active: false, speakingId: null as string | null }
  private build: BuildOverlay | null = null
  private nextInviteAt = performance.now() + 25 * 60_000 + Math.random() * 15 * 60_000
  private dpr = window.devicePixelRatio || 1
  private avail = { w: 0, h: 0 }
  private raf = 0
  private last = 0
  // Floors, walls and resting furniture, repainted only when the layout or palette changes.
  private floor: CanvasRenderingContext2D
  private floorDirty = true
  // Follow mode sticks with a room for a while before cutting to another.
  private followRoom: RoomId | null = null
  private followSince = 0
  // The camera eases after a mode change, then locks onto a walking target.
  private catchUp = true
  private settled = false
  private wakeUntil = 0
  private particles: Particle[] = []
  private ambience: { weather: Weather; on: boolean } = {
    weather: 'clear',
    on: true
  }
  // Steps done and in all, for the teammates with a checklist to follow (see setProgress).
  private bars = new Map<string, [number, number]>()
  // Standing hand-offs (who passes finished work to whom), drawn on the map view.
  private pipes: { from: string; to: string }[] = []
  private roomDim = new Map<RoomId, number>()
  private dimAt = 0
  // Guided tour: the CEO walks to this room instead of its desk when it has nothing to do
  // (see guideTo).
  private guideRoom: RoomId | null = null
  private guideSpot: Slot | null = null
  private lawnFor: { pal: Palette; pattern: CanvasPattern } | null = null

  constructor(
    canvas: HTMLCanvasElement,
    private callbacks: WorldCallbacks,
    layout: OfficeLayout
  ) {
    this.view = canvas.getContext('2d')!
    this.world = document.createElement('canvas').getContext('2d')!
    this.floor = document.createElement('canvas').getContext('2d')!
    this.layoutShape = layoutShape(layout)
    this.office = new Office(layout)
    this.sizeWorld()
    const home = this.ownerHome()
    this.owner = this.makeCharacter(OWNER_INFO, home.x, home.y, performance.now())
    this.owner.slot = home
    this.chars.set(OWNER_ID, this.owner)
  }

  // The Owner's desk in the CEO office (older hand-made layouts fall back to the CEO's, and a
  // layout without any CEO spot to the lobby door or the first floor tile there is).
  private ownerHome(): Slot {
    const found =
      this.office.slots('ceo', 'owner')[0] ??
      this.office.slots('ceo', 'home')[0] ??
      this.office.slots('lobby', 'entrance')[0]
    if (found) return found
    for (let y = 0; y < this.office.rows; y++)
      for (let x = 0; x < this.office.cols; x++)
        if (this.office.isWalkable(x, y)) return { x, y, dir: 'down', tag: 'owner:fallback' }
    return { x: 0, y: 0, dir: 'down', tag: 'owner:fallback' }
  }

  get canvas(): HTMLCanvasElement {
    return this.view.canvas
  }

  start(): void {
    const frame = (t: number): void => {
      this.raf = requestAnimationFrame(frame)
      const now = performance.now()
      // Moving the window to a screen with another pixel ratio changes no CSS size, so no
      // ResizeObserver fires; catch the ratio change itself.
      if ((window.devicePixelRatio || 1) !== this.dpr) this.resize(this.avail.w, this.avail.h)
      // Nothing walking and the camera at rest: ~20 fps is plenty for blinking furniture.
      if (this.calm(now) && t - this.last < CALM_FRAME_MS) return
      const dt = Math.min((t - (this.last || t)) / 1000, 0.05)
      this.last = t
      this.update(dt, now)
      this.updateCamera(dt, now)
      this.draw(now)
    }
    this.raf = requestAnimationFrame(frame)
  }

  stop(): void {
    cancelAnimationFrame(this.raf)
  }

  private calm(now: number): boolean {
    if (!this.settled || this.held.length || now < this.wakeUntil || this.particles.length)
      return false
    for (const c of this.chars.values()) if (this.moving(c) || c.path.length) return false
    return true
  }

  // The weather to draw over the office (see ambience.ts); `on` false leaves the map clear. The
  // map is always in daylight.
  setAmbience(weather: Weather, on = true): void {
    this.ambience = { weather, on }
    this.wake()
  }

  // Clouds as slow shadows and rain as streaks, both over a grey cast. Drawn over the office and
  // under its labels. Building the office is done without them.
  private drawAmbience(now: number): void {
    const { weather, on } = this.ambience
    if (!on || this.mode.mode === 'build') return
    const v = this.view
    const w = v.canvas.width
    const h = v.canvas.height
    if (weather === 'clear') return
    v.fillStyle = `rgba(52, 62, 84, ${weather === 'rain' ? 0.2 : 0.12})`
    v.fillRect(0, 0, w, h)
    // Still for anyone who asked their computer for less motion.
    const t = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : now / 1000
    if (weather === 'cloudy') {
      v.fillStyle = 'rgba(18, 24, 48, 0.1)'
      for (let i = 0; i < 4; i++) {
        const r = (0.16 + (i % 2) * 0.07) * w
        const x = ((t * 9 * this.dpr * (1 + i * 0.25) + (i * w) / 3) % (w + 2 * r)) - r
        v.beginPath()
        v.ellipse(x, ((i * 0.27 + 0.14) % 1) * h, r, r * 0.42, 0, 0, Math.PI * 2)
        v.fill()
      }
      return
    }
    v.fillStyle = 'rgba(196, 214, 255, 0.5)'
    const len = 9 * this.dpr
    for (let i = 0; i < 110; i++) {
      // The same scatter every frame, sliding down and a little to the left.
      const x = (((i * 7919) % 1000) / 1000) * w - t * 60 * this.dpr
      const y = (((i * 104729) % 1000) / 1000) * h + t * 420 * this.dpr
      const rx = ((x % w) + w) % w
      v.fillRect(Math.round(rx), Math.round(y % h), this.dpr, len)
    }
  }

  // Standing hand-offs between teammates: a dotted line from one's room to the other's on the
  // map view, marching while the one passing work on is busy.
  setPipelines(pipes: { from: string; to: string }[]): void {
    this.pipes = pipes
    this.wake()
  }

  // How far each teammate is through its checklist: a small bar over its head.
  setProgress(bars: Record<string, [number, number]>): void {
    this.bars = new Map(Object.entries(bars))
    this.wake()
  }

  // A puff of smoke over a teammate whose task failed. Left out for anyone who asked their
  // computer for less motion.
  private smoke(c: Character, now: number): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const pal = this.palette
    const { px, py } = this.position(c, now)
    const colors = [pal.metal, pal.wallDark, pal.facadeDark]
    for (let i = 0; i < 9; i++) {
      const side = Math.random() * 2 - 1
      this.particles.push({
        x: px + 8 + side * 3,
        y: py,
        vx: side * 7,
        vy: -(8 + Math.random() * 12),
        gravity: 0,
        color: colors[i % colors.length],
        born: now,
        life: 1300 + Math.random() * 600
      })
    }
  }

  private updateParticles(dt: number, now: number): void {
    if (!this.particles.length) return
    this.particles = this.particles.filter((p) => now - p.born < p.life)
    for (const p of this.particles) {
      p.vy += p.gravity * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
  }

  private drawParticles(): void {
    const ctx = this.world
    for (const p of this.particles) {
      ctx.fillStyle = p.color
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2)
    }
  }

  // Full frame rate for a moment after any input, so hover, zoom and pan feel immediate.
  private wake(): void {
    this.wakeUntil = performance.now() + 400
  }

  setPalette(palette: Palette): void {
    if (palette !== this.palette) this.floorDirty = true
    this.palette = palette
    this.wake()
  }

  setView(view: View): void {
    const was = this.mode
    if (view.mode === 'free') this.freeCam ??= { ...this.cam }
    else this.freeCam = null
    const sameTarget =
      was.mode === view.mode && (view.mode !== 'agent' || (was as { id: string }).id === view.id)
    if (!sameTarget) {
      if (view.mode === 'agent' || view.mode === 'play') this.zoomScale = 1
      if (view.mode === 'follow') this.followRoom = null
      this.catchUp = true
    }
    this.mode = view
    if (view.mode !== 'play') {
      this.held = []
      this.talking = null
    }
    this.wake()
  }

  setSelected(id: string | null): void {
    this.selected = id
    this.wake()
  }

  setHovered(id: string | null): void {
    if (id !== this.hovered) this.wake()
    this.hovered = id
  }

  setTalking(id: string | null): void {
    this.talking = id
  }

  setBriefing(active: boolean, speakingId: string | null): void {
    this.briefing = { active, speakingId }
  }

  setBuild(overlay: BuildOverlay | null): void {
    this.build = overlay
    this.wake()
  }

  private sizeWorld(): void {
    for (const ctx of [this.world, this.floor]) {
      ctx.canvas.width = this.office.bounds.w
      ctx.canvas.height = this.office.bounds.h
    }
    this.floorDirty = true
    this.roomDim.clear()
  }

  // Rebuilds the office; everyone is moved somewhere valid and re-plans their route.
  setLayout(layout: OfficeLayout): void {
    // A rename (same geometry) only relabels rooms; nobody needs to stop and re-plan.
    const shape = layoutShape(layout)
    const renameOnly = shape === this.layoutShape
    this.layoutShape = shape
    this.office = new Office(layout)
    this.wake()
    if (renameOnly) return
    this.sizeWorld()
    this.followRoom = null
    const free = this.office.floorTiles('hangout')
    let next = 0
    for (const c of this.chars.values()) {
      Object.assign(c, { path: [], progress: 0, slot: null, arrived: true, dwellUntil: 0 })
      c.action = { ...c.action, key: '' }
      if (c === this.owner) {
        const home = this.ownerHome()
        Object.assign(c, { x: home.x, y: home.y, nx: home.x, ny: home.y, slot: home })
      } else if (!this.office.isWalkable(c.x, c.y)) {
        const [x, y] = free[next++ % free.length]
        Object.assign(c, { x, y, nx: x, ny: y })
      } else {
        c.nx = c.x
        c.ny = c.y
      }
    }
    if (this.guideRoom) this.guideTo(this.guideRoom)
  }

  // Guided tour: sends the CEO to the open floor nearest the middle of a room, or back to its
  // desk (null), whenever it has no work of its own; a working CEO keeps to its desk.
  guideTo(room: RoomId | null): void {
    this.guideRoom = room
    const r = room ? this.office.room(room)?.spec : undefined
    const ceo = this.chars.get(CEO_ID)
    let spot: Slot | null = null
    if (r) {
      const cx = r.x + r.w / 2
      const cy = r.y + r.h / 2
      let best = Infinity
      for (const [x, y] of this.office.floorTiles(r.id)) {
        const d = Math.abs(x + 0.5 - cx) + Math.abs(y + 0.5 - cy)
        if (d < best && !this.occupied(x, y, ceo)) {
          best = d
          spot = { x, y, dir: 'down', tag: '' }
        }
      }
    }
    this.guideSpot = spot
    if (ceo && OFF_DUTY.includes(ceo.action.kind)) this.goTo(ceo, this.ceoSpot(ceo))
    this.wake()
  }

  // Where the CEO stands when it isn't out on an errand: the tour's spot, else its desk.
  private ceoSpot(c: Character): Slot {
    return this.guideSpot ?? this.pickSlot(c, this.office.slots('ceo', 'home'))
  }

  press(dir: Dir): void {
    this.held = [...this.held.filter((d) => d !== dir), dir]
    this.wake()
  }

  release(dir: Dir): void {
    this.held = this.held.filter((d) => d !== dir)
  }

  clearInvite(id: string): void {
    const c = this.chars.get(id)
    if (!c?.invite) return
    c.invite = null
    // "Later" (or a game played) means no more asking for a good while.
    this.nextInviteAt = performance.now() + INVITE_EVERY_MS
    this.callbacks.onInvite(c.info, null)
  }

  // Someone went to talk to someone else: they walk over, talk for a moment and go back.
  // Background staff stay at their desks, and nobody walks to themselves.
  visit(fromId: string, toId: string, why: VisitReason): void {
    const c = this.chars.get(fromId)
    const target = this.chars.get(toId)
    if (!c || !target || c === target || c.leaving || c.info.parentId) return
    const queued = c.visits.filter((v) => v.to !== toId || v.started)
    c.visits = [...queued, { to: toId, why, at: performance.now(), started: 0, talkUntil: 0 }]
    c.visits = c.visits.slice(-MAX_VISITS)
    this.wake()
  }

  // The visit someone should be on now, dropping the ones that are over, stale or whose
  // target has gone.
  private currentVisit(c: Character, now: number): Visit | null {
    c.visits = c.visits.filter((v) => {
      const target = this.chars.get(v.to)
      if (!target || target.leaving) return false
      if (v.talkUntil) return now < v.talkUntil
      return v.started ? now - v.started < VISIT_MAX_MS : now - v.at < VISIT_STALE_MS
    })
    return c.visits[0] ?? null
  }

  inviteOf(id: string): GameId | null {
    return this.chars.get(id)?.invite ?? null
  }

  // What a character is doing on the map and the bubble it shows (for the checks).
  stateOf(id: string): { action: ActionKind; emote: Emote | null; room: RoomId | null } | null {
    const c = this.chars.get(id)
    return c ? { action: c.action.kind, emote: this.emoteOf(c), room: this.roomOf(c) } : null
  }

  // What the Owner is facing right now (play mode only).
  facing(): Facing {
    if (!this.playing || this.moving(this.owner)) return null
    const [dx, dy] = DELTA[this.owner.dir]
    const tx = this.owner.x + dx
    const ty = this.owner.y + dy
    for (const c of this.chars.values()) {
      if (c === this.owner || c.leaving) continue
      if ((c.x === tx && c.y === ty) || (c.nx === tx && c.ny === ty))
        return { kind: 'agent', info: c.info }
    }
    if (this.office.isBriefingScreen(tx, ty)) return { kind: 'screen' }
    const game = this.office.gameAt(tx, ty)
    return game ? { kind: 'game', game } : null
  }

  // The canvas fills the stage; the camera decides what's visible.
  resize(availW: number, availH: number): { width: number; height: number } {
    this.avail = { w: availW, h: availH }
    this.dpr = window.devicePixelRatio || 1
    const width = Math.max(1, Math.floor(availW))
    const height = Math.max(1, Math.floor(availH))
    this.view.canvas.width = Math.round(width * this.dpr)
    this.view.canvas.height = Math.round(height * this.dpr)
    this.camReady = false
    this.wake()
    return { width, height }
  }

  // Scroll zoom: around the followed character in agent/play views, around the pointer otherwise.
  zoom(fx: number, fy: number, factor: number): void {
    this.wake()
    if (this.mode.mode === 'agent' || this.mode.mode === 'play') {
      // Accumulates freely; the camera rounds the result to whole device pixels per pixel.
      this.zoomScale = Math.min(3, Math.max(0.3, this.zoomScale * factor))
      return
    }
    if (this.mode.mode !== 'free' || !this.freeCam) return
    const { sx, sy, sw, sh } = this.source()
    const wx = sx + fx * sw
    const wy = sy + fy * sh
    const z = Math.min(this.maxZoom(), Math.max(this.minZoom(), this.freeCam.z * factor))
    const devW = this.view.canvas.width
    const devH = this.view.canvas.height
    this.freeCam = { cx: wx - (fx - 0.5) * (devW / z), cy: wy - (fy - 0.5) * (devH / z), z }
    this.cam = { ...this.freeCam }
  }

  // Drag-to-pan in the free camera, in CSS pixels.
  pan(dx: number, dy: number): void {
    if (!this.freeCam) return
    this.wake()
    const k = this.dpr / this.freeCam.z
    const { x, y, w, h } = this.office.bounds
    this.freeCam = {
      ...this.freeCam,
      cx: Math.min(Math.max(this.freeCam.cx - dx * k, x), x + w),
      cy: Math.min(Math.max(this.freeCam.cy - dy * k, y), y + h)
    }
    this.cam = { ...this.freeCam }
  }

  private minZoom(): number {
    return this.fit(this.office.width, this.office.height) * 0.6
  }

  private maxZoom(): number {
    return 8 * this.dpr
  }

  // Converts a point on the canvas (0..1) to world tile coordinates.
  tileAt(fx: number, fy: number): { x: number; y: number } {
    const { sx, sy, sw, sh } = this.source()
    return { x: (sx + fx * sw) / TILE, y: (sy + fy * sh) / TILE }
  }

  characterAt(fx: number, fy: number): AgentInfo | null {
    const { sx, sy, sw, sh } = this.source()
    const wx = sx + fx * sw
    const wy = sy + fy * sh
    let hit: Character | null = null
    for (const c of this.chars.values()) {
      const { px, py } = this.position(c)
      if (wx >= px && wx < px + TILE && wy >= py && wy < py + TILE + 8) {
        if (!hit || this.position(hit).py < py) hit = c
      }
    }
    return hit?.info ?? null
  }

  // The furniture under a point on the canvas (0..1), and the game it is, if any.
  thingAt(fx: number, fy: number): Thing | null {
    const { x, y } = this.tileAt(fx, fy)
    const tx = Math.floor(x)
    const ty = Math.floor(y)
    const item = this.office.itemAt(tx, ty)
    return item && { ...item, game: this.office.gameAt(tx, ty) }
  }

  roomAtPoint(fx: number, fy: number): RoomId | null {
    const { x, y } = this.tileAt(fx, fy)
    return this.office.roomAt(Math.floor(x), Math.floor(y))?.spec.id ?? null
  }

  sync(agents: AgentInfo[]): void {
    const now = performance.now()
    const seen = new Set<string>([OWNER_ID])
    agents.forEach((info) => {
      seen.add(info.id)
      const existing = this.chars.get(info.id)
      if (existing) {
        if (existing.info.status !== info.status || existing.info.tool?.name !== info.tool?.name) {
          existing.statusSince = now
          existing.lastChange = now
        }
        // A failed task puffs smoke (a finished one shows its check mark bubble).
        if (existing.info.status !== info.status && info.status === 'failed')
          this.smoke(existing, now)
        existing.info = info
        existing.name = info.name
        existing.accent = info.accent
      } else {
        this.spawn(info, now)
      }
    })
    for (const c of this.chars.values()) {
      if (seen.has(c.id) || c.leaving) continue
      if (!c.info.parentId) {
        // A manager removed from the crew: its game invitation goes with it.
        c.invite = null
        this.callbacks.onInvite(c.info, null)
        this.chars.delete(c.id)
        continue
      }
      c.leaving = true
      this.goTo(c, this.pickSlot(c, this.office.slots('lobby', 'entrance')))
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
      walkedForApproval: -Infinity,
      leaving: false,
      invite: null,
      inviteUntil: 0,
      deskIndex: 0,
      visits: [],
      speed: WALK_SPEED,
      phase: Math.random() * BOB_MS * 2
    }
  }

  // Managers work in their private office; their staff and contractors work there too.
  // Without an office, the team's commons room is used. The CEO has the CEO office.
  private workRoom(info: AgentInfo): RoomId {
    if (info.id === CEO_ID) return 'ceo'
    if (info.id === GUIDE_ID) return 'lobby'
    const owner = info.kind === 'manager' ? info.id : (info.parentId ?? info.id)
    return this.office.officeOf(owner)?.spec.id ?? info.team
  }

  private deskSlot(c: Character): Slot | null {
    const desks = this.office.slots(this.workRoom(c.info), 'desk')
    return desks.find((s) => s.tag.endsWith(`:desk:${c.deskIndex}`)) ?? null
  }

  private spawn(info: AgentInfo, now: number): void {
    // Lowest desk no sibling is using, so a leaver's desk is reused instead of doubling up.
    const taken = new Set(
      [...this.chars.values()]
        .filter((o) => o.info.kind === 'staff' && o.info.parentId === info.parentId)
        .map((o) => o.deskIndex)
    )
    let deskIndex = 0
    while (taken.has(deskIndex)) deskIndex++
    let start: { x: number; y: number }
    if (info.id === CEO_ID) start = this.office.slots('ceo', 'home')[0]
    else if (info.id === GUIDE_ID) start = this.office.slots('lobby', 'home')[0]
    else if (info.kind === 'staff') {
      const probe = { info, deskIndex } as Character
      start = this.deskSlot(probe) ?? this.office.slots(this.workRoom(info), 'think')[0]
    } else if (info.parentId) start = this.office.slots('lobby', 'entrance')[0]
    else {
      const tiles = this.office.floorTiles('hangout').filter(([x, y]) => !this.occupied(x, y))
      const [x, y] = tiles[(Math.max(0, info.accent) * 7) % tiles.length]
      start = { x, y }
    }
    const c = this.makeCharacter(info, start.x, start.y, now)
    c.deskIndex = deskIndex
    this.chars.set(info.id, c)
    if (info.kind === 'staff' || info.id === CEO_ID) c.dir = 'up'
    else if (info.id === GUIDE_ID) c.dir = 'down'
    else if (info.parentId) {
      c.dir = 'up'
      c.dwellUntil = now + ARRIVE_PAUSE_MS
      c.action = { kind: 'arrive', key: 'arrive' }
      this.callbacks.onAction(info, { kind: 'arrive' })
    }
  }

  private moving(c: Character): boolean {
    return c.nx !== c.x || c.ny !== c.y
  }

  private occupied(x: number, y: number, self?: Character): boolean {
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
    const cols = this.office.cols
    const idx = (x: number, y: number): number => y * cols + x
    const prev = new Map<number, number>([[idx(sx, sy), -1]])
    const queue: [number, number][] = [[sx, sy]]
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head]
      if (x === gx && y === gy) break
      for (const [dx, dy] of Object.values(DELTA)) {
        const nx = x + dx
        const ny = y + dy
        if (prev.has(idx(nx, ny)) || !this.office.canStep(x, y, nx, ny)) continue
        prev.set(idx(nx, ny), idx(x, y))
        queue.push([nx, ny])
      }
    }
    if (!prev.has(idx(gx, gy))) return []
    const path: [number, number][] = []
    for (let cur = idx(gx, gy); cur !== idx(sx, sy); cur = prev.get(cur)!) {
      path.unshift([cur % cols, Math.floor(cur / cols)])
    }
    return path
  }

  // Tiles someone else stands on, is walking to, or has claimed.
  private claimed(c: Character): Set<string> {
    const taken = new Set<string>()
    for (const o of this.chars.values()) {
      if (o === c) continue
      taken.add(`${o.x},${o.y}`)
      taken.add(`${o.nx},${o.ny}`)
      if (o.slot) taken.add(`${o.slot.x},${o.slot.y}`)
    }
    return taken
  }

  // A free spot from the list, or the nearest free floor tile when they're all taken —
  // two characters never end up stacked on one tile.
  private pickSlot(c: Character, slots: Slot[], random = false): Slot {
    const taken = this.claimed(c)
    const free = slots.filter((s) => !taken.has(`${s.x},${s.y}`))
    if (free.length) return random ? free[Math.floor(Math.random() * free.length)] : free[0]
    return this.nearbyFree(c, slots[0])
  }

  private nearbyFree(c: Character, around: Slot): Slot {
    const taken = this.claimed(c)
    const seen = new Set<string>([`${around.x},${around.y}`])
    const queue: [number, number][] = [[around.x, around.y]]
    for (let head = 0; head < queue.length && head < 400; head++) {
      const [x, y] = queue[head]
      if (!taken.has(`${x},${y}`) && this.office.isWalkable(x, y)) {
        return { x, y, dir: facingDir(x, y, around.x, around.y), tag: '' }
      }
      for (const [dx, dy] of Object.values(DELTA)) {
        const nx = x + dx
        const ny = y + dy
        if (seen.has(`${nx},${ny}`) || !this.office.canStep(x, y, nx, ny)) continue
        seen.add(`${nx},${ny}`)
        queue.push([nx, ny])
      }
    }
    return around
  }

  // Plans a trip. A re-route mid-trip passes the current speed so nobody slows down abruptly.
  private goTo(c: Character, slot: Slot, speed?: number): void {
    let path = this.findPath(c, slot.x, slot.y)
    // Can't get there (walled-in spot or unreachable room): settle for the closest free
    // tile we can reach, or stay put.
    if (!path.length && (c.nx !== slot.x || c.ny !== slot.y)) {
      const near = this.nearbyFree(c, slot)
      path = this.findPath(c, near.x, near.y)
      slot = path.length ? near : { x: c.nx, y: c.ny, dir: slot.dir, tag: '' }
    }
    c.slot = slot
    c.path = path
    c.arrived = false
    // Urgent errands (asking the Owner for approval) are a sprint; long trips are a run.
    c.speed =
      speed ??
      (c.action.kind === 'approval'
        ? SPRINT_SPEED
        : path.length >= RUN_AFTER_TILES
          ? RUN_SPEED
          : WALK_SPEED)
  }

  // Free tile next to the Owner, closest to the agent, facing the Owner.
  private besideOwner(c: Character): Slot | null {
    return this.beside(c, this.owner)
  }

  // Free tile next to someone, closest to the agent, facing them.
  private beside(c: Character, other: Character): Slot | null {
    const { nx: cx, ny: cy } = other
    let best: Slot | null = null
    let bestDist = Infinity
    for (const [dx, dy] of Object.values(DELTA)) {
      const x = cx + dx
      const y = cy + dy
      if (!this.office.canStep(cx, cy, x, y)) continue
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
    if (offDuty && c.invite && info.kind !== 'staff') return { kind: 'game', tool: c.invite }
    const visit =
      info.status === 'waiting_approval' ? null : this.currentVisit(c, performance.now())
    if (visit) return { kind: 'visit', tool: visit.why, summary: this.chars.get(visit.to)!.name }
    if (info.status === 'waiting_slot') return { kind: 'slot' }
    if (!info.running && info.paused) return { kind: 'paused' }
    switch (info.status) {
      case 'waiting_approval': {
        const now = performance.now()
        const walk =
          c.action.kind === 'approval' ||
          (now - c.statusSince >= APPROVAL_WALK_AFTER_MS &&
            now - c.walkedForApproval >= APPROVAL_WALK_EVERY_MS)
        return {
          kind: walk ? 'approval' : 'ask',
          tool: info.tool?.name,
          summary: info.tool?.summary,
          about: info.tool?.about
        }
      }
      case 'running_tool':
        return {
          kind: 'tool',
          tool: info.tool?.name ?? 'Tool',
          summary: info.tool?.summary,
          about: info.tool?.about
        }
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
    c.emote = action.kind === 'approval' || action.kind === 'ask' ? '!' : null
    c.emoteUntil = 0
    c.dwellUntil = now + 600
    const o = this.office
    const room = this.workRoom(c.info)
    const staff = c.info.kind === 'staff'
    const ceo = c.info.id === CEO_ID
    let slot: Slot | null = null
    if (c.info.id === GUIDE_ID) {
      // Guide never leaves the front desk; it only answers questions there.
      slot = this.pickSlot(c, o.slots('lobby', 'home'))
    } else if (action.kind === 'ask') {
      // Asks from where they are (or where they were heading), with the "!" over them.
      slot = c.slot ?? (ceo ? this.ceoSpot(c) : this.deskSlot(c))
    } else if (action.kind === 'visit') {
      const visit = c.visits[0]
      const target = this.chars.get(visit.to)!
      visit.started = now
      slot =
        this.beside(c, target) ??
        this.nearbyFree(c, { x: target.nx, y: target.ny, dir: 'down', tag: '' })
    } else if (staff && action.kind !== 'approval') {
      slot = this.deskSlot(c) ?? this.pickSlot(c, o.slots(room, 'think'))
    } else if (AT_DESK[action.kind]) {
      c.emote = AT_DESK[action.kind]!
      slot = ceo ? this.ceoSpot(c) : (this.deskSlot(c) ?? this.pickSlot(c, o.slots(room, 'think')))
    } else if (action.kind === 'failed' && !ceo && c.info.kind !== 'staff') {
      // Its station's rack smokes (drawn with the character) until the next task.
      c.emote = 'fail'
      const racks = o.slots(room, 'bash')
      slot = racks.length ? this.pickSlot(c, racks) : this.deskSlot(c)
    } else if (ceo && action.kind !== 'approval' && action.kind !== 'meeting') {
      // The CEO runs the crew from its desk, and goes back to it (or where the tour wants it)
      // between tasks instead of hanging out.
      slot = this.ceoSpot(c)
      if (action.kind === 'done' || action.kind === 'failed') {
        c.emote = action.kind === 'done' ? '✓' : '?'
        c.emoteUntil = now + 2500
      }
    } else if (action.kind === 'tool') {
      slot = this.pickSlot(c, o.slots(room, stationForTool(action.tool!)))
    } else if (action.kind === 'think') {
      slot = this.pickSlot(c, o.slots(room, 'think'))
    } else if (action.kind === 'approval') {
      // Approvals are the Owner's: find them wherever they are, else wait by their desk.
      c.walkedForApproval = now
      slot = this.besideOwner(c) ?? this.pickSlot(c, o.slots('ceo', 'approval'))
    } else if (action.kind === 'meeting') {
      slot = this.pickSlot(c, o.slots('briefing', 'meeting'))
    } else if (action.kind === 'game') {
      const spots = o.slots('hangout', 'fun').filter((s) => s.tag === action.tool)
      if (spots.length) slot = this.pickSlot(c, spots)
    }
    if (slot) {
      this.goTo(c, slot)
    } else {
      c.slot = null
      c.path = []
      c.arrived = true
      c.funUntil = now
      if (action.kind === 'done' || action.kind === 'failed') {
        c.emote = action.kind === 'done' ? '✓' : '?'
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
    // Someone is standing on our destination: settle for a free tile nearby instead.
    if (blocked && c.path.length === 1 && c.slot) {
      c.blockedSince = 0
      this.goTo(c, this.nearbyFree(c, c.slot), c.speed)
      return
    }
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
    this.updateParticles(dt, now)
    this.updateOwner(dt, now)
    this.maybeInvite(now)
    for (const c of [...this.chars.values()]) {
      if (c === this.owner) continue

      if (c.invite && now > c.inviteUntil) {
        c.invite = null
        this.callbacks.onInvite(c.info, null)
      }

      if (!c.leaving) {
        const want = this.desired(c)
        const key = keyOf(want)
        if (key !== c.action.key) {
          const urgent =
            (URGENT.includes(want.kind) && c.action.kind !== 'arrive') || c.action.key === ''
          const thinkingTooSoon = want.kind === 'think' && now - c.statusSince < THINK_DEBOUNCE_MS
          if (urgent || (!thinkingTooSoon && now >= c.dwellUntil)) this.commit(c, want, now)
        }
      }

      // Someone waiting for an approval follows the Owner around the office.
      if (c.action.kind === 'approval' && now > c.retargetAt) {
        c.retargetAt = now + 400
        const next = this.besideOwner(c)
        const adjacent = Math.abs(c.nx - this.owner.nx) + Math.abs(c.ny - this.owner.ny) === 1
        if (!adjacent && next && (next.x !== c.slot?.x || next.y !== c.slot?.y)) this.goTo(c, next)
      }

      // On the way to a visit: keep heading for the target if they've moved.
      if (c.action.kind === 'visit' && !c.arrived && now > c.retargetAt) {
        c.retargetAt = now + 400
        const target = c.visits[0] && this.chars.get(c.visits[0].to)
        const next = target && this.beside(c, target)
        const adjacent = target && Math.abs(c.nx - target.nx) + Math.abs(c.ny - target.ny) === 1
        if (next && !adjacent && (next.x !== c.slot?.x || next.y !== c.slot?.y)) this.goTo(c, next)
      }

      this.advance(c, dt, c.speed)

      if (c.id === this.talking) {
        if (!this.moving(c)) c.dir = facingDir(c.x, c.y, this.owner.x, this.owner.y)
        continue
      }

      // Someone came over to talk: stop and listen (an approval still goes to the Owner).
      const visitor = c.action.kind === 'approval' ? null : this.visitorOf(c, now)
      if (visitor) {
        if (!this.moving(c)) c.dir = facingDir(c.x, c.y, visitor.x, visitor.y)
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
        if (c.action.kind === 'approval') c.dir = facingDir(c.x, c.y, this.owner.x, this.owner.y)
        if (c.action.kind === 'visit' && c.visits[0]) this.arriveOnVisit(c, c.visits[0], now)
        if (OFF_DUTY.includes(c.action.kind)) c.funUntil = now + 6000 + Math.random() * 8000
      }

      if (c.action.kind === 'meeting') {
        c.emote = c.arrived && c.id === this.briefing.speakingId ? '…' : null
      }

      if (
        !c.leaving &&
        c.info.kind !== 'staff' &&
        c.info.id !== CEO_ID &&
        c.info.id !== GUIDE_ID &&
        OFF_DUTY.includes(c.action.kind)
      ) {
        if (this.free(c)) this.hangOut(c, now)
        else this.waitAtDesk(c)
      }
      if (c.emote && c.emoteUntil && now > c.emoteUntil) {
        c.emote = null
        c.emoteUntil = 0
      }
    }
  }

  // The Owner walks where the arrow keys say while playing, and goes back to their desk when
  // the player leaves.
  private updateOwner(dt: number, now: number): void {
    const c = this.owner
    this.advance(c, dt, this.playing ? OWNER_SPEED : RUN_SPEED)
    if (this.moving(c)) return
    if (this.playing) {
      c.path = []
      const dir = this.held[this.held.length - 1]
      if (!dir || this.talking) return
      c.dir = dir
      const [dx, dy] = DELTA[dir]
      const tx = c.x + dx
      const ty = c.y + dy
      if (this.office.canStep(c.x, c.y, tx, ty) && !this.occupied(tx, ty, c)) {
        c.nx = tx
        c.ny = ty
      } else if (now - this.bumpedAt > 350) {
        this.bumpedAt = now
        this.callbacks.onBump?.()
      }
      return
    }
    const home = this.ownerHome()
    if (c.path.length) this.stepPath(c, now)
    else if (c.x !== home.x || c.y !== home.y) c.path = this.findPath(c, home.x, home.y)
    else c.dir = home.dir
  }

  private maybeInvite(now: number): void {
    if (now < this.nextInviteAt) return
    this.nextInviteAt = now + INVITE_EVERY_MS * (0.75 + Math.random() * 0.5)
    const crew = [...this.chars.values()].filter(
      (c) =>
        c !== this.owner &&
        c.info.id !== CEO_ID &&
        c.info.id !== GUIDE_ID &&
        !c.leaving &&
        c.info.kind === 'manager'
    )
    // A game is a break for the whole crew, so nobody asks while anyone is still working.
    if (
      !crew.length ||
      crew.some(
        (c) =>
          c.invite ||
          c.action.kind === 'meeting' ||
          !OFF_DUTY_STATUS.includes(c.info.status) ||
          !this.free(c)
      )
    )
      return
    const c = crew[Math.floor(Math.random() * crew.length)]
    c.invite = GAMES[Math.floor(Math.random() * GAMES.length)]
    c.inviteUntil = now + INVITE_LASTS_MS
    this.callbacks.onInvite(c.info, c.invite)
  }

  // Arrived on a visit: if the target walked off meanwhile, follow them; else talk.
  private arriveOnVisit(c: Character, visit: Visit, now: number): void {
    const target = this.chars.get(visit.to)
    if (target && Math.abs(c.nx - target.nx) + Math.abs(c.ny - target.ny) !== 1) {
      const spot = this.beside(c, target)
      if (spot) return this.goTo(c, spot)
    }
    this.startTalking(c, visit, now)
  }

  // Someone who has come over and is talking to this character right now.
  private visitorOf(c: Character, now: number): Character | null {
    for (const o of this.chars.values()) {
      const v = o.visits[0]
      if (v && v.to === c.id && v.talkUntil > now && o.action.kind === 'visit') return o
    }
    return null
  }

  // Face each other, and a speech bubble for a moment.
  private startTalking(c: Character, visit: Visit, now: number): void {
    const target = this.chars.get(visit.to)
    visit.talkUntil = now + VISIT_TALK_MS
    c.dwellUntil = Math.max(c.dwellUntil, visit.talkUntil)
    c.emote = '…'
    c.emoteUntil = visit.talkUntil
    if (!target) return
    c.dir = facingDir(c.x, c.y, target.x, target.y)
    if (!this.moving(target) && target.id !== this.talking && target.action.kind !== 'approval')
      target.dir = facingDir(target.x, target.y, c.x, c.y)
  }

  // Someone who has finished is only free to leave their desk once nothing they could be
  // waiting on is still going: their own wrap-up and queue, their staff, and the CEO's task.
  private free(c: Character): boolean {
    const { info } = c
    if (info.status !== 'done') return true
    if (info.running || info.queued > 0) return false
    for (const o of this.chars.values())
      if (
        (o.info.parentId === info.id || o.id === CEO_ID) &&
        (o.info.running || !OFF_DUTY_STATUS.includes(o.info.status))
      )
        return false
    return true
  }

  // Finished but not free yet: at their own desk (a helper, at the office table), not the
  // hangout.
  private waitAtDesk(c: Character): void {
    const room = this.workRoom(c.info)
    const desk = this.office.slots(room, c.info.parentId ? 'think' : 'write')
    // Already there or on the way (an unlabelled spot in the room is next to a taken desk).
    if (!desk.length) return
    if (c.slot?.tag === desk[0].tag || (c.slot?.tag === '' && this.roomOf(c) === room)) return
    if (c.emote === 'z') c.emote = null
    this.goTo(c, this.pickSlot(c, desk))
  }

  private hangOut(c: Character, now: number): void {
    if (now - c.lastChange > SLEEP_AFTER_MS && c.arrived && !c.invite) {
      c.emote = 'z'
      c.emoteUntil = 0
      return
    }
    if (c.emote === 'z') c.emote = null
    if (this.moving(c) || c.path.length || !c.arrived || now < c.funUntil) return
    const fun = this.office.slots('hangout', 'fun')
    if (Math.random() < 0.65 && fun.length) {
      this.goTo(c, this.pickSlot(c, fun, true))
    } else {
      const tiles = this.office.floorTiles('hangout').filter(([x, y]) => !this.occupied(x, y, c))
      if (!tiles.length) return
      const [x, y] = tiles[Math.floor(Math.random() * tiles.length)]
      const dirs: Dir[] = ['down', 'up', 'left', 'right']
      this.goTo(c, { x, y, dir: dirs[Math.floor(Math.random() * 4)], tag: '' })
    }
  }

  // The room a camera should show for someone: where they're headed, else where they stand.
  private roomOf(c: Character): RoomId | null {
    const o = this.office
    const dest = c.slot ? o.roomAt(c.slot.x, c.slot.y) : undefined
    return (dest ?? o.roomAt(c.nx, c.ny))?.spec.id ?? null
  }

  private focusRoom(): RoomId {
    let best: Character | undefined
    for (const c of this.chars.values()) {
      if (c === this.owner) continue
      const busy = !OFF_DUTY.includes(c.action.kind)
      const bestBusy = best && !OFF_DUTY.includes(best.action.kind)
      if (!best || (busy && !bestBusy) || (busy === bestBusy && c.statusSince > best.statusSince))
        best = c
    }
    return this.roomOf(best ?? this.owner) ?? 'hangout'
  }

  // Zoom (device pixels per world pixel) that fits a world rect, times a margin, snapped to
  // whole pixels: up if that still fits (eating into the margin), down if that loses less
  // than 15% of the size.
  private fit(w: number, h: number, insetLeft = 0, margin = 1): number {
    const fits = Math.min((this.view.canvas.width - insetLeft) / w, this.view.canvas.height / h)
    const z = fits * margin
    if (Math.ceil(z) <= fits) return Math.ceil(z)
    const whole = Math.floor(z)
    return whole >= 1 && whole / z >= 0.85 ? whole : z
  }

  // Caps a close-up zoom (see MAX_CSS_ZOOM / MIN_VIEW_TILES), in whole device pixels.
  private closeUp(z: number): number {
    const cap = Math.min(
      MAX_CSS_ZOOM * this.dpr,
      this.view.canvas.width / (MIN_VIEW_TILES.w * TILE),
      this.view.canvas.height / (MIN_VIEW_TILES.h * TILE)
    )
    return Math.min(z, cap >= 1 ? Math.floor(cap) : cap)
  }

  // Applies the scroll zoom of agent/play views, rounded so every world pixel is the same
  // number of device pixels.
  private scaled(base: number): number {
    const z = base * this.zoomScale
    return z >= 1 ? Math.round(z) : z
  }

  // Keeps the view on the building and at most `edge` world pixels of grounds around it;
  // an axis on which all of that fits is centred instead.
  private clamp(cam: Camera, edge = CLOSE_EDGE_TILES * TILE): Camera {
    const axis = (c: number, size: number, viewPx: number): number => {
      const half = viewPx / cam.z / 2
      return size + edge * 2 <= half * 2
        ? size / 2
        : Math.min(Math.max(c, half - edge), size + edge - half)
    }
    return {
      cx: axis(cam.cx, this.office.width, this.view.canvas.width),
      cy: axis(cam.cy, this.office.height, this.view.canvas.height),
      z: cam.z
    }
  }

  // Where the map looks when the whole building doesn't fit: the middle of the rooms people
  // are busy in (or headed to), else the Owner.
  private mapFocus(): { x: number; y: number } {
    let x = 0
    let y = 0
    let n = 0
    for (const c of this.chars.values()) {
      if (c === this.owner || OFF_DUTY.includes(c.action.kind)) continue
      const room = this.office.room(this.roomOf(c) ?? '')?.spec
      if (!room) continue
      x += (room.x + room.w / 2) * TILE
      y += (room.y + room.h / 2) * TILE
      n++
    }
    if (n) return { x: x / n, y: y / n }
    const { px, py } = this.spot(this.owner)
    return { x: px + 8, y: py + 8 }
  }

  private cameraGoal(now: number): { cam: Camera; room: RoomId | null } {
    const o = this.office
    const roomCam = (id: RoomId): Camera => {
      const r = (o.room(id) ?? o.room('hangout')!).spec
      return {
        cx: (r.x + r.w / 2) * TILE,
        cy: (r.y + r.h / 2) * TILE,
        z: this.closeUp(this.fit((r.w + 1) * TILE, (r.h + 1) * TILE))
      }
    }
    switch (this.mode.mode) {
      case 'map': {
        const edge = MAP_EDGE_TILES * TILE
        const z = this.fit(o.width + edge * 2, o.height + edge * 2)
        const least = Math.max(1, Math.round(this.dpr * MIN_MAP_CSS))
        if (z >= least) return { cam: { cx: o.width / 2, cy: o.height / 2, z }, room: null }
        const focus = this.mapFocus()
        return { cam: this.clamp({ cx: focus.x, cy: focus.y, z: least }, edge), room: null }
      }
      case 'build': {
        // Leave room on the left for the build panel.
        const inset = BUILD_PANEL_CSS * this.dpr
        const z = this.fit(o.width + 48, o.height + 48, inset)
        return { cam: { cx: o.width / 2 - inset / 2 / z, cy: o.height / 2, z }, room: null }
      }
      case 'room':
        return { cam: this.clamp(roomCam(this.mode.room)), room: this.mode.room }
      case 'follow': {
        // Stay with a room for a few seconds before cutting away, so busy crews don't
        // whip the camera back and forth.
        const want = this.focusRoom()
        const stale = !this.followRoom || !o.room(this.followRoom)
        if (stale || (want !== this.followRoom && now - this.followSince >= FOLLOW_HOLD_MS)) {
          this.followRoom = want
          this.followSince = now
        }
        const id = this.followRoom ?? want
        return { cam: this.clamp(roomCam(id)), room: id }
      }
      case 'free':
        return { cam: { ...(this.freeCam ?? this.cam) }, room: null }
      case 'agent': {
        const target = this.chars.get(this.mode.id)
        if (!target) return { cam: this.clamp(roomCam('hangout')), room: 'hangout' }
        // Zoom for the room they're headed to, so it doesn't pulse at every doorway.
        const z = this.scaled(roomCam(this.roomOf(target) ?? 'hangout').z)
        const { px, py } = this.spot(target)
        return {
          cam: this.clamp({ cx: px + 8, cy: py + 8, z }),
          room: o.roomAt(target.nx, target.ny)?.spec.id ?? null
        }
      }
      case 'play': {
        const devW = this.view.canvas.width
        const devH = this.view.canvas.height
        const base = Math.max(
          1,
          Math.floor(
            Math.min(
              devW / (PLAY_VIEW_TILES.w * TILE),
              devH / (PLAY_VIEW_TILES.h * TILE),
              MAX_CSS_ZOOM * this.dpr
            )
          )
        )
        const { px, py } = this.spot(this.owner)
        return {
          cam: this.clamp({ cx: px + 8, cy: py + 8, z: this.scaled(base) }),
          room: o.roomAt(this.owner.nx, this.owner.ny)?.spec.id ?? null
        }
      }
    }
  }

  private updateCamera(dt: number, now: number): void {
    const { cam: goal, room: target } = this.cameraGoal(now)
    if (target !== this.shownRoom) {
      this.shownRoom = target
      const room = target ? this.office.room(target) : undefined
      this.callbacks.onRoom(room ? { id: room.spec.id, name: room.spec.name } : null)
    }
    if (this.mode.mode === 'free' || !this.camReady) {
      this.cam = goal
      this.camReady = true
      this.catchUp = false
      this.settled = true
      return
    }
    const k = 1 - Math.exp(-dt * (this.playing ? 12 : 9))
    // Once the camera has caught up with a walking target it locks on instead of easing,
    // so the character never jitters against the scrolling floor.
    const locked = !this.catchUp && (this.playing || this.mode.mode === 'agent')
    if (locked) {
      this.cam.cx = goal.cx
      this.cam.cy = goal.cy
    } else {
      this.cam.cx += (goal.cx - this.cam.cx) * k
      this.cam.cy += (goal.cy - this.cam.cy) * k
    }
    this.cam.z = Math.exp(Math.log(this.cam.z) + (Math.log(goal.z) - Math.log(this.cam.z)) * k)
    if (Math.abs(goal.cx - this.cam.cx) < 0.2) this.cam.cx = goal.cx
    if (Math.abs(goal.cy - this.cam.cy) < 0.2) this.cam.cy = goal.cy
    if (Math.abs(goal.z - this.cam.z) < 0.002) this.cam.z = goal.z
    this.settled = this.cam.cx === goal.cx && this.cam.cy === goal.cy && this.cam.z === goal.z
    if (this.settled) this.catchUp = false
  }

  // The world-pixel rectangle the camera currently shows. Its origin sits on a whole device
  // pixel, so a moving camera scrolls the pixel art instead of resampling it (no shimmer).
  private source(): { sx: number; sy: number; sw: number; sh: number } {
    const z = this.cam.z
    const sw = this.view.canvas.width / z
    const sh = this.view.canvas.height / z
    return {
      sx: Math.round((this.cam.cx - sw / 2) * z) / z,
      sy: Math.round((this.cam.cy - sh / 2) * z) / z,
      sw,
      sh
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
    // The world canvases start PAD tiles up and left of the rooms, so the grounds fit.
    const pad = -this.office.bounds.x
    if (this.floorDirty) {
      const floor = this.floor
      floor.setTransform(1, 0, 0, 1, 0, 0)
      floor.clearRect(0, 0, floor.canvas.width, floor.canvas.height)
      floor.setTransform(1, 0, 0, 1, pad, pad)
      this.office.draw(floor, pal, 0, new Map(), 'static')
      this.floorDirty = false
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.drawImage(this.floor.canvas, 0, 0)
    ctx.setTransform(1, 0, 0, 1, pad, pad)
    this.office.draw(ctx, pal, now, active, 'live')
    if (this.mode.mode === 'map') {
      this.dimEmptyRooms(now)
      this.drawPipelines(now)
    }

    const sorted = [...this.chars.values()].sort(
      (a, b) => a.y + (a.ny - a.y) * a.progress - (b.y + (b.ny - b.y) * b.progress)
    )
    this.drawCrowd(sorted, now, active)
    this.drawParticles()
    ctx.setTransform(1, 0, 0, 1, 0, 0)

    const v = this.view
    const { sx, sy, sw, sh } = this.source()
    v.imageSmoothingEnabled = false
    // Lawn under everything, lined up with the world's tiles, as far as the view reaches.
    v.setTransform(this.cam.z, 0, 0, this.cam.z, -sx * this.cam.z, -sy * this.cam.z)
    v.fillStyle = this.lawn(pal)
    v.fillRect(sx, sy, sw, sh)
    v.setTransform(1, 0, 0, 1, 0, 0)
    v.drawImage(ctx.canvas, sx + pad, sy + pad, sw, sh, 0, 0, v.canvas.width, v.canvas.height)

    this.drawAmbience(now)
    if (this.mode.mode === 'build') this.drawBuildOverlay()
    else if (this.mode.mode === 'map') this.drawRoomLabels(false)
  }

  // Grass tile for the grounds: the palette's lawn with a few tufts.
  private lawn(pal: Palette): CanvasPattern {
    if (this.lawnFor?.pal === pal) return this.lawnFor.pattern
    const tile = document.createElement('canvas')
    tile.width = tile.height = 2 * TILE
    const g = tile.getContext('2d')!
    g.fillStyle = pal.ground
    g.fillRect(0, 0, tile.width, tile.height)
    g.fillStyle = pal.groundDark
    for (const [x, y] of [
      [4, 6],
      [21, 3],
      [12, 19],
      [27, 24],
      [6, 28]
    ]) {
      g.fillRect(x, y, 1, 2)
      g.fillRect(x + 2, y - 1, 1, 3)
      g.fillRect(x + 4, y, 1, 2)
    }
    // Lighter flecks, so the lawn isn't one flat green.
    g.fillStyle = pal.groundLight
    for (const [x, y] of [
      [9, 2],
      [17, 11],
      [28, 14],
      [2, 16],
      [22, 29],
      [14, 26]
    ]) {
      g.fillRect(x, y, 1, 1)
      g.fillRect(x + 1, y + 1, 1, 1)
    }
    const pattern = this.view.createPattern(tile, 'repeat')!
    this.lawnFor = { pal, pattern }
    return pattern
  }

  private toScreen(wx: number, wy: number): [number, number] {
    const { sx, sy } = this.source()
    return [(wx - sx) * this.cam.z, (wy - sy) * this.cam.z]
  }

  // Map view: empty rooms fade back a little so the ones with people in them stand out.
  // Halls are only for passing through, so they always stay slightly faded.
  // Each standing hand-off as a line of dots from the middle of one room toward the other's,
  // in the passer's colour, with an arrowhead; the dots march while the passer works.
  private drawPipelines(now: number): void {
    const ctx = this.world
    const pal = this.palette
    const centre = (id: string): [number, number] | null => {
      const c = this.chars.get(id)
      const room = c && this.office.room(this.workRoom(c.info))?.spec
      return room ? [(room.x + room.w / 2) * TILE, (room.y + room.h / 2) * TILE] : null
    }
    for (const { from, to } of this.pipes) {
      const a = centre(from)
      const b = centre(to)
      const passer = this.chars.get(from)
      if (!a || !b || !passer || (a[0] === b[0] && a[1] === b[1])) continue
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const len = Math.hypot(dx, dy)
      const [ux, uy] = [dx / len, dy / len]
      const colour = this.colorOf(passer)
      const busy = passer.info.running
      const shift = busy ? (now / 90) % 8 : 0
      const dot = (x: number, y: number, size: number): void => {
        ctx.fillStyle = pal.shades[3]
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, size + 2, size + 2)
        ctx.fillStyle = colour
        ctx.fillRect(Math.round(x), Math.round(y), size, size)
      }
      // Stop short of the rooms' middles, so the labels and the people there stay clear.
      for (let t = 24 + shift; t < len - 34; t += 8) dot(a[0] + ux * t, a[1] + uy * t, 3)
      // The arrowhead: a chevron of dots pointing at the receiver's room.
      const tip = len - 24
      const [px, py] = [-uy, ux]
      for (const [back, side] of [
        [0, 0],
        [3, 3],
        [3, -3],
        [6, 6],
        [6, -6]
      ])
        dot(a[0] + ux * (tip - back) + px * side, a[1] + uy * (tip - back) + py * side, 3)
    }
  }

  private dimEmptyRooms(now: number): void {
    const step = (EMPTY_ROOM_DIM * Math.min(now - this.dimAt, 100)) / 300
    this.dimAt = now
    const occupied = new Set<RoomId | undefined>()
    for (const c of this.chars.values()) occupied.add(this.office.roomAt(c.nx, c.ny)?.spec.id)
    const ctx = this.world
    ctx.fillStyle = this.palette.shades[3]
    for (const { spec } of this.office.rooms) {
      const goal = spec.kind === 'hall' ? HALL_DIM : occupied.has(spec.id) ? 0 : EMPTY_ROOM_DIM
      const was = this.roomDim.get(spec.id) ?? goal
      const dim = goal > was ? Math.min(goal, was + step) : Math.max(goal, was - step)
      this.roomDim.set(spec.id, dim)
      if (dim <= 0) continue
      ctx.globalAlpha = dim
      ctx.fillRect(spec.x * TILE, spec.y * TILE, spec.w * TILE, spec.h * TILE)
    }
    ctx.globalAlpha = 1
  }

  private drawRoomLabels(all: boolean): void {
    const v = this.view
    const z = this.cam.z
    // Grows with the zoom from 8 CSS px, in steps of the font's 8px grid so glyphs stay crisp.
    const size = Math.max(
      Math.round(8 * this.dpr),
      Math.min(Math.round(16 * this.dpr), Math.round((3 * z) / 8) * 8)
    )
    const pad = Math.round(size / 2)
    v.font = `${size}px "Press Start 2P", monospace`
    v.textBaseline = 'top'
    for (const room of this.office.rooms) {
      if (!all && room.spec.kind === 'hall') continue
      // A label stays inside its own room: shortened to fit, or left out when the room is
      // too small on screen to carry one.
      const roomW = room.spec.w * TILE * z
      const roomH = room.spec.h * TILE * z
      if (roomW < MIN_LABEL_CSS * this.dpr || roomH < size + pad * 3) continue
      const label = this.fitText(v, room.spec.name.toUpperCase(), roomW - pad * 4)
      if (!label) continue
      // Whole device pixels: the pixel font smears when drawn at fractional positions.
      const [x, y] = this.toScreen(room.spec.x * TILE, room.spec.y * TILE).map(Math.round)
      v.fillStyle = 'rgba(8, 10, 20, 0.78)'
      v.fillRect(x + pad, y + pad, v.measureText(label).width + pad * 2, size + pad * 2)
      v.fillStyle = '#ffffff'
      v.fillText(label, x + pad * 2, y + pad * 2)
    }
  }

  // The text, cut short with an ellipsis to fit maxWidth; null if barely anything would fit.
  private fitText(v: CanvasRenderingContext2D, text: string, maxWidth: number): string | null {
    if (v.measureText(text).width <= maxWidth) return text
    for (let n = text.length - 1; n >= 3; n--) {
      const cut = `${text.slice(0, n).trimEnd()}…`
      if (v.measureText(cut).width <= maxWidth) return cut
    }
    return null
  }

  private drawBuildOverlay(): void {
    const v = this.view
    const build = this.build
    const z = this.cam.z
    const { sx, sy, sw, sh } = this.source()
    v.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    v.lineWidth = 1
    v.beginPath()
    for (let tx = Math.floor(sx / TILE); tx * TILE <= sx + sw; tx++) {
      const [x] = this.toScreen(tx * TILE, 0)
      v.moveTo(Math.round(x) + 0.5, 0)
      v.lineTo(Math.round(x) + 0.5, v.canvas.height)
    }
    for (let ty = Math.floor(sy / TILE); ty * TILE <= sy + sh; ty++) {
      const [, y] = this.toScreen(0, ty * TILE)
      v.moveTo(0, Math.round(y) + 0.5)
      v.lineTo(v.canvas.width, Math.round(y) + 0.5)
    }
    v.stroke()
    this.drawRoomLabels(true)
    if (!build) return
    for (const r of build.rooms) {
      const [x, y] = this.toScreen(r.x * TILE, r.y * TILE)
      const w = r.w * TILE * z
      const h = r.h * TILE * z
      const selected = r.id === build.selected
      v.lineWidth = Math.max(1, (selected ? 3 : 1.5) * this.dpr)
      v.setLineDash(selected && build.invalid ? [6 * this.dpr, 4 * this.dpr] : [])
      v.strokeStyle = selected ? (build.invalid ? '#ff6b6b' : '#8ea6ff') : 'rgba(255,255,255,0.35)'
      v.strokeRect(x, y, w, h)
      if (selected) {
        v.fillStyle = build.invalid ? 'rgba(255, 107, 107, 0.18)' : 'rgba(142, 166, 255, 0.15)'
        v.fillRect(x, y, w, h)
        // A handle on every corner and side: each one resizes the room from there.
        const hs = 8 * this.dpr
        v.setLineDash([])
        v.fillStyle = build.invalid ? '#ff6b6b' : '#8ea6ff'
        for (const fx of [0, 0.5, 1])
          for (const fy of [0, 0.5, 1])
            if (fx !== 0.5 || fy !== 0.5) v.fillRect(x + fx * (w - hs), y + fy * (h - hs), hs, hs)
        if (build.invalid) {
          v.font = `${12 * this.dpr}px sans-serif`
          const tw = v.measureText(build.invalid).width
          v.fillStyle = 'rgba(20, 20, 30, 0.85)'
          v.fillRect(x, y - 20 * this.dpr, tw + 10 * this.dpr, 18 * this.dpr)
          v.fillStyle = '#ff6b6b'
          v.fillText(build.invalid, x + 5 * this.dpr, y - 7 * this.dpr)
        }
      }
    }
    v.setLineDash([])
  }

  // Where a character's sprite sits, in world pixels, without the working bob.
  private spot(c: Character): { px: number; py: number } {
    return {
      px: Math.round((c.x + (c.nx - c.x) * c.progress) * TILE),
      py: Math.round((c.y + (c.ny - c.y) * c.progress) * TILE) - 4
    }
  }

  private position(c: Character, now = performance.now()): { px: number; py: number } {
    const { px, py } = this.spot(c)
    const working = c.arrived && (c.action.kind === 'tool' || c.action.kind === 'game')
    const bob = working && Math.floor((now + c.phase) / BOB_MS) % 2 ? -1 : 0
    return { px, py: py + bob }
  }

  private emoteOf(c: Character): Emote | null {
    return c.emote ?? (c.invite ? '♥' : null)
  }

  // Characters back to front, each followed by its name tag, so whoever stands in front
  // covers the tags behind them. Tags are placed nearest-first and skipped where they'd
  // overlap one already placed; the Owner's ("YOU"), the CEO's and the selected or hovered
  // character's always show. The map overview only names people who are doing something;
  // everyone else gets a marker in their team's colour, a diamond for managers and a dot for
  // their staff. Managers' tags are in their own colour, so leads stand out from staff.
  private drawCrowd(sorted: Character[], now: number, active: Map<string, number>): void {
    const ctx = this.world
    const pal = this.palette
    const map = this.mode.mode === 'map'
    const pinned = (c: Character): boolean =>
      c === this.owner || c.id === CEO_ID || c.id === this.selected || c.id === this.hovered
    const nearest = [...sorted].reverse()
    const tags = new Map<Character, { x: number; y: number; w: number }>()
    const dots = new Set<Character>()
    for (const c of [...nearest.filter(pinned), ...nearest.filter((c) => !pinned(c))]) {
      const { px, py } = this.spot(c)
      const w = textWidth(c.name.toUpperCase()) + 4
      const tag = { x: px + 8 - Math.floor(w / 2), y: py + 17, w }
      const quiet = map && !pinned(c) && !BUSY_STATUS.includes(c.info.status)
      const clash =
        !pinned(c) &&
        [...tags.values()].some(
          (p) => tag.x <= p.x + p.w && p.x <= tag.x + tag.w && Math.abs(tag.y - p.y) < 10
        )
      if (quiet || clash) {
        if (map) dots.add(c)
      } else tags.set(c, tag)
    }

    // The Owner's tag is drawn after everyone, so "YOU" shows even with a teammate beside them.
    const drawTag = (c: Character): void => {
      const tag = tags.get(c)
      if (tag) {
        const isCeo = c.id === CEO_ID
        const isOwner = c === this.owner
        const focused = c.id === this.selected || c.id === this.hovered
        const lead = !isCeo && !isOwner && !focused && c.info.kind === 'manager'
        const fill = isCeo
          ? pal.boss
          : isOwner || focused
            ? pal.brand
            : lead
              ? this.colorOf(c)
              : pal.shades[3]
        ctx.fillStyle = fill
        ctx.fillRect(tag.x, tag.y, tag.w, 9)
        const dark = isCeo || (lead && isLight(fill))
        drawText(ctx, c.name.toUpperCase(), tag.x + 2, tag.y + 2, pal.shades[dark ? 3 : 0])
      }
    }
    for (const c of sorted) {
      this.drawCharacter(c, now)
      // Furniture in front of the character goes back over them, so they stand behind it.
      const { px, py } = this.position(c, now)
      ctx.save()
      ctx.beginPath()
      ctx.rect(px, py, TILE, TILE + 1)
      ctx.clip()
      const row = c.y + (c.ny - c.y) * c.progress
      this.office.draw(ctx, pal, now, active, 'front', { px, py, row })
      ctx.restore()
      if (c !== this.owner) drawTag(c)
      if (dots.has(c)) {
        const { px, py } = this.spot(c)
        if (c.info.kind === 'manager')
          ctx.drawImage(bake('lead', SPRITES.lead, pal, this.colorOf(c)), px + 5, py + 17)
        else {
          const boss = c.info.parentId ? this.chars.get(c.info.parentId) : undefined
          ctx.fillStyle = pal.shades[3]
          ctx.fillRect(px + 6, py + 17, 4, 4)
          ctx.fillStyle = this.colorOf(boss ?? c)
          ctx.fillRect(px + 7, py + 18, 2, 2)
        }
      }
    }
    drawTag(this.owner)

    const selected = this.selected ? this.chars.get(this.selected) : undefined
    if (selected) {
      const { px, py } = this.spot(selected)
      const lift = Math.floor(now / 300) % 2
      const top = (this.emoteOf(selected) ? py - 14 : py) - 6 - lift
      ctx.fillStyle = pal.brand
      ctx.fillRect(px + 5, top, 6, 1)
      ctx.fillRect(px + 6, top + 1, 4, 1)
      ctx.fillRect(px + 7, top + 2, 2, 1)
    }
  }

  private colorOf(c: Character): string {
    const pal = this.palette
    return pal.accents[c.accent % pal.accents.length]
  }

  private drawCharacter(c: Character, now: number): void {
    const ctx = this.world
    const pal = this.palette
    const { px, py } = this.position(c, now)
    const stepping = this.moving(c) && c.progress > 0.2 && c.progress < 0.8
    const isCeo = c.id === CEO_ID
    const isOwner = c === this.owner
    const accent = isCeo ? pal.ceo : isOwner ? pal.owner : this.colorOf(c)
    const look = isOwner ? 'owner' : lookOf(c.info)
    const poses = FIGURES[look]
    const tone = isOwner ? 0 : (c.info.skin ?? 0)

    let sprite: HTMLCanvasElement
    if (c.dir === 'down' || c.dir === 'up') {
      const pose = stepping ? (`${c.dir}Step${c.step === 1 ? '2' : ''}` as const) : c.dir
      sprite = bake(`${look}:${pose}`, poses[pose], pal, accent, false, tone)
    } else {
      const pose = stepping ? 'leftStep' : 'left'
      sprite = bake(`${look}:${pose}`, poses[pose], pal, accent, c.dir === 'right', tone)
    }
    if (pal.shadow) {
      ctx.fillStyle = pal.shadow
      ctx.fillRect(px + 3, py + 14, 10, 2)
      ctx.fillRect(px + 5, py + 16, 6, 1)
    }
    ctx.drawImage(sprite, px, py)

    if (isCeo) {
      ctx.fillStyle = pal.boss
      ctx.fillRect(px + 5, py, 6, 1)
      ctx.fillRect(px + 5, py - 1, 1, 1)
      ctx.fillRect(px + 7, py - 1, 2, 1)
      ctx.fillRect(px + 10, py - 1, 1, 1)
    }

    // A failed manager's rack smokes: grey puffs rising above it.
    if (c.action.kind === 'failed' && c.arrived && c.emote === 'fail') {
      ctx.fillStyle = pal.shades[1]
      for (let i = 0; i < 3; i++) {
        const t = ((now / 900 + i / 3) % 1) * 10
        ctx.fillRect(px + 12 + (i % 2), py + 2 - t, 2, 2)
      }
    }

    const emote = this.emoteOf(c)
    if (emote) {
      const lift = (emote === '!' || emote === '♥') && Math.floor(now / 200) % 2 ? 1 : 0
      const bx = px + 1
      const by = py - 14 - lift
      ctx.drawImage(bake('bubble', SPRITES.bubble, pal), bx, by)
      // The failed "?" is drawn in red (nothing else on the map uses that red), the finished
      // check mark in the LED green.
      const ink = emote === 'fail' ? '#e5484d' : emote === '✓' ? pal.led : undefined
      ctx.drawImage(bake(`emote${emote}`, EMOTES[emote], pal, ink), bx + 3, by + 1)
    }

    // How far through its checklist: a bar over the head (over the bubble, when there is one).
    const bar = this.bars.get(c.id)
    if (bar && bar[1] > 0) {
      const by = py - (emote ? 19 : 5)
      ctx.fillStyle = pal.wallTop
      ctx.fillRect(px, by, 16, 4)
      ctx.fillStyle = pal.screenOff
      ctx.fillRect(px + 1, by + 1, 14, 2)
      ctx.fillStyle = pal.led
      ctx.fillRect(px + 1, by + 1, Math.round((14 * bar[0]) / bar[1]), 2)
    }
  }
}

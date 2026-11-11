import {
  MIN_ROOM,
  REQUIRED_ROOMS,
  TEAMS,
  type OfficeLayout,
  type RoomSpec,
  type TeamId
} from './types'

export interface HqManager {
  id: string
  name: string
  team: TeamId
  staff: number
}

// Rooms and halls are kept close to the smallest their furniture allows, so walks are short.
const HALL = 2
// Solid wall left between rooms that shouldn't share a door (rooms that touch get one).
const WALL = 1
// Courtyard kept on each side of the lobby, between it and the office wings.
const COURT = 1
const TEAM_ORDER: TeamId[] = ['engineering', 'product', 'research', 'design', 'ops']
// The map panel is about this much wider than tall; the plan is shaped to fill it.
const PANEL_ASPECT = 1.2

// Desks per row and rows needed for a manager's staff in an office of width w.
export function deskRows(staff: number, w: number): { perRow: number; rows: number } {
  const perRow = Math.max(1, Math.floor((w - 2) / 3))
  return { perRow, rows: Math.ceil(staff / perRow) }
}

export function officeMinHeight(staff: number, w: number): number {
  return Math.max(7, 6 + deskRows(staff, w).rows * 3)
}

// Private office sized for the manager plus a desk per subordinate.
export function officeSize(staff: number): { w: number; h: number } {
  const w = staff <= 2 ? 10 : staff <= 3 ? 11 : 14
  return { w, h: officeMinHeight(staff, w) }
}

interface Box {
  w: number
  h: number
}

// Splits the offices, in order, into `k` non-empty runs with the shortest tallest run (each
// office sits under a wall, so a run's height is the sum of h + WALL). Needs k <= items.length.
function split<T extends Box>(items: T[], k: number): T[][] {
  const n = items.length
  const pre = [0]
  for (const it of items) pre.push(pre[pre.length - 1] + it.h + WALL)
  const best: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity))
  const cut: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0))
  best[0][0] = 0
  for (let j = 1; j <= k; j++)
    for (let i = 0; i <= n; i++)
      for (let p = j - 1; p < i; p++) {
        const v = Math.max(best[j - 1][p], pre[i] - pre[p])
        if (v < best[j][i]) {
          best[j][i] = v
          cut[j][i] = p
        }
      }
  const runs: T[][] = []
  for (let j = k, i = n; j > 0; j--) {
    const p = cut[j][i]
    runs.unshift(items.slice(p, i))
    i = p
  }
  return runs
}

// Headquarters generated from the roster, shaped like a real building: an executive band
// (Briefing, the CEO's office, a wide Hangout) along the back, a main hall under it, and
// office wings down either side, each a corridor with the managers' offices along it,
// grouped by department. The lobby sits between the wings and opens onto a front courtyard.
// Offices are sized to their team; the number of office columns is whichever makes the
// most compact plan for a landscape map.
export function generateHQ(managers: HqManager[]): OfficeLayout {
  const rank = (m: HqManager): number => TEAM_ORDER.indexOf(m.team)
  const offices = [...managers]
    .sort((a, b) => rank(a) - rank(b))
    .map((m) => ({ m, ...officeSize(m.staff) }))
  let best: OfficeLayout | null = null
  let bestScore = Infinity
  for (let k = Math.min(1, offices.length); k <= Math.min(4, offices.length); k++) {
    const plan = planHQ(offices, k, managers.length)
    const w = Math.max(...plan.rooms.map((r) => r.x + r.w))
    const h = Math.max(...plan.rooms.map((r) => r.y + r.h))
    const score = Math.max(w / PANEL_ASPECT, h)
    if (score < bestScore - 0.5) {
      best = plan
      bestScore = score
    }
  }
  return best!
}

type Office = Box & { m: HqManager }

function planHQ(offices: Office[], k: number, managers: number): OfficeLayout {
  const rooms: RoomSpec[] = []
  // Columns left to right: outer-left, inner-left | lobby | inner-right, outer-right.
  const runs = k ? split(offices, k) : []
  const wings: (typeof runs)[] =
    k <= 1 ? [runs, []] : k === 2 ? [[runs[0]], [runs[1]]] : [runs.slice(0, 2), runs.slice(2)]
  const colW = (run: Box[]): number => Math.max(...run.map((o) => o.w))
  const colH = (run: Box[]): number => run.reduce((s, o) => s + o.h + WALL, 0)
  const wingW = (cols: Box[][]): number =>
    cols.length ? cols.reduce((s, c) => s + colW(c), 0) + HALL : 0
  const [left, right] = wings
  const lobby = { w: 10, h: 6 }
  const centerMin = lobby.w + (left.length ? COURT : 0) + (right.length ? COURT : 0)

  // The executive band: briefing seats the CEO and every manager; the hangout is the widest
  // room.
  const brief = { w: Math.max(8, 4 + Math.ceil((managers + 1) / 2)), h: 6 }
  const ceo = { w: 10, h: 8 }
  const hangout = { w: 14, h: 8 }
  const northW = (): number => brief.w + WALL + ceo.w + WALL + hangout.w
  const W = Math.max(northW(), wingW(left) + centerMin + wingW(right))
  // A wider building stretches the hangout and briefing a little; the rest is terrace.
  let spare = W - northW()
  const grow = (box: Box, most: number): void => {
    const add = Math.min(spare, most)
    box.w += add
    spare -= add
  }
  grow(hangout, 4)
  grow(brief, 2)
  const N = Math.max(brief.h, ceo.h, hangout.h)
  let x = Math.floor(spare / 2)
  for (const [id, name, kind, box] of [
    ['briefing', 'Briefing', 'briefing', brief],
    ['ceo', 'CEO Office', 'ceo', ceo],
    ['hangout', 'Hangout', 'hangout', hangout]
  ] as const) {
    rooms.push({ id, name, kind, x, y: N - box.h, w: box.w, h: box.h })
    x += box.w + WALL
  }
  rooms.push({ id: 'hall-main', name: 'Main Hall', kind: 'hall', x: 0, y: N, w: W, h: HALL })

  // Wings hang off the main hall; each office is walled off from its neighbours and opens
  // onto the wing corridor.
  const top = N + HALL
  const wing = (cols: Office[][], x0: number, side: 'left' | 'right'): void => {
    if (!cols.length) return
    // Outer column on the building's edge, then the corridor, then the inner column.
    const [outer, inner] = side === 'left' || cols.length === 1 ? cols : [cols[1], cols[0]]
    const outerW = colW(outer)
    const innerW = inner ? colW(inner) : 0
    const hallX = side === 'left' ? x0 + outerW : x0 + innerW
    const hallH = Math.max(colH(outer), inner ? colH(inner) : 0)
    rooms.push({
      id: `hall-${side}`,
      name: side === 'left' ? 'West Wing' : 'East Wing',
      kind: 'hall',
      x: hallX,
      y: top,
      w: HALL,
      h: hallH
    })
    // Every office in a column is as wide as its widest, so the column has a straight face.
    const place = (run: Office[], before: boolean): void => {
      const w = colW(run)
      let y = top
      for (const o of run) {
        y += WALL
        rooms.push({
          id: `office-${o.m.id}`,
          name: `${o.m.name}'s Office`,
          kind: 'office',
          owner: o.m.id,
          team: o.m.team,
          seats: o.m.staff,
          x: before ? hallX - w : hallX + HALL,
          y,
          w,
          h: o.h
        })
        y += o.h
      }
    }
    place(outer, side === 'left')
    if (inner) place(inner, side === 'right')
  }
  wing(left, 0, 'left')
  wing(right, W - wingW(right), 'right')
  const centerX = wingW(left)
  const centerW = W - wingW(left) - wingW(right)
  rooms.push({
    id: 'lobby',
    name: 'Lobby',
    kind: 'lobby',
    x: centerX + Math.floor((centerW - lobby.w) / 2),
    y: top,
    w: lobby.w,
    h: lobby.h
  })
  return { rooms, auto: true }
}

export const DEFAULT_LAYOUT: OfficeLayout = generateHQ([])

export function overlaps(a: RoomSpec, b: RoomSpec): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

// Whether the office gets a door between two rooms: they share an edge, and for a side
// edge the shared stretch still has room for a door below a walled room's top row.
// Mirrors the door placement in the renderer's Office.
function hasDoor(a: RoomSpec, b: RoomSpec): boolean {
  const side = (l: RoomSpec, r: RoomSpec): boolean => {
    if (l.x + l.w !== r.x) return false
    let lo = Math.max(l.y, r.y)
    const hi = Math.min(l.y + l.h, r.y + r.h)
    if (l.kind !== 'hall' && lo === l.y) lo++
    if (r.kind !== 'hall' && lo === r.y) lo++
    return hi - lo >= 1
  }
  const stacked = (t: RoomSpec, u: RoomSpec): boolean =>
    t.y + t.h === u.y && Math.min(t.x + t.w, u.x + u.w) - Math.max(t.x, u.x) >= 1
  return side(a, b) || side(b, a) || stacked(a, b) || stacked(b, a)
}

// The first room that can't be walked to from the lobby, if any.
function unreachable(rooms: RoomSpec[]): RoomSpec | null {
  const start = rooms.find((r) => r.kind === 'lobby') ?? rooms[0]
  const seen = new Set([start])
  const queue = [start]
  for (let head = 0; head < queue.length; head++)
    for (const r of rooms)
      if (!seen.has(r) && hasDoor(queue[head], r)) {
        seen.add(r)
        queue.push(r)
      }
  return rooms.find((r) => !seen.has(r)) ?? null
}

// Returns a problem description, or null when the layout is usable.
export function layoutProblem(layout: OfficeLayout): string | null {
  const rooms = layout?.rooms
  if (!Array.isArray(rooms) || !rooms.length) return 'Layout has no rooms'
  const ids = new Set<string>()
  for (const r of rooms) {
    if (!r || typeof r.id !== 'string' || ids.has(r.id)) return 'Rooms need unique ids'
    ids.add(r.id)
    if (!(r.kind in MIN_ROOM)) return `Unknown room type for ${r.name}`
    if (r.kind === 'team' && !TEAMS.some((t) => t.id === r.id)) return `${r.name} isn't a team`
    if (r.kind === 'office' && typeof r.owner !== 'string') return `${r.name} needs an owner`
    for (const k of ['x', 'y', 'w', 'h'] as const)
      if (!Number.isInteger(r[k]) || r[k] < 0 || r[k] > 400) return `${r.name} has a bad ${k}`
    const min =
      r.kind === 'office'
        ? { w: MIN_ROOM.office.w, h: officeMinHeight(r.seats ?? 0, r.w) }
        : MIN_ROOM[r.kind]
    if (r.w < min.w || r.h < min.h) return `${r.name} must be at least ${min.w}×${min.h}`
  }
  for (const kind of REQUIRED_ROOMS)
    if (rooms.filter((r) => r.kind === kind).length !== 1)
      return `Exactly one ${kind} room is needed`
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++)
      if (overlaps(rooms[i], rooms[j])) return `${rooms[i].name} overlaps ${rooms[j].name}`
  const cut = unreachable(rooms)
  if (cut) return `${cut.name} isn't connected to the rest of the office`
  return null
}

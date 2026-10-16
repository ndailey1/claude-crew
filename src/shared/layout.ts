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

const EXEC_H = 9
const HALL = 3
const COMMONS_H = 8
const MIN_WING_W = 14
const WINGS_PER_BAND = 3
const TEAM_ORDER: TeamId[] = ['engineering', 'product', 'research', 'design', 'ops']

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
  const w = staff > 3 ? 14 : 12
  return { w, h: officeMinHeight(staff, w) }
}

// Headquarters generated from the roster: an executive row, then department wings —
// each a commons room with a corridor of private manager offices.
export function generateHQ(managers: HqManager[]): OfficeLayout {
  const rooms: RoomSpec[] = []
  const exec: [string, string, RoomSpec['kind'], number][] = [
    ['ceo', 'CEO Office', 'ceo', 12],
    ['briefing', 'Briefing', 'briefing', 12],
    ['hangout', 'Hangout', 'hangout', 16],
    ['lobby', 'Lobby', 'lobby', 12]
  ]
  let x = 0
  for (const [id, name, kind, w] of exec) {
    rooms.push({ id, name, kind, x, y: 0, w, h: EXEC_H })
    x += w
  }
  const execWidth = x

  const wings = TEAM_ORDER.map((team) => {
    const staffed = managers.filter((m) => m.team === team)
    const left = staffed.filter((_, i) => i % 2 === 0)
    const right = staffed.filter((_, i) => i % 2 === 1)
    const leftW = Math.max(0, ...left.map((m) => officeSize(m.staff).w))
    const rightW = Math.max(0, ...right.map((m) => officeSize(m.staff).w))
    const width = Math.max(MIN_WING_W, leftW + HALL + rightW)
    const hallX = leftW ? leftW : Math.floor((width - HALL) / 2)
    const height = (side: HqManager[]): number =>
      side.reduce((sum, m) => sum + officeSize(m.staff).h, 0)
    return {
      team,
      left,
      right,
      width,
      hallX,
      height: COMMONS_H + Math.max(height(left), height(right), 3)
    }
  })

  const bands: (typeof wings)[] = []
  for (let i = 0; i < wings.length; i += WINGS_PER_BAND)
    bands.push(wings.slice(i, i + WINGS_PER_BAND))
  const width = Math.max(execWidth, ...bands.map((b) => b.reduce((s, w) => s + w.width, 0)))

  let y = EXEC_H
  bands.forEach((band, bi) => {
    rooms.push({
      id: `hall-${bi}`,
      name: bi === 0 ? 'Main Hall' : `Hall ${bi + 1}`,
      kind: 'hall',
      x: 0,
      y,
      w: width,
      h: HALL
    })
    y += HALL
    const bandH = Math.max(...band.map((w) => w.height))
    let wx = 0
    for (const wing of band) {
      const name = TEAMS.find((t) => t.id === wing.team)!.name
      rooms.push({ id: wing.team, name, kind: 'team', x: wx, y, w: wing.width, h: COMMONS_H })
      const hallX = wx + wing.hallX
      rooms.push({
        id: `wing-${wing.team}`,
        name: `${name} Wing`,
        kind: 'hall',
        x: hallX,
        y: y + COMMONS_H,
        w: HALL,
        h: bandH - COMMONS_H
      })
      const place = (side: HqManager[], leftSide: boolean): void => {
        let oy = y + COMMONS_H
        for (const m of side) {
          const size = officeSize(m.staff)
          rooms.push({
            id: `office-${m.id}`,
            name: `${m.name}'s Office`,
            kind: 'office',
            owner: m.id,
            seats: m.staff,
            x: leftSide ? hallX - size.w : hallX + HALL,
            y: oy,
            w: size.w,
            h: size.h
          })
          oy += size.h
        }
      }
      place(wing.left, true)
      place(wing.right, false)
      wx += wing.width
    }
    y += bandH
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

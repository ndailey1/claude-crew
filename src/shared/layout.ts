import { MIN_ROOM, REQUIRED_ROOMS, TEAMS, type OfficeLayout, type RoomSpec } from './types'

// Three rows of rooms joined by two corridors, with the Hangout in the middle.
export const DEFAULT_LAYOUT: OfficeLayout = {
  rooms: [
    { id: 'research', name: 'Research', kind: 'team', x: 0, y: 0, w: 12, h: 8 },
    { id: 'engineering', name: 'Engineering', kind: 'team', x: 12, y: 0, w: 14, h: 8 },
    { id: 'product', name: 'Product', kind: 'team', x: 26, y: 0, w: 12, h: 8 },
    { id: 'hall-north', name: 'North Hall', kind: 'hall', x: 0, y: 8, w: 38, h: 3 },
    { id: 'ops', name: 'Ops', kind: 'team', x: 0, y: 11, w: 12, h: 9 },
    { id: 'hangout', name: 'Hangout', kind: 'hangout', x: 12, y: 11, w: 14, h: 9 },
    { id: 'design', name: 'Design', kind: 'team', x: 26, y: 11, w: 12, h: 9 },
    { id: 'hall-south', name: 'South Hall', kind: 'hall', x: 0, y: 20, w: 38, h: 3 },
    { id: 'ceo', name: 'CEO Office', kind: 'ceo', x: 0, y: 23, w: 12, h: 8 },
    { id: 'lobby', name: 'Lobby', kind: 'lobby', x: 12, y: 23, w: 14, h: 8 },
    { id: 'briefing', name: 'Briefing', kind: 'briefing', x: 26, y: 23, w: 12, h: 8 }
  ]
}

export function overlaps(a: RoomSpec, b: RoomSpec): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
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
    for (const k of ['x', 'y', 'w', 'h'] as const)
      if (!Number.isInteger(r[k]) || r[k] < 0 || r[k] > 400) return `${r.name} has a bad ${k}`
    const min = MIN_ROOM[r.kind]
    if (r.w < min.w || r.h < min.h) return `${r.name} must be at least ${min.w}×${min.h}`
  }
  for (const kind of REQUIRED_ROOMS)
    if (rooms.filter((r) => r.kind === kind).length !== 1)
      return `Exactly one ${kind} room is needed`
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++)
      if (overlaps(rooms[i], rooms[j])) return `${rooms[i].name} overlaps ${rooms[j].name}`
  return null
}

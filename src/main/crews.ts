import { app } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync
} from 'node:fs'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { writeJson } from './board'

// Saved crews. Every crew's files (crew.json, layout.json, ...) live in userData/crews/<id>/, and
// every crew runs at the same time (see fleet.ts). crews.json lists the crews and which one is
// shown. Agent worktrees (userData/worktrees) and the tour's progress are shared by all crews.

export const CREW_FILES = [
  'crew.json',
  'layout.json',
  'sessions.json',
  'board.json',
  'briefing.json',
  'runtime.json'
]

export interface CrewIndex {
  // The crew on screen.
  active: string
  crews: { id: string; name: string }[]
  // Written by versions that ran one crew at a time, while switching to this crew (see upgrade).
  switching?: string
}

const MAX_NAME = 40

const userData = (): string => app.getPath('userData')
const indexFile = (): string => join(userData(), 'crews.json')
export const crewDir = (id: string): string => join(userData(), 'crews', id)

export const cleanName = (name: string): string =>
  String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)

function saveIndex(index: CrewIndex): void {
  mkdirSync(userData(), { recursive: true })
  writeJson(indexFile(), index)
}

// Named after the repo most of its managers work in. The tour's demo agent (which works in its
// repo, not a worktree) doesn't count.
function nameFor(dir: string): string {
  try {
    const agents = JSON.parse(readFileSync(join(dir, 'crew.json'), 'utf8')) as {
      repo?: string | null
      workdir?: string
    }[]
    const counts = new Map<string, number>()
    for (const a of agents)
      if (a.repo && a.workdir !== a.repo)
        counts.set(basename(a.repo), (counts.get(basename(a.repo)) ?? 0) + 1)
    const top = [...counts].sort((x, y) => y[1] - x[1])[0]
    if (top) return cleanName(top[0])
  } catch {
    // no roster yet
  }
  return 'My crew'
}

// The first start makes the index from the crews already on disk. If crews.json is missing or
// unreadable, the crew folders are listed again, so no crew is lost.
export function loadIndex(): CrewIndex {
  let index: CrewIndex | null = null
  if (existsSync(indexFile())) {
    try {
      const stored = JSON.parse(readFileSync(indexFile(), 'utf8')) as CrewIndex
      if (typeof stored?.active !== 'string' || !Array.isArray(stored.crews))
        throw new Error('not a crew index')
      index = stored
    } catch (err) {
      copyFileSync(indexFile(), `${indexFile()}.bak`)
      console.warn(`Could not read ${indexFile()}; a copy is in ${indexFile()}.bak.`, err)
    }
  }
  if (!index) {
    const folder = join(userData(), 'crews')
    const listed = (existsSync(folder) ? readdirSync(folder) : [])
      .filter((id) => existsSync(join(crewDir(id), 'crew.json')))
      .map((id) => ({ id, name: nameFor(crewDir(id)) }))
    // A crew from before crews had folders (its files in userData itself), or a first start.
    const first =
      existsSync(join(userData(), 'crew.json')) || !listed.length
        ? [{ id: randomUUID().slice(0, 8), name: nameFor(userData()) }]
        : []
    index = { active: (first[0] ?? listed[0]).id, crews: [...first, ...listed] }
    saveIndex(index)
  }
  return upgrade(index)
}

// Versions that ran one crew at a time kept the running crew's files in userData itself and
// copied them in and out on every switch. They move into the crew's own folder, once.
function upgrade(index: CrewIndex): CrewIndex {
  if (index.switching) {
    // A switch cut short by a crash: the crew switched from was saved to its folder first, and
    // the one switched to still has its whole copy in its folder; what was copied of it into
    // userData is dropped.
    for (const name of CREW_FILES) rmSync(join(userData(), name), { force: true })
    const done = { active: index.switching, crews: index.crews }
    saveIndex(done)
    return done
  }
  // One rename per file, so a crash halfway is finished on the next start.
  for (const name of CREW_FILES) {
    const old = join(userData(), name)
    if (!existsSync(old)) continue
    mkdirSync(crewDir(index.active), { recursive: true })
    renameSync(old, join(crewDir(index.active), name))
  }
  return index
}

// Saves a new crew with this roster (not running yet); returns its id.
export function addCrew(index: CrewIndex, name: string, roster: unknown): [CrewIndex, string] {
  const id = randomUUID().slice(0, 8)
  mkdirSync(crewDir(id), { recursive: true })
  writeJson(join(crewDir(id), 'crew.json'), roster)
  const next = { ...index, crews: [...index.crews, { id, name }] }
  saveIndex(next)
  return [next, id]
}

export function showCrew(index: CrewIndex, id: string): CrewIndex {
  if (!index.crews.some((c) => c.id === id)) throw new Error('That crew is gone')
  const next = { ...index, active: id }
  saveIndex(next)
  return next
}

export function renameCrew(index: CrewIndex, id: string, name: string): CrewIndex {
  if (!index.crews.some((c) => c.id === id)) throw new Error('That crew is gone')
  const next = { ...index, crews: index.crews.map((c) => (c.id === id ? { ...c, name } : c)) }
  saveIndex(next)
  return next
}

// Deletes a crew's files: its roster, sessions, layout and board.
export function removeCrew(index: CrewIndex, id: string): CrewIndex {
  if (id === index.active) throw new Error('Switch to another crew before removing this one')
  const next = { ...index, crews: index.crews.filter((c) => c.id !== id) }
  saveIndex(next)
  rmSync(crewDir(id), { recursive: true, force: true })
  return next
}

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

// Saved crews. The active crew's files stay where a single crew always kept them
// (userData/crew.json, layout.json, ...), so an existing install upgrades in place. Every other
// crew's files wait in userData/crews/<id>/. crews.json lists the crews and which one is active.
// Agent worktrees (userData/worktrees) and the tour's progress are shared by all crews.

export const CREW_FILES = [
  'crew.json',
  'layout.json',
  'sessions.json',
  'board.json',
  'briefing.json',
  'runtime.json'
]

export interface CrewIndex {
  active: string
  crews: { id: string; name: string }[]
  // Set while this crew's files are being put in place (see finishSwitch).
  switching?: string
}

const MAX_NAME = 40

const userData = (): string => app.getPath('userData')
const indexFile = (): string => join(userData(), 'crews.json')
const savedDir = (id: string): string => join(userData(), 'crews', id)

export const cleanName = (name: string): string =>
  String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)

function saveIndex(index: CrewIndex): void {
  mkdirSync(userData(), { recursive: true })
  writeJson(indexFile(), index)
}

// A file of a crew that isn't running, or null.
export function readSaved(id: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(savedDir(id), file), 'utf8'))
  } catch {
    return null
  }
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

// The first start makes the index from the crew already on disk. If crews.json is missing or
// unreadable, the saved folders are listed again, so no saved crew is lost. A switch cut short
// by a crash is finished here.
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
    const saved = existsSync(folder)
      ? readdirSync(folder).filter((id) => existsSync(join(savedDir(id), 'crew.json')))
      : []
    const id = randomUUID().slice(0, 8)
    index = {
      active: id,
      crews: [
        { id, name: nameFor(userData()) },
        ...saved.map((s) => ({ id: s, name: nameFor(savedDir(s)) }))
      ]
    }
    saveIndex(index)
  }
  return index.switching ? finishSwitch(index.switching, index) : index
}

// Makes `to` hold exactly the crew files `from` has.
function mirror(from: string, to: string): void {
  mkdirSync(to, { recursive: true })
  for (const name of CREW_FILES) {
    const src = join(from, name)
    const dest = join(to, name)
    if (existsSync(src)) {
      copyFileSync(src, `${dest}.tmp`)
      renameSync(`${dest}.tmp`, dest)
    } else rmSync(dest, { force: true })
  }
}

// Saves the active crew's files to its folder and puts crew `to`'s files in their place. The
// running crew must have written everything first. If `to`'s files can't all be put in place,
// the saved ones go back, so the folder never holds half of each crew.
export function switchFiles(index: CrewIndex, to: string): CrewIndex {
  mirror(userData(), savedDir(index.active))
  const marked = { ...index, switching: to }
  saveIndex(marked)
  try {
    return finishSwitch(to, marked)
  } catch (err) {
    try {
      mirror(savedDir(index.active), userData())
      saveIndex({ active: index.active, crews: index.crews })
    } catch (undo) {
      const text = (e: unknown): string => (e instanceof Error ? e.message : String(e))
      throw new Error(
        `Could not switch crews (${text(err)}), and could not put the previous crew back ` +
          `(${text(undo)}). The switch is finished at the next start.`,
        { cause: undo }
      )
    }
    throw err
  }
}

// Copies (not moves) `to`'s files into place, so this can run again after a crash; its folder
// is removed once crews.json names it active.
function finishSwitch(to: string, index: CrewIndex): CrewIndex {
  mirror(savedDir(to), userData())
  const done = { active: to, crews: index.crews }
  saveIndex(done)
  rmSync(savedDir(to), { recursive: true, force: true })
  return done
}

// Saves a new crew with this roster (not running yet); returns its id.
export function addCrew(index: CrewIndex, name: string, roster: unknown): [CrewIndex, string] {
  const id = randomUUID().slice(0, 8)
  mkdirSync(savedDir(id), { recursive: true })
  writeJson(join(savedDir(id), 'crew.json'), roster)
  const next = { ...index, crews: [...index.crews, { id, name }] }
  saveIndex(next)
  return [next, id]
}

export function renameCrew(index: CrewIndex, id: string, name: string): CrewIndex {
  if (!index.crews.some((c) => c.id === id)) throw new Error('That crew is gone')
  const next = { ...index, crews: index.crews.map((c) => (c.id === id ? { ...c, name } : c)) }
  saveIndex(next)
  return next
}

// Deletes a crew that isn't running: its roster, sessions, layout and board.
export function removeCrew(index: CrewIndex, id: string): CrewIndex {
  if (id === index.active) throw new Error('Switch to another crew before removing this one')
  const next = { ...index, crews: index.crews.filter((c) => c.id !== id) }
  saveIndex(next)
  rmSync(savedDir(id), { recursive: true, force: true })
  return next
}

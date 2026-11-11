import { app } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESERVED_SLASH, type SavedPrompt } from '../shared/types'

// Prompts the Owner saved with /save, for every crew: each is brought back by typing /its-name.
const MAX = 50
const file = (): string => join(app.getPath('userData'), 'prompts.json')

export function listPrompts(): SavedPrompt[] {
  try {
    const list = JSON.parse(readFileSync(file(), 'utf8'))
    return Array.isArray(list)
      ? list.filter((p) => typeof p?.name === 'string' && typeof p?.text === 'string')
      : []
  } catch {
    return []
  }
}

const store = (list: SavedPrompt[]): SavedPrompt[] => {
  writeFileSync(file(), JSON.stringify(list, null, 2))
  return list
}

// Named after its first words ("Write the release notes for…" is /write-the-release), made
// unique, and never one of the composer's own commands.
export function savePrompt(raw: unknown): SavedPrompt {
  const text = String(raw ?? '')
    .trim()
    .slice(0, 8000)
  if (!text) throw new Error('Type the prompt after /save')
  const list = listPrompts()
  if (list.length >= MAX) throw new Error(`${MAX} saved prompts at most: delete some in Settings`)
  const base =
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .join('-')
      .slice(0, 24) || 'prompt'
  const taken = new Set([...list.map((p) => p.name), ...RESERVED_SLASH])
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
  const saved = { name, text }
  store([...list, saved])
  return saved
}

export function removePrompt(name: string): SavedPrompt[] {
  return store(listPrompts().filter((p) => p.name !== name))
}

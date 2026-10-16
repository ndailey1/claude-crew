import type { AgentSettings } from '../../../shared/types'

// Unsaved Config edits per agent: only the fields the user touched, so saving never
// overwrites a field that changed elsewhere in the meantime.
export type ConfigEdits = Record<string, Partial<AgentSettings>>

export function changedKeys(
  edits: Partial<AgentSettings> | undefined,
  saved: AgentSettings
): (keyof AgentSettings)[] {
  if (!edits) return []
  return (Object.keys(edits) as (keyof AgentSettings)[]).filter(
    (k) => JSON.stringify(edits[k]) !== JSON.stringify(saved[k])
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentSettings } from '../../../shared/types'

// Unsaved Profile edits per agent: only the fields the user touched, so saving never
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

export interface SaveStatus {
  ok: boolean
  text: string
}

// What each Profile card says about its last save: "Saved" fades after a moment, a problem
// stays until the next change.
export function useFlash(): [
  Record<string, SaveStatus | null>,
  (card: string, status: SaveStatus | null) => void
] {
  const [all, setAll] = useState<Record<string, SaveStatus | null>>({})
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const flash = useCallback((card: string, status: SaveStatus | null): void => {
    setAll((m) => ({ ...m, [card]: status }))
    if (timers.current[card]) clearTimeout(timers.current[card])
    if (status?.ok)
      timers.current[card] = setTimeout(
        () => setAll((m) => (m[card] === status ? { ...m, [card]: null } : m)),
        2500
      )
  }, [])
  useEffect(() => {
    const t = timers.current
    return () => {
      for (const timer of Object.values(t)) clearTimeout(timer)
    }
  }, [])
  return [all, flash]
}

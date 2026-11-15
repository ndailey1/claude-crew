import { createContext, useContext } from 'react'
import type { BoardConflict } from '../../../shared/types'

// "Show technical details" (Settings): one switch for the whole app. Off, nothing on screen
// names a branch, a tool, a full path or a git command; on, everything shows as the crew sees it.
export const TechDetails = createContext(false)
export const useDetails = (): boolean => useContext(TechDetails)

// Two teammates reaching for the same thing, without the branch names and paths the crew gets
// (BoardConflict.text): "Ops and Ada are both changing notes.md. Both have been told."
export function overlapText(c: BoardConflict, nameOf: (agentId: string) => string): string {
  const r = c.resource.trim()
  const what = /^branch:/i.test(r)
    ? 'the same copy of the project'
    : /^pr[:\s#]/i.test(r)
      ? 'the same review request'
      : r.replace(/\/+$/, '').split('/').pop() || 'the same files'
  const [a, b] = c.agentIds.map(nameOf)
  return `${a} and ${b} are both changing ${what}. Both have been told.`
}

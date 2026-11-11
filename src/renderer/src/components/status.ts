import type { AgentStatus, ChecklistItem } from '../../../shared/types'

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  running_tool: 'Working',
  waiting_approval: 'Needs you',
  done: 'Done',
  failed: 'Failed'
}

// Tool names as the feed shows them: "mcp__crew__claim" becomes "crew · claim".
export const toolName = (tool: string): string =>
  tool.startsWith('mcp__') ? tool.slice(5).split('__').join(' · ') : tool

// How far a checklist is, as "2/5"; null when there is nothing left to follow: no list, or
// every step done and nobody working on it any more.
export function progress(items: ChecklistItem[] | undefined, running: boolean): string | null {
  if (!items?.length) return null
  const done = items.filter((i) => i.status === 'completed').length
  return done === items.length && !running ? null : `${done}/${items.length}`
}

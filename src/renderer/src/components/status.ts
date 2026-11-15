import {
  PAUSED_BUDGET,
  PAUSED_PLAN,
  PAUSED_RESTART,
  PAUSED_STOP,
  type AgentInfo,
  type AgentStatus,
  type ChecklistItem
} from '../../../shared/types'

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  running_tool: 'Working',
  waiting_approval: 'Needs you',
  done: 'Done',
  failed: 'Failed',
  waiting_slot: 'Waiting for a slot'
}

// What a held queue says in the roster: why it is held and how much waits, instead of "Idle".
function heldLabel(agent: AgentInfo, reason: string): string {
  const waiting = agent.queued ? ` · ${agent.queued} waiting` : ''
  if (reason === PAUSED_RESTART) return `Paused: app restarted${waiting}`
  if (reason === PAUSED_STOP) return `Stopped${waiting}`
  if (reason === PAUSED_PLAN) return `Paused: not on a Claude plan${waiting}`
  return `Paused: ${reason}${waiting}`
}

export function stateOf(agent: AgentInfo): { key: string; label: string } {
  if (!agent.running && agent.paused)
    return agent.paused === PAUSED_BUDGET
      ? { key: 'budget', label: 'Out of budget' }
      : { key: 'paused', label: heldLabel(agent, agent.paused) }
  return { key: agent.status, label: STATUS_LABEL[agent.status] }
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

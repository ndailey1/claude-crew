import { PAUSED_BUDGET, type AgentInfo, type AgentStatus } from '../../../shared/types'

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  running_tool: 'Working',
  waiting_approval: 'Needs you',
  done: 'Done',
  failed: 'Failed',
  waiting_slot: 'Waiting for a slot'
}

// The roster's state: a held queue says why (out of budget, or paused) instead of "Idle".
export function stateOf(agent: AgentInfo): { key: string; label: string } {
  if (!agent.running && agent.paused)
    return agent.paused === PAUSED_BUDGET
      ? { key: 'budget', label: 'Out of budget' }
      : { key: 'paused', label: 'Paused' }
  return { key: agent.status, label: STATUS_LABEL[agent.status] }
}

// Tool names as the feed shows them: "mcp__crew__claim" becomes "crew · claim".
export const toolName = (tool: string): string =>
  tool.startsWith('mcp__') ? tool.slice(5).split('__').join(' · ') : tool

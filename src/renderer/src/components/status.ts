import type { AgentStatus } from '../../../shared/types'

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

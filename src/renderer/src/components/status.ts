import type { AgentStatus } from '../../../shared/types'

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  running_tool: 'Working',
  waiting_approval: 'Needs you',
  done: 'Done',
  failed: 'Failed'
}

// What a request would do, in words for people who don't know the tool names.
export function plainAction(tool: string): string {
  if (tool === 'Write') return 'save a file'
  if (['Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) return 'change a file'
  if (tool === 'Bash') return 'run a command'
  if (tool === 'WebFetch') return 'open a web page'
  if (tool === 'WebSearch') return 'search the web'
  if (tool === 'Task' || tool === 'Agent') return 'bring in a helper'
  if (['Read', 'Glob', 'Grep'].includes(tool)) return 'read files'
  return `use ${tool.startsWith('mcp__') ? tool.split('__').pop() : tool}`
}

// Tool names as the feed shows them: "mcp__crew__claim" becomes "crew · claim".
export const toolName = (tool: string): string =>
  tool.startsWith('mcp__') ? tool.slice(5).split('__').join(' · ') : tool

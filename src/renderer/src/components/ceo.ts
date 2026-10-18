import { CEO_ID, type AgentSnapshot, type PermissionRequest } from '../../../shared/types'
import { describe } from './describe'

const firstLine = (text: string, max: number): string => {
  const line =
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// The CEO's one line about a teammate's approval request, built from what the app already
// knows (no model call): whose task the teammate is on, and what they want to do. Approvals
// themselves stay the Owner's.
export function ceoFraming(snap: AgentSnapshot, request: PermissionRequest): string {
  const who = request.agentName
  const ask = describe(request.toolName, request.input, snap.agent.workdir).ask
  if (snap.agent.id === CEO_ID) return `I'd like to ${ask}. Your call.`
  const task = [...snap.log].reverse().find((e) => e.kind === 'task')
  const job = task ? `"${firstLine(task.text, 70)}"` : ''
  if (task?.kind === 'task' && task.delegated)
    return `${who} is on the job I gave them (${job}) and wants to ${ask}. Your call.`
  if (task) return `You asked ${who} to ${job}; they want to ${ask}. Your call.`
  return `${who} wants to ${ask}. Your call.`
}

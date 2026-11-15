import { CEO_ID, type AgentSnapshot, type PermissionRequest } from '../../../shared/types'
import { describe, firstLine } from '../../../shared/describe'

// The CEO's one line about a teammate's approval request, built from what the app already
// knows (no model call): whose task the teammate is on, and what they want to do. Approvals
// themselves stay the Owner's.
export function ceoFraming(snap: AgentSnapshot, request: PermissionRequest): string {
  const who = request.agentName
  if (request.toolName === 'AskUserQuestion') {
    const about = [...snap.log].reverse().find((e) => e.kind === 'task')
    const job = about ? ` about "${firstLine(about.text, 70)}"` : ''
    return snap.agent.id === CEO_ID
      ? `I need your call${job}. Pick an option below.`
      : `${who} needs your call${job}. Pick an option below.`
  }
  if (request.toolName === 'ExitPlanMode') {
    const about = [...snap.log].reverse().find((e) => e.kind === 'task')
    const job = about ? ` for "${firstLine(about.text, 70)}"` : ''
    return `${who} has a plan${job}. Nothing changes until you approve it.`
  }
  const ask = describe(request.toolName, request.input, snap.agent.workdir).ask
  if (snap.agent.id === CEO_ID) return `I'd like to ${ask}. Your call.`
  const task = [...snap.log].reverse().find((e) => e.kind === 'task')
  const job = task ? `"${firstLine(task.text, 70)}"` : ''
  // A staff member asks on their manager's behalf: the job was given to the manager.
  const manager = snap.agent.name
  const doing = request.agentId === snap.agent.id ? 'is on' : `is helping ${manager} with`
  if (task?.kind === 'task' && task.delegated)
    return `${who} ${doing} the job I gave ${request.agentId === snap.agent.id ? 'them' : manager} (${job}) and wants to ${ask}. Your call.`
  if (task)
    return `You asked ${manager} to ${job}; ${who === manager ? 'they' : who} want${who === manager ? '' : 's'} to ${ask}. Your call.`
  return `${who} wants to ${ask}. Your call.`
}

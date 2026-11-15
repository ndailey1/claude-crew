import { CEO_ID, type AgentSnapshot, type PermissionRequest } from '../../../shared/types'
import { firstLine } from '../../../shared/describe'

// The CEO's one line about a teammate's approval request, built from what the app already
// knows (no model call): whose task the teammate is on, and what they want to do. Approvals
// themselves stay the Owner's.
// For an approval the card already says who wants what, so the CEO only adds whose job it is
// part of, and says nothing when there is nothing to add.
export function ceoFraming(snap: AgentSnapshot, request: PermissionRequest): string | null {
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
  if (snap.agent.id === CEO_ID) return null
  const task = [...snap.log].reverse().find((e) => e.kind === 'task')
  const job = task ? `"${firstLine(task.text, 70)}"` : ''
  // A staff member asks on their manager's behalf: the job was given to the manager.
  const manager = snap.agent.name
  const own = request.agentId === snap.agent.id
  if (task?.kind === 'task' && task.delegated)
    return own
      ? `This is part of the job I gave them: ${job}. Your call.`
      : `${who} is helping ${manager} with the job I gave ${manager}: ${job}. Your call.`
  if (task)
    return own
      ? `This is part of what you asked ${manager} for: ${job}. Your call.`
      : `${who} is helping ${manager} with what you asked for: ${job}. Your call.`
  return null
}

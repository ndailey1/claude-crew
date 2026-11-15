import type { AgentInfo, AgentUsage } from '../../../shared/types'
import { todayUsage, tokens, totalTokens } from './fmt'

// Today's work for the agent in Comms, on one line: how many tasks. With technical details it
// adds tokens and the last task's turns. What the work would cost is in Usage only.
export function UsageBadge({
  usage,
  details = false
}: {
  usage: AgentUsage
  details?: boolean
}): React.JSX.Element {
  const today = todayUsage(usage)
  const last = usage.lastTask
  return (
    <div
      className="usage-line"
      title={`${usage.total.tasks} task${usage.total.tasks === 1 ? '' : 's'} in all. It's covered by your plan.`}
    >
      <span>
        {today?.tasks ?? 0} task{today?.tasks === 1 ? '' : 's'} today
        {details && ` · ${tokens(today ? totalTokens(today) : 0)} tokens`}
      </span>
      {details && last && (
        <span>
          Last task {last.turns} turn{last.turns === 1 ? '' : 's'}
        </span>
      )}
    </div>
  )
}

// Shown in Comms while the queue is on hold (after a restart, the plan's usage limit or Stop).
export function QueueNotice({ agent }: { agent: AgentInfo }): React.JSX.Element | null {
  if (!agent.paused) return null
  return (
    <div className="queue-notice">
      <span>
        {agent.paused}
        {agent.queued ? ` · ${agent.queued} task${agent.queued === 1 ? '' : 's'} waiting` : ''}
      </span>
      <button onClick={() => void window.api.resumeQueue(agent.id)}>Resume</button>
      <button className="danger" onClick={() => void window.api.clearQueue(agent.id)}>
        Clear
      </button>
    </div>
  )
}

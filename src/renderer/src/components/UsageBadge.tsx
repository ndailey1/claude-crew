import type { AgentInfo, AgentSnapshot, AgentUsage } from '../../../shared/types'
import { COST_HINT, todayUsage, tokens, totalTokens, work } from './fmt'

// Today's work for the agent in Comms, on one line. The last task is in the tooltip; with the
// chat's technical details it shows too, along with tokens and turns.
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
      title={`${COST_HINT}${last ? ` Last task: ${work(last.costUsd)}.` : ''} All time: ${work(usage.total.costUsd)} over ${usage.total.tasks} task${usage.total.tasks === 1 ? '' : 's'}.`}
    >
      <span>
        Today {work(today?.costUsd ?? 0)} · {today?.tasks ?? 0} task{today?.tasks === 1 ? '' : 's'}
        {details && ` · ${tokens(today ? totalTokens(today) : 0)} tokens`}
      </span>
      {details && last && (
        <span>
          Last task {work(last.costUsd)} · {last.turns} turn{last.turns === 1 ? '' : 's'}
        </span>
      )}
    </div>
  )
}

// The whole crew's work today, for the roster footer.
export function CrewSpend({ agents }: { agents: AgentSnapshot[] }): React.JSX.Element | null {
  const total = agents.reduce((n, a) => n + (todayUsage(a.usage)?.costUsd ?? 0), 0)
  if (!total) return null
  return (
    <span className="crew-spend" title={`${COST_HINT} This is the whole crew, today.`}>
      {work(total)}
    </span>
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

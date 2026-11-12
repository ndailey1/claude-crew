import type { AgentInfo, AgentSnapshot, AgentUsage, BudgetCaps } from '../../../shared/types'
import { COST_HINT, todayUsage, tokens, totalTokens, usd, work } from './fmt'

// Today's work for the agent in Comms, with its last task. Tokens, turns and the limits (which
// live in Config → Budget) only show with the feed's details.
export function UsageBadge({
  usage,
  caps,
  details = false
}: {
  usage: AgentUsage
  caps: BudgetCaps
  details?: boolean
}): React.JSX.Element {
  const today = todayUsage(usage)
  const last = usage.lastTask
  const limits = [
    caps.taskUsd && `${usd(caps.taskUsd)} per task`,
    caps.dayUsd && `${usd(caps.dayUsd)} per day`,
    caps.taskTurns && `${caps.taskTurns} turn${caps.taskTurns === 1 ? '' : 's'} per task`
  ].filter(Boolean)
  const pct = caps.dayUsd && today ? Math.min(100, (today.costUsd / caps.dayUsd) * 100) : null
  return (
    <div
      className="usage-line"
      title={`${COST_HINT} All time: ${work(usage.total.costUsd)} over ${usage.total.tasks} task${usage.total.tasks === 1 ? '' : 's'}.`}
    >
      <span>
        Today {work(today?.costUsd ?? 0)} · {today?.tasks ?? 0} task{today?.tasks === 1 ? '' : 's'}
        {details && ` · ${tokens(today ? totalTokens(today) : 0)} tokens`}
      </span>
      {last && (
        <span>
          Last task {work(last.costUsd)}
          {details && ` · ${last.turns} turn${last.turns === 1 ? '' : 's'}`}
        </span>
      )}
      {pct !== null && (
        <span
          className={`meter usage-meter ${pct >= 100 ? 'full' : ''}`}
          title={`${Math.round(pct)}% of today's limit`}
        >
          <span style={{ width: `${pct}%` }} />
        </span>
      )}
      {details && limits.length > 0 && (
        <span className="usage-caps">Limits: {limits.join(' · ')}</span>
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

// Shown in Comms while the queue is on hold (after a restart, a budget stop or Stop).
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

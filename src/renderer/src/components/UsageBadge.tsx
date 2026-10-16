import type { AgentInfo, AgentSnapshot, AgentUsage, BudgetCaps } from '../../../shared/types'
import { todayUsage, tokens, totalTokens, usd } from './fmt'

// Today's spend for the agent in Comms, with its last task and any caps.
export function UsageBadge({
  usage,
  caps
}: {
  usage: AgentUsage
  caps: BudgetCaps
}): React.JSX.Element {
  const today = todayUsage(usage)
  const last = usage.lastTask
  const limits = [
    caps.taskTurns && `${caps.taskTurns} turns/task`,
    caps.taskUsd && `${usd(caps.taskUsd)}/task`,
    caps.dayUsd && `${usd(caps.dayUsd)}/day`
  ].filter(Boolean)
  const pct = caps.dayUsd && today ? Math.min(100, (today.costUsd / caps.dayUsd) * 100) : null
  return (
    <div
      className="usage-line"
      title={
        `Estimated by the Agent SDK, not a bill. Today: ${today?.inputTokens ?? 0} input, ` +
        `${today?.outputTokens ?? 0} output, ${today?.cacheReadTokens ?? 0} cache-read and ` +
        `${today?.cacheWriteTokens ?? 0} cache-write tokens. All time: ` +
        `${usd(usage.total.costUsd)} over ${usage.total.tasks} task(s).`
      }
    >
      <span>
        Today {usd(today?.costUsd ?? 0)} · {tokens(today ? totalTokens(today) : 0)} tok ·{' '}
        {today?.tasks ?? 0} task{today?.tasks === 1 ? '' : 's'}
      </span>
      {last && (
        <span>
          Last {usd(last.costUsd)} · {last.turns} turn{last.turns === 1 ? '' : 's'}
        </span>
      )}
      {pct !== null && (
        <span className={`meter usage-meter ${pct >= 100 ? 'full' : ''}`}>
          <span style={{ width: `${pct}%` }} />
        </span>
      )}
      {limits.length > 0 && <span className="usage-caps">Caps: {limits.join(' · ')}</span>}
    </div>
  )
}

// The whole crew's spend today, for the roster footer.
export function CrewSpend({ agents }: { agents: AgentSnapshot[] }): React.JSX.Element | null {
  const total = agents.reduce((n, a) => n + (todayUsage(a.usage)?.costUsd ?? 0), 0)
  if (!total) return null
  return (
    <span className="crew-spend" title="Spent today by the whole crew (Agent SDK estimate)">
      {usd(total)}
    </span>
  )
}

// Shown in Comms while the queue is on hold (after a restart or a budget stop).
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

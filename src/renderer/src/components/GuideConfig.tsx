import type { AgentSnapshot } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { COST_HINT, todayUsage, usd, work } from './fmt'

// Guide's Config: nothing to change. Its model, effort, access and budget are fixed so it stays
// a cheap, safe helper; this only shows them.
export function GuideConfig({
  snapshot,
  palette,
  tabs
}: {
  snapshot: AgentSnapshot
  palette: Palette
  tabs: React.ReactNode
}): React.JSX.Element {
  const { agent, policy, usage } = snapshot
  const caps = policy.caps
  const today = todayUsage(usage)?.costUsd ?? 0
  const card = (title: string, children: React.ReactNode): React.JSX.Element => (
    <section className="config-card open" data-section={title}>
      <div className="config-card-head">
        <span className="config-title">{title}</span>
        <span className="config-status">Fixed</span>
      </div>
      <div className="config-body">{children}</div>
    </section>
  )
  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="comms-agent">
        <Avatar accent={agent.accent} look={lookOf(agent)} palette={palette} size={40} />
        <div className="comms-id">
          <div className="comms-name">{agent.name}</div>
          <div className="comms-role">
            Your helper at the front desk. Its settings are fixed, so there is nothing to change
            here.
          </div>
        </div>
      </div>
      <div className="config-form">
        <div className="config-scroll">
          {card(
            'What Guide does',
            <p className="hint">
              Guide answers questions about how Claude Crew works and can briefly highlight part of
              the screen. It can&apos;t read or change your files, run anything, message teammates
              or change settings. For real work, ask the CEO.
            </p>
          )}
          {card(
            'Model',
            <p className="hint">
              Always Haiku, the fastest and cheapest Claude, at low effort: plenty for answering
              questions.
            </p>
          )}
          {card(
            'Budget',
            <p className="hint" title={COST_HINT}>
              At most {caps.taskTurns} turns and {usd(caps.taskUsd ?? 0)} per answer, and{' '}
              {usd(caps.dayUsd ?? 0)} a day. Today: {work(today)}.
            </p>
          )}
        </div>
      </div>
    </aside>
  )
}

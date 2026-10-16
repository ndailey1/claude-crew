import type { AgentSnapshot, HandoffEvent } from '../../../shared/types'
import { ago } from './fmt'

// The Board's hand-off card: standing rules, then the latest hand-offs.
export function HandoffList({
  handoffs,
  crew
}: {
  handoffs: HandoffEvent[]
  crew: AgentSnapshot[]
}): React.JSX.Element | null {
  const name = (id: string): string => crew.find((a) => a.agent.id === id)?.agent.name ?? id
  const standing = crew.flatMap((a) => a.policy.handoffs.map((h) => ({ ...h, from: a.agent.name })))
  const recent = handoffs.slice(0, 8)
  if (!standing.length && !recent.length) return null
  return (
    <div className="briefing-update done handoff-card">
      <div className="briefing-who">
        <span className="crew-name">Hand-offs</span>
        <span className="briefing-status">{standing.length} standing</span>
      </div>
      <div className="prose">
        {standing.map((h) => (
          <p key={h.id}>
            Always: {h.from} → {name(h.to)}
            {h.instruction && <span className="hint"> · {h.instruction}</span>}
          </p>
        ))}
        {recent.map((e) => (
          <p key={e.id} className={e.status === 'skipped' ? 'handoff-skipped' : ''}>
            {e.fromName} → {e.toName}
            <span className="hint">
              {' '}
              · {e.status === 'skipped' ? `skipped: ${e.note}` : e.note.toLowerCase()} · step{' '}
              {e.depth} · {ago(e.ts)}
            </span>
          </p>
        ))}
      </div>
    </div>
  )
}

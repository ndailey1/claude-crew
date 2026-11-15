import type { AgentSnapshot, RequestProgress } from '../../../shared/types'
import { requestCounts, TASK_STATUS } from './requests'

const SHOWN = 5

// The Board's card for the Owner's requests: what the CEO handed out for each and how it stands.
export function RequestList({
  requests,
  crew
}: {
  requests: RequestProgress[]
  crew: AgentSnapshot[]
}): React.JSX.Element | null {
  const name = (id: string): string => crew.find((a) => a.agent.id === id)?.agent.name ?? id
  if (!requests.length) return null
  return (
    <>
      {requests.slice(0, SHOWN).map((r) => (
        <div key={r.id} className="briefing-update done request-card">
          <div className="briefing-who">
            <span className="crew-name">Request</span>
            <span className="briefing-status">{requestCounts(r.tasks)}</span>
          </div>
          <div className="prose">
            {r.title && <p>“{r.title}”</p>}
            {r.tasks.map((t, i) => (
              <p key={i} className={t.status === 'failed' ? 'handoff-skipped' : ''}>
                {name(t.agentId)}: {t.task.split('\n')[0]}
                <span className="hint">
                  {' · '}
                  {t.status === 'waiting' && t.waitingOn?.length
                    ? `Waiting for ${[...new Set(t.waitingOn.map(name))].join(' and ')}`
                    : TASK_STATUS[t.status]}
                </span>
              </p>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

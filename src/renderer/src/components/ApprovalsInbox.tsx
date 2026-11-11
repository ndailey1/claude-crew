import type { AgentSnapshot, PermissionDecision, PermissionRequest } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { ceoFraming } from './ceo'
import { describe } from './describe'
import { questionsOf } from './questions'
import { Popover } from './Popover'

// Under the description: what it would write or run, if there is more to see.
function preview(request: PermissionRequest): string | null {
  const input = request.input
  for (const key of ['content', 'new_string', 'command', 'prompt']) {
    if (typeof input[key] === 'string') return input[key] as string
  }
  return null
}

interface Props {
  // Agents with a pending request, oldest request first.
  pending: AgentSnapshot[]
  palette: Palette
  onOpen: (agentId: string) => void
}

// Every pending approval across the crew, answerable in one place.
export function ApprovalsInbox({ pending, palette, onOpen }: Props): React.JSX.Element {
  const count = pending.length
  const respond = (agentId: string, requestId: string, decision: PermissionDecision): void =>
    void window.api.respond(agentId, requestId, decision)

  return (
    <Popover
      label="Approvals"
      className="inbox-pop"
      trigger={(open, toggle) => (
        <button
          className={`chip approvals-chip inbox-chip ${count ? 'active' : 'quiet'} ${open ? 'open' : ''}`}
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          {count > 0 && <span className="approvals-count">{count}</span>}
          {count === 0
            ? 'No approvals'
            : count === 1
              ? `${pending[0].permission!.agentName} ${pending[0].permission!.toolName === 'AskUserQuestion' ? 'has a question' : pending[0].permission!.toolName === 'ExitPlanMode' ? 'has a plan' : 'needs approval'}`
              : 'approvals waiting'}
        </button>
      )}
    >
      <div className="popover-head">Approvals</div>
      {count === 0 ? (
        <p className="popover-empty">
          Nothing needs your approval right now. Teammates ask you before anything risky, even on
          jobs the CEO handed them.
        </p>
      ) : (
        <ul className="inbox-list">
          {pending.map((snap) => {
            const { agent, permission } = snap
            const request = permission!
            const question = request.toolName === 'AskUserQuestion'
            const plan = request.toolName === 'ExitPlanMode'
            const line = question
              ? (questionsOf(request)[0]?.question ?? null)
              : plan
                ? String(request.input.plan ?? '')
                : preview(request)
            const said = describe(request.toolName, request.input, agent.workdir)
            return (
              <li key={request.id} className="inbox-item">
                <Avatar
                  accent={agent.accent}
                  look={lookOf(agent)}
                  palette={palette}
                  skin={agent.skin}
                  size={28}
                />
                <div className="inbox-main">
                  <div className="inbox-ceo" title="What your CEO knows about this request">
                    <Avatar accent={0} look="ceo" palette={palette} size={18} />
                    <span>{ceoFraming(snap, request)}</span>
                  </div>
                  <div className="inbox-who" title={request.toolName}>
                    <button
                      className="link"
                      onClick={() => onOpen(agent.id)}
                      title={`Open ${agent.name}'s comms`}
                    >
                      {request.agentName}
                    </button>{' '}
                    {question
                      ? 'has a question for you'
                      : plan
                        ? 'has a plan for you'
                        : `wants to ${said.ask}`}
                  </div>
                  {line && (
                    <div className="inbox-preview mono" title={line}>
                      {line.slice(0, 300)}
                    </div>
                  )}
                  <div className="inbox-actions">
                    {question ? (
                      <>
                        <button className="primary" onClick={() => onOpen(agent.id)}>
                          Answer
                        </button>
                        <button
                          onClick={() => respond(agent.id, request.id, 'deny')}
                          title="They'll pick the most sensible option themselves"
                        >
                          Skip
                        </button>
                      </>
                    ) : plan ? (
                      <>
                        <button className="primary" onClick={() => onOpen(agent.id)}>
                          Read the plan
                        </button>
                        <button onClick={() => respond(agent.id, request.id, 'allow')}>
                          Approve
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="primary"
                          onClick={() => respond(agent.id, request.id, 'allow')}
                        >
                          Allow
                        </button>
                        {request.canAlwaysAllow && (
                          <button onClick={() => respond(agent.id, request.id, 'always')}>
                            Always allow
                          </button>
                        )}
                        <button
                          className="danger"
                          onClick={() => respond(agent.id, request.id, 'deny')}
                        >
                          Deny
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Popover>
  )
}

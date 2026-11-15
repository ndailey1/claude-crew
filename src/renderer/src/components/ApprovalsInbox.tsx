import type { AgentSnapshot, PermissionDecision, PermissionRequest } from '../../../shared/types'
import { RISK_LABEL, riskOf } from '../../../shared/risk'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { ceoFraming } from './ceo'
import { describe } from '../../../shared/describe'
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

// Every pending approval across the crew, answerable in one place: each with how risky it is,
// and the plain ones (not questions or plans) allowable in one go. The chip only shows while
// something waits.
export function ApprovalsInbox({ pending, palette, onOpen }: Props): React.JSX.Element | null {
  const count = pending.length
  const respond = (agentId: string, requestId: string, decision: PermissionDecision): void =>
    void window.api.respond(agentId, requestId, decision)
  // Every waiting request, not just each teammate's oldest (their staff can ask too).
  const items = pending.flatMap((snap) =>
    (snap.permissions.length ? snap.permissions : [snap.permission!]).map((request) => ({
      snap,
      request,
      risk: riskOf(request.toolName, request.input, snap.agent.workdir)
    }))
  )
  const plain = items.filter(
    (i) => i.request.toolName !== 'AskUserQuestion' && i.request.toolName !== 'ExitPlanMode'
  )
  const low = plain.filter((i) => i.risk === 'low')
  const allowAll = (list: typeof plain): void => {
    for (const i of list) respond(i.snap.agent.id, i.request.id, 'allow')
  }

  // Nothing waiting: no chip.
  if (!count) return null
  return (
    <Popover
      label="Approvals"
      className="inbox-pop"
      trigger={(open, toggle) => (
        <button
          className={`chip approvals-chip inbox-chip active ${open ? 'open' : ''}`}
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <span className="approvals-count">{count}</span>
          {count === 1
            ? `${pending[0].permission!.agentName} ${pending[0].permission!.toolName === 'AskUserQuestion' ? 'has a question' : pending[0].permission!.toolName === 'ExitPlanMode' ? 'has a plan' : 'needs approval'}`
            : 'approvals waiting'}
        </button>
      )}
    >
      {(close) => {
        // Answer, Read the plan and a name lead to that teammate's Comms: the list steps aside.
        const go = (id: string): void => {
          close()
          onOpen(id)
        }
        return (
          <>
            <div className="popover-head">Approvals</div>
            <>
              {plain.length > 1 && (
                <div className="inbox-batch">
                  {low.length > 0 && low.length < plain.length && (
                    <button
                      onClick={() => allowAll(low)}
                      title="Allow every low-risk request (reading and looking things up)"
                    >
                      Allow {low.length} low-risk
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const high = plain.filter((i) => i.risk === 'high').length
                      if (
                        high &&
                        !confirm(
                          `Allow all ${plain.length} requests, including ${high} high-risk ${high === 1 ? 'one' : 'ones'}? Questions and plans are left for you.`
                        )
                      )
                        return
                      allowAll(plain)
                    }}
                    title="Allow every request waiting here; questions and plans are left for you"
                  >
                    Allow all {plain.length}
                  </button>
                </div>
              )}
              <ul className="inbox-list">
                {items.map(({ snap, request, risk }) => {
                  const { agent } = snap
                  const question = request.toolName === 'AskUserQuestion'
                  const plan = request.toolName === 'ExitPlanMode'
                  const line = question
                    ? (questionsOf(request)[0]?.question ?? null)
                    : plan
                      ? String(request.input.plan ?? '')
                      : preview(request)
                  const said = describe(request.toolName, request.input, agent.workdir)
                  return (
                    <li
                      key={request.id}
                      className={`inbox-item risk-${question || plan ? 'ask' : risk}`}
                    >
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
                            onClick={() => go(agent.id)}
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
                        {!question && !plan && (
                          <span className={`risk-tag risk-${risk}`}>{RISK_LABEL[risk]}</span>
                        )}
                        {line && (
                          <div className="inbox-preview mono" title={line}>
                            {line.slice(0, 300)}
                          </div>
                        )}
                        <div className="inbox-actions">
                          {question ? (
                            <>
                              <button className="primary" onClick={() => go(agent.id)}>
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
                              <button className="primary" onClick={() => go(agent.id)}>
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
            </>
          </>
        )
      }}
    </Popover>
  )
}

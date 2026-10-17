import type { AgentSnapshot, PermissionDecision, PermissionRequest } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { Popover } from './Popover'
import { plainAction } from './status'

function toolLabel(tool: string): string {
  return tool.startsWith('mcp__') ? tool.split('__').pop()! : tool
}

// One line that says what the tool will touch: the command, file, URL or raw input.
function preview(request: PermissionRequest): string {
  const input = request.input
  for (const key of ['command', 'file_path', 'notebook_path', 'url', 'pattern', 'path']) {
    if (typeof input[key] === 'string') return input[key] as string
  }
  return JSON.stringify(input)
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
              ? `${pending[0].permission!.agentName} needs approval`
              : 'approvals waiting'}
        </button>
      )}
    >
      <div className="popover-head">Approvals</div>
      {count === 0 ? (
        <p className="popover-empty">Nothing needs your approval right now.</p>
      ) : (
        <ul className="inbox-list">
          {pending.map(({ agent, permission }) => {
            const request = permission!
            const line = preview(request)
            return (
              <li key={request.id} className="inbox-item">
                <Avatar accent={agent.accent} palette={palette} size={28} />
                <div className="inbox-main">
                  <div className="inbox-who">
                    <button
                      className="link"
                      onClick={() => onOpen(agent.id)}
                      title={`Open ${agent.name}'s comms`}
                    >
                      {request.agentName}
                    </button>{' '}
                    wants to {plainAction(request.toolName)}{' '}
                    <span className="inbox-tool" title={request.toolName}>
                      ({toolLabel(request.toolName)})
                    </span>
                  </div>
                  <div className="inbox-preview mono" title={line}>
                    {line.slice(0, 300)}
                  </div>
                  <div className="inbox-actions">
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

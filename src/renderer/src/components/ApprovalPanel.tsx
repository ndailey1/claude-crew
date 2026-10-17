import type { PermissionDecision, PermissionRequest, RuleSuggestion } from '../../../shared/types'
import { AlwaysAllow } from './RuleOffer'
import { plainAction } from './status'

function Preview({ request }: { request: PermissionRequest }): React.JSX.Element {
  const input = request.input
  const str = (k: string): string | undefined =>
    typeof input[k] === 'string' ? (input[k] as string) : undefined

  if (str('command')) {
    return (
      <>
        {str('description') && <div className="approval-desc">{str('description')}</div>}
        <pre className="mono approval-code">$ {str('command')}</pre>
      </>
    )
  }
  if (str('file_path')) {
    const body =
      str('content') ??
      (str('new_string') !== undefined
        ? `- ${str('old_string')}\n+ ${str('new_string')}`
        : undefined)
    return (
      <>
        <div className="mono approval-path">{str('file_path')}</div>
        {body !== undefined && <pre className="mono approval-code">{body.slice(0, 2000)}</pre>}
      </>
    )
  }
  return <pre className="mono approval-code">{JSON.stringify(input, null, 2).slice(0, 2000)}</pre>
}

interface Props {
  request: PermissionRequest
  onDecide: (decision: PermissionDecision, rule?: RuleSuggestion) => void
}

export function ApprovalPanel({ request, onDecide }: Props): React.JSX.Element {
  return (
    <div className="approval" role="alertdialog" aria-label="Approval required">
      <div className="approval-head">
        <span className="approval-badge">Approval needed</span>
        <span>
          {request.agentName} wants to {plainAction(request.toolName)}{' '}
          <span className="mono muted">({request.toolName})</span>
        </span>
      </div>
      <Preview request={request} />
      <div className="approval-actions">
        <button className="primary" onClick={() => onDecide('allow')}>
          Allow
        </button>
        {request.canAlwaysAllow && (
          <AlwaysAllow key={request.id} request={request} onDecide={onDecide} />
        )}
        <button className="danger" onClick={() => onDecide('deny')}>
          Deny
        </button>
      </div>
    </div>
  )
}

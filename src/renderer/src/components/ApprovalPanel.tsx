import type { PermissionDecision, PermissionRequest, RuleSuggestion } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { describe } from './describe'
import { AlwaysAllow } from './RuleOffer'
import { QuestionPanel } from './QuestionPanel'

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
  // The file is named in the head; show what goes into it.
  if (str('file_path')) {
    const body =
      str('content') ??
      (str('new_string') !== undefined
        ? `- ${str('old_string')}\n+ ${str('new_string')}`
        : undefined)
    return body !== undefined ? (
      <pre className="mono approval-code">{body.slice(0, 2000)}</pre>
    ) : (
      <></>
    )
  }
  return <pre className="mono approval-code">{JSON.stringify(input, null, 2).slice(0, 2000)}</pre>
}

interface Props {
  request: PermissionRequest
  workdir: string
  onDecide: (decision: PermissionDecision, rule?: RuleSuggestion) => void
  // For a question (AskUserQuestion): the Owner's picks, question text → chosen label(s).
  onAnswer?: (answers: Record<string, string>) => void
  // The CEO's line about the request (see ceo.ts), with the palette to draw its face.
  framing?: string | null
  palette?: Palette
}

export function ApprovalPanel({
  request,
  workdir,
  onDecide,
  onAnswer,
  framing,
  palette
}: Props): React.JSX.Element {
  if (request.toolName === 'AskUserQuestion')
    return (
      <QuestionPanel
        request={request}
        onAnswer={onAnswer ?? (() => onDecide('allow'))}
        onSkip={() => onDecide('deny')}
        framing={framing}
        palette={palette}
      />
    )
  return (
    <div className="approval" role="alertdialog" aria-label="Approval required">
      {framing && palette && (
        <div className="ceo-note">
          <Avatar accent={0} look="ceo" palette={palette} size={22} />
          <span>
            <strong>CEO:</strong> {framing}
          </span>
        </div>
      )}
      <div className="approval-head">
        <span className="approval-badge">Approval needed</span>
        <span title={`${request.toolName} ${String(request.input.file_path ?? '')}`.trim()}>
          {request.agentName} wants to {describe(request.toolName, request.input, workdir).ask}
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

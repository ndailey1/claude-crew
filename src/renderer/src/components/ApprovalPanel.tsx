import type { PermissionDecision, PermissionRequest, RuleSuggestion } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { describe } from '../../../shared/describe'
import { useDetails } from './details'
import { AlwaysAllow } from './RuleOffer'
import { QuestionPanel } from './QuestionPanel'
import { PlanPanel } from './PlanPanel'

// The exact command, file contents or change, folded away under the plain one-line summary.
function Raw({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <details className="approval-raw">
      <summary>{label}</summary>
      {children}
    </details>
  )
}

export function Preview({ request }: { request: PermissionRequest }): React.JSX.Element {
  const input = request.input
  const str = (k: string): string | undefined =>
    typeof input[k] === 'string' ? (input[k] as string) : undefined

  if (str('command')) {
    return (
      <>
        {str('description') && <div className="approval-desc">{str('description')}</div>}
        <Raw label="Show the exact command">
          <pre className="mono approval-code">$ {str('command')}</pre>
        </Raw>
      </>
    )
  }
  // The file is named in the head; show what goes into it.
  if (str('file_path')) {
    const content = str('content')
    const body =
      content ??
      (str('new_string') !== undefined
        ? `- ${str('old_string')}\n+ ${str('new_string')}`
        : undefined)
    return body !== undefined ? (
      <Raw label={content !== undefined ? 'Show what goes in the file' : 'Show the exact change'}>
        <pre className="mono approval-code">{body.slice(0, 2000)}</pre>
      </Raw>
    ) : (
      <></>
    )
  }
  return (
    <Raw label="Show the details">
      <pre className="mono approval-code">{JSON.stringify(input, null, 2).slice(0, 2000)}</pre>
    </Raw>
  )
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
  // For a plan (ExitPlanMode): what the Owner wants changed before the teammate starts.
  onRevise?: (note: string) => void
}

export function ApprovalPanel({
  request,
  workdir,
  onDecide,
  onAnswer,
  framing,
  palette,
  onRevise
}: Props): React.JSX.Element {
  const details = useDetails()
  if (request.toolName === 'ExitPlanMode')
    return (
      <PlanPanel
        request={request}
        onApprove={() => onDecide('allow')}
        onReject={() => onDecide('deny')}
        onRevise={onRevise}
        framing={framing}
        palette={palette}
      />
    )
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
        <span
          title={
            details
              ? `${request.toolName} ${String(request.input.file_path ?? '')}`.trim()
              : undefined
          }
        >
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

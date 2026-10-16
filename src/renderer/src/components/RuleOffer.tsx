import { useState } from 'react'
import type { PermissionDecision, PermissionRequest, RuleSuggestion } from '../../../shared/types'
import { describeRule } from '../../../shared/rules'

const HINT: Record<string, string> = {
  Bash: 'Command prefix',
  Edit: 'Path glob in the workdir',
  WebFetch: 'Domain'
}

// "Always allow…" in the approval card: allow now and offer to save a standing rule.
export function AlwaysAllow({
  request,
  onDecide
}: {
  request: PermissionRequest
  onDecide: (decision: PermissionDecision, rule?: RuleSuggestion) => void
}): React.JSX.Element {
  const suggested = request.suggestedRule ?? { tool: request.toolName, match: '' }
  const [open, setOpen] = useState(false)
  const [match, setMatch] = useState(suggested.match)
  if (!open) return <button onClick={() => setOpen(true)}>Always allow…</button>
  const rule = { tool: suggested.tool, match: match.trim() }
  return (
    <div className="rule-offer">
      <div>
        Save a rule so this is allowed without asking from now on, also while you&apos;re away:
        allow <strong>{describeRule(rule)}</strong>
      </div>
      <input
        autoFocus
        value={match}
        onChange={(e) => setMatch(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onDecide('always', rule)}
        placeholder={HINT[suggested.tool] ?? 'Input prefix (empty = any use)'}
      />
      <div className="approval-actions">
        <button className="primary" onClick={() => onDecide('always', rule)}>
          Allow &amp; save rule
        </button>
        <button onClick={() => onDecide('always')}>Allow, don&apos;t save</button>
        <button className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}

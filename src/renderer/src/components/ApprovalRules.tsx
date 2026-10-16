import { useState } from 'react'
import type { ApprovalRule } from '../../../shared/types'
import { describeRule } from '../../../shared/rules'
import { errorText } from './fmt'

const KINDS: { tool: string; label: string; placeholder: string }[] = [
  { tool: 'Bash', label: 'Shell command', placeholder: 'Command prefix, e.g. npm test' },
  { tool: 'Edit', label: 'Edit files', placeholder: 'Path glob in the workdir, e.g. src/**' },
  { tool: 'WebFetch', label: 'Web fetch', placeholder: 'Domain, e.g. docs.python.org' },
  { tool: 'WebSearch', label: 'Web search', placeholder: 'Leave empty for any search' },
  { tool: '', label: 'Other tool…', placeholder: 'Input prefix (empty = any use)' }
]

// Standing approvals for one agent, saved as soon as they change.
export function ApprovalRules({
  agentId,
  rules
}: {
  agentId: string
  rules: ApprovalRule[]
}): React.JSX.Element {
  const [kind, setKind] = useState(KINDS[0])
  const [otherTool, setOtherTool] = useState('')
  const [match, setMatch] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async (next: ApprovalRule[]): Promise<boolean> => {
    setError(null)
    try {
      await window.api.setPolicy(agentId, { rules: next })
      return true
    } catch (err) {
      setError(errorText(err))
      return false
    }
  }

  const add = async (): Promise<void> => {
    const tool = kind.tool || otherTool.trim()
    if (!tool) return setError('Name the tool, e.g. mcp__github__create_issue')
    if (await save([...rules, { id: '', tool, match: match.trim() }])) setMatch('')
  }

  return (
    <div className="rules">
      {rules.length === 0 && (
        <p className="hint">No rules yet. Requests that match a rule are allowed without asking.</p>
      )}
      {rules.map((r) => (
        <div key={r.id} className="rule-row">
          <span className="mono rule-tool">{r.tool}</span>
          <span className="rule-desc">{describeRule(r)}</span>
          <button
            type="button"
            className="link"
            title="Remove rule"
            onClick={() => void save(rules.filter((x) => x.id !== r.id))}
          >
            ✕
          </button>
        </div>
      ))}
      <div className="rule-add">
        <select
          value={kind.label}
          onChange={(e) => setKind(KINDS.find((k) => k.label === e.target.value) ?? KINDS[0])}
        >
          {KINDS.map((k) => (
            <option key={k.label}>{k.label}</option>
          ))}
        </select>
        {!kind.tool && (
          <input
            value={otherTool}
            onChange={(e) => setOtherTool(e.target.value)}
            placeholder="Tool name"
          />
        )}
        <input
          value={match}
          onChange={(e) => setMatch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            void add()
          }}
          placeholder={kind.placeholder}
        />
        <button type="button" onClick={() => void add()}>
          Add rule
        </button>
      </div>
      {error && <div className="composer-error">{error}</div>}
      <p className="hint">
        A command rule covers every part of a chained command (each part needs a rule) and never
        commands that write files with &gt;. Rules also apply while you are away.
      </p>
    </div>
  )
}

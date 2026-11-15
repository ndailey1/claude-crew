import { useState } from 'react'
import type { ApprovalRule } from '../../../shared/types'
import { describeRule } from '../../../shared/rules'
import type { SaveStatus } from './configDraft'
import { useDetails } from './details'
import { errorText } from './fmt'
import { RULE_KINDS as KINDS, ruleKind } from './rules'

// Standing approvals for one agent, saved as soon as they change.
export function ApprovalRules({
  agentId,
  rules,
  mode = 'simple',
  onStatus
}: {
  agentId: string
  rules: ApprovalRule[]
  // 'other': only the form for a tool that isn't one of the usual kinds.
  mode?: 'simple' | 'other'
  onStatus?: (status: SaveStatus) => void
}): React.JSX.Element {
  const [kind, setKind] = useState(KINDS[0])
  const details = useDetails()
  const [otherTool, setOtherTool] = useState('')
  const [match, setMatch] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async (next: ApprovalRule[]): Promise<boolean> => {
    setError(null)
    try {
      await window.api.setPolicy(agentId, { rules: next })
      onStatus?.({ ok: true, text: 'Saved' })
      return true
    } catch (err) {
      setError(errorText(err))
      onStatus?.({ ok: false, text: 'Not saved' })
      return false
    }
  }

  const add = async (): Promise<void> => {
    const tool = mode === 'other' ? otherTool.trim() : kind.tool
    if (!tool) return setError("Type the tool's name first.")
    if (await save([...rules, { id: '', tool, match: match.trim() }])) setMatch('')
  }
  const onEnter = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void add()
  }

  if (mode === 'other')
    return (
      <div className="rules">
        <div className="rule-add">
          <input
            value={otherTool}
            onChange={(e) => setOtherTool(e.target.value)}
            onKeyDown={onEnter}
            placeholder="The tool's exact name"
          />
          <input
            value={match}
            onChange={(e) => setMatch(e.target.value)}
            onKeyDown={onEnter}
            placeholder="Allow when its input starts with… (empty = always)"
          />
          <button type="button" onClick={() => void add()}>
            Add rule
          </button>
        </div>
        {error && <div className="composer-error">{error}</div>}
        <p className="hint">
          For a tool that isn&apos;t one of the kinds above, such as one from a connected service.
          The rule shows up in Approval rules like any other.
        </p>
      </div>
    )

  return (
    <div className="rules">
      {rules.length === 0 && (
        <p className="hint">No rules yet. Requests that match a rule are allowed without asking.</p>
      )}
      {rules.map((r) => (
        <div key={r.id} className="rule-row">
          <span
            className="rule-desc"
            title={details ? `${ruleKind(r.tool)} (${r.tool})` : undefined}
          >
            {describeRule(r)}
          </span>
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
        <input
          value={match}
          onChange={(e) => setMatch(e.target.value)}
          onKeyDown={onEnter}
          placeholder={kind.placeholder}
        />
        <button type="button" onClick={() => void add()}>
          Add rule
        </button>
      </div>
      {error && <div className="composer-error">{error}</div>}
      <p className="hint">
        A rule for commands covers each part of a combined command separately, and never a command
        that writes to a file with &gt;. Rules also apply while you&apos;re away.
      </p>
    </div>
  )
}

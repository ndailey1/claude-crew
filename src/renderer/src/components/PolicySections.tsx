import { useState } from 'react'
import type { AgentSnapshot, HandoffRule } from '../../../shared/types'
import { ApprovalRules } from './ApprovalRules'
import { ruleSummary } from './rules'
import { useFlash, type SaveStatus } from './configDraft'
import { errorText } from './fmt'
import { useCrewNames } from './useCrewNames'

type SectionComponent = (props: {
  title: string
  summary: string
  status?: SaveStatus | null
  children: React.ReactNode
}) => React.JSX.Element

function Handoffs({
  agentId,
  agentName,
  handoffs,
  onStatus
}: {
  agentId: string
  agentName: string
  handoffs: HandoffRule[]
  onStatus: (status: SaveStatus) => void
}): React.JSX.Element {
  const [names, reload] = useCrewNames()
  const [to, setTo] = useState('')
  const [instruction, setInstruction] = useState('')
  const [error, setError] = useState<string | null>(null)
  const nameOf = (id: string): string => names.find((n) => n.id === id)?.name ?? id

  const save = async (next: HandoffRule[]): Promise<boolean> => {
    setError(null)
    try {
      await window.api.setPolicy(agentId, { handoffs: next })
      onStatus({ ok: true, text: 'Saved' })
      return true
    } catch (err) {
      setError(errorText(err))
      onStatus({ ok: false, text: 'Not saved' })
      return false
    }
  }

  return (
    <div className="rules">
      {handoffs.map((h) => (
        <div key={h.id} className="rule-row">
          <span className="rule-desc">
            Every finished task → <strong>{nameOf(h.to)}</strong>
            {h.instruction && <span className="hint"> · {h.instruction}</span>}
          </span>
          <button
            type="button"
            className="link"
            title="Remove hand-off"
            onClick={() => void save(handoffs.filter((x) => x.id !== h.id))}
          >
            ✕
          </button>
        </div>
      ))}
      <div className="rule-add">
        <select value={to} onFocus={reload} onChange={(e) => setTo(e.target.value)}>
          <option value="">Hand results to…</option>
          {names
            .filter((n) => n.id !== agentId)
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
        </select>
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder="Optional instruction, e.g. review and test it"
        />
        <button
          type="button"
          disabled={!to}
          onClick={() =>
            void save([...handoffs, { id: '', to, instruction }]).then((ok) => {
              if (!ok) return
              setTo('')
              setInstruction('')
            })
          }
        >
          Add
        </button>
      </div>
      {error && <div className="composer-error">{error}</div>}
      <p className="hint">
        When {agentName} finishes, the summary goes to this teammate as their next task. Chains stop
        after 3 steps.
      </p>
    </div>
  )
}

// Approval rules and hand-offs, as cards in the Profile tab. Each saves by itself. The CEO has
// neither: it never asks for approvals and delegates instead of handing off.
export function PolicySections({
  snapshot,
  Section,
  ceo = false
}: {
  snapshot: AgentSnapshot
  Section: SectionComponent
  ceo?: boolean
}): React.JSX.Element {
  const { agent, policy } = snapshot
  const [status, flash] = useFlash()
  return (
    <>
      {ceo ? null : (
        <>
          <Section
            title={`Approval rules (${policy.rules.length})`}
            summary={policy.rules.length ? ruleSummary(policy.rules) : 'Always ask'}
            status={status['Approval rules']}
          >
            <ApprovalRules
              agentId={agent.id}
              rules={policy.rules}
              onStatus={(s) => flash('Approval rules', s)}
            />
          </Section>
          <Section
            title={`Hand-offs (${policy.handoffs.length})`}
            summary={policy.handoffs.length ? 'Passes results on' : 'None'}
            status={status['Hand-offs']}
          >
            <Handoffs
              agentId={agent.id}
              agentName={agent.name}
              handoffs={policy.handoffs}
              onStatus={(s) => flash('Hand-offs', s)}
            />
          </Section>
        </>
      )}
    </>
  )
}

import { useState } from 'react'
import type { AgentSnapshot, BudgetCaps, HandoffRule } from '../../../shared/types'
import { ApprovalRules } from './ApprovalRules'
import { ReviewPanel } from './ReviewPanel'
import { errorText, usd } from './fmt'
import { useCrewNames } from './useCrewNames'

type SectionComponent = (props: {
  title: string
  summary: string
  children: React.ReactNode
}) => React.JSX.Element

const num = (v: string): number | null => (v.trim() === '' ? null : Number(v))

function Caps({ agentId, caps }: { agentId: string; caps: BudgetCaps }): React.JSX.Element {
  const field = (n: number | null): string => (n === null ? '' : String(n))
  const [turns, setTurns] = useState(field(caps.taskTurns))
  const [task, setTask] = useState(field(caps.taskUsd))
  const [day, setDay] = useState(field(caps.dayUsd))
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const dirty =
    turns !== field(caps.taskTurns) || task !== field(caps.taskUsd) || day !== field(caps.dayUsd)

  const save = async (): Promise<void> => {
    try {
      await window.api.setPolicy(agentId, {
        caps: { taskTurns: num(turns), taskUsd: num(task), dayUsd: num(day) }
      })
      setStatus({ ok: true, text: 'Saved' })
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    }
  }

  return (
    <div className="caps">
      <div className="caps-grid">
        <label>
          Turns per task
          <input
            type="number"
            min={1}
            value={turns}
            onChange={(e) => setTurns(e.target.value)}
            placeholder="No limit"
          />
        </label>
        <label>
          $ per task
          <input
            type="number"
            min={0}
            step="0.05"
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="No limit"
          />
        </label>
        <label>
          $ per day
          <input
            type="number"
            min={0}
            step="0.5"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            placeholder="No limit"
          />
        </label>
      </div>
      <div className="row-actions">
        <button type="button" disabled={!dirty} onClick={() => void save()}>
          Save limits
        </button>
        {status && <span className={status.ok ? 'saved' : 'composer-error'}>{status.text}</span>}
      </div>
      <p className="hint">
        A task that hits a limit stops with a note in the feed. When the daily budget runs out, the
        queue pauses until tomorrow or until you raise it. Costs are the Agent SDK&apos;s estimates.
      </p>
    </div>
  )
}

function Handoffs({
  agentId,
  agentName,
  handoffs
}: {
  agentId: string
  agentName: string
  handoffs: HandoffRule[]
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
      return true
    } catch (err) {
      setError(errorText(err))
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
        When {agentName} finishes a task successfully, its final summary is queued as a task for the
        other agent. A chain of hand-offs stops after 3 steps, so agents can&apos;t loop. You can
        also pick a one-off hand-off when sending a task.
      </p>
    </div>
  )
}

// Budget, approval rules, hand-offs and worktree cleanup, as cards in the Config tab. They save
// on their own, separately from the form's Save button. The CEO only has a budget: it never
// asks for approvals and delegates instead of handing off.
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
  const [cleanup, setCleanup] = useState(false)
  const caps = policy.caps
  const capText =
    [
      caps.taskTurns && `${caps.taskTurns} turns`,
      caps.taskUsd && `${usd(caps.taskUsd)}/task`,
      caps.dayUsd && `${usd(caps.dayUsd)}/day`
    ]
      .filter(Boolean)
      .join(' · ') || 'No limits'
  return (
    <>
      <Section title="Budget" summary={capText}>
        <Caps key={JSON.stringify(caps)} agentId={agent.id} caps={caps} />
      </Section>
      {ceo ? null : (
        <>
          <Section
            title={`Approval rules (${policy.rules.length})`}
            summary={
              policy.rules.length ? policy.rules.map((r) => r.tool).join(', ') : 'Always ask'
            }
          >
            <ApprovalRules agentId={agent.id} rules={policy.rules} />
          </Section>
          <Section
            title={`Hand-offs (${policy.handoffs.length})`}
            summary={policy.handoffs.length ? 'Passes results on' : 'None'}
          >
            <Handoffs agentId={agent.id} agentName={agent.name} handoffs={policy.handoffs} />
          </Section>
        </>
      )}
      <Section title="Crew worktrees" summary="Clean up worktrees and branches no agent uses">
        <button type="button" onClick={() => setCleanup(true)}>
          Find unused worktrees…
        </button>
        {cleanup && (
          <ReviewPanel
            agentId={agent.id}
            agentName={agent.name}
            hasRepo={false}
            busy={agent.running}
            onClose={() => setCleanup(false)}
          />
        )}
      </Section>
    </>
  )
}

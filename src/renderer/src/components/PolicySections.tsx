import { useCallback, useEffect, useState } from 'react'
import type { AgentSnapshot, BudgetCaps, HandoffRule } from '../../../shared/types'
import { ApprovalRules } from './ApprovalRules'
import { ruleSummary } from './rules'
import { useFlash, type SaveStatus } from './configDraft'
import { errorText, usd } from './fmt'
import { useCrewNames } from './useCrewNames'

type SectionComponent = (props: {
  title: string
  summary: string
  status?: SaveStatus | null
  children: React.ReactNode
}) => React.JSX.Element

// Limits save a moment after the last keystroke, or when a field loses focus.
const WAIT_MS = 1200
const okField = (v: string, whole: boolean): boolean =>
  v.trim() === '' || (whole ? /^\d+$/ : /^\d+(\.\d+)?$/).test(v.trim())
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v.trim()))

function Caps({
  agentId,
  caps,
  onStatus
}: {
  agentId: string
  caps: BudgetCaps
  onStatus: (status: SaveStatus) => void
}): React.JSX.Element {
  const field = (n: number | null): string => (n === null ? '' : String(n))
  const [turns, setTurns] = useState(field(caps.taskTurns))
  const [task, setTask] = useState(field(caps.taskUsd))
  const [day, setDay] = useState(field(caps.dayUsd))
  const bad = {
    turns: !okField(turns, true),
    task: !okField(task, false),
    day: !okField(day, false)
  }
  const invalid = bad.turns || bad.task || bad.day
  const dirty =
    turns !== field(caps.taskTurns) || task !== field(caps.taskUsd) || day !== field(caps.dayUsd)

  const save = useCallback(async (): Promise<void> => {
    try {
      await window.api.setPolicy(agentId, {
        caps: { taskTurns: num(turns), taskUsd: num(task), dayUsd: num(day) }
      })
      onStatus({ ok: true, text: 'Saved' })
    } catch (err) {
      onStatus({ ok: false, text: `Not saved: ${errorText(err)}` })
    }
  }, [agentId, turns, task, day, onStatus])

  useEffect(() => {
    if (!dirty || invalid) return
    const timer = setTimeout(() => void save(), WAIT_MS)
    return () => clearTimeout(timer)
  }, [dirty, invalid, save])
  const blur = (): void => {
    if (dirty && !invalid) void save()
  }

  return (
    <div className="caps">
      <div className="caps-grid">
        <label>
          Turns per task
          <input
            inputMode="numeric"
            value={turns}
            aria-invalid={bad.turns}
            onChange={(e) => setTurns(e.target.value)}
            onBlur={blur}
            placeholder="No limit"
            title="One turn is one step of the teammate's work, like reading a file or running a command"
          />
        </label>
        <label>
          Per task ($)
          <input
            inputMode="decimal"
            value={task}
            aria-invalid={bad.task}
            onChange={(e) => setTask(e.target.value)}
            onBlur={blur}
            placeholder="No limit"
          />
        </label>
        <label>
          Per day ($)
          <input
            inputMode="decimal"
            value={day}
            aria-invalid={bad.day}
            onChange={(e) => setDay(e.target.value)}
            onBlur={blur}
            placeholder="No limit"
          />
        </label>
      </div>
      {invalid && (
        <span className="composer-error">
          Numbers only, e.g. 0.50. Leave a box empty for no limit.
        </span>
      )}
      <p className="hint">
        A task that hits a limit stops with a note in the chat. When the day&apos;s spending limit
        is reached, waiting tasks pause until tomorrow or until you raise it. Spending is an
        estimate of what the work would cost by the hour; it&apos;s covered by your plan.
      </p>
    </div>
  )
}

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
        When {agentName} finishes a task, its final summary is queued as a task for the other
        teammate. A chain of hand-offs stops after 3 steps, so teammates can&apos;t loop. You can
        also pick a one-off hand-off when sending a task.
      </p>
    </div>
  )
}

// Budget, approval rules and hand-offs, as cards in the Config tab. Each saves by itself. The
// CEO only has a budget: it never asks for approvals and delegates instead of handing off.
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
  const caps = policy.caps
  const capText =
    [
      caps.taskUsd && `${usd(caps.taskUsd)} per task`,
      caps.dayUsd && `${usd(caps.dayUsd)} per day`,
      caps.taskTurns && `${caps.taskTurns} turns per task`
    ]
      .filter(Boolean)
      .join(' · ') || 'No limits'
  const onBudget = useCallback((s: SaveStatus) => flash('Budget', s), [flash])
  return (
    <>
      <Section title="Budget" summary={capText} status={status['Budget']}>
        <Caps key={JSON.stringify(caps)} agentId={agent.id} caps={caps} onStatus={onBudget} />
      </Section>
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

import { useState } from 'react'
import type { AgentSnapshot, HiringState } from '../../../shared/types'

interface Props {
  hiring: HiringState
  crew: AgentSnapshot[]
}

const money = (n: number): string => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`

// "Let the crew hire": the switch and limit, and who was hired, asked for, declined or removed,
// with the reason and what each hire has cost so far.
export function HiresList({ hiring, crew }: Props): React.JSX.Element {
  const [error, setError] = useState('')
  const hired = hiring.hires.filter((h) => h.status === 'hired').length
  const run = (p: Promise<unknown>): void => {
    setError('')
    p.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  return (
    <div className="briefing-update done hires">
      <div className="briefing-who">
        <span className="crew-name">Hires</span>
        <span className="briefing-status">
          {hired} of {hiring.cap}
        </span>
      </div>
      <label
        className="briefing-auto"
        title="Managers can ask the CEO for a new manager, and the CEO can approve or decline"
      >
        <input
          type="checkbox"
          checked={hiring.enabled}
          onChange={(e) => run(window.api.hiring.set({ enabled: e.target.checked }))}
        />
        Let the crew hire
      </label>
      <label className="briefing-auto">
        Most at once
        <input
          type="number"
          min={0}
          max={20}
          value={hiring.cap}
          style={{ width: '4em', marginLeft: 8 }}
          onChange={(e) => run(window.api.hiring.set({ cap: Number(e.target.value) }))}
        />
      </label>
      {error && <p className="hint">{error}</p>}
      {hiring.requests.map((r) => (
        <div key={r.id} className="prose">
          <p>
            <b>Waiting:</b> {r.by} asked for {r.name} ({r.role}). {r.why}
          </p>
        </div>
      ))}
      {hiring.hires.map((h) => {
        const spent = crew.find((c) => c.agent.id === h.agentId)?.usage.total.costUsd ?? 0
        return (
          <div key={h.id} className="prose">
            <p>
              <b>{h.name}</b> ({h.role}) — {h.status}
              {h.status === 'hired' && <> · spent {money(spent)}</>}
            </p>
            <p className="hint">
              Asked by {h.by}: {h.why || 'no reason given'}
              <br />
              CEO: {h.reason}
            </p>
            {h.status === 'hired' && (
              <button onClick={() => run(window.api.hiring.remove(h.id))}>Remove</button>
            )}
          </div>
        )
      })}
      {!hiring.requests.length && !hiring.hires.length && (
        <p className="hint">
          {hiring.enabled
            ? 'Nobody has asked for a hire yet.'
            : 'Off. Turn it on and managers can ask the CEO for help; each hire has its own spending limit.'}
        </p>
      )}
    </div>
  )
}

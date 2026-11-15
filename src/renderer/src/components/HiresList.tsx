import { useState } from 'react'
import type { HiringState } from '../../../shared/types'
import { errorText } from './fmt'

interface Props {
  hiring: HiringState
}

// The crew's hires (the switch and the limit are in Settings): who was hired, asked for, declined or removed,
// with the reason. What a hire's work would cost is in Usage only.
export function HiresList({ hiring }: Props): React.JSX.Element {
  const [error, setError] = useState('')
  const hired = hiring.hires.filter((h) => h.status === 'hired').length
  const run = (p: Promise<unknown>): void => {
    setError('')
    p.catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <div className="briefing-update done hires">
      <div className="briefing-who">
        <span className="crew-name">Hires</span>
        <span className="briefing-status">
          {hired} of {hiring.cap}
        </span>
      </div>
      {error && <p className="hint">{error}</p>}
      {hiring.requests.map((r) => (
        <div key={r.id} className="prose">
          <p>
            <b>Waiting:</b> {r.by} asked for {r.name} ({r.role}). {r.why}
          </p>
        </div>
      ))}
      {hiring.hires.map((h) => (
        <div key={h.id} className="prose">
          <p>
            <b>{h.name}</b> ({h.role}) — {h.status}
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
      ))}
      {!hiring.requests.length && !hiring.hires.length && (
        <p className="hint">
          {hiring.enabled
            ? 'Nobody has asked for a hire yet.'
            : 'Off. Turn on Let the crew hire in Settings and managers can ask the CEO for help.'}
        </p>
      )}
    </div>
  )
}

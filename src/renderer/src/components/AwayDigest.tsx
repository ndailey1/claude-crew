import { useState } from 'react'
import type { AwayItem, AwayState } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { clock, errorText } from './fmt'
import { useEscape } from './useEscape'

// Top-bar switch. While away: rules still allow, everything else is denied, work keeps going.
export function AwayToggle({ away }: { away: AwayState }): React.JSX.Element {
  const denied = away.items.filter((i) => i.kind === 'denied').length
  return (
    <button
      className={`chip away-chip ${away.on ? 'on' : ''}`}
      role="switch"
      aria-checked={away.on}
      onClick={() => void window.api.setAway(!away.on)}
      title={
        away.on
          ? `Away${away.since ? ` since ${clock(away.since)}` : ''}. Approvals that no rule covers are denied; agents skip those steps and carry on. Click when you're back.`
          : "Going away? Agents keep working; anything that needs your approval (and no rule covers) is denied and listed for you when you're back."
      }
    >
      <span className="chip-label">Away</span>
      <span className="away-switch">
        <span />
      </span>
      {away.on && (
        <span className="chip-value">
          {away.items.length} event{away.items.length === 1 ? '' : 's'}
          {denied ? ` · ${denied} denied` : ''}
        </span>
      )}
    </button>
  )
}

function Group({
  title,
  items,
  render
}: {
  title: string
  items: AwayItem[]
  render: (item: AwayItem) => React.ReactNode
}): React.JSX.Element | null {
  if (!items.length) return null
  return (
    <section className="digest-group">
      <div className="config-label">
        {title} ({items.length})
      </div>
      {items.map((i) => (
        <div key={i.id} className="digest-item">
          <span className="hint mono">{clock(i.ts)}</span>
          {render(i)}
        </div>
      ))}
    </section>
  )
}

// "While you were away": shown after away mode is turned off, until dismissed. The CEO's
// summary comes first; the details follow.
export function AwayDigest({
  away,
  palette
}: {
  away: AwayState
  palette: Palette
}): React.JSX.Element | null {
  const [error, setError] = useState<string | null>(null)
  const digest = away.digest
  const close = (): void => void window.api.dismissDigest()
  // Escape closes the box from wherever the focus is, not only from inside it.
  useEscape(close, !!digest && !away.on)
  if (!digest || away.on) return null
  const of = (kind: AwayItem['kind']): AwayItem[] => digest.items.filter((i) => i.kind === kind)
  const minutes = Math.max(1, Math.round((digest.until - digest.since) / 60000))
  const approve = (id: string): void => {
    setError(null)
    window.api.approveDenied(id).catch((err) => setError(errorText(err)))
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="modal panel digest-modal"
        role="dialog"
        aria-label="While you were away"
        // Keys typed here never reach the map's keyboard shortcuts.
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header className="panel-head">
          <span>While you were away</span>
          <span className="hint">
            {clock(digest.since)}–{clock(digest.until)} ·{' '}
            {minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`}
          </span>
        </header>
        <div className="digest-body">
          {digest.items.length > 0 && digest.headline !== null && (
            <div className="ceo-note digest-headline">
              <Avatar accent={0} look="ceo" palette={palette} size={28} />
              <span>
                <strong>CEO:</strong>{' '}
                {digest.headline === undefined ? (
                  <span className="hint">Writing you a summary…</span>
                ) : (
                  digest.headline
                )}
              </span>
            </div>
          )}
          {digest.items.length === 0 && (
            <p className="hint">Nothing happened while you were out. All quiet.</p>
          )}
          <Group
            title="Denied requests"
            items={of('denied')}
            render={(i) =>
              i.kind === 'denied' && (
                <>
                  <span className="digest-text">
                    <strong>{i.agentName}</strong> wanted <span className="mono">{i.toolName}</span>
                    <span className="mono digest-detail">{i.summary}</span>
                  </span>
                  {i.approved ? (
                    <span className="saved">Queued</span>
                  ) : (
                    <button
                      onClick={() => approve(i.id)}
                      title="Queue that step as a task, approved this once"
                    >
                      Approve now
                    </button>
                  )}
                </>
              )
            }
          />
          <Group
            title="Budget stops"
            items={of('budget')}
            render={(i) =>
              i.kind === 'budget' && (
                <span className="digest-text">
                  <strong>{i.agentName}</strong> {i.text}
                </span>
              )
            }
          />
          <Group
            title="Tasks"
            items={of('task')}
            render={(i) =>
              i.kind === 'task' && (
                <span className={`digest-text ${i.ok ? '' : 'decision-deny'}`}>
                  <strong>{i.agentName}</strong> {i.ok ? 'finished: ' : 'failed: '}
                  {i.text}
                </span>
              )
            }
          />
          <Group
            title="Hand-offs"
            items={of('handoff')}
            render={(i) => i.kind === 'handoff' && <span className="digest-text">{i.text}</span>}
          />
          {error && <div className="composer-error">{error}</div>}
        </div>
        <footer className="panel-foot">
          <button className="primary" onClick={close}>
            Got it
          </button>
        </footer>
      </div>
    </div>
  )
}

import { useState } from 'react'
import type { AwayItem, AwayState } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { Clamp } from './Clamp'
import { describe, inputOf } from '../../../shared/describe'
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
          ? `Away${away.since ? ` since ${clock(away.since)}` : ''}${denied ? `, ${denied} request${denied === 1 ? '' : 's'} turned down` : ''}. Anything that needs your OK and no rule covers is turned down; teammates skip that step and carry on. Click when you're back.`
          : "Going away? Teammates keep working; anything that needs your OK (and no rule covers) is turned down and listed for you when you're back."
      }
    >
      <span className="chip-label">Away</span>
      <span className="away-switch">
        <span />
      </span>
      {away.on && (
        <span className="chip-value">
          {away.since ? `since ${clock(away.since)}` : 'on'}
          {away.items.length
            ? ` · ${away.items.length} thing${away.items.length === 1 ? '' : 's'} happened`
            : ''}
          {denied ? ` · ${denied} need${denied === 1 ? 's' : ''} you` : ''}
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
  palette,
  workdirs = {}
}: {
  away: AwayState
  palette: Palette
  // Each teammate's folder, so file paths read relative to it.
  workdirs?: Record<string, string>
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
                {digest.headline === undefined ? (
                  <>
                    <strong>CEO:</strong> <span className="hint">Writing you a summary…</span>
                  </>
                ) : (
                  <Clamp lines={3}>
                    <strong>CEO:</strong> {digest.headline}
                  </Clamp>
                )}
              </span>
            </div>
          )}
          {digest.items.length === 0 && (
            <p className="hint">Nothing happened while you were out. All quiet.</p>
          )}
          <Group
            title="Turned down while you were out"
            items={of('denied')}
            render={(i) =>
              i.kind === 'denied' && (
                <>
                  <span className="digest-text" title={`${i.toolName} ${i.summary}`}>
                    <strong>{i.agentName}</strong> wanted to{' '}
                    {describe(i.toolName, inputOf(i.toolName, i.summary), workdirs[i.agentId]).ask}
                    {/* Approve now runs exactly this, so it stays one click away. */}
                    {i.toolName === 'Bash' && (
                      <details className="approval-raw">
                        <summary>Show the exact command</summary>
                        <pre className="mono approval-code">$ {i.summary}</pre>
                      </details>
                    )}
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
            title="Stopped by the plan's usage limit"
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
          {/* Takes the focus from the Away switch, so Enter closes this instead of going away again. */}
          <button className="primary" onClick={close} autoFocus>
            Got it
          </button>
        </footer>
      </div>
    </div>
  )
}

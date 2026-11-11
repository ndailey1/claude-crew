import { useState } from 'react'
import type { QueuedItem } from '../../../shared/types'
import { errorText } from './fmt'

interface Props {
  agentId: string
  items: QueuedItem[] | undefined
  // Takes one of the Owner's own requests back into the message box, to change and resend.
  onEdit: (text: string) => void
}

// The requests waiting behind the one being worked on, next first: any one can be moved to
// the front or taken out, and one the Owner typed can be taken back to change it.
export function QueueList({ agentId, items, onEdit }: Props): React.JSX.Element | null {
  const [error, setError] = useState<string | null>(null)
  if (!items?.length) return null
  const attempt = (run: () => Promise<unknown>): void => {
    setError(null)
    run().catch((err) => setError(errorText(err)))
  }
  return (
    <details className="queue-list" open>
      <summary>
        Up next · {items.length} request{items.length === 1 ? '' : 's'} waiting
      </summary>
      <ol>
        {items.map((item, i) => (
          <li key={item.id}>
            <span className="queue-text" title={item.text}>
              {item.from && <span className="hint">{item.from}: </span>}
              {item.text}
            </span>
            <span className="queue-actions">
              {i > 0 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => attempt(() => window.api.queue.first(agentId, item.id))}
                  title="Move it to the front of the queue"
                >
                  Do next
                </button>
              )}
              {item.own && (
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    attempt(async () => onEdit(await window.api.queue.remove(agentId, item.id)))
                  }
                  title="Take it back into the message box to change it"
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                className="link"
                onClick={() => attempt(() => window.api.queue.remove(agentId, item.id))}
                title="Take it out of the queue; it won't be done"
              >
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>
      {error && <div className="composer-error">{error}</div>}
    </details>
  )
}

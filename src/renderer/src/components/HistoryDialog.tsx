import { useEffect, useState } from 'react'
import type { PastConversation, PastSummary } from '../../../shared/types'
import { Feed } from './Feed'
import { errorText } from './fmt'
import { Modal } from './Modal'

const day = (ts: number): string =>
  new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })

interface Props {
  agentId: string
  name: string
  workdir: string
  // A task is running: a conversation can be read, but not swapped in.
  busy: boolean
  onClose: () => void
}

// A teammate's past conversations (set aside by Start fresh): find one, read it, and pick it up
// again where it stopped.
export function HistoryDialog({ agentId, name, workdir, busy, onClose }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [list, setList] = useState<PastSummary[] | null>(null)
  const [open, setOpen] = useState<PastConversation | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Bumped to read the list again after a conversation is deleted.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    window.api.history
      .list(agentId, query)
      .then((found) => alive && setList(found))
      .catch((err) => alive && setError(errorText(err)))
    return () => {
      alive = false
    }
  }, [agentId, query, version])

  const attempt = (run: () => Promise<unknown>): void => {
    setError(null)
    run().catch((err) => setError(errorText(err)))
  }

  return (
    <Modal label={`${name}'s history`} onClose={onClose} closeOnBackdrop className="history">
      <header className="panel-head">
        <span>{open ? open.title : `${name} · History`}</span>
      </header>
      {open ? (
        <Feed log={open.log} name={name} workdir={workdir} details={false} />
      ) : (
        <div className="modal-body history-body">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search past conversations…"
            aria-label="Search past conversations"
          />
          {list && list.length === 0 && (
            <p className="hint">
              {query
                ? 'Nothing matches.'
                : `No past conversations yet. Start fresh sets the current one aside here, so you can read it again or pick it back up.`}
            </p>
          )}
          <ul className="history-list">
            {list?.map((p) => (
              <li key={p.id}>
                <button
                  className="history-item"
                  onClick={() =>
                    attempt(async () => setOpen(await window.api.history.get(agentId, p.id)))
                  }
                >
                  <span className="history-title">{p.title}</span>
                  {p.snippet && <span className="history-snippet">…{p.snippet}</span>}
                  <span className="hint">
                    {day(p.endedAt)} · {p.tasks} {p.tasks === 1 ? 'request' : 'requests'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <div className="composer-error history-error">{error}</div>}
      <footer className="panel-foot">
        {open ? (
          <>
            <button onClick={() => setOpen(null)}>Back</button>
            <button
              className="danger"
              onClick={() => {
                if (!confirm('Delete this conversation from History? This cannot be undone.'))
                  return
                attempt(async () => {
                  await window.api.history.remove(agentId, open.id)
                  setOpen(null)
                  setVersion((v) => v + 1)
                })
              }}
            >
              Delete
            </button>
            <button
              className="primary"
              disabled={busy}
              title={
                busy
                  ? `${name} is on a task: wait for it or stop it first`
                  : `${name} carries on from here; the current conversation moves to History`
              }
              onClick={() =>
                attempt(async () => {
                  await window.api.history.resume(agentId, open.id)
                  onClose()
                })
              }
            >
              Resume this conversation
            </button>
          </>
        ) : (
          <button onClick={onClose}>Close</button>
        )}
      </footer>
    </Modal>
  )
}

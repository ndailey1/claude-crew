import { useEffect, useState } from 'react'
import {
  CURRENT_CONVERSATION,
  type ConversationHit,
  type PastConversation,
  type PastSummary
} from '../../../shared/types'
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
// again where it stopped. "All teammates" searches everyone's, their current conversations too.
export function HistoryDialog({ agentId, name, workdir, busy, onClose }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [everyone, setEveryone] = useState(false)
  const [list, setList] = useState<(PastSummary & Partial<ConversationHit>)[] | null>(null)
  // The conversation being read, and whose it is.
  const [open, setOpen] = useState<
    (PastConversation & { owner: string; ownerName: string }) | null
  >(null)
  const [error, setError] = useState<string | null>(null)
  // Bumped to read the list again after a conversation is deleted.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    const find = everyone
      ? window.api.history.search(query)
      : window.api.history.list(agentId, query)
    find
      .then((found: (PastSummary & Partial<ConversationHit>)[]) => alive && setList(found))
      .catch((err) => alive && setError(errorText(err)))
    return () => {
      alive = false
    }
  }, [agentId, query, version, everyone])

  const attempt = (run: () => Promise<unknown>): void => {
    setError(null)
    run().catch((err) => setError(errorText(err)))
  }

  return (
    <Modal label={`${name}'s history`} onClose={onClose} closeOnBackdrop className="history">
      <header className="panel-head">
        <span>
          {open
            ? `${open.ownerName} · ${open.title}`
            : everyone
              ? 'Every teammate · Search'
              : `${name} · History`}
        </span>
      </header>
      {open ? (
        <Feed log={open.log} name={open.ownerName} workdir={workdir} details={false} />
      ) : (
        <div className="modal-body history-body">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              everyone ? "Search everyone's conversations…" : 'Search past conversations…'
            }
            aria-label="Search conversations"
          />
          <label className="history-scope">
            <input
              type="checkbox"
              checked={everyone}
              onChange={(e) => setEveryone(e.target.checked)}
            />
            All teammates, including what they are on now
          </label>
          {list && list.length === 0 && (
            <p className="hint">
              {everyone && query.trim().length < 2
                ? 'Type a word or two to search every teammate.'
                : query
                  ? 'Nothing matches.'
                  : `No past conversations yet. Start fresh sets the current one aside here, so you can read it again or pick it back up.`}
            </p>
          )}
          <ul className="history-list">
            {list?.map((p) => (
              <li key={`${p.agentId ?? agentId}:${p.id}`}>
                <button
                  className="history-item"
                  onClick={() =>
                    attempt(async () => {
                      const owner = p.agentId ?? agentId
                      const found = await window.api.history.get(owner, p.id)
                      setOpen({ ...found, owner, ownerName: p.agentName ?? name })
                    })
                  }
                >
                  <span className="history-title">
                    {p.agentName && <strong>{p.agentName} · </strong>}
                    {p.id === CURRENT_CONVERSATION ? `Now: ${p.title}` : p.title}
                  </span>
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
            {open.id !== CURRENT_CONVERSATION && (
              <button
                className="danger"
                onClick={() => {
                  if (!confirm('Delete this conversation from History? This cannot be undone.'))
                    return
                  attempt(async () => {
                    await window.api.history.remove(open.owner, open.id)
                    setOpen(null)
                    setVersion((v) => v + 1)
                  })
                }}
              >
                Delete
              </button>
            )}
            {open.id !== CURRENT_CONVERSATION && (
              <button
                className="primary"
                disabled={busy && open.owner === agentId}
                title={
                  busy && open.owner === agentId
                    ? `${name} is on a task: wait for it or stop it first`
                    : `${open.ownerName} carries on from here; their current conversation moves to History`
                }
                onClick={() =>
                  attempt(async () => {
                    await window.api.history.resume(open.owner, open.id)
                    onClose()
                  })
                }
              >
                Resume this conversation
              </button>
            )}
          </>
        ) : (
          <button onClick={onClose}>Close</button>
        )}
      </footer>
    </Modal>
  )
}

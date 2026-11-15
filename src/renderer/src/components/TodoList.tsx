import { useState } from 'react'
import type { AgentSnapshot, Todo } from '../../../shared/types'
import { errorText } from './fmt'

const STATE: Record<Todo['status'], string> = {
  open: 'To do',
  waiting: 'Starts when the team is free',
  doing: 'Under way',
  done: 'Done'
}
const ORDER: Todo['status'][] = ['doing', 'waiting', 'open']

interface Props {
  todos: Todo[]
  crew: AgentSnapshot[]
  // A manager's own list: every item shows its details, not only its one-line summary.
  detailed?: boolean
  // What to say when there is nothing on the list.
  empty: string
}

// To-do items, the ones under way first and the finished ones folded away. Starting one sends
// it to the CEO, which hands it to its manager: now, or once that manager has nothing on.
export function TodoList({ todos, crew, detailed, empty }: Props): React.JSX.Element {
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const attempt = (run: () => Promise<unknown>): void => {
    setError(null)
    run().catch((err) => setError(errorText(err)))
  }
  const name = (id: string | null): string | undefined =>
    crew.find((a) => a.agent.id === id)?.agent.name
  const live = ORDER.flatMap((status) =>
    todos.filter((t) => t.status === status).sort((a, b) => b.createdAt - a.createdAt)
  )
  const done = todos
    .filter((t) => t.status === 'done')
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))

  const row = (t: Todo): React.JSX.Element => {
    const { start, set, remove } = window.api.todos
    return (
      <li key={t.id} className={`todo todo-${t.status}`} data-todo={t.id}>
        <button
          type="button"
          className="todo-summary"
          aria-expanded={detailed || open === t.id}
          onClick={() => setOpen(open === t.id ? null : t.id)}
          title={detailed ? undefined : 'Show the details'}
        >
          {t.summary}
        </button>
        <div className="todo-meta hint">
          Item {t.id} · {name(t.agentId) ? `for ${name(t.agentId)}` : 'the CEO will route it'} ·{' '}
          {t.byId ? `suggested by ${t.byName}` : 'from you'}
          {t.status !== 'open' && <span className="todo-state"> · {STATE[t.status]}</span>}
          {t.closedAs && (
            <span className="todo-state">
              {' '}
              · {t.closedAs === 'merged' ? `merged into item ${t.mergedInto}` : t.closedAs}
            </span>
          )}
        </div>
        {t.closedNote && <div className="todo-meta hint">{t.closedNote}</div>}
        {(detailed || open === t.id) && t.details !== t.summary && (
          <div className="todo-details">{t.details}</div>
        )}
        <div className="todo-actions">
          {(t.status === 'open' || t.status === 'waiting') && (
            <button
              type="button"
              className="link"
              onClick={() => attempt(() => start(t.id, 'now'))}
              title="The CEO hands it to its manager now; if they are busy it joins their queue"
            >
              Start now
            </button>
          )}
          {t.status === 'open' && (
            <button
              type="button"
              className="link"
              onClick={() => attempt(() => start(t.id, 'free'))}
              title="Starts by itself once its manager has nothing running or queued"
            >
              When free
            </button>
          )}
          {t.status === 'waiting' && (
            <button type="button" className="link" onClick={() => attempt(() => set(t.id, 'open'))}>
              Don&apos;t start it
            </button>
          )}
          {t.status === 'done' ? (
            <button type="button" className="link" onClick={() => attempt(() => set(t.id, 'open'))}>
              Reopen
            </button>
          ) : (
            <button type="button" className="link" onClick={() => attempt(() => set(t.id, 'done'))}>
              Done
            </button>
          )}
          {t.status !== 'doing' && (
            <button type="button" className="link" onClick={() => attempt(() => remove(t.id))}>
              Remove
            </button>
          )}
        </div>
      </li>
    )
  }

  return (
    <div className="todo-list">
      {live.length === 0 && <p className="hint">{empty}</p>}
      <ul>{live.map(row)}</ul>
      {done.length > 0 && (
        <details className="todo-finished">
          <summary>Done ({done.length})</summary>
          <ul>{done.map(row)}</ul>
        </details>
      )}
      {error && <div className="composer-error">{error}</div>}
    </div>
  )
}

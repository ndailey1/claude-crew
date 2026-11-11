import { useEffect } from 'react'
import type { Toast } from '../useProgress'

const TOAST_MS = 7000

// One piece of good news: it goes by itself after a few seconds, or at a click.
function Item({
  toast,
  dismiss
}: {
  toast: Toast
  dismiss: (id: number) => void
}): React.JSX.Element {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast.id, dismiss])
  return (
    <button className={`toast toast-${toast.kind}`} onClick={() => dismiss(toast.id)}>
      <span className="toast-mark" aria-hidden>
        {toast.kind === 'trophy' ? '★' : '▲'}
      </span>
      <span>
        <span className="toast-title">{toast.title}</span>
        <span className="toast-text">{toast.text}</span>
      </span>
    </button>
  )
}

// Good news over the top of the map for a few seconds: a new level, a trophy.
export function Toasts({
  toasts,
  dismiss
}: {
  toasts: Toast[]
  dismiss: (id: number) => void
}): React.JSX.Element {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <Item key={t.id} toast={t} dismiss={dismiss} />
      ))}
    </div>
  )
}

import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [href], [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null && !el.closest('fieldset:disabled')
  )
}

interface Props {
  label: string
  // Escape and backdrop clicks call this; pass null while the dialog must stay open.
  onClose: (() => void) | null
  closeOnBackdrop?: boolean
  className?: string
  children: React.ReactNode
}

// A modal dialog: Escape closes it, Tab stays inside it, and focus returns to where it was.
export function Modal({
  label,
  onClose,
  closeOnBackdrop,
  className = '',
  children
}: Props): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const root = ref.current!
    if (!root.contains(document.activeElement)) (focusables(root)[0] ?? root).focus()
    return () => previous?.focus?.()
  }, [])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    // Keys typed in a dialog never reach the map's keyboard shortcuts.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose?.()
      return
    }
    if (e.key !== 'Tab') return
    const items = focusables(ref.current!)
    if (!items.length) return e.preventDefault()
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && onClose?.()}
    >
      <div
        ref={ref}
        className={`modal panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

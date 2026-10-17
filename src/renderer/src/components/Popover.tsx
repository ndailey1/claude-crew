import { useEffect, useRef, useState } from 'react'

interface Props {
  label: string
  className?: string
  // The button that toggles the popover; gets the open state for styling and aria.
  trigger: (open: boolean, toggle: () => void) => React.ReactNode
  // A function gets close(), for items that act and then dismiss the popover.
  children: React.ReactNode | ((close: () => void) => React.ReactNode)
}

// A small panel under a top-bar button. Escape or a click elsewhere closes it.
export function Popover({ label, className = '', trigger, children }: Props): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    panel.current?.focus()
    const onDown = (e: MouseEvent): void => {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false)
    }
    // Escape while focus is still on the trigger button.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && anchor.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="pop-anchor" ref={anchor}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div
          ref={panel}
          className={`popover ${className}`}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={(e) => {
            // Keys typed here never reach the map's keyboard shortcuts.
            e.stopPropagation()
            if (e.key === 'Escape') {
              setOpen(false)
              anchor.current?.querySelector('button')?.focus()
            }
          }}
        >
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  )
}

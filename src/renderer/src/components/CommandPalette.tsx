import { useState } from 'react'
import { Modal } from './Modal'

export interface Command {
  label: string
  // Shown dimmed on the right: a shortcut, or what kind of thing this is.
  hint?: string
  run: () => void
}

// Every word typed must appear somewhere in the label, in any order.
function matches(label: string, query: string): boolean {
  const text = label.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

// Cmd/Ctrl+K: type to find anything the app can do, Enter to do it.
export function CommandPalette({
  commands,
  onClose
}: {
  commands: Command[]
  onClose: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const found = commands.filter((c) => matches(c.label, query))
  const at = Math.min(cursor, found.length - 1)
  const pick = (c: Command | undefined): void => {
    if (!c) return
    onClose()
    c.run()
  }
  return (
    <Modal label="Commands" onClose={onClose} closeOnBackdrop className="palette">
      <input
        className="palette-input"
        value={query}
        placeholder="Type a teammate, a screen or an action…"
        aria-label="Search commands"
        onChange={(e) => {
          setQuery(e.target.value)
          setCursor(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const step = e.key === 'ArrowDown' ? 1 : -1
            if (found.length) setCursor((at + step + found.length) % found.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(found[at])
          }
        }}
      />
      <div className="palette-list" role="listbox" aria-label="Commands">
        {found.map((c, i) => (
          <button
            key={c.label}
            role="option"
            aria-selected={i === at}
            tabIndex={-1}
            className={`palette-item ${i === at ? 'on' : ''}`}
            ref={(el) => {
              if (i === at) el?.scrollIntoView({ block: 'nearest' })
            }}
            onMouseEnter={() => setCursor(i)}
            onClick={() => pick(c)}
          >
            <span>{c.label}</span>
            {c.hint && <span className="palette-hint">{c.hint}</span>}
          </button>
        ))}
        {!found.length && <div className="palette-empty">Nothing matches.</div>}
      </div>
    </Modal>
  )
}

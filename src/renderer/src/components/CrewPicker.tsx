import { useState } from 'react'
import type { CrewList } from '../../../shared/types'
import { Popover } from './Popover'

const message = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, '')

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

interface Props {
  crews: CrewList
  // Live size of the active crew (the saved count can be behind).
  managers: number
  working: number
}

// The crew panel's title: the active crew's name, opening the list of saved crews to switch to,
// rename or remove. Only one crew runs at a time.
export function CrewPicker({ crews, managers, working }: Props): React.JSX.Element {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = crews.crews.find((c) => c.id === crews.active)

  const act = async (run: () => Promise<void>, close?: () => void): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      await run()
      close?.()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover
      label="Crews"
      className="crews-pop"
      trigger={(open, toggle) => (
        <button
          className={`crew-switch ${open ? 'on' : ''}`}
          onClick={() => {
            setError(null)
            setRenaming(null)
            toggle()
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          title={`${active?.name ?? 'Crew'}: switch, rename or remove saved crews`}
        >
          <span className="crew-switch-name">{active?.name ?? 'Crew'}</span>
          <span aria-hidden>▾</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="popover-head">Crews</div>
          <ul className="crews-list">
            {crews.crews.map((c) => {
              const isActive = c.id === crews.active
              const size = isActive ? managers : c.managers
              return (
                <li key={c.id} className={`crews-item ${isActive ? 'on' : ''}`}>
                  {renaming === c.id ? (
                    <form
                      className="crews-rename"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const name = new FormData(e.currentTarget).get('name')
                        void act(async () => {
                          await window.api.crews.rename(c.id, String(name ?? ''))
                          setRenaming(null)
                        })
                      }}
                    >
                      <input
                        name="name"
                        defaultValue={c.name}
                        maxLength={40}
                        autoFocus
                        aria-label="Crew name"
                        onKeyDown={(e) => {
                          if (e.key !== 'Escape') return
                          e.stopPropagation()
                          setRenaming(null)
                        }}
                      />
                      <button type="submit" disabled={busy}>
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className="crews-meta">
                      <span className="crews-name">{c.name}</span>
                      <span className="hint">
                        {plural(size, 'manager')}
                        {c.projects.length > 0 && ` · ${c.projects.join(', ')}`}
                        {isActive && ' · current'}
                      </span>
                    </div>
                  )}
                  {renaming !== c.id && (
                    <span className="crews-actions">
                      {isActive ? (
                        <button className="ghost" onClick={() => setRenaming(c.id)}>
                          Rename
                        </button>
                      ) : (
                        <>
                          <button
                            className="ghost"
                            disabled={busy || working > 0}
                            title={working > 0 ? 'Stop all running agents first' : undefined}
                            onClick={() => void act(() => window.api.crews.switch(c.id), close)}
                          >
                            Switch
                          </button>
                          <button
                            className="ghost"
                            onClick={() => setRenaming(c.id)}
                            aria-label={`Rename ${c.name}`}
                          >
                            Rename
                          </button>
                          <button
                            className="ghost danger"
                            disabled={busy}
                            onClick={() => {
                              if (
                                confirm(
                                  `Remove the saved crew “${c.name}”? Its managers, sessions, ` +
                                    'layout and board are deleted. Their worktrees stay on disk ' +
                                    '(Review → Cleanup can remove them).'
                                )
                              )
                                void act(() => window.api.crews.remove(c.id))
                            }}
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {error && (
            <div className="crews-error" role="alert">
              {error}
            </div>
          )}
          <p className="hint">
            {working > 0
              ? 'Switching needs every agent idle. '
              : 'Switching saves this crew and picks the other up where it left off. '}
            Import a project to start another crew.
          </p>
        </>
      )}
    </Popover>
  )
}

import { useState } from 'react'
import type { CrewList } from '../../../shared/types'
import { errorText as message } from './fmt'
import { Popover } from './Popover'

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

interface Props {
  crews: CrewList
  // Live size of the crew on screen (the list's count can be a moment behind).
  managers: number
  // False when the Owner chose to stay (Build mode has layout changes not yet saved).
  mayLeave: () => boolean
  // The Campus (every crew as a building, in place of the office) and its switch.
  campus: boolean
  onCampus: () => void
}

// The crew panel's title: the name of the crew on screen, opening the list of crews to switch
// to, rename or remove. Every crew keeps working while another is on screen; the list shows who
// is busy and who needs the Owner.
export function CrewPicker({
  crews,
  managers,
  mayLeave,
  campus,
  onCampus
}: Props): React.JSX.Element {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = crews.crews.find((c) => c.id === crews.active)
  // Requests waiting in the crews that aren't on screen.
  const elsewhere = crews.crews
    .filter((c) => c.id !== crews.active)
    .reduce((n, c) => n + c.approvals, 0)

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
          aria-label="Switch crew"
          title={
            elsewhere
              ? `${plural(elsewhere, 'request')} waiting in your other crews`
              : `${active?.name ?? 'Crew'}: switch, rename or remove crews`
          }
        >
          <span className="crew-switch-name">{active?.name ?? 'Crew'}</span>
          {elsewhere > 0 && <span className="approvals-count crew-switch-alert">{elsewhere}</span>}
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
                        {isActive && ' · on screen'}
                      </span>
                      {!isActive && (c.working > 0 || c.approvals > 0) && (
                        <span className="crews-live">
                          {c.working > 0 && `${c.working} working`}
                          {c.working > 0 && c.approvals > 0 && ' · '}
                          {c.approvals > 0 && (
                            <span className="crews-needs">
                              {c.approvals} need{c.approvals === 1 ? 's' : ''} you
                            </span>
                          )}
                        </span>
                      )}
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
                            disabled={busy}
                            onClick={() =>
                              mayLeave() && void act(() => window.api.crews.switch(c.id), close)
                            }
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
                            disabled={busy || c.working > 0}
                            title={
                              c.working > 0
                                ? 'Still working: switch to it and stop its work first'
                                : undefined
                            }
                            onClick={() => {
                              if (
                                confirm(
                                  `Remove the crew “${c.name}”? Its teammates, their chats, ` +
                                    'the office layout and the board are deleted. Any folders ' +
                                    'they worked in stay on your computer.'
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
          <button
            className="crews-campus"
            aria-pressed={campus}
            onClick={() => {
              close()
              onCampus()
            }}
            title="See every crew at once, each as a building: who is working and who needs you"
          >
            {campus ? 'Back to the office' : 'See all crews'}
          </button>
          <p className="hint">
            Every crew keeps working while another is on screen. Start another with + New project or
            Import.
          </p>
        </>
      )}
    </Popover>
  )
}

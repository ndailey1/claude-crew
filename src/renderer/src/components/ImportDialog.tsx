import { useState } from 'react'
import {
  MAX_STAFF,
  TEAMS,
  type ImportMode,
  type OrgProposal,
  type ProposedManager,
  type TeamId
} from '../../../shared/types'
import { errorText as message } from './fmt'
import { Modal } from './Modal'

type Step = 'pick' | 'analyzing' | 'review' | 'creating'

// The refusals the main process knows about, in plain words (the raw error is the tooltip).
function plain(error: string): string | null {
  if (/no commits yet/i.test(error))
    return (
      'This folder uses git, but nothing has been saved in it yet. Save a first checkpoint ' +
      'there (in git terms: make a commit), then try again.'
    )
  if (/not inside a git repository/i.test(error))
    return (
      "That folder doesn't use git yet, so there's nothing for Import to read. Pick a folder " +
      'that does (most code projects), or ask whoever set the project up.'
    )
  return null
}

interface Props {
  activity: string
  crewSize: number
  onClose: () => void
}

export function ImportDialog({ activity, crewSize, onClose }: Props): React.JSX.Element {
  const [step, setStep] = useState<Step>('pick')
  const [repo, setRepo] = useState<string | null>(null)
  const [proposal, setProposal] = useState<OrgProposal | null>(null)
  const [mode, setMode] = useState<ImportMode>('add')
  // Raw text of each manager's paths field, so commas and spaces survive typing.
  const [scopeText, setScopeText] = useState<Record<number, string>>({})
  const [error, setError] = useState<string | null>(null)

  const pick = async (): Promise<void> => {
    setError(null)
    try {
      const chosen = await window.api.pickRepo()
      if (chosen) setRepo(chosen)
    } catch (err) {
      setError(message(err))
    }
  }

  const analyze = async (): Promise<void> => {
    if (!repo) return
    setError(null)
    setStep('analyzing')
    try {
      setProposal(await window.api.analyzeRepo(repo))
      setStep('review')
    } catch (err) {
      setError(message(err))
      setStep('pick')
    }
  }

  const create = async (): Promise<void> => {
    if (!repo || !proposal) return
    setError(null)
    setStep('creating')
    try {
      await window.api.importOrg(proposal, repo, mode)
      onClose()
    } catch (err) {
      setError(message(err))
      setStep('review')
    }
  }

  const setManager = (i: number, patch: Partial<ProposedManager>): void =>
    setProposal((p) =>
      p ? { ...p, managers: p.managers.map((m, j) => (j === i ? { ...m, ...patch } : m)) } : p
    )

  const help = error ? plain(error) : null

  return (
    <Modal
      label="Import project"
      className="import-modal"
      onClose={
        step === 'creating'
          ? null
          : step === 'analyzing'
            ? () => void window.api.cancelAnalysis()
            : onClose
      }
    >
      <header className="panel-head">
        <span>Import project</span>
        <span className="muted">
          {step === 'pick' && '1 · Choose a folder'}
          {step === 'analyzing' && '2 · Reading it'}
          {(step === 'review' || step === 'creating') && '3 · Review the crew'}
        </span>
      </header>

      <div className="modal-body import-body">
        {step === 'pick' && (
          <>
            <p>
              Pick a folder with code that already uses git (most projects do). Claude reads it
              without changing anything and suggests a crew: departments, managers who each own part
              of the code, and their staff. You can edit everything before anyone is hired.
            </p>
            <div className="row-actions">
              <button onClick={() => void pick()}>
                {repo ? 'Change folder…' : 'Choose folder…'}
              </button>
              {repo && <span className="mono">{repo}</span>}
            </div>
            <p className="hint">
              Claude reads the folder once. Each manager then gets a working copy of it (in git
              terms: a worktree on a crew/… branch), so they can&apos;t overwrite each other.
            </p>
          </>
        )}

        {step === 'analyzing' && (
          <div className="import-progress">
            <div className="import-spinner" />
            <div>
              <div>Reading {repo?.split('/').pop()}…</div>
              <div className="mono muted">{activity || 'Starting…'}</div>
            </div>
          </div>
        )}

        {(step === 'review' || step === 'creating') && proposal && (
          <fieldset className="import-fields" disabled={step === 'creating'}>
            <div className="import-summary">
              <input
                className="import-project"
                value={proposal.project}
                onChange={(e) => setProposal({ ...proposal, project: e.target.value })}
              />
              <p className="muted">{proposal.summary}</p>
            </div>

            {proposal.managers.map((m, i) => (
              <section className="import-card" key={i}>
                <div className="import-row">
                  <input
                    className="import-name"
                    maxLength={12}
                    value={m.name}
                    onChange={(e) => setManager(i, { name: e.target.value })}
                  />
                  <select
                    value={m.team}
                    onChange={(e) => setManager(i, { team: e.target.value as TeamId })}
                  >
                    {TEAMS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className="grow"
                    value={m.role}
                    onChange={(e) => setManager(i, { role: e.target.value })}
                  />
                  <button
                    className="danger"
                    onClick={() => {
                      setScopeText({})
                      setProposal({
                        ...proposal,
                        managers: proposal.managers.filter((_, j) => j !== i)
                      })
                    }}
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={m.purpose}
                  onChange={(e) => setManager(i, { purpose: e.target.value })}
                  placeholder="Purpose"
                />
                <input
                  className="mono"
                  value={scopeText[i] ?? m.scope.join(', ')}
                  onChange={(e) => {
                    const text = e.target.value
                    setScopeText((t) => ({ ...t, [i]: text }))
                    setManager(i, {
                      scope: text
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean)
                    })
                  }}
                  placeholder="Folders and files they own, comma separated"
                />
                <details>
                  <summary className="muted">Instructions</summary>
                  <textarea
                    rows={4}
                    value={m.instructions}
                    onChange={(e) => setManager(i, { instructions: e.target.value })}
                  />
                </details>
                <div className="import-staff">
                  {m.staff.map((s, j) => (
                    <span className="staff-chip" key={j} title={s.instructions}>
                      <strong>{s.name}</strong> {s.role}
                      {s.readOnly && <em> · read-only</em>}
                      <button
                        className="link"
                        onClick={() => setManager(i, { staff: m.staff.filter((_, k) => k !== j) })}
                        aria-label={`Remove ${s.name}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {m.staff.length < MAX_STAFF && (
                    <button
                      className="link"
                      onClick={() =>
                        setManager(i, {
                          staff: [
                            ...m.staff,
                            {
                              name: `Staff${m.staff.length + 1}`,
                              role: 'Assistant',
                              instructions: '',
                              readOnly: false
                            }
                          ]
                        })
                      }
                    >
                      + staff
                    </button>
                  )}
                </div>
              </section>
            ))}

            {crewSize > 0 && (
              <div className="radio-list import-mode">
                <label>
                  <input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} />
                  Start a new crew for this project (the current crew of {crewSize} is saved; switch
                  back to it from the crew menu)
                </label>
                <label>
                  <input type="radio" checked={mode === 'add'} onChange={() => setMode('add')} />
                  Add alongside the current crew
                </label>
              </div>
            )}
          </fieldset>
        )}
      </div>

      {error && (
        <div className="import-error" role="alert" title={error}>
          {help ?? error}
        </div>
      )}

      <footer className="panel-foot">
        {step === 'analyzing' ? (
          <button
            onClick={() => {
              void window.api.cancelAnalysis()
            }}
          >
            Stop reading
          </button>
        ) : (
          <button onClick={onClose} disabled={step === 'creating'}>
            Close
          </button>
        )}
        {step === 'pick' && (
          <button className="primary" disabled={!repo} onClick={() => void analyze()}>
            Read the folder
          </button>
        )}
        {(step === 'review' || step === 'creating') && proposal && (
          <button
            className="primary"
            disabled={step === 'creating' || !proposal.managers.length}
            onClick={() => void create()}
          >
            {step === 'creating'
              ? 'Hiring and setting up their folders…'
              : `Hire ${proposal.managers.length} manager${proposal.managers.length === 1 ? '' : 's'}`}
          </button>
        )}
      </footer>
    </Modal>
  )
}

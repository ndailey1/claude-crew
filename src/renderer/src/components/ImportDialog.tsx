import { useState } from 'react'
import { TEAMS, type ImportMode, type OrgProposal, type SetupPath } from '../../../shared/types'
import { errorText as message } from './fmt'
import { Modal } from './Modal'
import { SetupChoice } from './NewProjectDialog'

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
  // The CEO has the draft: Comms should show the CEO.
  onHandedOver: () => void
}

export function ImportDialog({
  activity,
  crewSize,
  onClose,
  onHandedOver
}: Props): React.JSX.Element {
  const [step, setStep] = useState<Step>('pick')
  const [repo, setRepo] = useState<string | null>(null)
  const [proposal, setProposal] = useState<OrgProposal | null>(null)
  const [mode, setMode] = useState<ImportMode>('add')
  const [path, setPath] = useState<SetupPath | null>(null)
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
      await window.api.project.import(proposal, repo, mode, path)
      onHandedOver()
    } catch (err) {
      setError(message(err))
      setStep('review')
    }
  }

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
          {(step === 'review' || step === 'creating') && '3 · Hand it to your CEO'}
        </span>
      </header>

      <div className="modal-body import-body">
        {step === 'pick' && (
          <>
            <p>
              Pick a folder with code that already uses git (most projects do). Claude reads it
              without changing anything and drafts a crew: departments, managers who each own part
              of the code, and their staff. Your CEO then sets the crew up with you, and nobody is
              hired until you say so.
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

            <div className="project-card-sub">Drafted crew</div>
            <ul className="project-card-team">
              {proposal.managers.map((m, i) => (
                <li key={i}>
                  <strong>{m.name}</strong> · {m.role}{' '}
                  <span className="muted">
                    ({TEAMS.find((t) => t.id === m.team)?.name ?? m.team}
                    {m.staff.length ? `, ${m.staff.length} staff` : ''})
                  </span>
                </li>
              ))}
            </ul>
            <SetupChoice value={path} onChange={setPath} />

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
            {step === 'creating' ? 'Handing it over…' : 'Hand it to your CEO'}
          </button>
        )}
      </footer>
    </Modal>
  )
}

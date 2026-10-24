import { useEffect, useState } from 'react'
import { TEAMS, type ProjectState } from '../../../shared/types'
import { errorText as message } from './fmt'
import { Modal } from './Modal'

// New project: name an idea, and the app makes an empty folder for it and a new crew whose CEO
// plans it with you before anyone is hired. The crew you have now is saved.
export function NewProjectDialog({
  crewSize,
  onClose
}: {
  crewSize: number
  onClose: () => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [idea, setIdea] = useState('')
  const [parent, setParent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.api.project
      .defaultParent()
      .then((p) => setParent((cur) => cur || p))
      .catch(() => undefined)
  }, [])

  const create = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      await window.api.project.create({ name, idea, parent })
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Modal label="New project" className="import-modal" onClose={busy ? null : onClose}>
      <header className="panel-head">
        <span>New project</span>
        <span className="muted">Start from scratch with your CEO</span>
      </header>
      <form
        className="modal-body import-body new-project"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <p>
          Tell your CEO what you want to make. They ask you a few questions, then suggest a plan and
          a team. Nobody starts work until you hire them.
        </p>
        <label>
          Project name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bakery website"
            maxLength={40}
            autoFocus
          />
        </label>
        <label>
          What do you want to make?
          <textarea
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="e.g. A simple website for my bakery with our menu, opening hours and a contact form"
            rows={4}
            maxLength={2000}
          />
        </label>
        <div className="new-project-where">
          <span>Its folder goes in</span>
          <span className="mono" title={parent}>
            {parent || '…'}
          </span>
          <button
            type="button"
            onClick={() =>
              void window.api.project
                .pickParent()
                .then((p) => p && setParent(p))
                .catch((err) => setError(message(err)))
            }
            disabled={busy}
          >
            Change…
          </button>
        </div>
        <p className="hint">
          This starts a new crew for the project. Your current crew
          {crewSize ? ` of ${crewSize}` : ''} is saved: switch back to it any time from the crew
          menu at the top left.
        </p>
        {error && (
          <div className="import-error" role="alert">
            {error}
          </div>
        )}
        <footer className="panel-foot">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim() || !idea.trim()}>
            {busy ? 'Setting up…' : 'Start planning'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

// The CEO's proposed plan and team for a new project, above the CEO's chat until the Owner
// hires them (or asks for changes in the chat, and a new proposal replaces this one).
export function ProjectPlanCard({ project }: { project: ProjectState }): React.JSX.Element | null {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (project.stage !== 'planning' || !project.plan) return null
  const { plan } = project
  const team = (id: string): string => TEAMS.find((t) => t.id === id)?.name ?? id
  return (
    <section className="project-card" aria-label="The CEO's plan">
      <div className="project-card-head">
        <strong>Plan for {project.name}</strong>
        <button className="link" onClick={() => void window.api.project.reveal()}>
          Open folder
        </button>
      </div>
      <div className="project-card-plan">{plan.summary}</div>
      <div className="project-card-sub">The team</div>
      <ul className="project-card-team">
        {plan.managers.map((m) => (
          <li key={m.name}>
            <strong>{m.name}</strong> · {m.role} <span className="muted">({team(m.team)})</span>
            {m.purpose && <div className="muted">{m.purpose}</div>}
          </li>
        ))}
      </ul>
      {error && (
        <div className="import-error" role="alert">
          {error}
        </div>
      )}
      <div className="project-card-actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setError(null)
            setBusy(true)
            window.api.project
              .hire()
              .catch((err) => setError(message(err)))
              .finally(() => setBusy(false))
          }}
        >
          {busy ? 'Hiring…' : `Hire this team (${plan.managers.length})`}
        </button>
        <span className="muted">Want changes? Tell your CEO below.</span>
      </div>
    </section>
  )
}

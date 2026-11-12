import { useEffect, useState } from 'react'
import {
  PERSONALITIES,
  TEAMS,
  type PlannedManager,
  type ProjectState,
  type SetupPath
} from '../../../shared/types'
import { Clamp } from './Clamp'
import { errorText as message } from './fmt'
import { Modal } from './Modal'

// How the CEO sets up the new crew, for New project and Import. Left to the CEO, it asks in
// the chat.
export function SetupChoice({
  value,
  onChange
}: {
  value: SetupPath | null
  onChange: (v: SetupPath | null) => void
}): React.JSX.Element {
  const options: [SetupPath | null, string, string][] = [
    [
      'session',
      'Planning session',
      'The CEO asks about your goal, then helps you set up the crew.'
    ],
    [
      'describe',
      "I'll describe it myself",
      'Describe it in the chat; the CEO sets up the crew from that.'
    ],
    [null, 'Let the CEO ask', 'Choose in the chat when the CEO starts.']
  ]
  return (
    <div className="radio-list setup-choice" role="radiogroup" aria-label="How to set up the crew">
      <span className="muted">How should your CEO set up the crew?</span>
      {options.map(([v, label, hint]) => (
        <label key={label} className={value === v ? 'on' : ''}>
          <input type="radio" checked={value === v} onChange={() => onChange(v)} />
          <span>
            <strong>{label}</strong> <span className="muted">{hint}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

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
  const [path, setPath] = useState<SetupPath | null>(null)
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
      await window.api.project.create({ name, idea, parent, path })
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
          Tell your CEO what to make. They&apos;ll suggest a plan and a team. Nobody starts until
          you hire them.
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
        <SetupChoice value={path} onChange={setPath} />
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
          Your current crew{crewSize ? ` of ${crewSize}` : ''} is saved. Switch back from the crew
          menu (top left).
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

// One line of a proposed manager's settings: personality, model and the limits the CEO set.
function settings(m: PlannedManager): string {
  return [
    PERSONALITIES.find((p) => p.id === m.personality)?.label ?? m.personality,
    m.model ? m.model.charAt(0).toUpperCase() + m.model.slice(1) : 'Usual model',
    m.caps.taskUsd ? `up to $${m.caps.taskUsd} a task` : '',
    m.caps.dayUsd ? `$${m.caps.dayUsd} a day` : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

// The plan card's foldable part: the summary, each proposed manager and the project notes.
function PlanBody({ plan }: { plan: NonNullable<ProjectState['plan']> }): React.JSX.Element {
  const team = (id: string): string => TEAMS.find((t) => t.id === id)?.name ?? id
  return (
    <>
      <Clamp lines={4} className="project-card-plan">
        {plan.summary}
      </Clamp>
      <div className="project-card-sub">The team</div>
      <ul className="project-card-team">
        {plan.managers.map((m) => (
          <li key={m.name}>
            <strong>{m.name}</strong> · {m.role} <span className="muted">({team(m.team)})</span>
            {m.purpose && <div className="muted">{m.purpose}</div>}
            <div className="muted">{settings(m)}</div>
            {m.scope.length > 0 && <div className="mono muted">Owns {m.scope.join(', ')}</div>}
            {m.instructions && (
              <details>
                <summary className="muted">Instructions</summary>
                <div className="project-card-plan">{m.instructions}</div>
              </details>
            )}
            {m.staff.length > 0 && (
              <div className="import-staff">
                {m.staff.map((s) => (
                  <span className="staff-chip" key={s.name} title={s.instructions}>
                    <strong>{s.name}</strong> {s.role}
                    {s.readOnly && <em> · read-only</em>}
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {plan.notes && (
        <details>
          <summary className="project-card-sub">Project notes (CLAUDE.md)</summary>
          <div className="project-card-plan">{plan.notes}</div>
        </details>
      )}
    </>
  )
}

// The CEO's proposed plan and team for a new project, above the CEO's chat until the Owner
// hires them (or asks for changes in the chat, and a new proposal replaces this one).
export function ProjectPlanCard({ project }: { project: ProjectState }): React.JSX.Element | null {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Folded, the card is just its title and the Hire button, so the chat under it has room.
  const [folded, setFolded] = useState(false)
  if (project.stage !== 'planning' || !project.plan) return null
  const { plan } = project
  return (
    <section className="project-card" aria-label="The CEO's plan">
      <div className="project-card-head">
        <strong>Plan for {project.name}</strong>
        <span className="project-card-links">
          <button className="link" onClick={() => void window.api.project.reveal()}>
            Open folder
          </button>
          <button className="link" aria-expanded={!folded} onClick={() => setFolded((f) => !f)}>
            {folded ? 'Show plan' : 'Hide plan'}
          </button>
        </span>
      </div>
      {!folded && <PlanBody plan={plan} />}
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

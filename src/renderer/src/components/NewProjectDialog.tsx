import { useEffect, useState } from 'react'
import {
  PERSONALITIES,
  TEAMS,
  type MaterialInput,
  type PlannedManager,
  type ProjectState,
  type SetupPath
} from '../../../shared/types'
import { HANDOFF_PROMPT } from '../../../shared/handoff'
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

// The optional step of New project: the Owner's own Claude work, pasted or from a folder. The
// CEO reads it first, so it doesn't ask what the notes already say.
function BringIn({
  text,
  folder,
  handoffText,
  handoffZip,
  disabled,
  onText,
  onFolder,
  onHandoffText,
  onHandoffZip,
  onError
}: {
  text: string
  folder: string
  handoffText: string
  handoffZip: string
  disabled: boolean
  onText: (v: string) => void
  onFolder: (v: string) => void
  onHandoffText: (v: string) => void
  onHandoffZip: (v: string) => void
  onError: (v: string) => void
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const [counted, setCounted] = useState<{
    key: string
    files: number
    work: number
    skipped: number
  } | null>(null)
  const key = `${folder}\n${handoffZip}`
  const left = counted?.key === key ? counted : null
  // What reading the folder and zip leaves out for the caps, said before the Owner starts.
  useEffect(() => {
    if (!folder && !handoffZip) return
    let current = true
    void window.api.project
      .previewMaterial({ folder: folder || undefined, handoffZip: handoffZip || undefined })
      .then((r) => current && setCounted({ key, ...r }))
      .catch((err) => {
        if (!current) return
        onError(message(err))
        // With both set, the zip alone says which one failed.
        if (folder && handoffZip)
          void window.api.project
            .previewMaterial({ handoffZip })
            .then(() => current && onFolder(''))
            .catch(() => current && onHandoffZip(''))
        else if (handoffZip) onHandoffZip('')
        else onFolder('')
      })
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, handoffZip])
  return (
    <details className="bring-in" open={!!(text || folder || handoffText || handoffZip)}>
      <summary>Bring in your Claude work (optional)</summary>
      <div className="bring-in-body">
        <p className="hint">
          Already worked on this with Claude? Share it and your CEO will read it first, so they
          won&apos;t ask what you&apos;ve already said. It&apos;s copied into your project folder
          and stays on your computer. Skip it and nothing changes.
        </p>
        <label>
          Paste notes, instructions or memory
          <textarea
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder="Paste anything here: your notes, a claude.ai Project's instructions, or what Claude remembers about you"
            rows={5}
            maxLength={100000}
            disabled={disabled}
          />
        </label>
        <details className="bring-in-tips">
          <summary>How do I copy these from Claude?</summary>
          <ul>
            <li>
              <strong>What Claude remembers about you:</strong> in Claude, open Settings → Your
              Claude → Manage and copy what you see. Or ask Claude: &quot;Write out everything you
              remember about me, word for word.&quot;
            </li>
            <li>
              <strong>A claude.ai Project&apos;s instructions:</strong> open the Project, then its
              instructions (the &quot;Set project instructions&quot; panel) and copy the text.
            </li>
            <li>
              <strong>Your own notes:</strong> copy them from any document or app.
            </li>
          </ul>
        </details>
        <div className="new-project-where bring-in-row">
          <span>Or a folder of notes</span>
          <span className="mono" title={folder}>
            {folder || 'No folder chosen'}
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void window.api.project
                .pickMaterial()
                .then((p) => p && onFolder(p))
                .catch((err) => onError(message(err)))
            }
          >
            {folder ? 'Change…' : 'Choose folder…'}
          </button>
          {folder && (
            <button type="button" disabled={disabled} onClick={() => onFolder('')}>
              Remove
            </button>
          )}
        </div>
        <p className="hint">
          A folder of notes, documents, or Claude Code files (CLAUDE.md, the memory folder). Only
          text files (.md, .txt) are read; your original files are never changed.
        </p>
        <div className="bring-in-chat">
          <strong>Move a chat from Claude</strong>
          <p className="hint">
            Copy this prompt and paste it into the Claude chat you want to move. Claude writes a
            handoff and zips it with the files it made. Code, text and data files (html, css, js,
            py, json, csv and the like) are copied into your project for your team to keep building
            on. Only use a zip from your own Claude chat.
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void navigator.clipboard
                .writeText(HANDOFF_PROMPT)
                .then(() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 3000)
                })
                .catch(() => onError('Your computer didn’t let Claude Crew copy. Try again.'))
            }
          >
            {copied ? 'Copied' : 'Copy handoff prompt'}
          </button>
          <div className="new-project-where bring-in-row">
            <span>Then choose the zip</span>
            <span className="mono" title={handoffZip}>
              {handoffZip || 'No zip chosen'}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void window.api.project
                  .pickHandoffZip()
                  .then((p) => p && onHandoffZip(p))
                  .catch((err) => onError(message(err)))
              }
            >
              {handoffZip ? 'Change…' : 'Choose zip…'}
            </button>
            {handoffZip && (
              <button type="button" disabled={disabled} onClick={() => onHandoffZip('')}>
                Remove
              </button>
            )}
          </div>
          <label>
            Or, if Claude couldn&apos;t make a zip, paste its handoff here
            <textarea
              value={handoffText}
              onChange={(e) => onHandoffText(e.target.value)}
              placeholder="Paste the handoff Claude printed"
              rows={4}
              maxLength={100000}
              disabled={disabled}
            />
          </label>
        </div>
        {left && left.work > 0 && (
          <div className="bring-in-skipped" role="status">
            {left.work} code, text or data file{left.work === 1 ? '' : 's'} will be copied into your
            project so your team can keep building on {left.work === 1 ? 'it' : 'them'}.
          </div>
        )}
        {left && left.skipped > 0 && (
          <div className="bring-in-skipped" role="status">
            {left.skipped} file{left.skipped === 1 ? ' was' : 's were'} left out because{' '}
            {left.skipped === 1 ? 'it was' : 'they were'} over the limits (notes: up to 40 files,
            40,000 characters each and 150,000 in all; code and data: up to 300 files, 400,000
            characters each and 5 million in all). The CEO reads the other {left.files}.
          </div>
        )}
      </div>
    </details>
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
  const [notes, setNotes] = useState('')
  const [folder, setFolder] = useState('')
  const [handoffText, setHandoffText] = useState('')
  const [handoffZip, setHandoffZip] = useState('')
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
      const material: MaterialInput = {
        text: notes.trim() || undefined,
        folder: folder || undefined,
        handoffText: handoffText.trim() || undefined,
        handoffZip: handoffZip || undefined
      }
      await window.api.project.create({
        name,
        idea,
        parent,
        path,
        ...(Object.values(material).some(Boolean) ? { material } : {})
      })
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
        <BringIn
          text={notes}
          folder={folder}
          handoffText={handoffText}
          handoffZip={handoffZip}
          disabled={busy}
          onText={setNotes}
          onFolder={setFolder}
          onHandoffText={setHandoffText}
          onHandoffZip={setHandoffZip}
          onError={setError}
        />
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

// One line of a proposed manager's settings: personality and model.
function settings(m: PlannedManager): string {
  return [
    PERSONALITIES.find((p) => p.id === m.personality)?.label ?? m.personality,
    m.model ? m.model.charAt(0).toUpperCase() + m.model.slice(1) : 'Usual model'
  ]
    .filter(Boolean)
    .join(' · ')
}

// The plan card's foldable part: the summary, each proposed manager and the project notes.
function PlanBody({
  plan,
  background
}: {
  plan: NonNullable<ProjectState['plan']>
  background?: string
}): React.JSX.Element {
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
      {(plan.notes || background) && (
        <details>
          <summary className="project-card-sub">Project notes (CLAUDE.md)</summary>
          {background && (
            <div className="project-card-plan">
              <strong>Background</strong>
              <div>{background}</div>
            </div>
          )}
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
      {!folded && <PlanBody plan={plan} background={project.background} />}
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

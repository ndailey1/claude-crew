import { useState } from 'react'
import { TEAMS, type TeamId } from '../../../shared/types'
import { errorText } from './fmt'
import { Modal } from './Modal'

// Ready-made roles: one click fills in the form, which can still be changed before adding.
const PRESETS: { name: string; role: string; team: TeamId; instructions: string }[] = [
  {
    name: 'Frontend',
    role: 'Frontend engineer',
    team: 'engineering',
    instructions:
      'Owns the user interface: components, styling, accessibility and front-end tests. Keeps changes small, matches the existing style, and checks the result in the browser or with screenshots before calling it done.'
  },
  {
    name: 'Backend',
    role: 'Backend engineer',
    team: 'engineering',
    instructions:
      'Owns the server side: APIs, data, background jobs and their tests. Reads the code it touches end to end before changing it, writes a test for each fix, and never runs migrations or deploys without asking.'
  },
  {
    name: 'QA',
    role: 'QA engineer',
    team: 'engineering',
    instructions:
      'Finds bugs before users do: writes and runs tests, tries edge cases, and reports each problem with the steps to reproduce it. Fixes only what it was asked to; reports the rest.'
  },
  {
    name: 'Reviewer',
    role: 'Code reviewer',
    team: 'engineering',
    instructions:
      'Reviews changes for bugs, security problems and needless complexity. Read-only by habit: it reports findings with file and line, ranked by how much they matter, and suggests the smallest fix.'
  },
  {
    name: 'Security',
    role: 'Security lead',
    team: 'ops',
    instructions:
      'Looks for security problems: secrets in code, injection, missing auth checks, risky dependencies. Explains each finding plainly with how it could be exploited and the fix. Never touches production.'
  },
  {
    name: 'DevOps',
    role: 'DevOps engineer',
    team: 'ops',
    instructions:
      'Owns builds, CI, environments and releases. Prefers scripts and small config changes it can explain; asks before anything that touches production, credentials or billing.'
  },
  {
    name: 'Writer',
    role: 'Technical writer',
    team: 'product',
    instructions:
      'Writes and keeps up READMEs, guides, release notes and help text: plain, short sentences, accurate to the code. Checks every command and example it documents.'
  },
  {
    name: 'PM',
    role: 'Product manager',
    team: 'product',
    instructions:
      'Turns ideas into clear, small pieces of work with what done looks like, keeps the to-do list tidy, and checks finished work against what was asked.'
  },
  {
    name: 'Data',
    role: 'Data analyst',
    team: 'research',
    instructions:
      'Answers questions with data: writes the queries or scripts, checks the numbers twice, and reports results with the method and its limits. Never changes source data.'
  },
  {
    name: 'Researcher',
    role: 'Researcher',
    team: 'research',
    instructions:
      'Investigates questions in the code, the docs and on the web, and reports back with sources and how sure it is. Read-only unless asked otherwise.'
  },
  {
    name: 'Designer',
    role: 'UX designer',
    team: 'design',
    instructions:
      'Designs screens and flows that are simple to use: sketches options, explains the trade-offs, and helps build the chosen one to match the existing look.'
  }
]

interface Props {
  onClose: () => void
  onCreated: (id: string) => void
}

export function AddAgentDialog({ onClose, onCreated }: Props): React.JSX.Element {
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [team, setTeam] = useState<TeamId>('engineering')
  const [instructions, setInstructions] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (): Promise<void> => {
    if (pending) return
    setPending(true)
    try {
      const id = await window.api.addAgent({ name, role, team, instructions })
      onCreated(id)
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }

  return (
    <Modal label="New crew member" onClose={onClose} closeOnBackdrop>
      <form
        className="modal-form"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <header className="panel-head">
          <span>New crew member</span>
        </header>
        <div className="modal-body">
          <div className="preset-row" role="group" aria-label="Start from a role">
            <span className="hint">Start from a role:</span>
            {PRESETS.map((p) => (
              <button
                type="button"
                key={p.name}
                className={`chip preset ${role === p.role ? 'on' : ''}`}
                title={p.instructions}
                onClick={() => {
                  setName(p.name)
                  setRole(p.role)
                  setTeam(p.team)
                  setInstructions(p.instructions)
                }}
              >
                {p.role}
              </button>
            ))}
          </div>
          <label>
            Name
            <input
              autoFocus
              maxLength={12}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Forge"
            />
          </label>
          <label>
            Role
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g. Backend engineer"
            />
          </label>
          <label>
            Team (room)
            <select value={team} onChange={(e) => setTeam(e.target.value as TeamId)}>
              {TEAMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Instructions
            <textarea
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="What this teammate is responsible for and how it should work"
            />
          </label>
          {error && <div className="composer-error">{error}</div>}
          <p className="hint">
            It gets a folder of its own; you can connect it to a code folder later in Profile →
            Advanced.
          </p>
        </div>
        <footer className="panel-foot">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!name.trim() || pending}>
            Add to crew
          </button>
        </footer>
      </form>
    </Modal>
  )
}

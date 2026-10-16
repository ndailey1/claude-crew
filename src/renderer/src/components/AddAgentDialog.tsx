import { useState } from 'react'
import { TEAMS, type TeamId } from '../../../shared/types'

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
      setError((err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, ''))
      setPending(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal panel"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <header className="panel-head">
          <span>New crew member</span>
        </header>
        <div className="modal-body">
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
              placeholder="What this agent is responsible for and how it should work"
            />
          </label>
          {error && <div className="composer-error">{error}</div>}
          <p className="hint">
            It gets its own working directory; point it at a repo afterwards with “Workdir”.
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
    </div>
  )
}

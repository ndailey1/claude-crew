import { useEffect, useState } from 'react'
import type { Capabilities } from '../../../shared/types'
import { errorText } from './fmt'

const STATUS: Record<Capabilities['connectors'][number]['status'], string> = {
  connected: 'connected',
  'needs-auth': 'needs signing in',
  failed: "couldn't connect",
  pending: 'still connecting',
  disabled: 'turned off in Claude'
}

// Where a connector is set up, in plain words.
const from = (source: string): string =>
  source === 'claudeai'
    ? 'claude.ai'
    : source === 'plugin'
      ? 'a plugin'
      : source === 'project' || source === 'local'
        ? 'this project'
        : source === 'user'
          ? 'your Claude settings'
          : source

interface Props {
  agentId: string
  // The CEO works through the crew's own tools: connectors apply to it, skills don't.
  ceo: boolean
  blockedConnectors: string[]
  blockedSkills: string[]
  onConnectors: (blocked: string[]) => void
  onSkills: (blocked: string[]) => void
}

// What a teammate gets from this computer's Claude setup, each with a tick: unticked means
// this teammate may not use it. Read from Claude when the card opens.
export function ConnectorsSkills({
  agentId,
  ceo,
  blockedConnectors,
  blockedSkills,
  onConnectors,
  onSkills
}: Props): React.JSX.Element {
  const [found, setFound] = useState<Capabilities | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  // Bumped by "Look again".
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    window.api
      .capabilities(agentId)
      .then((c) => {
        if (!alive) return
        setFound(c)
        setError(null)
      })
      .catch((err) => alive && setError(errorText(err)))
    return () => {
      alive = false
    }
  }, [agentId, version])

  const toggle = (list: string[], name: string, on: boolean): string[] =>
    on ? list.filter((n) => n !== name) : [...new Set([...list, name])]

  if (error) return <div className="composer-error">{error}</div>
  if (!found) return <p className="hint">Asking Claude what this teammate can use…</p>

  // Something switched off stays listed while it is gone, so it can be switched back on.
  const connectors = [
    ...found.connectors,
    ...blockedConnectors
      .filter((n) => !found.connectors.some((c) => c.name === n))
      .map((name) => ({ name, status: null, from: '' }))
  ]
  const skills = [
    ...found.skills,
    ...blockedSkills
      .filter((n) => !found.skills.some((s) => s.name === n))
      .map((name) => ({ name, description: 'Not found any more' }))
  ]
  const shown = skills.filter((s) =>
    `${s.name} ${s.description}`.toLowerCase().includes(filter.trim().toLowerCase())
  )
  const skillsOn =
    skills.length - blockedSkills.filter((n) => skills.some((s) => s.name === n)).length

  return (
    <>
      <div className="config-label">Connectors</div>
      {connectors.length === 0 && (
        <p className="hint">
          None set up. Add connectors in Claude (claude.ai or the Claude app) and they show here.
        </p>
      )}
      <div className="check-list caps-list">
        {connectors.map((c) => (
          <label key={c.name}>
            <input
              type="checkbox"
              checked={!blockedConnectors.includes(c.name)}
              onChange={(e) => onConnectors(toggle(blockedConnectors, c.name, e.target.checked))}
            />
            <span>
              {c.name}
              <span className={`hint caps-status ${c.status === 'connected' ? 'ok' : ''}`}>
                {' '}
                · {c.status ? STATUS[c.status] : 'not found any more'}
                {c.from && ` · from ${from(c.from)}`}
              </span>
            </span>
          </label>
        ))}
      </div>
      {!ceo && (
        <>
          <div className="config-label caps-skills-head">
            <span>
              Skills · {skillsOn} of {skills.length} on
            </span>
            <span className="caps-bulk">
              <button type="button" className="link" onClick={() => onSkills([])}>
                All on
              </button>
              <button
                type="button"
                className="link"
                onClick={() => onSkills(skills.map((s) => s.name))}
              >
                All off
              </button>
            </span>
          </div>
          {skills.length > 8 && (
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a skill…"
              aria-label="Find a skill"
            />
          )}
          <div className="check-list caps-list caps-skills">
            {shown.map((s) => (
              <label key={s.name} title={s.description}>
                <input
                  type="checkbox"
                  checked={!blockedSkills.includes(s.name)}
                  onChange={(e) => onSkills(toggle(blockedSkills, s.name, e.target.checked))}
                />
                <span>
                  {s.name}
                  {s.description && (
                    <span className="hint">
                      {' '}
                      —{' '}
                      {s.description.length > 90 ? `${s.description.slice(0, 90)}…` : s.description}
                    </span>
                  )}
                </span>
              </label>
            ))}
            {skills.length === 0 && <p className="hint">No skills of your own or from plugins.</p>}
          </div>
        </>
      )}
      <p className="hint">
        These come from this computer&apos;s Claude setup: your claude.ai connectors, your plugins
        and this teammate&apos;s project folder. Untick one and this teammate can&apos;t use it.
        Claude&apos;s own built-in skills aren&apos;t listed.{' '}
        <button type="button" className="link" onClick={() => setVersion((v) => v + 1)}>
          Look again
        </button>
      </p>
    </>
  )
}

import { useEffect, useState } from 'react'
import {
  ACCESS_MODES,
  PERSONALITIES,
  TEAMS,
  TOOL_GROUPS,
  type AgentSettings,
  type AgentSnapshot,
  type ModelOption
} from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'

const LOOKS = 6

let modelCache: Promise<ModelOption[]> | null = null
const loadModels = (): Promise<ModelOption[]> => (modelCache ??= window.api.models())

function Section({
  title,
  summary,
  children
}: {
  title: string
  summary: string
  children: React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <section className={`config-card ${open ? 'open' : ''}`}>
      <button type="button" className="config-card-head" onClick={() => setOpen((o) => !o)}>
        <span className="config-title">{title}</span>
        <span className="config-toggle">{open ? '−' : '+'}</span>
        {!open && <span className="config-summary">{summary}</span>}
      </button>
      {open && <div className="config-body">{children}</div>}
    </section>
  )
}

interface Props {
  snapshot: AgentSnapshot
  palette: Palette
  tabs: React.ReactNode
}

export function ConfigPanel({ snapshot, palette, tabs }: Props): React.JSX.Element {
  const saved = snapshot.settings
  const [draft, setDraft] = useState<AgentSettings>(saved)
  const [models, setModels] = useState<ModelOption[]>([])
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)

  useEffect(() => {
    let alive = true
    void loadModels().then((list) => alive && setModels(list))
    return () => {
      alive = false
    }
  }, [])

  const set = <K extends keyof AgentSettings>(key: K, value: AgentSettings[K]): void => {
    setStatus(null)
    setDraft((d) => ({ ...d, [key]: value }))
  }

  const save = async (): Promise<void> => {
    try {
      await window.api.updateAgent(snapshot.agent.id, draft)
      setStatus({
        ok: true,
        text: snapshot.agent.running ? 'Saved — applies from the next task' : 'Saved'
      })
    } catch (err) {
      setStatus({
        ok: false,
        text: (err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, '')
      })
    }
  }

  const blocked = new Set(draft.blockedTools)
  const toggleGroup = (tools: string[], on: boolean): void => {
    const next = new Set(blocked)
    for (const t of tools) {
      if (on) next.add(t)
      else next.delete(t)
    }
    set('blockedTools', [...next])
  }
  const blockedGroups = TOOL_GROUPS.filter((g) => g.tools.every((t) => blocked.has(t)))
  const access = ACCESS_MODES.find((m) => m.id === draft.access)!
  const modelLabel = draft.model
    ? (models.find((m) => m.value === draft.model)?.label ?? draft.model)
    : 'Default'
  const teamName = TEAMS.find((t) => t.id === draft.team)?.name ?? draft.team

  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="comms-agent">
        <Avatar accent={draft.accent} palette={palette} size={40} />
        <div className="comms-id">
          <div className="comms-name">{draft.name || '—'}</div>
          <div className="comms-role">Adjust instructions, model, access and appearance.</div>
        </div>
      </div>

      <form
        className="config-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="config-scroll">
          <Section title="Identity & look" summary={`${draft.role} · ${teamName} room`}>
            <label>
              Name
              <input
                maxLength={12}
                value={draft.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </label>
            <label>
              Role
              <input value={draft.role} onChange={(e) => set('role', e.target.value)} />
            </label>
            <label>
              Team (room)
              <select
                value={draft.team}
                onChange={(e) => set('team', e.target.value as AgentSettings['team'])}
              >
                {TEAMS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="config-label">Appearance</div>
            <div className="swatches">
              {Array.from({ length: LOOKS }, (_, i) => (
                <button
                  type="button"
                  key={i}
                  className={`swatch ${draft.accent === i ? 'on' : ''}`}
                  onClick={() => set('accent', i)}
                  title={`Look ${i + 1}`}
                >
                  <Avatar accent={i} palette={palette} size={28} />
                </button>
              ))}
            </div>
          </Section>

          <Section title="Purpose" summary={draft.purpose || 'What should this agent accomplish?'}>
            <textarea
              rows={2}
              value={draft.purpose}
              onChange={(e) => set('purpose', e.target.value)}
              placeholder="e.g. Keep the checkout service fast, tested and shipping weekly"
            />
          </Section>

          <Section
            title="Instructions"
            summary={draft.instructions.split('\n')[0] || 'Identity, context and operating rules'}
          >
            <textarea
              rows={7}
              value={draft.instructions}
              onChange={(e) => set('instructions', e.target.value)}
              placeholder="How this agent should work, what it owns, rules to follow"
            />
          </Section>

          <Section
            title="Personality"
            summary={PERSONALITIES.find((p) => p.id === draft.personality)?.label ?? ''}
          >
            <div className="choice-grid">
              {PERSONALITIES.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className={draft.personality === p.id ? 'on' : ''}
                  onClick={() => set('personality', p.id)}
                  title={p.prompt || 'No extra style instructions'}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </Section>

          <Section title="Model" summary={modelLabel}>
            <select
              value={draft.model ?? ''}
              onChange={(e) => set('model', e.target.value || null)}
            >
              <option value="">Default (Claude Code&apos;s default model)</option>
              {models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
              {draft.model && !models.some((m) => m.value === draft.model) && (
                <option value={draft.model}>{draft.model}</option>
              )}
            </select>
            <p className="hint">
              {models.find((m) => m.value === draft.model)?.description ??
                (models.length ? 'Uses whatever Claude Code defaults to.' : 'Loading models…')}
            </p>
          </Section>

          <Section
            title="Access"
            summary={`${access.label}${blockedGroups.length ? ` · no ${blockedGroups.map((g) => g.label.toLowerCase()).join(', ')}` : ''}`}
          >
            <div className="radio-list">
              {ACCESS_MODES.map((m) => (
                <label key={m.id} className={draft.access === m.id ? 'on' : ''}>
                  <input
                    type="radio"
                    name="access"
                    checked={draft.access === m.id}
                    onChange={() => set('access', m.id)}
                  />
                  <span>
                    <strong>{m.label}</strong>
                    <span className="hint"> — {m.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <div className="config-label">Block tools</div>
            <div className="check-list">
              {TOOL_GROUPS.map((g) => (
                <label key={g.id}>
                  <input
                    type="checkbox"
                    checked={g.tools.every((t) => blocked.has(t))}
                    onChange={(e) => toggleGroup(g.tools, e.target.checked)}
                  />
                  {g.label}
                </label>
              ))}
            </div>
          </Section>
        </div>

        <footer className="panel-foot config-foot">
          {status && <span className={status.ok ? 'saved' : 'composer-error'}>{status.text}</span>}
          <button type="button" disabled={!dirty} onClick={() => setDraft(saved)}>
            Revert
          </button>
          <button type="submit" className="primary" disabled={!dirty}>
            Save
          </button>
        </footer>
      </form>
    </aside>
  )
}

import { useEffect, useState } from 'react'
import {
  ACCESS_MODES,
  CEO_ID,
  LOOKS,
  MAX_STAFF,
  PERSONALITIES,
  TEAMS,
  TOOL_GROUPS,
  type AgentSettings,
  type AgentSnapshot,
  type ModelOption,
  type StaffMember
} from '../../../shared/types'
import type { Palette } from '../world/palette'
import { loadModels } from '../models'
import { Avatar } from './Avatar'
import { changedKeys, type ConfigEdits } from './configDraft'
import { PolicySections } from './PolicySections'

const COLORS = 6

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
    <section className={`config-card ${open ? 'open' : ''}`} data-section={title}>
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
  // The whole roster, to show which looks the other managers already wear.
  crew: AgentSnapshot[]
  palette: Palette
  tabs: React.ReactNode
  // Owned by App so unsaved edits survive switching agents and tabs.
  edits: ConfigEdits
  setEdits: React.Dispatch<React.SetStateAction<ConfigEdits>>
}

export function ConfigPanel({
  snapshot,
  crew,
  palette,
  tabs,
  edits,
  setEdits
}: Props): React.JSX.Element {
  const id = snapshot.agent.id
  // The CEO has no workspace, staff, team room, look or access mode of its own.
  const ceo = id === CEO_ID
  const saved = snapshot.settings
  const mine = edits[id]
  const draft: AgentSettings = { ...saved, ...mine }
  const changed = changedKeys(mine, saved)
  const dirty = changed.length > 0
  const [models, setModels] = useState<ModelOption[]>([])
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void loadModels().then((list) => alive && setModels(list))
    return () => {
      alive = false
    }
  }, [])

  const set = <K extends keyof AgentSettings>(key: K, value: AgentSettings[K]): void => {
    setStatus(null)
    setEdits((all) => ({ ...all, [id]: { ...all[id], [key]: value } }))
  }
  // Drops this agent's edits (all of them, or just some fields) so the saved values show.
  const forget = (keys?: (keyof AgentSettings)[]): void =>
    setEdits((all) => {
      const next = { ...all }
      if (keys && next[id]) {
        const left = { ...next[id] }
        for (const k of keys) delete left[k]
        next[id] = left
      } else delete next[id]
      return next
    })

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      // Only the touched fields, so a stale draft can't undo changes made elsewhere.
      const patch = Object.fromEntries(changed.map((k) => [k, draft[k]]))
      await window.api.updateAgent(id, patch)
      // The main process normalizes what it stores; show that instead of the raw draft.
      forget()
      setStatus({
        ok: true,
        text: snapshot.agent.running ? 'Saved — applies from the next task' : 'Saved'
      })
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const fail = (err: unknown): void =>
    setStatus({
      ok: false,
      text: (err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, '')
    })

  const pickRepo = async (): Promise<void> => {
    try {
      const repo = await window.api.pickRepo()
      if (repo) set('repo', repo)
    } catch (err) {
      fail(err)
    }
  }

  // A plain folder applies at once and replaces any worktree, so warn before leaving a repo.
  const pickFolder = async (): Promise<void> => {
    if (
      saved.repo &&
      !confirm(
        `Point ${snapshot.agent.name} at a plain folder instead? They stop working in their ` +
          `worktree of ${saved.repo.split('/').pop()} and are no longer connected to the repo. ` +
          'The worktree and its branch stay on disk.'
      )
    )
      return
    try {
      const folder = await window.api.pickWorkdir(id)
      if (folder) {
        forget(['repo'])
        setStatus({ ok: true, text: 'Working folder changed' })
      }
    } catch (err) {
      fail(err)
    }
  }

  const setStaff = (i: number, patch: Partial<StaffMember>): void =>
    set(
      'staff',
      draft.staff.map((m, j) => (j === i ? { ...m, ...patch } : m))
    )
  const hire = (): void =>
    set('staff', [
      ...draft.staff,
      { key: '', name: '', role: '', instructions: '', model: null, readOnly: false }
    ])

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
  // Looks the other managers wear, by who wears them (the CEO always wears the crown).
  const worn = new Map(
    crew
      .filter((s) => s.agent.id !== id && s.agent.id !== CEO_ID)
      .map((s) => [s.settings.look, s.agent.name])
  )

  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="comms-agent">
        <Avatar accent={draft.accent} look={ceo ? 'ceo' : draft.look} palette={palette} size={40} />
        <div className="comms-id">
          <div className="comms-name">{draft.name || '—'}</div>
          <div className="comms-role">
            {ceo
              ? "Your CEO: adjust how it runs the crew. Every crew has one, so it can't be removed."
              : 'Adjust instructions, model, access and appearance.'}
          </div>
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
          <Section
            title="Identity & look"
            summary={ceo ? `${draft.role} · CEO office` : `${draft.role} · ${teamName} room`}
          >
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
            {ceo && (
              <p className="hint">The CEO works from the CEO office and always wears the crown.</p>
            )}
            {!ceo && (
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
            )}
            {!ceo && (
              <>
                <div className="config-label">Colour</div>
                <div className="swatches">
                  {Array.from({ length: COLORS }, (_, i) => (
                    <button
                      type="button"
                      key={i}
                      className={`swatch ${draft.accent === i ? 'on' : ''}`}
                      onClick={() => set('accent', i)}
                      title={`Colour ${i + 1}`}
                    >
                      <Avatar accent={i} look={draft.look} palette={palette} size={32} />
                    </button>
                  ))}
                </div>
                <div className="config-label">Look</div>
                {worn.size > 0 && (
                  <p className="hint">Faded looks are already worn by another manager.</p>
                )}
                <div className="swatches">
                  {LOOKS.map((l) => {
                    const wearer = worn.get(l.id)
                    return (
                      <button
                        type="button"
                        key={l.id}
                        className={`swatch ${draft.look === l.id ? 'on' : ''} ${wearer ? 'worn' : ''}`}
                        onClick={() => set('look', l.id)}
                        title={wearer ? `${l.name} (${wearer} wears this)` : l.name}
                      >
                        <Avatar accent={draft.accent} look={l.id} palette={palette} size={32} />
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </Section>

          {!ceo && (
            <Section
              title="Workspace"
              summary={
                !draft.repo
                  ? 'Its own folder'
                  : draft.repo === snapshot.agent.workdir
                    ? `Works in ${draft.repo.split('/').pop()} itself`
                    : `Worktree of ${draft.repo.split('/').pop()} on crew/${snapshot.agent.id}`
              }
            >
              {draft.repo ? (
                <div className="mono">{draft.repo}</div>
              ) : (
                <p className="hint">Works in its own folder: {snapshot.agent.workdir}</p>
              )}
              <div className="row-actions">
                <button
                  type="button"
                  disabled={snapshot.agent.running}
                  onClick={() => void pickRepo()}
                >
                  {draft.repo ? 'Change repo…' : 'Use a repo…'}
                </button>
                {draft.repo && (
                  <button type="button" onClick={() => set('repo', null)}>
                    Use own folder
                  </button>
                )}
                <button
                  type="button"
                  disabled={snapshot.agent.running}
                  onClick={() => void pickFolder()}
                  title="Pick any folder. Applies right away and disconnects the agent from its repo."
                >
                  Use a folder…
                </button>
                {saved.repo && (
                  <button
                    type="button"
                    className="danger"
                    disabled={snapshot.agent.running}
                    onClick={() =>
                      void window.api
                        .dropWorktree(id)
                        .then(() => forget(['repo']))
                        .catch(fail)
                    }
                    title="Removes the worktree folder (git refuses if it has uncommitted changes). The branch is kept."
                  >
                    Remove worktree
                  </button>
                )}
              </div>
              <p className="hint">
                With a repo, the agent works in its own git worktree on branch crew/{id}, so several
                managers can share one repo without overwriting each other. A plain folder applies
                right away and disconnects the agent from its repo.
              </p>
            </Section>
          )}

          {!ceo && (
            <Section
              title={`Staff (${draft.staff.length})`}
              summary={
                draft.staff.length
                  ? draft.staff.map((m) => m.name || 'unnamed').join(', ')
                  : 'No subordinates yet'
              }
            >
              {draft.staff.map((m, i) => (
                <div className="staff-card" key={i}>
                  <div className="staff-row">
                    <input
                      placeholder="Name"
                      maxLength={12}
                      value={m.name}
                      onChange={(e) => setStaff(i, { name: e.target.value })}
                    />
                    <input
                      placeholder="Role, e.g. Test writer"
                      value={m.role}
                      onChange={(e) => setStaff(i, { role: e.target.value })}
                    />
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Instructions for this subordinate"
                    value={m.instructions}
                    onChange={(e) => setStaff(i, { instructions: e.target.value })}
                  />
                  <div className="staff-row">
                    <select
                      value={m.model ?? ''}
                      onChange={(e) => setStaff(i, { model: e.target.value || null })}
                    >
                      <option value="">Same model as manager</option>
                      {models.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <label className="inline-check">
                      <input
                        type="checkbox"
                        checked={m.readOnly}
                        onChange={(e) => setStaff(i, { readOnly: e.target.checked })}
                      />
                      Read-only
                    </label>
                    <button
                      type="button"
                      className="danger"
                      onClick={() =>
                        set(
                          'staff',
                          draft.staff.filter((_, j) => j !== i)
                        )
                      }
                    >
                      Let go
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" disabled={draft.staff.length >= MAX_STAFF} onClick={hire}>
                + Hire subordinate
              </button>
              <p className="hint">
                The manager delegates to staff through the Agent tool. Each gets a desk in the
                manager&apos;s office and lights up when given work.
              </p>
            </Section>
          )}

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
              {ceo &&
                ' The CEO only routes work and writes short reports; Sonnet is the default, and a faster model keeps it cheaper still.'}
            </p>
          </Section>

          {!ceo && (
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
          )}
          <PolicySections snapshot={snapshot} Section={Section} ceo={ceo} />
        </div>

        <footer className="panel-foot config-foot">
          {status ? (
            <span className={status.ok ? 'saved' : 'composer-error'}>{status.text}</span>
          ) : (
            dirty && <span className="unsaved">Unsaved changes</span>
          )}
          <button
            type="button"
            disabled={!dirty || busy}
            onClick={() => {
              setStatus(null)
              forget()
            }}
          >
            Revert
          </button>
          <button type="submit" className="primary" disabled={!dirty || busy}>
            Save
          </button>
        </footer>
      </form>
    </aside>
  )
}

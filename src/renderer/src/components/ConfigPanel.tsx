import { ProjectNotes } from './ProjectNotes'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ACCESS_MODES,
  CEO_ID,
  GUIDE_ID,
  LOOKS,
  SKIN_TONES,
  MAX_STAFF,
  PERSONALITIES,
  TEAMS,
  TOOL_GROUPS,
  type AgentSettings,
  type AgentSnapshot,
  type ModelOption,
  type Schedule,
  type StaffMember
} from '../../../shared/types'
import type { Palette } from '../world/palette'
import { loadModels } from '../models'
import { ApprovalRules } from './ApprovalRules'
import { Avatar } from './Avatar'
import { changedKeys, useFlash, type ConfigEdits, type SaveStatus } from './configDraft'
import { ConnectorsSkills } from './ConnectorsSkills'
import { ScheduleCard } from './ScheduleCard'
import { errorText } from './fmt'
import { PolicySections } from './PolicySections'
import { ReviewPanel } from './ReviewPanel'

const COLORS = 6
// Typed fields save a moment after the last keystroke, and when the field loses focus.
const TYPED: (keyof AgentSettings)[] = ['name', 'role', 'purpose', 'instructions', 'staff']
const TYPE_WAIT_MS = 900
// Which card shows the "Saved" tick for each setting.
const CARD: Record<keyof AgentSettings, string> = {
  name: 'Identity & look',
  role: 'Identity & look',
  team: 'Identity & look',
  accent: 'Identity & look',
  look: 'Identity & look',
  skin: 'Identity & look',
  staff: 'Staff',
  purpose: 'Purpose',
  instructions: 'Instructions',
  personality: 'Personality',
  model: 'Model',
  access: 'Access',
  blockedTools: 'Access',
  blockedConnectors: 'Connectors & skills',
  blockedSkills: 'Connectors & skills',
  repo: 'Advanced',
  extraDirs: 'Advanced'
}
// What the teammate can be kept from doing, in plain words.
const GROUP_LABEL: Record<string, string> = {
  shell: 'Running commands',
  edit: 'Changing files',
  web: 'Using the web',
  agents: 'Bringing in helpers'
}

export interface SectionProps {
  title: string
  summary: string
  // What the card's last save came to, shown in its head.
  status?: SaveStatus | null
  children: React.ReactNode
}

function Section({ title, summary, status, children }: SectionProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <section className={`config-card ${open ? 'open' : ''}`} data-section={title}>
      <button type="button" className="config-card-head" onClick={() => setOpen((o) => !o)}>
        <span className="config-title">{title}</span>
        {status && (
          <span className={`config-status ${status.ok ? 'saved' : 'composer-error'}`}>
            {status.text}
          </span>
        )}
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
  // The crew's scheduled requests; this teammate's are shown on its Schedule card.
  schedules: Schedule[]
  palette: Palette
  tabs: React.ReactNode
  // Owned by App so edits still on their way to being saved survive switching agents and tabs.
  edits: ConfigEdits
  setEdits: React.Dispatch<React.SetStateAction<ConfigEdits>>
}

// Every setting saves by itself: choices at once, typed text a moment after the last
// keystroke (or when the field loses focus), each with a "Saved" tick on its card.
export function ConfigPanel({
  snapshot,
  crew,
  schedules,
  palette,
  tabs,
  edits,
  setEdits
}: Props): React.JSX.Element {
  const id = snapshot.agent.id
  // The CEO has no code folder, staff, team room, look or access mode of its own.
  const ceo = id === CEO_ID
  const saved = snapshot.settings
  const mine = edits[id]
  const draft: AgentSettings = { ...saved, ...mine }
  const running = snapshot.agent.running
  const [models, setModels] = useState<ModelOption[]>([])
  const [status, flash] = useFlash()
  const [cleanup, setCleanup] = useState(false)

  useEffect(() => {
    let alive = true
    void loadModels().then((list) => alive && setModels(list))
    return () => {
      alive = false
    }
  }, [])

  // The latest edits and stored values, for saves that run after this render.
  const editsRef = useRef<Partial<AgentSettings>>(mine ?? {})
  const savedRef = useRef(saved)
  useEffect(() => {
    editsRef.current = mine ?? {}
    savedRef.current = saved
  })

  // Drops some of this agent's edits so the stored values show.
  const forget = useCallback(
    (keys: (keyof AgentSettings)[]): void => {
      const left = { ...editsRef.current }
      for (const k of keys) delete left[k]
      editsRef.current = left
      setEdits((all) => {
        const next = { ...all }
        const rest = { ...next[id] }
        for (const k of keys) delete rest[k]
        if (Object.keys(rest).length) next[id] = rest
        else delete next[id]
        return next
      })
    },
    [id, setEdits]
  )

  // Saves the given fields (those that differ from what's stored).
  const commit = useCallback(
    async (keys: (keyof AgentSettings)[]): Promise<void> => {
      const cur = editsRef.current
      const keep = keys.filter(
        (k) => k in cur && JSON.stringify(cur[k]) !== JSON.stringify(savedRef.current[k])
      )
      // Typed back to what's stored: nothing to save.
      forget(keys.filter((k) => k in cur && !keep.includes(k)))
      if (!keep.length) return
      const patch = Object.fromEntries(keep.map((k) => [k, cur[k]])) as Partial<AgentSettings>
      const cards = [...new Set(keep.map((k) => CARD[k]))]
      try {
        await window.api.updateAgent(id, patch)
        // The main process normalizes what it stores; show that instead of the draft, unless
        // the user has typed on since.
        forget(keep.filter((k) => JSON.stringify(editsRef.current[k]) === JSON.stringify(patch[k])))
        for (const c of cards)
          flash(c, { ok: true, text: running ? 'Saved · applies from the next task' : 'Saved' })
      } catch (err) {
        for (const c of cards) flash(c, { ok: false, text: `Not saved: ${errorText(err)}` })
      }
    },
    [id, running, forget, flash]
  )
  const commitRef = useRef(commit)
  useEffect(() => {
    commitRef.current = commit
  })

  // Typed fields wait for a pause in typing; a blur or leaving the panel saves them at once.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef(new Set<keyof AgentSettings>())
  const flush = useCallback((): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const keys = [...pending.current]
    pending.current.clear()
    if (keys.length) void commitRef.current(keys)
  }, [])
  useEffect(() => {
    // Edits left from an earlier visit (a save that failed, or the panel closed mid-typing).
    const left = changedKeys(editsRef.current, savedRef.current)
    if (left.length) void commitRef.current(left)
    return flush
  }, [flush])

  const set = <K extends keyof AgentSettings>(key: K, value: AgentSettings[K]): void => {
    editsRef.current = { ...editsRef.current, [key]: value }
    setEdits((all) => ({ ...all, [id]: { ...all[id], [key]: value } }))
    if (!TYPED.includes(key)) return void commit([key])
    pending.current.add(key)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, TYPE_WAIT_MS)
  }

  const advancedFail = (err: unknown): void =>
    flash('Advanced', { ok: false, text: errorText(err) })

  const pickRepo = async (): Promise<void> => {
    try {
      const repo = await window.api.pickRepo()
      if (repo) set('repo', repo)
    } catch (err) {
      advancedFail(err)
    }
  }

  const ownFolder = (): void => {
    if (
      !confirm(
        `Disconnect ${draft.name} from ${saved.repo?.split('/').pop() ?? 'the code folder'}? ` +
          'They go back to a folder of their own. Their working copy stays on your computer.'
      )
    )
      return
    set('repo', null)
  }

  // A plain folder applies at once and replaces any working copy, so warn before leaving one.
  const pickFolder = async (): Promise<void> => {
    if (
      saved.repo &&
      !confirm(
        `Have ${draft.name} work in a different folder instead? They leave their working copy ` +
          `of ${saved.repo.split('/').pop()} (it stays on your computer, checkpoints and all) ` +
          'and are no longer connected to it.'
      )
    )
      return
    try {
      const folder = await window.api.pickWorkdir(id)
      if (folder) {
        forget(['repo'])
        flash('Advanced', { ok: true, text: 'Folder changed' })
      }
    } catch (err) {
      advancedFail(err)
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
  const scheduled = schedules.filter((s) => s.agentId === id)
  const switchedOff = draft.blockedConnectors.length + (ceo ? 0 : draft.blockedSkills.length)
  const blockedGroups = TOOL_GROUPS.filter((g) => g.tools.every((t) => blocked.has(t)))
  const access = ACCESS_MODES.find((m) => m.id === draft.access)!
  const modelLabel = draft.model
    ? (models.find((m) => m.value === draft.model)?.label ?? draft.model)
    : "Default (Claude's usual choice)"
  const teamName = TEAMS.find((t) => t.id === draft.team)?.name ?? draft.team
  // Looks the other managers wear, by who wears them (the CEO always wears the crown).
  const worn = new Map(
    crew
      .filter((s) => s.agent.id !== id && s.agent.id !== CEO_ID && s.agent.id !== GUIDE_ID)
      .map((s) => [s.settings.look, s.agent.name])
  )
  const repoName = draft.repo?.split('/').pop()

  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="comms-agent">
        <Avatar
          accent={draft.accent}
          look={ceo ? 'ceo' : draft.look}
          skin={draft.skin}
          palette={palette}
          size={40}
        />
        <div className="comms-id">
          <div className="comms-name">{draft.name || '—'}</div>
          <div className="comms-role">
            {ceo
              ? "Your CEO: adjust how it runs the crew. Every crew has one, so it can't be removed."
              : 'Adjust instructions, model, access and appearance.'}
          </div>
        </div>
      </div>

      <form className="config-form" onSubmit={(e) => e.preventDefault()} onBlur={flush}>
        <div className="config-scroll">
          <Section
            title="Identity & look"
            summary={ceo ? `${draft.role} · CEO office` : `${draft.role} · ${teamName} room`}
            status={status['Identity & look']}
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
                      <Avatar
                        accent={i}
                        look={draft.look}
                        skin={draft.skin}
                        palette={palette}
                        size={32}
                      />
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
                        <Avatar
                          accent={draft.accent}
                          look={l.id}
                          skin={draft.skin}
                          palette={palette}
                          size={32}
                        />
                      </button>
                    )
                  })}
                </div>
                <div className="config-label">Skin tone</div>
                <div className="swatches">
                  {SKIN_TONES.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      className={`swatch ${(draft.skin ?? 0) === i ? 'on' : ''}`}
                      onClick={() => set('skin', i)}
                      title={name}
                    >
                      <Avatar
                        accent={draft.accent}
                        look={draft.look}
                        skin={i}
                        palette={palette}
                        size={32}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </Section>

          {!ceo && (
            <Section
              title={`Staff (${draft.staff.length})`}
              summary={
                draft.staff.length
                  ? draft.staff.map((m) => m.name || 'unnamed').join(', ')
                  : 'No staff yet'
              }
              status={status['Staff']}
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
                    placeholder="Instructions for this staff member"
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
                    <label
                      className="inline-check"
                      title="Can look at things but never change them"
                    >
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
                + Hire staff
              </button>
              <p className="hint">
                The manager hands parts of a job to their staff. Each gets a desk in the
                manager&apos;s office and lights up when given work.
              </p>
            </Section>
          )}

          <Section
            title="Purpose"
            summary={draft.purpose || 'What should this teammate accomplish?'}
            status={status['Purpose']}
          >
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
            status={status['Instructions']}
          >
            <textarea
              rows={7}
              value={draft.instructions}
              onChange={(e) => set('instructions', e.target.value)}
              placeholder="How this teammate should work, what it owns, rules to follow"
            />
          </Section>

          <Section
            title="Personality"
            summary={PERSONALITIES.find((p) => p.id === draft.personality)?.label ?? ''}
            status={status['Personality']}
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

          <Section title="Model" summary={modelLabel} status={status['Model']}>
            <select
              value={draft.model ?? ''}
              onChange={(e) => set('model', e.target.value || null)}
            >
              <option value="">Default (Claude&apos;s usual choice)</option>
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
                (models.length
                  ? 'Claude picks its usual model. Faster models are cheaper; smarter ones handle harder jobs.'
                  : 'Loading models…')}
              {ceo &&
                ' The CEO only routes work and writes short reports; Sonnet is the default, and a faster model keeps it cheaper still.'}
            </p>
          </Section>

          {!ceo && (
            <Section
              title="Access"
              summary={`${access.label}${blockedGroups.length ? ` · no ${blockedGroups.map((g) => (GROUP_LABEL[g.id] ?? g.label).toLowerCase()).join(', ')}` : ''}`}
              status={status['Access']}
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
              <div className="config-label">Never allow</div>
              <div className="check-list">
                {TOOL_GROUPS.map((g) => (
                  <label key={g.id} title={g.tools.join(', ')}>
                    <input
                      type="checkbox"
                      checked={g.tools.every((t) => blocked.has(t))}
                      onChange={(e) => toggleGroup(g.tools, e.target.checked)}
                    />
                    {GROUP_LABEL[g.id] ?? g.label}
                  </label>
                ))}
              </div>
            </Section>
          )}
          <Section
            title="Connectors & skills"
            summary={
              switchedOff
                ? `${switchedOff} switched off for ${draft.name || 'this teammate'}`
                : 'Everything from your Claude setup is on'
            }
            status={status['Connectors & skills']}
          >
            <ConnectorsSkills
              agentId={id}
              ceo={ceo}
              blockedConnectors={draft.blockedConnectors}
              blockedSkills={ceo ? [] : draft.blockedSkills}
              onConnectors={(v) => set('blockedConnectors', v)}
              onSkills={(v) => set('blockedSkills', v)}
            />
          </Section>
          <Section
            title="Schedule"
            summary={
              scheduled.length
                ? `${scheduled.filter((s) => s.enabled).length} of ${scheduled.length} on`
                : 'Nothing scheduled'
            }
          >
            <ScheduleCard
              agentId={id}
              name={draft.name || 'this teammate'}
              schedules={scheduled}
              paused={!!snapshot.agent.paused}
            />
          </Section>
          <PolicySections snapshot={snapshot} Section={Section} ceo={ceo} />
          <Section
            title="Project notes (CLAUDE.md)"
            summary="What Claude reads first in this folder"
          >
            <ProjectNotes agentId={id} />
          </Section>

          {!ceo && (
            <Section
              title="Advanced"
              summary={
                draft.repo
                  ? draft.repo === snapshot.agent.workdir
                    ? `Works in ${repoName} itself`
                    : `Working copy of ${repoName}`
                  : 'Code folders, working copies and rules for other tools'
              }
              status={status['Advanced']}
            >
              <div className="config-label">Code folder</div>
              {draft.repo ? (
                <div className="mono">{draft.repo}</div>
              ) : (
                <p className="hint">Works in a folder of its own: {snapshot.agent.workdir}</p>
              )}
              <div className="row-actions">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void pickRepo()}
                  title="Pick a folder with code that already uses git (a git repository)"
                >
                  {draft.repo ? 'Change code folder…' : 'Connect a code folder…'}
                </button>
                {draft.repo && (
                  <button type="button" onClick={ownFolder}>
                    Use a folder of its own
                  </button>
                )}
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void pickFolder()}
                  title="Pick any folder. Applies right away and disconnects the teammate from its code folder."
                >
                  Work in any folder…
                </button>
                {saved.repo && (
                  <button
                    type="button"
                    className="danger"
                    disabled={running}
                    onClick={() =>
                      void window.api
                        .dropWorktree(id)
                        .then(() => forget(['repo']))
                        .catch(advancedFail)
                    }
                    title="Deletes the working copy's folder (a git worktree; git refuses if it has unsaved changes). Its crew/… branch is kept."
                  >
                    Remove the working copy
                  </button>
                )}
              </div>
              <div className="config-label">Also works in</div>
              {(draft.extraDirs ?? []).length === 0 ? (
                <p className="hint">
                  Only its own folder. Add another folder (another repo, say) it may also read and
                  change; changes there ask you as usual.
                </p>
              ) : (
                <ul className="extra-dirs">
                  {(draft.extraDirs ?? []).map((dir) => (
                    <li key={dir}>
                      <span className="mono">{dir}</span>
                      <button
                        type="button"
                        aria-label={`Stop working in ${dir}`}
                        onClick={() =>
                          set(
                            'extraDirs',
                            (draft.extraDirs ?? []).filter((d) => d !== dir)
                          )
                        }
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="row-actions">
                <button
                  type="button"
                  disabled={(draft.extraDirs ?? []).length >= 5}
                  onClick={() =>
                    void window.api.pickDir().then((dir) => {
                      if (dir) set('extraDirs', [...(draft.extraDirs ?? []), dir])
                    })
                  }
                >
                  Add a folder…
                </button>
              </div>
              <p className="hint">
                Connected to a code folder, the teammate gets a working copy of it (in git terms: a
                worktree on the crew/{id} branch), so several managers can share one project without
                overwriting each other. Any other folder applies right away and disconnects them
                from the code folder.
              </p>
              <div className="config-label">Unused working copies</div>
              <button
                type="button"
                onClick={() => setCleanup(true)}
                title="Finds git worktrees and crew/… branches that no teammate uses any more"
              >
                Find unused working copies…
              </button>
              {cleanup && (
                <ReviewPanel
                  agentId={id}
                  agentName={draft.name}
                  hasRepo={false}
                  busy={running}
                  onClose={() => setCleanup(false)}
                />
              )}
              <div className="config-label">Rules for other tools</div>
              <ApprovalRules
                agentId={id}
                rules={snapshot.policy.rules}
                mode="other"
                onStatus={(s) => flash('Advanced', s)}
              />
            </Section>
          )}
        </div>

        <footer className="panel-foot config-foot">
          <span className="hint">Changes save by themselves.</span>
        </footer>
      </form>
    </aside>
  )
}

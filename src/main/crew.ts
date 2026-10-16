import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { is } from '@electron-toolkit/utils'
import { AgentSession, type AgentConfig } from './agent'
import { Board, writeJson } from './board'
import { generateHQ, layoutProblem } from '../shared/layout'
import { analyzeRepo, cleanProposal } from './importer'
import { ensureWorktree, removeWorktree, repoRoot, worktreePath, worktreeStatus } from './git'
import {
  ACCESS_MODES,
  PERSONALITIES,
  TEAMS,
  EFFORTS,
  MAX_STAFF,
  type AgentSettings,
  type GitStatus,
  type ImportMode,
  type OrgProposal,
  type StaffMember,
  type Effort,
  type ModelOption,
  type OfficeLayout,
  type AgentSnapshot,
  type Briefing,
  type CrewEvent,
  type CrewSnapshot,
  type NewAgentInput,
  type PermissionDecision,
  type TeamId
} from '../shared/types'

type StoredAgent = AgentSettings & { id: string; workdir: string }

const SETTING_DEFAULTS = {
  purpose: '',
  model: null,
  access: 'default',
  blockedTools: [],
  personality: 'balanced',
  repo: null,
  staff: []
} satisfies Partial<AgentSettings>

const DEFAULT_CREW: Omit<StoredAgent, 'workdir' | keyof typeof SETTING_DEFAULTS>[] = [
  {
    id: 'engineer',
    name: 'Engineer',
    role: 'Software engineer',
    team: 'engineering',
    accent: 0,
    instructions: 'Write, fix and refactor code. Run the tests that cover what you change.'
  },
  {
    id: 'researcher',
    name: 'Researcher',
    role: 'Researcher',
    team: 'research',
    accent: 1,
    instructions:
      'Investigate questions by reading code, docs and the web. Report findings with sources.'
  },
  {
    id: 'product',
    name: 'PM',
    role: 'Product manager',
    team: 'product',
    accent: 2,
    instructions: 'Turn goals into clear specs, plans and task breakdowns. Prioritise ruthlessly.'
  },
  {
    id: 'ops',
    name: 'Ops',
    role: 'Operations engineer',
    team: 'ops',
    accent: 3,
    instructions:
      'Handle builds, deploys, scripts and infrastructure. Be careful with anything irreversible.'
  },
  {
    id: 'designer',
    name: 'Designer',
    role: 'Designer',
    team: 'design',
    accent: 4,
    instructions: 'Own UI, copy and visual polish. Keep things consistent and accessible.'
  }
]

function settingsOf(a: StoredAgent): AgentSettings {
  return {
    name: a.name,
    role: a.role,
    team: a.team,
    accent: a.accent,
    purpose: a.purpose,
    instructions: a.instructions,
    model: a.model,
    access: a.access,
    blockedTools: a.blockedTools,
    personality: a.personality,
    repo: a.repo,
    staff: a.staff
  }
}

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'staff'

function cleanStaff(list: StaffMember[]): StaffMember[] {
  if (!Array.isArray(list)) throw new Error('Staff must be a list')
  if (list.length > MAX_STAFF) throw new Error(`A manager can employ at most ${MAX_STAFF} staff`)
  const keys = new Set<string>()
  return list.map((m) => {
    const name = String(m.name ?? '')
      .trim()
      .slice(0, 12)
    if (!name) throw new Error('Every staff member needs a name')
    const key = slug(name)
    if (keys.has(key)) throw new Error(`Two staff members are called ${name}`)
    keys.add(key)
    return {
      key,
      name,
      role: String(m.role ?? '').trim() || 'Assistant',
      instructions: String(m.instructions ?? '').trim(),
      model: m.model?.trim() || null,
      readOnly: !!m.readOnly
    }
  })
}

function persona(a: StoredAgent): string {
  const team = TEAMS.find((t) => t.id === a.team)?.name ?? a.team
  const style = PERSONALITIES.find((p) => p.id === a.personality)?.prompt ?? ''
  return [
    `You are "${a.name}", the ${a.role} on the ${team} team of a Claude Crew — a team of agents managed from a desktop dashboard.`,
    'The CEO (the user) is your boss and the top of the chain of command; you report to them.',
    'The CEO watches your progress live and approves risky actions from the dashboard.',
    'Work autonomously, keep messages short, and end each task with a brief summary of what changed.',
    a.purpose && `Your purpose: ${a.purpose}`,
    a.staff.length > 0 &&
      `You manage ${a.staff.length} subordinate(s) you can delegate to with the Agent tool: ` +
        a.staff.map((m) => `${m.key} (${m.name}, ${m.role})`).join('; ') +
        '. Hand them focused pieces of work and review what they return.',
    a.instructions,
    style
  ]
    .filter(Boolean)
    .join(' ')
}

export class Crew {
  private agents: StoredAgent[]
  private sessions = new Map<string, AgentSession>()
  private file = join(app.getPath('userData'), 'crew.json')
  private briefingFile = join(app.getPath('userData'), 'briefing.json')
  private briefing: Briefing | null = null
  private layoutFile = join(app.getPath('userData'), 'layout.json')
  private layout: OfficeLayout = { rooms: [], auto: true }
  private worktreeRoot = join(app.getPath('userData'), 'worktrees')
  private modelList: Promise<ModelOption[]> | null = null
  private board: Board

  constructor(private emit: (event: CrewEvent) => void) {
    this.board = new Board(
      join(app.getPath('userData'), 'board.json'),
      () => this.agents.map((a) => ({ id: a.id, name: a.name, workdir: a.workdir, repo: a.repo })),
      emit,
      {
        log: (id, text) => this.sessions.get(id)?.notice(text),
        wake: (id, prompt) => {
          const s = this.sessions.get(id)
          if (!s || s.busy) return false
          s.enqueue(prompt)
          return true
        }
      }
    )
    this.agents = this.load()
    for (const a of this.agents) this.start(a)
    try {
      if (existsSync(this.briefingFile)) {
        const stored = JSON.parse(readFileSync(this.briefingFile, 'utf8')) as Briefing
        // A briefing interrupted by quitting is shown as finished with what it had.
        this.briefing = { ...stored, finishedAt: stored.finishedAt ?? Date.now() }
      }
    } catch {
      this.briefing = null
    }
    try {
      const stored = existsSync(this.layoutFile)
        ? (JSON.parse(readFileSync(this.layoutFile, 'utf8')) as OfficeLayout)
        : null
      this.layout = stored && !stored.auto && !layoutProblem(stored) ? stored : this.generate()
    } catch {
      this.layout = this.generate()
    }
  }

  // A hand-edited layout is kept as is; null switches back to the auto-generated HQ.
  setLayout(layout: OfficeLayout | null): void {
    const next = layout
      ? { rooms: layout.rooms.map((r) => ({ ...r })), auto: false }
      : this.generate()
    const problem = layoutProblem(next)
    if (problem) throw new Error(problem)
    this.layout = next
    writeJson(this.layoutFile, this.layout)
    this.emit({ type: 'layout', layout: this.layout })
  }

  private generate(): OfficeLayout {
    return generateHQ(
      this.agents.map((a) => ({ id: a.id, name: a.name, team: a.team, staff: a.staff.length }))
    )
  }

  // Keeps an auto-generated HQ in step with the roster (hires, team moves, staff changes).
  private refreshLayout(): void {
    if (!this.layout.auto) return
    this.layout = this.generate()
    writeJson(this.layoutFile, this.layout)
    this.emit({ type: 'layout', layout: this.layout })
  }

  private analysis: AbortController | null = null

  async analyze(repo: string): Promise<OrgProposal> {
    const root = await repoRoot(repo)
    if (!root) throw new Error('That folder is not inside a git repository')
    this.analysis?.abort()
    const abort = new AbortController()
    this.analysis = abort
    try {
      return await analyzeRepo(
        root,
        (activity) => this.emit({ type: 'import', activity }),
        abort.signal
      )
    } finally {
      if (this.analysis === abort) this.analysis = null
    }
  }

  cancelAnalysis(): void {
    this.analysis?.abort()
  }

  // Creates the proposed managers (each with its own worktree of the repo) and rebuilds the HQ.
  // The roster only changes once every worktree exists, so a failure leaves the crew as it was.
  async importOrg(raw: OrgProposal, repo: string, mode: ImportMode): Promise<void> {
    const proposal = cleanProposal(raw)
    if (!proposal.managers.length) throw new Error('The proposal has no managers')
    const root = await repoRoot(repo)
    if (!root) throw new Error('That folder is not inside a git repository')
    const anyBusy = (): boolean => this.agents.some((a) => this.session(a.id).busy)
    if (mode === 'replace') {
      if (anyBusy()) throw new Error('Stop all running agents before replacing the crew')
      const dirty: string[] = []
      for (const a of this.agents) {
        if (!a.repo) continue
        const status = await worktreeStatus(a.repo, a.workdir).catch(() => null)
        if (status && status.changed > 0) dirty.push(a.name)
      }
      if (dirty.length)
        throw new Error(
          `Can't replace the crew: ${dirty.join(', ')} still ${dirty.length > 1 ? 'have' : 'has'} ` +
            'uncommitted changes in their worktree. Commit or discard them first.'
        )
    }
    const kept = mode === 'replace' ? [] : this.agents
    let accent = kept.reduce((m, a) => Math.max(m, a.accent + 1), 0)
    const taken = new Set(kept.map((a) => a.id))
    // Skip ids whose worktree folder already exists (e.g. a replaced agent's), so none is reused.
    const free = (id: string): boolean =>
      !taken.has(id) && !existsSync(worktreePath(this.worktreeRoot, root, id))
    const added = proposal.managers.map((m): StoredAgent => {
      let id = slug(m.name)
      for (let i = 2; !free(id); i++) id = `${slug(m.name)}-${i}`
      taken.add(id)
      const scope = m.scope.length ? `You own these parts of the repo: ${m.scope.join(', ')}.` : ''
      return {
        ...SETTING_DEFAULTS,
        id,
        name: m.name,
        role: m.role,
        team: m.team,
        accent: accent++,
        purpose: m.purpose,
        instructions: [scope, m.instructions].filter(Boolean).join(' '),
        repo: root,
        workdir: worktreePath(this.worktreeRoot, root, id),
        staff: cleanStaff(m.staff.map((st) => ({ ...st, key: '', model: null })))
      }
    })
    const made: string[] = []
    try {
      for (const a of added) {
        await ensureWorktree(root, a.workdir, a.id)
        made.push(a.workdir)
      }
      if (mode === 'replace' && anyBusy())
        throw new Error('Stop all running agents before replacing the crew')
    } catch (err) {
      for (const path of made) await removeWorktree(root, path).catch(() => undefined)
      throw err
    }
    if (mode === 'replace') {
      for (const a of this.agents) this.session(a.id).stop()
      this.sessions.clear()
      this.agents = added
    } else this.agents.push(...added)
    for (const a of added) this.start(a)
    this.save()
    this.emitRoster()
    this.layout = this.generate()
    writeJson(this.layoutFile, this.layout)
    this.emit({ type: 'layout', layout: this.layout })
  }

  async gitStatus(id: string): Promise<GitStatus | null> {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent?.repo) return null
    return worktreeStatus(agent.repo, agent.workdir)
  }

  async dropWorktree(id: string): Promise<void> {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent?.repo) return
    if (this.session(id).busy) throw new Error('Stop the agent first')
    await removeWorktree(agent.repo, agent.workdir)
    agent.repo = null
    agent.workdir = this.defaultWorkdir(id)
    this.session(id).setWorkdir(agent.workdir)
    this.save()
    this.emitRoster()
  }

  async update(id: string, patch: Partial<AgentSettings>): Promise<void> {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    const next: StoredAgent = { ...agent, ...patch, id, workdir: agent.workdir }
    next.staff = cleanStaff(next.staff)
    next.name = next.name.trim().slice(0, 12)
    if (!next.name) throw new Error('Agent needs a name')
    if (!TEAMS.some((t) => t.id === next.team)) throw new Error('Unknown team')
    if (!ACCESS_MODES.some((m) => m.id === next.access)) throw new Error('Unknown access mode')
    if (!PERSONALITIES.some((p) => p.id === next.personality))
      throw new Error('Unknown personality')
    next.model = next.model?.trim() || null
    // Validated first, so a bad patch can't leave a new worktree or workdir half-applied.
    if ((next.repo ?? null) !== (agent.repo ?? null)) {
      if (this.session(id).busy) throw new Error('Stop the agent before changing its repo')
      if (next.repo) {
        const root = await repoRoot(next.repo)
        if (!root) throw new Error('That folder is not inside a git repository')
        next.repo = root
        next.workdir = worktreePath(this.worktreeRoot, root, id)
        await ensureWorktree(root, next.workdir, id)
      } else {
        next.repo = null
        next.workdir = this.defaultWorkdir(id)
      }
      this.session(id).setWorkdir(next.workdir)
    }
    const reshaped =
      next.team !== agent.team ||
      next.name !== agent.name ||
      next.staff.length !== agent.staff.length
    Object.assign(agent, next)
    this.session(id).applyConfig(this.config(agent))
    this.save()
    this.emitRoster()
    if (reshaped) this.refreshLayout()
  }

  // Models the signed-in account can use, read once from the Agent SDK.
  models(): Promise<ModelOption[]> {
    if (this.modelList) return this.modelList
    const loading = (async (): Promise<ModelOption[]> => {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const abort = new AbortController()
      // A prompt stream that never sends anything, so the session just answers metadata calls.
      const silent = {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise<IteratorResult<never>>((resolve) =>
              abort.signal.addEventListener('abort', () =>
                resolve({ done: true, value: undefined })
              )
            )
        })
      }
      const q = query({ prompt: silent, options: { abortController: abort } })
      try {
        const list = await q.supportedModels()
        return list.map((m) => ({
          value: m.value,
          label: m.displayName,
          description: m.description,
          efforts: m.supportsEffort ? (m.supportedEffortLevels ?? EFFORTS) : []
        }))
      } finally {
        abort.abort()
      }
    })().catch(() => {
      this.modelList = null
      return []
    })
    this.modelList = loading
    return loading
  }

  snapshot(): CrewSnapshot {
    return {
      agents: this.agentSnapshots(),
      briefing: this.briefing,
      layout: this.layout,
      board: this.board.snapshot()
    }
  }

  run(id: string, prompt: string, effort?: Effort): number {
    if (!prompt.trim()) throw new Error('Empty request')
    if (effort && !EFFORTS.includes(effort)) throw new Error('Unknown effort level')
    return this.session(id).enqueue(prompt.trim(), effort)
  }

  async startBriefing(): Promise<void> {
    if (this.briefing && !this.briefing.finishedAt) throw new Error('A briefing is already running')
    const briefing: Briefing = {
      id: randomUUID(),
      startedAt: Date.now(),
      finishedAt: null,
      updates: this.agents.map((a) => ({
        agentId: a.id,
        name: a.name,
        accent: a.accent,
        status: 'waiting',
        text: ''
      }))
    }
    const publish = (): void => {
      this.briefing = { ...briefing, updates: briefing.updates.map((u) => ({ ...u })) }
      this.emit({ type: 'briefing', briefing: this.briefing })
    }
    publish()
    for (const update of briefing.updates) {
      const session = this.sessions.get(update.agentId)
      update.status = 'speaking'
      publish()
      update.text = session
        ? await session.briefingUpdate()
        : 'Left the company before the briefing.'
      update.status = 'done'
      publish()
    }
    briefing.finishedAt = Date.now()
    publish()
    writeJson(this.briefingFile, this.briefing)
  }

  stop(id: string): void {
    this.session(id).stop()
  }

  reset(id: string): void {
    this.session(id).resetSession()
  }

  respond(id: string, requestId: string, decision: PermissionDecision): void {
    this.session(id).respond(requestId, decision)
  }

  // A hand-picked folder replaces any worktree, so the agent no longer counts as on the repo.
  setWorkdir(id: string, workdir: string): void {
    this.session(id).setWorkdir(workdir)
    const agent = this.agents.find((a) => a.id === id)!
    agent.workdir = workdir
    agent.repo = null
    this.save()
    this.emitRoster()
  }

  add(input: NewAgentInput): string {
    const name = input.name.trim().slice(0, 12)
    if (!name) throw new Error('Agent needs a name')
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'agent'
    const id = this.agents.some((a) => a.id === base) ? `${base}-${randomUUID().slice(0, 4)}` : base
    const agent: StoredAgent = {
      id,
      name,
      role: input.role.trim() || 'Generalist',
      team: input.team,
      accent: this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0),
      instructions: input.instructions.trim(),
      workdir: this.defaultWorkdir(id),
      ...SETTING_DEFAULTS
    }
    this.agents.push(agent)
    this.start(agent)
    this.save()
    this.emitRoster()
    this.refreshLayout()
    return id
  }

  remove(id: string): void {
    const session = this.session(id)
    if (session.busy) throw new Error('Stop the agent before removing it')
    this.sessions.delete(id)
    this.agents = this.agents.filter((a) => a.id !== id)
    this.save()
    this.emitRoster()
    this.refreshLayout()
  }

  stopAll(): void {
    for (const s of this.sessions.values()) s.stop()
  }

  private session(id: string): AgentSession {
    const s = this.sessions.get(id)
    if (!s) throw new Error(`Unknown agent: ${id}`)
    return s
  }

  private config(a: StoredAgent): AgentConfig {
    return {
      id: a.id,
      name: a.name,
      role: a.role,
      team: a.team,
      accent: a.accent,
      workdir: a.workdir,
      model: a.model,
      access: a.access,
      blockedTools: a.blockedTools,
      staff: a.staff,
      persona: persona(a)
    }
  }

  private start(a: StoredAgent): void {
    this.sessions.set(
      a.id,
      new AgentSession(
        this.config(a),
        (event) => this.emit({ agentId: a.id, ...event }),
        this.board.forAgent(a.id)
      )
    )
  }

  private agentSnapshots(): AgentSnapshot[] {
    return this.agents.map((a) => ({ ...this.session(a.id).snapshot(), settings: settingsOf(a) }))
  }

  private emitRoster(): void {
    this.emit({ type: 'roster', agents: this.agentSnapshots() })
  }

  private defaultWorkdir(id: string): string {
    return is.dev ? resolve('sandbox', id) : join(app.getPath('userData'), 'workspaces', id)
  }

  private load(): StoredAgent[] {
    const crew: StoredAgent[] = DEFAULT_CREW.map((a) => ({
      ...a,
      ...SETTING_DEFAULTS,
      workdir: this.defaultWorkdir(a.id)
    }))
    if (existsSync(this.file)) {
      let raw = ''
      try {
        raw = readFileSync(this.file, 'utf8')
        const stored = JSON.parse(raw) as StoredAgent[]
        if (!Array.isArray(stored)) throw new Error('not a list of agents')
        if (stored.length) return stored.map((a) => ({ ...SETTING_DEFAULTS, ...a }))
      } catch (err) {
        // Never overwrite a roster we couldn't read: keep a copy and run the default crew
        // in memory, so crew.json is only replaced once the user changes something.
        if (raw.trim()) {
          copyFileSync(this.file, `${this.file}.bak`)
          console.warn(`Could not read ${this.file}; a copy is in ${this.file}.bak.`, err)
          return crew
        }
      }
    }
    this.agents = crew
    this.save()
    return crew
  }

  private save(): void {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeJson(this.file, this.agents)
  }
}

export function isTeam(value: string): value is TeamId {
  return TEAMS.some((t) => t.id === value)
}

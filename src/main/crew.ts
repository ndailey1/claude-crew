import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { is } from '@electron-toolkit/utils'
import { claudeBinary } from './claudeBinary'
import {
  AgentSession,
  type AgentConfig,
  type QueuedTask,
  type StoredSession,
  type TaskOutcome
} from './agent'
import { Board, writeJson } from './board'
import {
  addCrew,
  cleanName,
  loadIndex,
  readSaved,
  removeCrew,
  renameCrew,
  switchFiles,
  type CrewIndex
} from './crews'
import { generateHQ, layoutProblem } from '../shared/layout'
import { analyzeRepo, cleanProposal } from './importer'
import { ensureWorktree, removeWorktree, repoRoot, worktreePath, worktreeStatus } from './git'
import { EMPTY_CAPS, cleanCaps, cleanHandoffs, cleanRules, describeRule } from './policy'
import {
  commitAll,
  findOrphans,
  openPullRequest,
  rebaseOntoBase,
  removeOrphan,
  reviewInfo
} from './review'
import {
  ACCESS_MODES,
  LOOKS,
  PERSONALITIES,
  TEAMS,
  EFFORTS,
  MAX_STAFF,
  type AgentPolicy,
  type AgentSettings,
  type AwayItem,
  type AwayState,
  type CommandOutput,
  type HandoffEvent,
  type HandoffSpec,
  type OrphanItem,
  type ReviewInfo,
  type RuleSuggestion,
  type GitStatus,
  type ImportMode,
  type LookId,
  type OrgProposal,
  type StaffMember,
  type Effort,
  type ModelOption,
  type OfficeLayout,
  type AgentSnapshot,
  type Briefing,
  type CrewEvent,
  type CrewList,
  type CrewSnapshot,
  type NewAgentInput,
  type PermissionDecision,
  type TeamId
} from '../shared/types'

// Approval rules, caps and standing hand-offs live next to the settings in crew.json, but are
// edited separately (the Config form's Save never touches them).
type StoredAgent = AgentSettings & { id: string; workdir: string } & Partial<AgentPolicy>

// Crew-wide state that isn't part of the roster.
interface Runtime {
  away: AwayState
  handoffs: HandoffEvent[]
  repos: string[]
}

const emptyRuntime = (): Runtime => ({
  away: { on: false, since: null, items: [], digest: null },
  handoffs: [],
  repos: []
})

// Hand-offs can bounce between agents (A→B→A…); a chain stops after this many.
export const MAX_HANDOFF_DEPTH = 3
const MAX_HANDOFF_EVENTS = 30
const MAX_AWAY_ITEMS = 200
const SAVE_DELAY_MS = 1000
const POLICY_KEYS = ['caps', 'rules', 'handoffs'] as const

const policyOf = (a: StoredAgent): AgentPolicy => ({
  caps: a.caps ?? EMPTY_CAPS,
  rules: a.rules ?? [],
  handoffs: a.handoffs ?? []
})

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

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
    look: 'headphones',
    instructions: 'Write, fix and refactor code. Run the tests that cover what you change.'
  },
  {
    id: 'researcher',
    name: 'Researcher',
    role: 'Researcher',
    team: 'research',
    accent: 1,
    look: 'glasses',
    instructions:
      'Investigate questions by reading code, docs and the web. Report findings with sources.'
  },
  {
    id: 'product',
    name: 'PM',
    role: 'Product manager',
    team: 'product',
    accent: 2,
    look: 'cap',
    instructions: 'Turn goals into clear specs, plans and task breakdowns. Prioritise ruthlessly.'
  },
  {
    id: 'ops',
    name: 'Ops',
    role: 'Operations engineer',
    team: 'ops',
    accent: 3,
    look: 'beanie',
    instructions:
      'Handle builds, deploys, scripts and infrastructure. Be careful with anything irreversible.'
  },
  {
    id: 'designer',
    name: 'Designer',
    role: 'Designer',
    team: 'design',
    accent: 4,
    look: 'beret',
    instructions: 'Own UI, copy and visual polish. Keep things consistent and accessible.'
  }
]

// The guided tour's demo teammate. Fixed settings keep the demo quick, cheap and the same for
// everyone: a fast model, a small budget, and "Ask the CEO" access with shell, web and helper
// tools blocked, so saving the website file is the one thing it has to ask about.
const DEMO_AGENT = {
  name: 'Web Designer',
  role: 'Website builder',
  team: 'design',
  purpose: 'Build a one-page personal website for the CEO.',
  instructions:
    'You build tiny one-page websites for people trying Claude Crew for the first time. Work ' +
    'only in your folder. Make exactly one file, index.html, with the Write tool: a complete, ' +
    'self-contained page with inline CSS and no JavaScript, images, external fonts or links. ' +
    "Write it in one go; don't create other files or run commands. When you're done, reply in " +
    'one or two short, friendly sentences without technical jargon.',
  model: 'haiku',
  access: 'default',
  blockedTools: ['Bash', 'WebFetch', 'WebSearch', 'Task', 'Agent'],
  personality: 'friendly',
  caps: { taskTurns: 12, taskUsd: 0.5, dayUsd: 2 }
} satisfies Partial<StoredAgent>

// A look none of `others` wears yet: the default crew's own look for its members, otherwise
// one picked by the id, so the same agent gets the same look every time. With more managers
// than looks, some have to share.
function autoLook(id: string, others: { look?: LookId }[]): LookId {
  const worn = new Set(others.map((a) => a.look))
  const start = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 997, 7) % LOOKS.length
  const order = [
    DEFAULT_CREW.find((a) => a.id === id)?.look,
    ...LOOKS.map((_, i) => LOOKS[(start + i) % LOOKS.length].id)
  ]
  return order.find((look) => look && !worn.has(look)) ?? LOOKS[start].id
}

const isLook = (value: unknown): value is LookId => LOOKS.some((l) => l.id === value)

// Crews saved before looks existed (or with an unknown one) get the automatic pick, around
// the looks already chosen.
function withLooks(agents: StoredAgent[]): StoredAgent[] {
  const done = agents.filter((a) => isLook(a.look))
  for (const a of agents)
    if (!isLook(a.look)) {
      a.look = autoLook(a.id, done)
      done.push(a)
    }
  return agents
}

function settingsOf(a: StoredAgent): AgentSettings {
  return {
    name: a.name,
    role: a.role,
    team: a.team,
    accent: a.accent,
    look: a.look,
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
  private agents!: StoredAgent[]
  private sessions = new Map<string, AgentSession>()
  private file = join(app.getPath('userData'), 'crew.json')
  private briefingFile = join(app.getPath('userData'), 'briefing.json')
  private briefing: Briefing | null = null
  private layoutFile = join(app.getPath('userData'), 'layout.json')
  private layout: OfficeLayout = { rooms: [], auto: true }
  private worktreeRoot = join(app.getPath('userData'), 'worktrees')
  private modelList: Promise<ModelOption[]> | null = null
  private board!: Board
  private sessionsFile = join(app.getPath('userData'), 'sessions.json')
  private runtimeFile = join(app.getPath('userData'), 'runtime.json')
  private runtime: Runtime = emptyRuntime()
  private saveTimer: NodeJS.Timeout | null = null
  // Set once the app is quitting: the state on disk is final.
  private frozen = false
  // The saved crews; the active one's files are the ones above (see crews.ts).
  private crews: CrewIndex

  constructor(private emit: (event: CrewEvent) => void) {
    this.crews = loadIndex()
    this.open()
  }

  // Loads the active crew from disk and starts its sessions where they left off.
  private open(): void {
    this.sessions = new Map()
    this.runtime = emptyRuntime()
    this.briefing = null
    this.board = new Board(
      join(app.getPath('userData'), 'board.json'),
      () => this.agents.map((a) => ({ id: a.id, name: a.name, workdir: a.workdir, repo: a.repo })),
      this.emit,
      {
        log: (id, text) => this.sessions.get(id)?.notice(text),
        wake: (id, prompt) => {
          const s = this.sessions.get(id)
          if (!s || s.busy || s.paused) return false
          s.enqueue({ prompt, source: 'dm' })
          return true
        }
      }
    )
    this.loadRuntime()
    this.agents = this.load()
    const stored = this.loadSessions()
    for (const a of this.agents) this.start(a, stored[a.id])
    for (const a of this.agents) if (a.repo) this.knowRepo(a.repo)
    // Away mode means "keep working without me", so a restart doesn't hold the queues.
    if (this.runtime.away.on) for (const s of this.sessions.values()) s.resumeQueue()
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
  // In 'new' mode they form a new crew, which takes over once the current one is saved.
  // The roster only changes once every worktree exists, so a failure leaves the crew as it was.
  async importOrg(raw: OrgProposal, repo: string, mode: ImportMode): Promise<void> {
    const proposal = cleanProposal(raw)
    if (!proposal.managers.length) throw new Error('The proposal has no managers')
    const root = await repoRoot(repo)
    if (!root) throw new Error('That folder is not inside a git repository')
    if (mode === 'new') this.assertIdle('starting a new crew')
    const kept = mode === 'new' ? [] : this.agents
    let accent = kept.reduce((m, a) => Math.max(m, a.accent + 1), 0)
    const worn: { look: LookId }[] = [...kept]
    // Ids are unique across all saved crews, and skip ids whose worktree folder already exists
    // (e.g. a removed crew's), so no folder or branch is shared.
    const taken = new Set([...this.agents, ...this.restingAgents()].map((a) => a.id))
    const free = (id: string): boolean =>
      !taken.has(id) && !existsSync(worktreePath(this.worktreeRoot, root, id))
    const added = proposal.managers.map((m): StoredAgent => {
      let id = slug(m.name)
      for (let i = 2; !free(id); i++) id = `${slug(m.name)}-${i}`
      taken.add(id)
      const look = autoLook(id, worn)
      worn.push({ look })
      const scope = m.scope.length ? `You own these parts of the repo: ${m.scope.join(', ')}.` : ''
      return {
        ...SETTING_DEFAULTS,
        id,
        name: m.name,
        role: m.role,
        team: m.team,
        accent: accent++,
        look,
        purpose: m.purpose,
        instructions: [scope, m.instructions].filter(Boolean).join(' '),
        repo: root,
        workdir: worktreePath(this.worktreeRoot, root, id),
        staff: cleanStaff(m.staff.map((st) => ({ ...st, key: '', model: null })))
      }
    })
    const made: string[] = []
    this.knowRepo(root)
    try {
      for (const a of added) {
        await ensureWorktree(root, a.workdir, a.id)
        made.push(a.workdir)
      }
      if (mode === 'new') this.assertIdle('starting a new crew')
    } catch (err) {
      for (const path of made) await removeWorktree(root, path).catch(() => undefined)
      throw err
    }
    if (mode === 'new') {
      const [crews, id] = addCrew(this.crews, cleanName(proposal.project) || basename(root), added)
      this.crews = crews
      this.switchTo(id)
      return
    }
    this.agents.push(...added)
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
    // The tour's demo agent works in the repo itself, which is not a worktree to remove.
    if (agent.workdir !== agent.repo) await removeWorktree(agent.repo, agent.workdir)
    agent.repo = null
    agent.workdir = this.defaultWorkdir(id)
    this.session(id).setWorkdir(agent.workdir)
    this.save()
    this.emitRoster()
  }

  async update(id: string, patch: Partial<AgentSettings>): Promise<void> {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    const settings = { ...patch } as Partial<StoredAgent>
    for (const key of POLICY_KEYS) delete settings[key]
    const next: StoredAgent = { ...agent, ...settings, id, workdir: agent.workdir }
    next.staff = cleanStaff(next.staff)
    next.name = next.name.trim().slice(0, 12)
    if (!next.name) throw new Error('Agent needs a name')
    if (!TEAMS.some((t) => t.id === next.team)) throw new Error('Unknown team')
    if (!isLook(next.look)) throw new Error('Unknown look')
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
        this.knowRepo(root)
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
      const q = query({ prompt: silent, options: { abortController: abort, ...claudeBinary() } })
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
      board: this.board.snapshot(),
      away: this.runtime.away,
      handoffs: this.runtime.handoffs,
      crews: this.crewList()
    }
  }

  // ---- Saved crews ----

  crewList(): CrewList {
    return {
      active: this.crews.active,
      crews: this.crews.crews.map((c) => {
        const agents = c.id === this.crews.active ? this.agents : this.savedAgents(c.id)
        return {
          id: c.id,
          name: c.name,
          managers: agents.length,
          projects: [...new Set(agents.flatMap((a) => (a.repo ? [basename(a.repo)] : [])))]
        }
      })
    }
  }

  switchCrew(id: string): void {
    if (id === this.crews.active) return
    if (!this.crews.crews.some((c) => c.id === id)) throw new Error('That crew is gone')
    this.assertIdle('switching crews')
    this.switchTo(id)
  }

  renameCrew(id: string, name: string): void {
    const clean = cleanName(name)
    if (!clean) throw new Error('A crew needs a name')
    this.crews = renameCrew(this.crews, id, clean)
    this.emit({ type: 'crews', crews: this.crewList() })
  }

  // Its worktrees stay on disk, and worktree clean-up keeps finding them.
  removeCrew(id: string): void {
    const saved = readSaved(id, 'runtime.json') as Partial<Runtime> | null
    const repos = [
      ...this.savedAgents(id).flatMap((a) => (a.repo ? [a.repo] : [])),
      ...(Array.isArray(saved?.repos) ? saved.repos : [])
    ]
    this.crews = removeCrew(this.crews, id)
    for (const repo of repos) this.knowRepo(repo)
    this.emit({ type: 'crews', crews: this.crewList() })
  }

  // A crew can only be put away while nobody is working.
  private assertIdle(doing: string): void {
    if (this.agents.some((a) => this.session(a.id).busy))
      throw new Error(`Stop all running agents before ${doing}`)
    if (this.briefing && !this.briefing.finishedAt)
      throw new Error(`Wait for the briefing to finish before ${doing}`)
  }

  // Saves the running crew, stops its sessions and starts crew `id` where it left off.
  private switchTo(id: string): void {
    this.saveSessions()
    for (const s of this.sessions.values()) s.shutdown()
    try {
      this.crews = switchFiles(this.crews, id)
    } finally {
      // After a failed switch, crews.json says whose files are in place (see loadIndex).
      if (this.crews.active !== id) this.crews = loadIndex()
      this.open()
      this.emit({ type: 'switched', snapshot: this.snapshot() })
    }
  }

  private savedAgents(id: string): StoredAgent[] {
    const list = readSaved(id, 'crew.json')
    return Array.isArray(list) ? (list as StoredAgent[]) : []
  }

  // The agents of every crew that isn't running.
  private restingAgents(): StoredAgent[] {
    return this.crews.crews
      .filter((c) => c.id !== this.crews.active)
      .flatMap((c) => this.savedAgents(c.id))
  }

  names(): { id: string; name: string }[] {
    return this.agents.map((a) => ({ id: a.id, name: a.name }))
  }

  run(id: string, prompt: string, effort?: Effort, handoff?: HandoffSpec | null): number {
    if (!prompt.trim()) throw new Error('Empty request')
    if (effort && !EFFORTS.includes(effort)) throw new Error('Unknown effort level')
    let spec: HandoffSpec | null = null
    if (handoff?.to) {
      if (handoff.to === id) throw new Error("An agent can't hand off to itself")
      if (!this.agents.some((a) => a.id === handoff.to))
        throw new Error('Hand-off to an unknown agent')
      spec = {
        to: handoff.to,
        instruction: String(handoff.instruction ?? '')
          .trim()
          .slice(0, 1000)
      }
    }
    return this.session(id).enqueue({ prompt: prompt.trim(), effort, source: 'ceo', handoff: spec })
  }

  resumeQueue(id: string): void {
    this.session(id).resumeQueue()
  }

  clearQueue(id: string): void {
    this.session(id).clearQueue()
  }

  // ---- Policy: budget caps, standing approval rules, standing hand-offs ----

  setPolicy(id: string, patch: Partial<AgentPolicy>): void {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    const next: Partial<AgentPolicy> = {}
    if (patch.caps !== undefined) next.caps = cleanCaps(patch.caps)
    if (patch.rules !== undefined) next.rules = cleanRules(patch.rules)
    if (patch.handoffs !== undefined)
      next.handoffs = cleanHandoffs(
        patch.handoffs,
        (to) => to !== id && this.agents.some((a) => a.id === to)
      )
    Object.assign(agent, next)
    this.session(id).applyConfig(this.config(agent))
    this.save()
    this.emitRoster()
  }

  private addRule(id: string, rule: RuleSuggestion): string {
    const agent = this.agents.find((a) => a.id === id)!
    const [clean] = cleanRules([rule])
    const rules = policyOf(agent).rules
    if (!rules.some((r) => r.tool === clean.tool && r.match === clean.match))
      this.setPolicy(id, { rules: [...rules, clean] })
    return describeRule(clean)
  }

  // ---- Hand-offs ----

  private taskEnded(id: string, task: QueuedTask, outcome: TaskOutcome): void {
    const source = this.agents.find((a) => a.id === id)
    if (!source) return
    if (this.runtime.away.on && task.source !== 'dm')
      this.addAwayItem({
        kind: 'task',
        id: randomUUID(),
        ts: Date.now(),
        agentId: id,
        agentName: source.name,
        ok: outcome.ok,
        text: clip(outcome.text.replace(/\s+/g, ' ').trim() || task.prompt, 300)
      })
    if (!outcome.ok) return
    // The one-off hand-off chosen with the task, then the standing ones (not for quick DM replies).
    const specs = [
      ...(task.handoff ? [{ ...task.handoff, standing: false }] : []),
      ...(task.source === 'dm'
        ? []
        : policyOf(source).handoffs.map((h) => ({ ...h, standing: true })))
    ].filter((h, i, all) => all.findIndex((x) => x.to === h.to) === i)
    if (!specs.length) return
    const depth = (task.chain?.depth ?? 0) + 1
    const chain = task.chain?.id ?? randomUUID()
    for (const spec of specs) {
      const target = this.agents.find((a) => a.id === spec.to)
      const event: HandoffEvent = {
        id: randomUUID(),
        ts: Date.now(),
        from: id,
        fromName: source.name,
        to: spec.to,
        toName: target?.name ?? spec.to,
        standing: spec.standing,
        status: 'queued',
        depth,
        note: ''
      }
      if (!target) {
        event.status = 'skipped'
        event.note = 'That agent has left the crew'
      } else if (depth > MAX_HANDOFF_DEPTH) {
        event.status = 'skipped'
        event.note = `Chain stopped after ${MAX_HANDOFF_DEPTH} hand-offs, to avoid a loop`
      } else {
        const where = source.repo
          ? `Their changes are on branch crew/${source.id} (worktree ${source.workdir}).`
          : `They worked in ${source.workdir}.`
        const prompt = [
          `Hand-off from ${source.name} (${source.role}). They just finished this task:`,
          `"${clip(task.prompt, 600)}"`,
          `Their final summary:\n${clip(outcome.text, 6000)}`,
          where,
          spec.instruction ||
            'Take it from here: review their result and continue the work in your area.'
        ].join('\n\n')
        const pos = this.session(target.id).enqueue({
          prompt,
          source: 'handoff',
          from: `Hand-off from ${source.name}`,
          chain: { id: chain, depth }
        })
        event.note = pos ? `Queued (position ${pos})` : 'Started'
      }
      this.session(id).notice(
        event.status === 'queued'
          ? `Handed the result to ${event.toName}.`
          : `Hand-off to ${event.toName} skipped: ${event.note}.`
      )
      if (this.runtime.away.on)
        this.addAwayItem({
          kind: 'handoff',
          id: randomUUID(),
          ts: event.ts,
          agentId: id,
          agentName: source.name,
          text:
            event.status === 'queued'
              ? `${source.name} handed off to ${event.toName}`
              : `${source.name} → ${event.toName} skipped: ${event.note}`
        })
      this.runtime.handoffs = [event, ...this.runtime.handoffs].slice(0, MAX_HANDOFF_EVENTS)
    }
    this.saveRuntime()
    this.emit({ type: 'handoffs', handoffs: this.runtime.handoffs })
  }

  // ---- Away mode ----

  isAway(): boolean {
    return this.runtime.away.on
  }

  setAway(on: boolean): void {
    const away = this.runtime.away
    if (on === away.on) return
    if (on) {
      this.runtime.away = { on: true, since: Date.now(), items: [], digest: away.digest }
      for (const s of this.sessions.values()) s.denyPendingForAway()
    } else {
      this.runtime.away = {
        on: false,
        since: null,
        items: [],
        digest: { since: away.since ?? Date.now(), until: Date.now(), items: away.items }
      }
    }
    this.publishAway()
  }

  dismissDigest(): void {
    this.runtime.away = { ...this.runtime.away, digest: null }
    this.publishAway()
  }

  // "Approve now" on a request denied while away: the step comes back as a task, with a one-off
  // approval for that exact action.
  approveDenied(itemId: string): number {
    const away = this.runtime.away
    const lists = [away.items, away.digest?.items ?? []]
    const item = lists.flat().find((i) => i.id === itemId)
    if (!item || item.kind !== 'denied') throw new Error('That request is no longer in the digest')
    if (item.approved) throw new Error('Already approved')
    const agent = this.agents.find((a) => a.id === item.agentId)
    if (!agent) throw new Error('That agent has left the crew')
    const pos = this.session(item.agentId).enqueue({
      prompt:
        `While the CEO was away, a request to use ${item.toolName} was denied` +
        `${item.agentName === agent.name ? '' : ` (asked by ${item.agentName})`}:\n` +
        `${clip(item.summary, 2000)}\n\n` +
        'The CEO has now approved it. Do that step now, finish whatever depended on it, and summarize.',
      source: 'approved',
      from: 'CEO (approved after away mode)',
      grant: { toolName: item.toolName, key: item.summary }
    })
    const mark = (list: AwayItem[]): AwayItem[] =>
      list.map((i) => (i.id === itemId ? { ...i, approved: true } : i))
    this.runtime.away = {
      ...away,
      items: mark(away.items),
      digest: away.digest && { ...away.digest, items: mark(away.digest.items) }
    }
    this.publishAway()
    return pos
  }

  private addAwayItem(item: AwayItem): void {
    if (!this.runtime.away.on) return
    const away = this.runtime.away
    this.runtime.away = { ...away, items: [...away.items, item].slice(-MAX_AWAY_ITEMS) }
    this.publishAway()
  }

  private publishAway(): void {
    this.saveRuntime()
    this.emit({ type: 'away', away: this.runtime.away })
  }

  // ---- Review & land ----

  private repoAgent(id: string): StoredAgent & { repo: string } {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    if (!agent.repo) throw new Error(`${agent.name} doesn't work in a repo worktree`)
    return agent as StoredAgent & { repo: string }
  }

  review(id: string): Promise<ReviewInfo> {
    const a = this.repoAgent(id)
    return reviewInfo(a.repo, a.workdir)
  }

  private idle(id: string): void {
    if (this.session(id).busy) throw new Error('Wait for the task to finish (or stop it) first')
  }

  commit(id: string, message: string): Promise<CommandOutput> {
    const a = this.repoAgent(id)
    this.idle(id)
    return commitAll(a.workdir, String(message ?? ''))
  }

  rebase(id: string): Promise<CommandOutput> {
    const a = this.repoAgent(id)
    this.idle(id)
    return rebaseOntoBase(a.repo, a.workdir)
  }

  openPr(id: string, title: string, body: string): Promise<CommandOutput> {
    const a = this.repoAgent(id)
    return openPullRequest(a.repo, a.workdir, String(title ?? ''), String(body ?? ''))
  }

  // Other saved crews' worktrees and branches are in use too.
  orphans(): Promise<OrphanItem[]> {
    const all = [...this.agents, ...this.restingAgents()]
    return findOrphans(
      this.worktreeRoot,
      [...new Set([...this.runtime.repos, ...all.flatMap((a) => (a.repo ? [a.repo] : []))])],
      all.map((a) => ({ id: a.id, repo: a.repo, workdir: a.workdir }))
    )
  }

  // Looked up again by id, so only something that is still an orphan can be removed.
  async removeOrphan(orphanId: string): Promise<CommandOutput> {
    const item = (await this.orphans()).find((o) => o.id === orphanId)
    if (!item) throw new Error('That worktree or branch is in use again, or already gone')
    return removeOrphan(item)
  }

  private knowRepo(repo: string): void {
    if (this.runtime.repos.includes(repo)) return
    this.runtime.repos = [...this.runtime.repos, repo]
    this.saveRuntime()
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
        look: a.look,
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

  // With "always" and a rule, the rule is saved for the agent and applies from now on.
  respond(
    id: string,
    requestId: string,
    decision: PermissionDecision,
    rule?: RuleSuggestion | null
  ): void {
    const saved = decision === 'always' && rule?.tool ? this.addRule(id, rule) : undefined
    this.session(id).respond(requestId, decision, saved)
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
    // Unique across saved crews, so two crews' agents never share a folder.
    const taken = [...this.agents, ...this.restingAgents()].some((a) => a.id === base)
    const id = taken ? `${base}-${randomUUID().slice(0, 4)}` : base
    const agent: StoredAgent = {
      id,
      name,
      role: input.role.trim() || 'Generalist',
      team: input.team,
      accent: this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0),
      look: autoLook(id, this.agents),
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

  // Hires the tour's Web Designer, or re-hires it with a clean slate on a retry or a replayed
  // tour. It works straight in the demo folder, which is also its repo (no worktree), so the
  // website and its commit land in the folder the user is shown.
  setupDemoAgent(dir: string, withGit: boolean, reuseId: string | null): string {
    const existing = reuseId ? this.agents.find((a) => a.id === reuseId) : undefined
    if (existing && this.session(existing.id).busy)
      throw new Error(`${existing.name} is still working; stop them first`)
    const id =
      existing?.id ??
      (this.agents.some((a) => a.id === 'web-designer')
        ? `web-designer-${randomUUID().slice(0, 4)}`
        : 'web-designer')
    const agent: StoredAgent = {
      ...SETTING_DEFAULTS,
      ...DEMO_AGENT,
      id,
      accent: existing?.accent ?? this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0),
      look: existing?.look ?? autoLook(id, this.agents),
      repo: withGit ? dir : null,
      workdir: dir,
      staff: [],
      rules: [],
      handoffs: []
    }
    if (existing) {
      Object.assign(existing, agent)
      const session = this.session(id)
      session.setWorkdir(dir)
      session.resetSession()
      session.applyConfig(this.config(existing))
    } else {
      this.agents.push(agent)
      this.start(agent)
    }
    if (withGit) this.knowRepo(dir)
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
    for (const a of this.agents)
      if (a.handoffs?.some((h) => h.to === id)) {
        a.handoffs = a.handoffs.filter((h) => h.to !== id)
        this.session(a.id).applyConfig(this.config(a))
      }
    this.save()
    this.saveSessions()
    this.emitRoster()
    this.refreshLayout()
  }

  stopAll(): void {
    for (const s of this.sessions.values()) s.stop()
  }

  // Quitting: save each agent's session, queue and running task, then stop them.
  shutdown(): void {
    if (this.frozen) return
    this.saveSessions()
    this.frozen = true
    for (const s of this.sessions.values()) s.shutdown()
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
      look: a.look,
      workdir: a.workdir,
      model: a.model,
      access: a.access,
      blockedTools: a.blockedTools,
      staff: a.staff,
      persona: persona(a),
      caps: policyOf(a).caps,
      rules: policyOf(a).rules
    }
  }

  private start(a: StoredAgent, restored?: StoredSession): void {
    const id = a.id
    const name = (): string => this.agents.find((x) => x.id === id)?.name ?? id
    this.sessions.set(
      id,
      new AgentSession(
        this.config(a),
        (event) => this.emit({ agentId: id, ...event }),
        this.board.forAgent(id),
        {
          away: () => this.runtime.away.on,
          changed: () => this.scheduleSave(),
          taskEnded: (task, outcome) => this.taskEnded(id, task, outcome),
          denied: (toolName, summary, agentName) =>
            this.addAwayItem({
              kind: 'denied',
              id: randomUUID(),
              ts: Date.now(),
              agentId: id,
              agentName,
              toolName,
              summary: clip(summary, 2000),
              approved: false
            }),
          budgetStop: (text) =>
            this.addAwayItem({
              kind: 'budget',
              id: randomUUID(),
              ts: Date.now(),
              agentId: id,
              agentName: name(),
              text
            })
        },
        restored
      )
    )
  }

  private agentSnapshots(): AgentSnapshot[] {
    return this.agents.map((a) => ({
      ...this.session(a.id).snapshot(),
      settings: settingsOf(a),
      policy: policyOf(a)
    }))
  }

  // ---- Persistence of sessions and crew-wide runtime state ----

  private scheduleSave(): void {
    if (this.frozen || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.saveSessions()
    }, SAVE_DELAY_MS)
  }

  private saveSessions(): void {
    if (this.frozen) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    const all: Record<string, StoredSession> = {}
    for (const [id, s] of this.sessions) all[id] = s.persist()
    try {
      mkdirSync(app.getPath('userData'), { recursive: true })
      writeJson(this.sessionsFile, all)
    } catch (err) {
      console.warn('Could not save sessions', err)
    }
  }

  private loadSessions(): Record<string, StoredSession> {
    try {
      if (!existsSync(this.sessionsFile)) return {}
      const stored = JSON.parse(readFileSync(this.sessionsFile, 'utf8'))
      return stored && typeof stored === 'object' ? stored : {}
    } catch (err) {
      console.warn(`Could not read ${this.sessionsFile}; starting fresh sessions.`, err)
      return {}
    }
  }

  private saveRuntime(): void {
    if (this.frozen) return
    try {
      mkdirSync(app.getPath('userData'), { recursive: true })
      writeJson(this.runtimeFile, this.runtime)
    } catch (err) {
      console.warn('Could not save runtime state', err)
    }
  }

  private loadRuntime(): void {
    try {
      if (!existsSync(this.runtimeFile)) return
      const stored = JSON.parse(readFileSync(this.runtimeFile, 'utf8')) as Partial<Runtime>
      this.runtime = {
        away: { ...this.runtime.away, ...stored.away },
        handoffs: Array.isArray(stored.handoffs) ? stored.handoffs : [],
        repos: Array.isArray(stored.repos) ? stored.repos : []
      }
    } catch (err) {
      console.warn(`Could not read ${this.runtimeFile}`, err)
    }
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
        if (stored.length) return withLooks(stored.map((a) => ({ ...SETTING_DEFAULTS, ...a })))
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

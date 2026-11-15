import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { is } from '@electron-toolkit/utils'
import { claudeBinary, installedClaude } from './claudeBinary'
import {
  AgentSession,
  PAUSED_RESTART,
  REMOVE_TOOL,
  type AgentConfig,
  type QueuedTask,
  type StoredSession,
  type TaskOutcome
} from './agent'
import {
  Board,
  delegationBrief,
  FAILURE_RULE,
  reportText,
  writeJson,
  type BoardAgent,
  type Settled
} from './board'
import { ASK_RETRY_PROMPT, CEO_ASK_RULE, WORKER_ASK_RULE, needsAskRetry } from './ask'
import { cleanName } from './crews'
import { ceoTurnEnd, closeTodo, staleTodos, takeKind, todoVerdict } from './todo-flow'
import { generateHQ, layoutProblem } from '../shared/layout'
import { isDue } from '../shared/schedule'
import { GUIDE_AGENT, GUIDE_EFFORT, GUIDE_TOOL, guidePrompt, pointServer } from './guide'
import { loadTour } from './tour'
import {
  cleanPlan,
  defaultParent,
  hiredPrompt,
  makeProjectFolder,
  planningPrompt,
  readMaterial,
  storedProject,
  writeMaterial,
  commitWorkFiles,
  writePlan,
  type MaterialFile
} from './project'
import { analyzeRepo, cleanProposal } from './importer'
import {
  cleanHiring,
  decideHire,
  emptyHiring,
  markRemoved,
  requestHire,
  type Decision
} from './hiring'
import {
  branchFor,
  ensureWorktree,
  removeWorktree,
  repoRoot,
  worktreePath,
  worktreeStatus
} from './git'
import { LIMIT_REACHED, PLAN_ONLY, planBlock, planOk, planReady, refreshPlan } from './plan'
import { EMPTY_CAPS, attachmentProblem, cleanHandoffs, cleanRules, describeRule } from './policy'
import {
  commitAll,
  findOrphans,
  openPullRequest,
  mergePullRequest,
  pullRequestStatus,
  rebaseOntoBase,
  removeOrphan,
  reviewInfo
} from './review'
import {
  ACCESS_MODES,
  CEO_ID,
  GUIDE_ID,
  LOOKS,
  PERSONALITIES,
  SKIN_TONES,
  TEAMS,
  EFFORTS,
  MAX_STAFF,
  type AccountCheck,
  type AgentPolicy,
  type AgentSettings,
  type AwayDigest,
  type AwayItem,
  type AwayState,
  type BriefingUpdate,
  type Capabilities,
  type CommandOutput,
  type HandoffEvent,
  type HandoffSpec,
  type HireSpec,
  type PlannedManager,
  type SetupPath,
  type HiringState,
  type OrphanItem,
  type PastConversation,
  type PastSummary,
  type PrStatus,
  type ConversationHit,
  CURRENT_CONVERSATION,
  type ReviewInfo,
  type RuleSuggestion,
  type Schedule,
  type ScheduleInput,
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
  type CrewSummary,
  type NewAgentInput,
  type NewProjectInput,
  type ProjectPlan,
  type ProjectState,
  type PermissionDecision,
  type RateLimit,
  type TeamId,
  type Todo
} from '../shared/types'

// Approval rules, caps and standing hand-offs live next to the settings in crew.json, but are
// edited separately (the Config form's Save never touches them).
export type StoredAgent = AgentSettings & { id: string; workdir: string } & Partial<AgentPolicy>

// A past conversation as kept on disk: with what resuming it needs.
type StoredPast = PastConversation &
  Pick<StoredSession, 'sessionId' | 'totals'> & {
    model: string | null
  }
const MAX_PAST = 30
const MAX_SCHEDULES = 20
const MAX_TODOS = 200
// A to-do item's line in the crew's queue.
const TODO_SUMMARY = 90
const TODO_START_DELAY_MS = 2000

// What a crew needs from the app that runs every crew side by side (see fleet.ts).
export interface CrewHost {
  // Every other crew's agents, so ids (and the folders and branches named after them) stay
  // unique across crews.
  others(): Pick<StoredAgent, 'id' | 'repo' | 'workdir'>[]
  list(): CrewList
  name(): string
  // Starts a new crew with this roster and puts it on screen.
  create(name: string, roster: StoredAgent[]): Crew
}

// Crew-wide state that isn't part of the roster.
interface Runtime {
  away: AwayState
  handoffs: HandoffEvent[]
  repos: string[]
  // The plan's usage limit is reached: every queue is held until then (see holdForLimit).
  limit: { until: number | null; reason: string } | null
  // The daily briefing runs by itself (see maybeDailyBriefing); on unless the Owner turns it off.
  autoBriefing: boolean
  // A crew started with New project (see newProject).
  project: ProjectState | null
  // Hiring on request (see hiring.ts).
  hiring: HiringState
  // At most this many managers work at once; set in Settings.
  slots: number
  // Requests the app sends by itself, again and again (see runSchedules).
  schedules: Schedule[]
  // Trophies earned (see saveTrophies).
  trophies: string[]
  // The to-do queue (see addTodo).
  todos: Todo[]
  // Which one-off roster updates this crew has had (see load).
  rev: number
}

const DEFAULT_SLOTS = 3
const MAX_SLOTS = 9

const emptyRuntime = (): Runtime => ({
  away: { on: false, since: null, items: [], digest: null },
  handoffs: [],
  repos: [],
  limit: null,
  autoBriefing: true,
  project: null,
  hiring: emptyHiring(),
  slots: DEFAULT_SLOTS,
  schedules: [],
  todos: [],
  trophies: [],
  rev: 0
})

// The automatic daily briefing never starts before this hour (local time).
const DAILY_BRIEFING_HOUR = 8

// Hand-offs can bounce between agents (A→B→A…); a chain stops after this many.
export const MAX_HANDOFF_DEPTH = 3
const MAX_HANDOFF_EVENTS = 30
const MAX_AWAY_ITEMS = 200
// How long a summary waits for a busy CEO before giving up.
const CEO_SAYS_WAIT_MS = 2 * 60 * 1000
const SAVE_DELAY_MS = 1000
const POLICY_KEYS = ['caps', 'rules', 'handoffs'] as const

// A setup path from the window: anything else means the CEO asks which.
const setupPath = (v: unknown): SetupPath | null => (v === 'session' || v === 'describe' ? v : null)

const policyOf = (a: StoredAgent): AgentPolicy => ({
  // No turn or spend limits: the Claude plan's own usage limit is the only one. Limits saved
  // by older versions are ignored.
  caps: EMPTY_CAPS,
  rules: a.rules ?? [],
  handoffs: a.handoffs ?? []
})

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text
const usd = (n: number): string => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`
const firstLine = (text: string, max: number): string =>
  clip(
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? '',
    max
  )
// "3:15 PM", with the day when it isn't today.
const timeText = (ms: number): string => {
  const d = new Date(ms)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${time} on ${d.toLocaleDateString([], { weekday: 'long' })}`
}
// What the CEO is told to do with a manager's report.
const REPORT_PROMPT =
  'That is the report above. Tell the Owner how it went in two to four plain sentences: what ' +
  "got done and anything that needs their attention. If the Owner's request still needs more " +
  "work, delegate the next step; otherwise don't start anything new."

// What the CEO is told to do with a report that work was still running when the task ended.
const NOT_FINISHED_PROMPT =
  'That is the report above, and the work is NOT finished. Tell the Owner in two or three ' +
  'plain sentences what was still running and what that means. Start nothing that needs ' +
  "that work's result, and do not call it done; offer to send it out again."

// What the CEO is told to do when a task it held back (delegate's `after`) can't start.
const NOT_STARTED_PROMPT =
  'That is the note above. Tell the Owner in two or three plain sentences which task did ' +
  'not start and why (the work it waited for did not finish OK), and offer to send it out ' +
  'again once that is sorted. Start nothing unless they ask.'

// What the CEO is told to do when the Owner stopped a manager's delegated task.
const STOPPED_PROMPT =
  'That is the note above. Tell the Owner in two or three plain sentences which task was ' +
  'stopped, what got done and what is left, and offer to send the rest out again. Start ' +
  'nothing unless they ask.'

const SETTING_DEFAULTS = {
  purpose: '',
  model: null,
  access: 'auto',
  blockedTools: [],
  personality: 'balanced',
  repo: null,
  staff: [],
  blockedConnectors: [],
  blockedSkills: []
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

// The CEO: an AI agent every crew has, which takes the Owner's requests, does the small jobs
// itself (it has the full toolset, on Auto access), hands the rest to the managers through the
// crew tools and reports back. Sonnet: enough judgement to route well, still quick per turn.
// The Owner can change the model, instructions, personality and budget in Config, but can't
// remove the CEO.
const CEO_AGENT = {
  id: CEO_ID,
  name: 'CEO',
  role: 'Chief Executive Officer',
  team: 'product',
  accent: 5,
  look: 'tophat',
  purpose:
    'Run the crew for the Owner: take their requests, hand the work to the right managers ' +
    'and report back in plain words.',
  instructions:
    'Match each piece of work to the manager whose role fits it best, and split a request ' +
    'across managers only when it clearly has separate parts. Keep the Owner informed without ' +
    'jargon.',
  model: 'sonnet',
  access: 'default',
  blockedTools: [],
  blockedConnectors: [],
  blockedSkills: [],
  personality: 'balanced',
  repo: null,
  staff: [],
  caps: EMPTY_CAPS,
  rules: [],
  handoffs: []
} satisfies Omit<StoredAgent, 'workdir'>

// The guided tour's demo teammate. Fixed settings keep the demo quick and the same for
// everyone: Sonnet, a small budget, and "Ask first" access with shell, web and helper tools
// blocked, so saving the website file is the one thing it has to ask about.
const DEMO_AGENT = {
  name: 'Web Designer',
  role: 'Website builder',
  team: 'design',
  purpose: 'Build a one-page personal website for the Owner.',
  instructions:
    'You build tiny one-page websites for people trying Claude Crew for the first time. Work ' +
    'only in your folder. Make exactly one file, index.html, with the Write tool: a complete, ' +
    'self-contained page with inline CSS and no JavaScript, images, external fonts or links. ' +
    "Write it in one go; don't create other files or run commands. When you're done, reply in " +
    'one or two short, friendly sentences without technical jargon.',
  model: 'sonnet',
  access: 'default',
  blockedTools: ['Bash', 'WebFetch', 'WebSearch', 'Task', 'Agent'],
  personality: 'friendly',
  caps: EMPTY_CAPS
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
const isCeo = (a: { id: string }): boolean => a.id === CEO_ID
const isGuide = (a: { id: string }): boolean => a.id === GUIDE_ID
const GUIDE_FIXED = "Guide's settings are fixed: it always uses Haiku and can't touch anything"

// Crews saved before looks existed (or with an unknown one) get the automatic pick, around
// the looks already chosen.
function withLooks(agents: StoredAgent[]): StoredAgent[] {
  // The CEO always wears the crown, so its stored look is nobody's.
  const done = agents.filter((a) => isLook(a.look) && !isCeo(a))
  for (const a of agents)
    if (!isLook(a.look)) {
      a.look = autoLook(a.id, done)
      done.push(a)
    }
  return agents
}

// The other folders a teammate may also work in: real folders, at most five, never the whole
// disk or home folder, nothing that looks like secrets, and not its own folder again.
function cleanExtraDirs(raw: unknown, workdir: string): string[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error('Folders must be a list')
  const out: string[] = []
  for (const item of raw) {
    const dir = resolve(String(item ?? '').trim())
    if (!isAbsolute(String(item ?? '').trim()))
      throw new Error('Pick each folder with Add a folder…')
    if (dir === '/' || dir === homedir())
      throw new Error('Pick a project folder, not the whole disk or home folder')
    if (attachmentProblem(basename(dir), `${dir}/`))
      throw new Error(`${dir} looks like a folder of secrets`)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`${dir} isn't a folder`)
    if (dir !== resolve(workdir) && !out.includes(dir)) out.push(dir)
  }
  if (out.length > 5) throw new Error('Five other folders at most')
  return out
}

function settingsOf(a: StoredAgent): AgentSettings {
  return {
    name: a.name,
    role: a.role,
    team: a.team,
    accent: a.accent,
    look: a.look,
    skin: a.skin ?? 0,
    extraDirs: a.extraDirs ?? [],
    purpose: a.purpose,
    instructions: a.instructions,
    model: a.model,
    access: a.access,
    blockedTools: a.blockedTools,
    personality: a.personality,
    repo: a.repo,
    staff: a.staff,
    blockedConnectors: a.blockedConnectors ?? [],
    blockedSkills: a.blockedSkills ?? []
  }
}

// A connector's name as it appears in its tools' names (mcp__<this>__<tool>).
const connectorToolName = (name: string): string => name.replace(/[^a-zA-Z0-9_-]/g, '_')
const cleanNames = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v) => typeof v === 'string' && v.trim()).map(String))]
        .map((v) => v.slice(0, 200))
        .slice(0, 500)
    : []
// How long connectors get to finish connecting before they are listed as they are.
const CONNECT_WAIT_MS = 8000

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

function persona(a: StoredAgent, projectDirs: string[] = []): string {
  const style = PERSONALITIES.find((p) => p.id === a.personality)?.prompt ?? ''
  if (isCeo(a))
    return [
      `You are "${a.name}", the ${a.role} of a Claude Crew: a team of AI agents run from a desktop dashboard.`,
      'The Owner (the user) is your boss and you are their single point of contact. You run the ' +
        'crew, and you have the full toolset (files, commands, the web) for small jobs.',
      'Do a job yourself when it is small: a question about the code, a quick command, a change ' +
        'of a few lines in one or two files. ' +
        (projectDirs.length
          ? `Do it in the project folder (${projectDirs.join(', ')}) and nowhere else: never ` +
            "in a manager's own copy of the project or the workspace the app made for them, " +
            'and never switch branches, reset or stash in the project folder. '
          : 'There is no project folder yet, so hand any change to a file to a manager. ') +
        'Anything bigger, anything with parts that can run side by side, and anything a ' +
        'manager is already on goes to the managers with delegate.',
      'When the Owner asks you to stop a manager, or everyone, use stop_work: it ends what they ' +
        'are doing at once, and what was queued for them waits for the Owner.',
      'Answer the Owner yourself when no work is needed: a greeting, thanks, small talk, or a ' +
        'question about the crew (who does what, who is busy, what something cost; look with ' +
        'list_crew or read_board). Never delegate those.',
      'When the Owner asks for work that is not small: use list_crew if you need to see who is ' +
        'free and what they do; hand the work to the best manager with delegate, one call per ' +
        "manager and never the same task twice, passing the Owner's wording on faithfully " +
        '(names, colours, file names, constraints) with any context they need; if the Owner ' +
        "names a teammate, delegate to that teammate (an @Name in the Owner's message names " +
        'that teammate). Then reply to the Owner in two or three plain sentences ' +
        "saying who is doing what, and end your turn. Don't wait or poll: the result reaches " +
        'you in your notes and you are woken to report it. Tasks for one manager queue in the ' +
        'order you hand them out, and work that does not depend on other work goes out ' +
        'together. But when step B needs the result of step A (a review of a pre-check, a ' +
        'test of a build), hand out A first, then B in the same turn with `after` naming the ' +
        "manager doing A: B starts only when A's task finishes OK, with A's report added, and " +
        "you're woken if A fails. Never hand out B without `after` in the same turn as A: a " +
        'manager starts at once when free, so B would run before A is done.',
      CEO_ASK_RULE,
      'When a note says a delegated task finished, tell the Owner how it went in plain words: ' +
        'what got done and anything that needs their attention. After each report that finishes ' +
        'or merges work, call read_todos and close_todo any item it completed or made obsolete. ' +
        'Only delegate again if the ' +
        "Owner's request still needs more work. " +
        FAILURE_RULE,
      "Delegated work is done only when a manager's report says so: until a report arrives, " +
        'say it is in progress, never that it is done. Keep every message short and free of ' +
        'jargon; the Owner may be new to AI tools. Name files by their short name or say "in Ada\'s folder", never ' +
        'a full path; never mention claims, branches, tool names or costs (the app shows what ' +
        'things cost). Never claim work you did not do. Risky actions are approved by ' +
        'the Owner, not by you.',
      a.purpose && `Your purpose: ${a.purpose}`,
      a.instructions,
      style
    ]
      .filter(Boolean)
      .join(' ')
  const team = TEAMS.find((t) => t.id === a.team)?.name ?? a.team
  return [
    `You are "${a.name}", the ${a.role} on the ${team} team of a Claude Crew — a team of agents managed from a desktop dashboard.`,
    'The Owner (the user) is in charge; the CEO, an AI teammate, hands out most of the work on ' +
      'their behalf. Whoever gave you a task gets your final summary, so write it for them.',
    'The Owner watches your progress live and approves risky actions from the dashboard.',
    'Work autonomously and keep messages short. End each task with a short report (under 250 ' +
      'words) with these parts, leaving out any that is empty: "Done:" what you finished and ' +
      'checked; "Not done:" what is left and why; "Blocked / needs a decision:" what you need ' +
      'and from whom; "Files / branch:" what you changed. The CEO and the Owner act on it, so ' +
      'say plainly if the task is only part done.',
    'Never end your turn while checks or commands you started in the background are still ' +
      'running: your task is reported as done when you stop, and someone may start work that ' +
      'depends on yours. Wait for them (or run them in the foreground with a time limit), and ' +
      'report their result. If something cannot finish, say so under "Not done:".',
    WORKER_ASK_RULE,
    'When the Owner should run a command themselves (to start the app, say), put it alone in a ' +
      '```bash block: the dashboard gives it a Run button that runs it in your folder, so they ' +
      'never have to type it. Your own commands run in test mode (CREW_TEST=1), so an app you ' +
      'start yourself opens without focus or a dock icon: to let the Owner try the app, give ' +
      'them the command with a Run button instead of starting it yourself.',
    a.purpose && `Your purpose: ${a.purpose}`,
    (a.extraDirs?.length ?? 0) > 0 &&
      `Besides your own folder you can also read and change files in: ${a.extraDirs!.join(', ')}.`,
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
  // Managers the CEO itself stopped (stop_work, removal): their stopped task needs no wake-up.
  private ceoStops = new Set<string>()
  // What the Owner asked for, per request (since the app started), to brief the managers with.
  private ownerRequests = new Map<string, string>()
  private file: string
  private briefingFile: string
  private briefing: Briefing | null = null
  private layoutFile: string
  private layout: OfficeLayout = { rooms: [], auto: true }
  // Shared by every crew: agent ids are unique across crews, so their worktrees never clash.
  private worktreeRoot = join(app.getPath('userData'), 'worktrees')
  private modelList: Promise<ModelOption[]> | null = null
  private board!: Board
  private sessionsFile: string
  private runtimeFile: string
  private pastFile: string
  private past: Record<string, StoredPast[]> = {}
  private runtime: Runtime = emptyRuntime()
  private saveTimer: NodeJS.Timeout | null = null
  // Set once the app is quitting (or the crew is removed): the state on disk is final.
  private frozen = false
  // Lifts the hold for the plan's usage limit when it resets.
  private limitTimer: NodeJS.Timeout | null = null

  // `dir` holds this crew's files (see crews.ts).
  constructor(
    private dir: string,
    private emit: (event: CrewEvent) => void,
    private host: CrewHost
  ) {
    this.file = join(dir, 'crew.json')
    this.briefingFile = join(dir, 'briefing.json')
    this.layoutFile = join(dir, 'layout.json')
    this.sessionsFile = join(dir, 'sessions.json')
    this.runtimeFile = join(dir, 'runtime.json')
    this.pastFile = join(dir, 'history.json')
    this.open()
  }

  // Loads the active crew from disk and starts its sessions where they left off.
  private open(): void {
    this.sessions = new Map()
    this.runtime = emptyRuntime()
    this.briefing = null
    if (this.limitTimer) clearTimeout(this.limitTimer)
    this.limitTimer = null
    this.board = new Board(
      join(this.dir, 'board.json'),
      () =>
        this.agents
          .filter((a) => !isGuide(a))
          .map((a) => ({
            id: a.id,
            name: a.name,
            workdir: a.workdir,
            repo: a.repo,
            ceo: isCeo(a)
          })),
      this.emit,
      {
        log: (id, text) => this.sessions.get(id)?.notice(text),
        checklist: (id, steps) => this.sessions.get(id)?.setChecklist(steps),
        addTodo: (from, summary, details, manager) =>
          this.suggestTodo(from, summary, details, manager),
        todoReport: () => this.todoReport(),
        startTodo: (from, id) => this.takeTodo(from, id),
        closeTodo: (item, as, into, note) => this.ceoCloseTodo(item, as, into, note),
        wake: (id, task, queue) => {
          const s = this.sessions.get(id)
          if (!s || (!queue && (s.busy || s.paused))) return false
          // Every task of the CEO's belongs to a request, so delegations can be counted.
          const request = task.request ?? (isCeo({ id }) ? randomUUID() : undefined)
          s.enqueue({ ...task, request, source: 'dm' })
          return true
        },
        crewReport: () => this.crewReport(),
        delegate: (from, manager, task, context, after) =>
          this.delegate(from, manager, task, context, after),
        proposeTeam: (plan) => this.proposeTeam(plan),
        saveBackground: (summary) => this.saveBackground(summary),
        requestHire: (from, spec, why) => this.requestHire(from, spec, why),
        hire: (from, d) => this.hire(from, d),
        removeTeammate: (from, name, reason) => this.removeTeammate(from, name, reason),
        stopWork: (name) => this.stopWork(name)
      }
    )
    this.loadRuntime()
    this.loadPast()
    this.agents = this.load()
    const stored = this.loadSessions()
    for (const a of this.agents) this.start(a, stored[a.id])
    for (const a of this.agents) if (a.repo) this.knowRepo(a.repo)
    // Away mode means "keep working without me", so a restart doesn't hold the queues.
    if (this.runtime.away.on) for (const s of this.sessions.values()) s.resumeQueue()
    // The CEO's queue holds the Owner's requests, reports and wake-ups, never risky work, so
    // it goes on by itself (a report must reach the Owner even if they resume nobody else).
    const ceo = this.sessions.get(CEO_ID)
    if (ceo?.snapshot().agent.paused === PAUSED_RESTART) ceo.resumeQueue()
    // Work the CEO delegated for a request the Owner already made goes on too; anything the
    // Owner or a teammate typed to a manager still waits for the Owner's Resume.
    for (const a of this.managers()) this.sessions.get(a.id)?.resumeDelegated()
    // Tasks held for a manager who is gone, or for a request that is gone, would wait forever.
    const orphaned = this.board.dropOrphanedHeld(this.agents.map((a) => a.id))
    if (orphaned.length)
      this.applySettled(
        { start: [], cancelled: orphaned },
        'the manager it was for, or one it waited on, is no longer in the crew',
        false,
        'Claude Crew'
      )
    this.sweepTodos()
    // A hold for the plan's limit outlives a restart until the limit resets.
    const limit = this.runtime.limit
    if (limit && limit.until !== null && limit.until > Date.now()) this.armLimit()
    else if (limit) this.releaseLimit()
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

  // The CEO has the CEO Office; the managers get the private offices.
  private generate(): OfficeLayout {
    return generateHQ(
      this.managers().map((a) => ({ id: a.id, name: a.name, team: a.team, staff: a.staff.length }))
    )
  }

  private managers(): StoredAgent[] {
    return this.agents.filter((a) => !isCeo(a) && !isGuide(a))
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
  // In 'new' mode they form a new crew, which goes on screen; this one keeps working.
  // The roster only changes once every worktree exists, so a failure leaves the crew as it was.
  async importOrg(raw: OrgProposal, repo: string, mode: ImportMode): Promise<void> {
    const proposal = cleanProposal(
      raw,
      (mode === 'new' ? [this.ceoAgent(), this.guideAgent()] : this.agents).map((a) => a.name)
    )
    if (!proposal.managers.length) throw new Error('The proposal has no managers')
    const root = await repoRoot(repo)
    if (!root) throw new Error('That folder is not inside a git repository')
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
    } catch (err) {
      for (const path of made) await removeWorktree(root, path).catch(() => undefined)
      throw err
    }
    if (mode === 'new') {
      this.host.create(cleanName(proposal.project) || basename(root), added)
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
    if (isGuide(agent)) throw new Error(GUIDE_FIXED)
    const settings = { ...patch } as Partial<StoredAgent>
    for (const key of POLICY_KEYS) delete settings[key]
    // The CEO has no workspace, team room, look, staff or access mode of its own to change.
    if (isCeo(agent))
      for (const key of [
        'repo',
        'team',
        'look',
        'skin',
        'extraDirs',
        'staff',
        'access',
        'blockedTools'
      ] as const)
        delete settings[key]
    const next: StoredAgent = { ...agent, ...settings, id, workdir: agent.workdir }
    next.staff = cleanStaff(next.staff)
    next.blockedConnectors = cleanNames(next.blockedConnectors)
    next.blockedSkills = cleanNames(next.blockedSkills)
    next.name = next.name.trim().slice(0, 12)
    if (!next.name) throw new Error('Agent needs a name')
    this.assertUniqueName(next.name, id)
    if (!TEAMS.some((t) => t.id === next.team)) throw new Error('Unknown team')
    if (!isLook(next.look)) throw new Error('Unknown look')
    if (
      next.skin !== undefined &&
      !(Number.isInteger(next.skin) && next.skin >= 0 && next.skin < SKIN_TONES.length)
    )
      throw new Error('Unknown skin tone')
    next.extraDirs = cleanExtraDirs(next.extraDirs, next.workdir)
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

  // The connectors and skills a teammate would get in its folder, asked of Claude without
  // sending it anything (like models()). The crew's own tools aren't a connector to switch off.
  async capabilities(id: string): Promise<Capabilities> {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent || isGuide(agent)) return { connectors: [], skills: [] }
    const { query } = await import('@anthropic-ai/claude-agent-sdk')
    const abort = new AbortController()
    const silent = {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise<IteratorResult<never>>((resolve) =>
            abort.signal.addEventListener('abort', () => resolve({ done: true, value: undefined }))
          )
      })
    }
    mkdirSync(agent.workdir, { recursive: true })
    const q = query({
      prompt: silent,
      options: { abortController: abort, cwd: agent.workdir, ...claudeBinary() }
    })
    try {
      const commands = await q.supportedCommands()
      const until = Date.now() + CONNECT_WAIT_MS
      let servers = await q.mcpServerStatus()
      while (servers.some((s) => s.status === 'pending') && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 400))
        servers = await q.mcpServerStatus()
      }
      return {
        connectors: servers
          .filter((s) => s.source !== 'sdk')
          .map((s) => ({ name: s.name, status: s.status, from: s.source ?? s.scope ?? '' })),
        // The CEO's Config has no skills card.
        skills: isCeo(agent)
          ? []
          : commands
              .filter((c) => !c.builtin)
              .map((c) => ({ name: c.name, description: clip(c.description ?? '', 200) }))
              .sort((x, y) => x.name.localeCompare(y.name))
      }
    } finally {
      abort.abort()
    }
  }

  snapshot(): CrewSnapshot {
    return {
      agents: this.agentSnapshots(),
      briefing: this.briefing,
      layout: this.layout,
      board: this.board.snapshot(),
      away: this.runtime.away,
      handoffs: this.runtime.handoffs,
      crews: this.host.list(),
      autoBriefing: this.runtime.autoBriefing,
      project: this.runtime.project,
      hiring: this.runtime.hiring,
      slots: this.runtime.slots,
      claude: { installed: installedClaude().version, reason: installedClaude().reason },
      schedules: this.runtime.schedules,
      trophies: this.runtime.trophies,
      todos: this.runtime.todos
    }
  }

  // ---- To-do: things to do later, for the Owner and the CEO to keep track of ----
  // Each item is on a manager's own list with its full details; the crew's queue shows a one-line
  // summary of each. The CEO is the top of the chain: an item is carried out by sending it to
  // the CEO, which hands it to its manager (or picks one for an item nobody has yet).

  // The Owner sends something to the list from a teammate's Comms (what they typed, or
  // something the teammate said). From a manager's Comms it goes on that manager's list.
  addOwnerTodo(text: string, agentId: string | null): string {
    const details = String(text ?? '')
      .trim()
      .slice(0, 6000)
    if (!details) throw new Error('Say what there is to do')
    const owner = this.managers().find((a) => a.id === agentId)
    return this.addTodo(firstLine(details, TODO_SUMMARY), details, owner?.id ?? null, null, 'You')
  }

  private addTodo(
    summary: string,
    details: string,
    agentId: string | null,
    byId: string | null,
    byName: string
  ): string {
    const id = String(this.runtime.todos.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0) + 1)
    const todo: Todo = {
      id,
      summary: firstLine(summary, TODO_SUMMARY) || firstLine(details, TODO_SUMMARY),
      details,
      agentId,
      byId,
      byName,
      status: 'open',
      createdAt: Date.now(),
      doneAt: null
    }
    // Past the limit, the oldest finished items make room.
    const all = [...this.runtime.todos, todo]
    const extra = all.length - MAX_TODOS
    const old = extra > 0 ? all.filter((t) => t.status === 'done').slice(0, extra) : []
    this.setTodos(all.filter((t) => !old.includes(t)))
    return id
  }

  // 'now' sends the item to the CEO at once; 'free' waits until its manager (or, for an item
  // nobody has yet, the whole crew) has nothing running or queued.
  startTodo(id: string, when: 'now' | 'free'): void {
    const todo = this.runtime.todos.find((t) => t.id === id)
    if (!todo) throw new Error('That item is gone')
    if (todo.status === 'doing') throw new Error('That item is already under way')
    if (when === 'free' && !this.freeFor(todo)) return this.patchTodo(id, { status: 'waiting' })
    this.sendTodo(todo)
  }

  // Done, or back to open (which also takes a waiting item out of the line).
  setTodo(id: string, status: 'open' | 'done'): void {
    if (!this.runtime.todos.some((t) => t.id === id)) throw new Error('That item is gone')
    this.patchTodo(id, {
      status,
      doneAt: status === 'done' ? Date.now() : null,
      request: undefined,
      finished: undefined,
      closedAs: undefined,
      closedNote: undefined,
      mergedInto: undefined
    })
  }

  removeTodo(id: string): void {
    this.setTodos(this.runtime.todos.filter((t) => t.id !== id))
  }

  // Waiting items whose manager is free now start, one per manager at a time. Called when a
  // task ends and with the schedules' minute tick.
  startWaitingTodos(): void {
    // A to-do goes to the CEO as an Owner's request, which would set a held queue going again.
    if (this.frozen || this.sessions.get(CEO_ID)?.paused) return
    for (const todo of this.runtime.todos)
      if (todo.status === 'waiting' && this.freeFor(todo)) this.sendTodo(todo)
  }

  // Nothing running or queued for the item's manager, and no other item of theirs under way.
  // An item nobody has yet waits for the whole crew.
  private freeFor(todo: Todo): boolean {
    const idle = (a: StoredAgent): boolean => {
      const s = this.session(a.id).snapshot().agent
      return !s.running && !s.queued
    }
    const busyWith = (agentId: string | null): boolean =>
      this.runtime.todos.some(
        (t) =>
          t.id !== todo.id &&
          t.status === 'doing' &&
          (!agentId || !t.agentId || t.agentId === agentId)
      )
    const owner = this.managers().find((a) => a.id === todo.agentId)
    return owner
      ? idle(owner) && !busyWith(owner.id)
      : this.managers().every(idle) && !busyWith(null)
  }

  // To the CEO, as a request of the Owner's: it hands the item to its manager and reports back.
  private sendTodo(todo: Todo): void {
    const owner = this.managers().find((a) => a.id === todo.agentId)
    const request = randomUUID()
    this.patchTodo(todo.id, { status: 'doing', request, finished: 0, agentId: owner?.id ?? null })
    this.session(CEO_ID).enqueue({
      prompt:
        `Start this item from the to-do list (item ${todo.id}): "${todo.summary}"\n\n` +
        `${todo.details}\n\n` +
        (owner
          ? `It is ${owner.name}'s item: hand it to them with delegate, passing the details on in full.`
          : 'Nobody has it yet: pick the manager whose role fits it best and hand it to them ' +
            'with delegate, passing the details on in full.'),
      effort: 'low',
      source: 'owner',
      from: 'To-do',
      request,
      display: `To-do item ${todo.id}: ${todo.summary}`
    })
  }

  // The work the CEO handed out for an item: a finished task counts towards it. The item is done
  // once all of it is in and the CEO has finished handling the request (see todoSettle). A
  // failed task puts the item back for the Owner to look at.
  private todoTaskEnded(request: string | undefined, ok: boolean): void {
    const todo = this.runtime.todos.find((t) => t.request === request && t.status === 'doing')
    if (!todo || !request) return
    if (ok) this.patchTodo(todo.id, { finished: (todo.finished ?? 0) + 1 })
    // A failure keeps the link while the CEO still has work for the request (its failure
    // report is queued), so a re-sent task is counted; todoSettle decides what becomes of it.
    else if (!this.session(CEO_ID).hasWorkFor(request))
      return this.patchTodo(todo.id, { status: 'open', request: undefined })
    this.todoSettle(request)
  }

  // Marks the item done if everything handed out has finished and the CEO is through with the
  // request.
  private todoSettle(request: string): void {
    const todo = this.runtime.todos.find((t) => t.request === request && t.status === 'doing')
    if (!todo) return
    const verdict = todoVerdict(
      todo.finished ?? 0,
      this.board.active(request).length,
      this.session(CEO_ID).hasWorkFor(request),
      this.board.unretried(request)
    )
    if (verdict === 'done') this.patchTodo(todo.id, { status: 'done', doneAt: Date.now() })
    else if (verdict === 'open') this.patchTodo(todo.id, { status: 'open', request: undefined })
  }

  // The crew tools' add_todo: a manager's suggestion goes on its own list; the CEO may name
  // whose list an item belongs on.
  private suggestTodo(
    from: BoardAgent,
    summary: string,
    details: string,
    manager?: string
  ): string {
    if (!summary.trim() && !details.trim()) return 'Not added: say what there is to do.'
    const key = (manager ?? '').trim().toLowerCase().replace(/^the /, '')
    const named = key
      ? this.managers().find((a) => a.name.toLowerCase() === key || a.id === key)
      : undefined
    if (key && !named)
      return `Not added: no manager named "${manager}". Managers: ${this.managers()
        .map((a) => a.name)
        .join(', ')}.`
    const owner = from.ceo ? (named?.id ?? null) : from.id
    const id = this.addTodo(
      summary,
      (details.trim() || summary.trim()).slice(0, 6000),
      owner,
      from.id,
      from.name
    )
    return (
      `Added to the to-do list as item ${id}. The Owner decides when it is done; ` +
      "don't start on it yourself."
    )
  }

  // The crew tools' read_todos: the queue as the CEO reads it.
  private todoReport(): string {
    const open = this.runtime.todos.filter((t) => t.status !== 'done')
    if (!open.length) return 'The to-do list is empty.'
    const name = (id: string | null): string =>
      this.agents.find((a) => a.id === id)?.name ?? 'nobody yet (you route it)'
    return open
      .map(
        (t) =>
          `Item ${t.id} [${t.status}] ${t.summary}: for ${name(t.agentId)}, ` +
          `${t.byId ? `suggested by ${t.byName}` : 'from the Owner'}\n  ${clip(t.details, 400)}`
      )
      .join('\n')
  }

  // The crew tools' start_todo: the CEO takes an item up because the Owner asked it to in chat.
  private takeTodo(from: BoardAgent, id: string): string {
    const todo = this.runtime.todos.find((t) => t.id === String(id).replace(/\D/g, ''))
    if (!todo) return `No item ${id} on the to-do list (see read_todos).`
    const running = this.session(from.id).runningTask
    if (running && !running.request) running.request = randomUUID()
    // Already under way: the same request has it; otherwise the work has moved on to a new
    // request (an Owner's nudge, a review), so the item follows it.
    const kind = takeKind(todo, running?.request)
    if (kind === 'already') return `Item ${todo.id} is already under way.`
    const owner = this.managers().find((a) => a.id === todo.agentId)
    this.patchTodo(todo.id, { status: 'doing', request: running?.request, finished: 0 })
    if (kind === 'relink')
      return `Item ${todo.id} now follows this request: it is marked done when the work you hand out for it is reported back.`
    return (
      `Item ${todo.id} is yours to hand out now: "${todo.summary}"\n${todo.details}\n` +
      (owner
        ? `It is ${owner.name}'s item: delegate it to them, passing the details on in full.`
        : 'Nobody has it yet: delegate it to the manager whose role fits best.')
    )
  }

  // Items marked "doing" whose request has no work left (nothing queued, running or held, and
  // no CEO step) go back to open: a restart, a dropped task or a crash must not leave them
  // under way for ever. Called at start and with the minute tick.
  private sweepTodos(): void {
    const alive = (request: string): boolean =>
      this.board.heldTasks(request).length > 0 ||
      [...this.sessions.values()].some((s) => s.hasWorkFor(request))
    const stale = staleTodos(this.runtime.todos, alive).map((t) => t.id)
    if (!stale.length) return
    this.setTodos(
      this.runtime.todos.map((t) =>
        stale.includes(t.id) ? { ...t, status: 'open', request: undefined, finished: undefined } : t
      )
    )
  }

  // The crew tools' close_todo.
  private ceoCloseTodo(
    item: string,
    as: 'done' | 'obsolete' | 'merged',
    into: string | undefined,
    note: string
  ): string {
    const { todos, message } = closeTodo(this.runtime.todos, item, as, into, note, Date.now())
    if (todos !== this.runtime.todos) this.setTodos(todos)
    return message
  }

  private patchTodo(id: string, patch: Partial<Todo>): void {
    this.setTodos(this.runtime.todos.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }

  private setTodos(todos: Todo[]): void {
    this.runtime = { ...this.runtime, todos }
    this.saveRuntime()
    this.emit({ type: 'todos', todos })
  }

  // ---- Schedules: requests sent by themselves, again and again ----

  saveSchedule(input: ScheduleInput): void {
    const agent = this.agents.find((a) => a.id === input?.agentId)
    if (!agent || isGuide(agent)) throw new Error('Pick a teammate for this schedule')
    const prompt = String(input.prompt ?? '')
      .trim()
      .slice(0, 4000)
    if (!prompt) throw new Error('Say what they should do each time')
    if (!['day', 'weekday', 'week', 'hours'].includes(input.repeat))
      throw new Error('Pick how often it repeats')
    const [h, m] = String(input.time ?? '')
      .split(':')
      .map(Number)
    const timed = input.repeat !== 'hours'
    if (timed && !(/^\d\d:\d\d$/.test(input.time) && h < 24 && m < 60))
      throw new Error('Pick a time of day')
    const hours = Math.round(Number(input.hours))
    if (!timed && !(hours >= 1 && hours <= 168)) throw new Error('Between 1 and 168 hours')
    const existing = this.runtime.schedules.find((s) => s.id === input.id)
    if (!existing && this.runtime.schedules.length >= MAX_SCHEDULES)
      throw new Error(`A crew can have ${MAX_SCHEDULES} schedules at most`)
    const next: Schedule = {
      id: existing?.id ?? randomUUID(),
      agentId: agent.id,
      prompt,
      repeat: input.repeat,
      time: timed ? input.time : '09:00',
      day: Math.min(6, Math.max(0, Math.round(Number(input.day)) || 0)),
      hours: timed ? 24 : hours,
      enabled: input.enabled ?? existing?.enabled ?? true,
      // Changing when it runs starts the wait again, so it never fires at once.
      createdAt: Date.now(),
      lastRun: null
    }
    // A changed schedule keeps its place in the list.
    this.setSchedules(
      existing
        ? this.runtime.schedules.map((s) => (s.id === next.id ? next : s))
        : [...this.runtime.schedules, next]
    )
  }

  removeSchedule(id: string): void {
    this.setSchedules(this.runtime.schedules.filter((s) => s.id !== id))
  }

  // Sends every schedule that is due (called every minute, and once at start). A teammate
  // whose queue is paused, or a computer that isn't on a Claude plan, keeps it waiting.
  async runSchedules(now = Date.now()): Promise<void> {
    if (this.frozen) return
    for (const s of this.runtime.schedules) if (isDue(s, now)) await this.runSchedule(s.id, now)
    this.sweepTodos()
    this.startWaitingTodos()
  }

  private async runSchedule(id: string, now: number): Promise<void> {
    const s = this.runtime.schedules.find((x) => x.id === id)
    if (!s || this.session(s.agentId).paused) return
    try {
      await this.run(s.agentId, s.prompt, undefined, null, undefined, 'Schedule')
    } catch (err) {
      console.warn(`Schedule for ${s.agentId} did not start`, err)
      return
    }
    this.setSchedules(this.runtime.schedules.map((x) => (x.id === id ? { ...x, lastRun: now } : x)))
  }

  // The card's "Run now": sent at once, and when it next runs by itself stays as it was.
  async runScheduleNow(id: string): Promise<void> {
    const s = this.runtime.schedules.find((x) => x.id === id)
    if (!s) throw new Error('That schedule is gone')
    if (this.session(s.agentId).paused)
      throw new Error('Their queue is paused: resume it in Comms first')
    await this.run(s.agentId, s.prompt, undefined, null, undefined, 'Schedule')
  }

  private setSchedules(schedules: Schedule[]): void {
    this.runtime = { ...this.runtime, schedules }
    this.saveRuntime()
    this.emit({ type: 'schedules', schedules })
  }

  // Trophies stay earned: the window sends what it has worked out, and they are added for good.
  saveTrophies(list: unknown): void {
    const add = Array.isArray(list) ? list.filter((t) => typeof t === 'string').slice(0, 100) : []
    const all = [...new Set([...this.runtime.trophies, ...add])]
    if (all.length === this.runtime.trophies.length) return
    this.runtime = { ...this.runtime, trophies: all }
    this.saveRuntime()
  }

  setAutoBriefing(on: boolean): void {
    this.runtime = { ...this.runtime, autoBriefing: on }
    this.saveRuntime()
    this.emit({ type: 'autoBriefing', on })
  }

  // The daily briefing runs by itself once a day: the first time the app is open from
  // DAILY_BRIEFING_HOUR on, when the Owner hasn't turned it off, never during the first-run
  // tour, only on a Claude plan login, and only when something happened since the last one
  // (an idle crew would only report "nothing on my plate"). Called at start and every half hour.
  async maybeDailyBriefing(now = new Date()): Promise<boolean> {
    if (this.frozen || !this.runtime.autoBriefing) return false
    if (this.briefing && !this.briefing.finishedAt) return false
    if (now.getHours() < DAILY_BRIEFING_HOUR || !this.managers().length) return false
    const last = this.briefing?.startedAt ?? 0
    if (last && new Date(last).toDateString() === now.toDateString()) return false
    const tour = loadTour()
    if (!tour.seen || (!tour.done && tour.step)) return false
    await planReady()
    if (!planOk() || planBlock()) return false
    const happened = this.agents.some((a) => {
      const snap = this.session(a.id).snapshot()
      return (
        snap.agent.running ||
        snap.agent.queued > 0 ||
        snap.log.some((e) => e.kind === 'result' && e.ts > last)
      )
    })
    if (!happened) return false
    await this.startBriefing()
    return true
  }

  // ---- Running side by side with other crews (see fleet.ts) ----

  // What the crew menu shows about this crew.
  summary(): Omit<CrewSummary, 'id' | 'name'> {
    const snaps = this.agents.map((a) => this.session(a.id).snapshot())
    return {
      managers: this.managers().length,
      projects: [...new Set(this.agents.flatMap((a) => (a.repo ? [basename(a.repo)] : [])))],
      working: snaps.filter((s) => s.agent.running).length,
      approvals: snaps.reduce((n, s) => n + s.permissions.length, 0),
      held: snaps
        .filter((s) => s.agent.paused === PAUSED_RESTART)
        .reduce((n, s) => n + s.agent.queued, 0)
    }
  }

  // Every queue held since the app restarted: resumed, or cleared, at once.
  settleHeld(resume: boolean): void {
    for (const a of this.agents) {
      const session = this.session(a.id)
      if (session.snapshot().agent.paused !== PAUSED_RESTART) continue
      if (resume) session.resumeQueue()
      else session.clearQueue()
    }
  }

  members(): Pick<StoredAgent, 'id' | 'repo' | 'workdir'>[] {
    return this.agents.map((a) => ({ id: a.id, repo: a.repo, workdir: a.workdir }))
  }

  busy(): boolean {
    return this.agents.some((a) => this.session(a.id).busy)
  }

  // Every repo this crew's agents worked in, so worktree clean-up still finds them once the
  // crew is removed.
  repos(): string[] {
    return [
      ...new Set([...this.runtime.repos, ...this.agents.flatMap((a) => (a.repo ? [a.repo] : []))])
    ]
  }

  rememberRepos(repos: string[]): void {
    for (const repo of repos) this.knowRepo(repo)
  }

  // The agents of every other crew.
  private restingAgents(): Pick<StoredAgent, 'id' | 'repo' | 'workdir'>[] {
    return this.host.others()
  }

  // Who a finished task can be handed to (the CEO gets results through delegation instead).
  names(): { id: string; name: string }[] {
    return this.managers().map((a) => ({ id: a.id, name: a.name }))
  }

  // A request from the Owner. To the CEO: a new request it can delegate for. To a manager
  // directly: the CEO is told, so it stays in the loop.
  async run(
    id: string,
    prompt: string,
    effort?: Effort,
    handoff?: HandoffSpec | null,
    model?: string,
    // Shown instead of "You" on the request, when the Owner didn't type it just now.
    from?: string,
    // Plan first: nothing changes until the Owner approves the teammate's plan.
    plan?: boolean,
    // Continues the last conversation with a manager. What the Owner types always does; a
    // request sent for them (a schedule) starts a fresh one unless this says otherwise.
    followUp = false
  ): Promise<number> {
    if (!prompt.trim()) throw new Error('Empty request')
    // Plan only: re-check once in case the Owner just signed in, then refuse.
    if (planBlock() && !(await this.checkPlan()).ok && planBlock()) throw new Error(PLAN_ONLY)
    if (model !== undefined && !/^[\w.:-]{1,64}$/.test(model)) throw new Error('Unknown model')
    if (effort && !EFFORTS.includes(effort)) throw new Error('Unknown effort level')
    let spec: HandoffSpec | null = null
    if (handoff?.to) {
      if (handoff.to === id) throw new Error("An agent can't hand off to itself")
      if (!this.managers().some((a) => a.id === handoff.to))
        throw new Error('Hand-off to an unknown agent')
      spec = {
        to: handoff.to,
        instruction: String(handoff.instruction ?? '')
          .trim()
          .slice(0, 1000)
      }
    }
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    // Guide answers questions only: always low effort on its own model, never handed on.
    if (isGuide(agent))
      return this.session(id).enqueue({
        prompt: prompt.trim(),
        effort: GUIDE_EFFORT,
        source: 'owner'
      })
    const text = prompt.trim()
    if (isCeo(agent))
      return this.session(id).enqueue({
        prompt: text,
        effort,
        model,
        source: 'owner',
        from,
        request: randomUUID()
      })
    const pos = this.session(id).enqueue({
      prompt: text,
      effort,
      model,
      source: 'owner',
      from,
      handoff: spec,
      plan: !!plan,
      ...((followUp || !from) && { followUp: true })
    })
    if (this.sessions.has(CEO_ID))
      this.board.deliver(
        CEO_ID,
        `The Owner asked ${agent.name} directly: "${clip(prompt.trim(), 300)}"${pos ? ' (queued)' : ''}.`
      )
    return pos
  }

  // ---- The CEO's delegation ----

  // list_crew: the managers, what they do and what they are up to.
  private crewReport(): string {
    const lines = this.managers().map((a) => {
      const snap = this.session(a.id).snapshot()
      const info = snap.agent
      const task = [...snap.log].reverse().find((e) => e.kind === 'task')
      const state = info.paused
        ? `queue paused (${info.paused.toLowerCase()})`
        : info.running
          ? `${info.status === 'waiting_approval' ? "waiting for the Owner's approval" : 'working'}` +
            (task ? ` on "${firstLine(task.text, 120)}"` : '')
          : 'free'
      const team = TEAMS.find((t) => t.id === a.team)?.name ?? a.team
      const staff = a.staff.length ? `; staff: ${a.staff.map((m) => m.name).join(', ')}` : ''
      const queued = info.queued ? `; ${info.queued} task(s) queued` : ''
      const spent = snap.usage.today.costUsd ? `; spent today ${usd(snap.usage.today.costUsd)}` : ''
      const purpose = a.purpose ? ` Purpose: ${clip(a.purpose, 160)}` : ''
      return `- ${a.name} (${a.role}, ${team}${staff}): ${state}${queued}${spent}.${purpose}`
    })
    return lines.length
      ? lines.join('\n')
      : 'The crew has no managers yet; ask the Owner to hire some.'
  }

  // delegate: the CEO hands a task to a manager on the Owner's behalf. Loops are kept out:
  // only the CEO has the tool and it can't delegate to itself. There is no limit on how many
  // tasks a request may hand out: the Owner's stop button and plan usage limit end the work.
  private delegate(
    from: BoardAgent,
    manager: string,
    task: string,
    context: string,
    after: string[] = []
  ): string {
    if (!from.ceo) return 'Only the CEO delegates; do the work yourself or message_agent them.'
    if (!task) return 'Not delegated: the task was empty.'
    const key = manager.trim().toLowerCase()
    const target = this.managers().find(
      (a) =>
        a.name.toLowerCase() === key ||
        a.id === key ||
        a.name.toLowerCase() === key.replace(/^the /, '')
    )
    if (!target) {
      if (key === from.name.toLowerCase() || key === from.id || key === 'ceo')
        return 'That is you: do it yourself if it is small, or pick a manager (see list_crew).'
      return `No manager named "${manager}". Managers: ${
        this.managers()
          .map((a) => a.name)
          .join(', ') || 'none'
      }.`
    }
    // Every task of the CEO's counts delegations against its own request (kept on the board,
    // so a restart doesn't forget them).
    const running = this.session(from.id).runningTask
    if (running && !running.request) running.request = randomUUID()
    const request = running?.request ?? randomUUID()
    // The Owner's own words, kept for the briefs; a wake-up (a report, a message) isn't them.
    if (running && running.source !== 'dm' && !this.ownerRequests.has(request)) {
      this.ownerRequests.set(request, (running.display ?? running.prompt).slice(0, 1000))
      if (this.ownerRequests.size > 50)
        this.ownerRequests.delete(this.ownerRequests.keys().next().value!)
    }
    if (this.board.hasDelegation(request, target.id, task))
      return (
        `Not delegated again: ${target.name} already has that exact task from you for this ` +
        'request, and it is queued, running or finished (a failed or stopped one can be sent ' +
        'again). Check read_board or their report, tell the Owner and end your turn.'
      )
    // `after`: the open tasks of the named managers for this request that this one waits for.
    const waitFor: string[] = []
    for (const name of after) {
      const key = name.trim().toLowerCase().replace(/^the /, '')
      const dep = this.managers().find((a) => a.name.toLowerCase() === key || a.id === key)
      if (!dep) return `Not delegated: no manager named "${name}" to wait for (see list_crew).`
      if (dep.id === target.id)
        return (
          `Not delegated: ${dep.name} is also the manager for this task. Tasks for one manager ` +
          'already run in the order you hand them out, so leave `after` out.'
        )
      const open = this.board.openFor(request, dep.id)
      if (!open.entries.length && !open.finished)
        return (
          `Not delegated: ${dep.name} has no task from you for this request to wait for. ` +
          'Delegate that task first (in an earlier call), then this one with `after`.'
        )
      waitFor.push(...open.entries.filter((e) => !waitFor.includes(e)))
    }
    // What else is under way for this request, for the manager's brief (before this one is added).
    const others = this.board.active(request).map((d) => {
      const id = d.split('\n')[0]
      return {
        name: this.agents.find((a) => a.id === id)?.name ?? id,
        task: d.slice(id.length + 1)
      }
    })
    const asked = running?.source === 'owner' || running?.from === 'To-do' ? running.prompt : ''
    const delegation = this.board.recordDelegation(request, target.id, task, asked)
    // An item nobody had yet is now on the list of whoever the CEO gave it to.
    const todo = this.runtime.todos.find((t) => t.request === request && t.status === 'doing')
    if (todo && !todo.agentId) this.patchTodo(todo.id, { agentId: target.id })
    const ownerRequest = this.ownerRequests.get(request)
    const prompt = delegationBrief(task, context, ownerRequest, others)
    const session = this.session(target.id)
    if (waitFor.length) {
      const who = [...new Set(waitFor.map((e) => this.nameOf(e.split('\n')[0])))].join(' and ')
      this.board.hold({
        id: randomUUID(),
        request,
        entry: delegation,
        managerId: target.id,
        prompt,
        from: from.name,
        after: waitFor
      })
      session.notice(`A task from the CEO waits for ${who} to finish before it starts.`)
      return (
        `Held: ${target.name} starts this when ${who} finish OK, with their reports added to ` +
        "the brief. If one fails or is stopped, you're woken instead and it does not start. " +
        "Tell the Owner what's in motion and end your turn."
      )
    }
    const pos = session.enqueue({
      prompt,
      source: 'delegated',
      from: from.name,
      request,
      delegation
    })
    this.emit({ type: 'visit', from: from.id, to: target.id, why: 'delegate' })
    // The queue may be on hold (budget, plan, after a restart): then nothing has started.
    const paused = session.snapshot().agent.paused
    const where = paused
      ? `queued, paused: ${paused.toLowerCase()} (position ${pos || 1}); it starts once the Owner resumes their queue`
      : pos
        ? `queued behind their current work (position ${pos})`
        : 'they have started'
    return (
      `Delegated to ${target.name}: ${where}. Their result reaches you in your notes when they ` +
      "finish and you'll be woken to report it. Tell the Owner what's in motion and end your turn."
    )
  }

  // ---- New project: a crew started from scratch, planned with the CEO ----

  // Makes the project's folder and a new crew of just the CEO and Guide (this crew keeps
  // working), puts it on screen and starts its CEO planning the project with the Owner.
  async newProject(input: NewProjectInput): Promise<void> {
    const name = cleanName(String(input?.name ?? ''))
    if (!name) throw new Error('Give your project a name')
    const idea = String(input?.idea ?? '')
      .trim()
      .slice(0, 2000)
    if (!idea) throw new Error('Say in a sentence or two what you want to make')
    // Plan only: re-check once in case the Owner just signed in, then refuse.
    if (planBlock() && !(await this.checkPlan()).ok && planBlock()) throw new Error(PLAN_ONLY)
    // The Owner's own Claude work, if they brought some, is checked before a folder is made.
    const material = readMaterial(input?.material)
    const { dir, git } = await makeProjectFolder(
      name,
      idea,
      String(input?.parent || defaultParent())
    )
    let written: MaterialFile[]
    try {
      written = writeMaterial(dir, material.files, git)
    } catch (err) {
      // Copying failed part-way: don't leave a half-made project folder behind.
      rmSync(dir, { recursive: true, force: true })
      throw err
    }
    const uncommitted = git ? await commitWorkFiles(dir, written) : null
    const work = written.filter((f) => f.work).length
    const brought = written.length
      ? {
          files: written.length - work,
          skipped: material.skipped + (material.files.length - written.length),
          ...(work > 0 && { work }),
          ...(uncommitted && { uncommitted })
        }
      : undefined
    const crew = this.host.create(name, [this.ceoAgent(), this.guideAgent()])
    crew.beginProject(
      {
        name,
        dir,
        idea,
        git,
        stage: 'planning',
        plan: null,
        ...(brought && { material: brought })
      },
      setupPath(input?.path),
      undefined,
      written
    )
    if (uncommitted)
      crew
        .session(CEO_ID)
        .notice(
          `The ${work} file(s) from your Claude chat are in the project folder, but ${uncommitted}, ` +
            "so the team's working copies won't have them yet."
        )
  }

  // Import: the folder analysis's proposal goes to the CEO as a draft, who sets the crew up with
  // the Owner (in a new crew, or this one) and proposes it on the card like New project.
  async importProject(
    raw: OrgProposal,
    repo: string,
    mode: ImportMode,
    path: SetupPath | null
  ): Promise<void> {
    const root = await repoRoot(repo)
    if (!root) throw new Error('That folder is not inside a git repository')
    if (mode === 'add' && this.runtime.project?.stage === 'planning')
      throw new Error(
        'Your CEO is still setting up a project in this crew. Hire that team first, or start a ' +
          'new crew for this one.'
      )
    const draft = cleanProposal(raw)
    const name = cleanName(draft.project) || basename(root)
    const crew =
      mode === 'new' ? this.host.create(name, [this.ceoAgent(), this.guideAgent()]) : this
    crew.knowRepo(root)
    crew.beginProject(
      {
        name,
        dir: root,
        idea: draft.summary,
        git: true,
        stage: 'planning',
        plan: null,
        imported: true
      },
      setupPath(path),
      draft
    )
  }

  // A crew just made by newProject (or given an import): the CEO sets it up with the Owner.
  beginProject(
    project: ProjectState,
    path: SetupPath | null,
    draft?: OrgProposal,
    material?: MaterialFile[]
  ): void {
    this.runtime = { ...this.runtime, project }
    this.saveRuntime()
    this.emit({ type: 'project', project })
    this.session(CEO_ID).enqueue({
      prompt: planningPrompt(project, path, draft, material),
      effort: 'low',
      source: 'owner',
      request: randomUUID(),
      display: draft
        ? `Set up a crew for "${project.name}"`
        : `New project "${project.name}": ${project.idea}`
    })
  }

  // The CEO's save_background tool: its summary of the Owner's own material opens the notes.
  private saveBackground(raw: string): string {
    const p = this.runtime.project
    if (!p || p.stage !== 'planning' || !p.material)
      return 'Not saved: the Owner brought in no material for this project.'
    const background = raw.trim().slice(0, 4000)
    if (!background) return 'Not saved: write the summary.'
    this.runtime = { ...this.runtime, project: { ...p, background } }
    this.saveRuntime()
    this.emit({ type: 'project', project: this.runtime.project })
    return 'Saved. Now continue: skip what the material answers, and confirm it back to the Owner.'
  }

  // The CEO's propose_team tool: the plan and team wait on a card for the Owner.
  private proposeTeam(raw: ProjectPlan): string {
    const p = this.runtime.project
    if (!p || p.stage !== 'planning')
      return 'Not shown: there is no new project being planned. Hand work out with delegate.'
    const plan = cleanPlan(
      raw,
      [...this.agents, this.guideAgent()].map((a) => a.name),
      p.imported ? 10 : 5
    )
    if (!plan.managers.length || !plan.summary)
      return 'Not shown: give a plan and at least one manager with a name.'
    this.runtime = { ...this.runtime, project: { ...p, plan } }
    this.saveRuntime()
    this.emit({ type: 'project', project: this.runtime.project })
    return (
      'The Owner now sees your plan and team as a card with a Hire button. Tell them in one or ' +
      'two sentences to look at it (they can also tell you what to change), and end your turn.'
    )
  }

  // The Owner hires the proposed team: the plan is saved in the project folder as PLAN.md, each
  // manager gets their own worktree and branch of it (or works in the folder itself when there
  // is no git), and the CEO hands out the first steps.
  async hireTeam(): Promise<void> {
    const p = this.runtime.project
    if (!p?.plan || p.stage !== 'planning') throw new Error('There is no proposed team to hire')
    if (!existsSync(p.dir)) throw new Error(`The project folder is gone: ${p.dir}`)
    // Saved (and committed) first, so every worktree starts with PLAN.md in it. An imported
    // repo is the Owner's own and is left as it is.
    if (!p.imported) await writePlan(p)
    const root = p.git ? await repoRoot(p.dir) : null
    const added = await this.createManagers(p.plan.managers, { name: p.name, dir: p.dir, root })
    const project: ProjectState = { ...p, stage: 'hired' }
    this.runtime = { ...this.runtime, project }
    this.saveRuntime()
    this.emit({ type: 'project', project })
    const names = added.map((a) => a.name)
    this.session(CEO_ID).enqueue({
      prompt: hiredPrompt(project, names),
      effort: 'low',
      source: 'owner',
      request: randomUUID(),
      display: `Hired the team: ${names.join(', ')}`
    })
  }

  // Makes managers and starts them: each in its own worktree and branch of the repo when there
  // is one (so nobody overwrites anybody), else in the shared folder. Used by hireTeam and
  // hireOne. The roster only changes once every worktree exists, so a failure leaves it as it was.
  private async createManagers(
    specs: (HireSpec & Partial<PlannedManager>)[],
    where: { name: string; dir: string | null; root: string | null }
  ): Promise<StoredAgent[]> {
    const { root } = where
    const taken = new Set([...this.agents, ...this.restingAgents()].map((a) => a.id))
    let accent = this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0)
    const worn: { look: LookId }[] = [...this.agents]
    const free = (id: string): boolean =>
      !taken.has(id) && !(root && existsSync(worktreePath(this.worktreeRoot, root, id)))
    const added = specs.map((m): StoredAgent => {
      let id = slug(m.name)
      for (let i = 2; !free(id); i++) id = `${slug(m.name)}-${i}`
      taken.add(id)
      const look = autoLook(id, worn)
      worn.push({ look })
      const scope = m.scope?.length ? `You own these parts of the repo: ${m.scope.join(', ')}.` : ''
      const intro = root
        ? `You work on the project "${where.name}" (folder ${where.dir}) together with the rest of the ` +
          `team. You have your own worktree on branch ${branchFor(id)}, so commit there and ` +
          'nobody overwrites your work. Claim the files you change anyway, so others know ' +
          'what you are on.'
        : where.dir
          ? `You work on the project "${where.name}" in its folder ${where.dir}, together with ` +
            'the rest of the team, who work in the same folder. Claim the files you change so ' +
            "nobody overwrites each other's work."
          : ''
      return {
        ...SETTING_DEFAULTS,
        id,
        name: m.name,
        role: m.role,
        team: m.team,
        accent: accent++,
        look,
        purpose: m.purpose,
        instructions: [intro, scope, m.instructions].filter(Boolean).join(' '),
        repo: root,
        workdir: root
          ? worktreePath(this.worktreeRoot, root, id)
          : (where.dir ?? this.defaultWorkdir(id)),
        staff: cleanStaff((m.staff ?? []).map((st) => ({ ...st, key: '', model: null }))),
        ...(m.personality && { personality: m.personality }),
        ...(m.model && { model: m.model })
      }
    })
    const made: string[] = []
    try {
      if (root)
        for (const a of added) {
          await ensureWorktree(root, a.workdir, a.id)
          made.push(a.workdir)
        }
    } catch (err) {
      for (const path of made) await removeWorktree(root!, path).catch(() => undefined)
      throw err
    }
    this.agents.push(...added)
    for (const a of added) this.start(a)
    this.save()
    this.emitRoster()
    this.refreshLayout()
    return added
  }

  // ---- Hiring on request: a manager asks, the CEO approves or declines (see hiring.ts) ----

  // One manager, hired by the CEO. It joins the hired project's repo (or the repo the crew
  // already works in) with its own worktree.
  private async hireOne(spec: HireSpec): Promise<string> {
    this.assertUniqueName(spec.name)
    const p = this.runtime.project?.stage === 'hired' ? this.runtime.project : null
    const base = p?.git
      ? p.dir
      : (this.agents.find((a) => a.repo && a.workdir !== a.repo)?.repo ?? null)
    const root = base ? await repoRoot(base) : null
    const where = {
      name: p?.name ?? (root ? basename(root) : 'the crew'),
      dir: p?.dir ?? root,
      root
    }
    const [agent] = await this.createManagers([spec], where)
    return agent.id
  }

  private saveHiring(): void {
    this.saveRuntime()
    this.emit({ type: 'hiring', hiring: { ...this.runtime.hiring } })
  }

  // request_hire: records the request and wakes the CEO to decide.
  private requestHire(from: BoardAgent, raw: Partial<HireSpec>, why: string): string {
    if (from.ceo) return 'You are the CEO: hire directly with the hire tool.'
    const out = requestHire(this.runtime.hiring, from, raw, why)
    if (out.ok && out.notify) {
      this.saveHiring()
      this.board.deliver(CEO_ID, out.notify.text, {
        prompt: `${from.name} has asked for a new manager. Decide with the hire tool, then end your turn.`,
        from: from.name,
        display: `${from.name} asks to hire ${raw.name ?? 'a manager'}`
      })
    }
    return out.message
  }

  // hire: the CEO's decision (or its own hire). The requester hears the answer in a note.
  private async hire(from: BoardAgent, d: Decision): Promise<string> {
    if (!from.ceo) return 'Only the CEO hires; use request_hire to ask.'
    const out = await decideHire(this.runtime.hiring, d, (spec) => this.hireOne(spec))
    if (out.ok) this.saveHiring()
    if (out.notify) this.board.deliver(out.notify.agentId, out.notify.text)
    return out.message
  }

  // remove_teammate, once the Owner confirms it on the approval card (always asked, whatever the
  // access mode): a manager (stopped first if working) or a staff member.
  private async removeTeammate(from: BoardAgent, raw: string, reason: string): Promise<string> {
    if (!from.ceo) return 'Only the CEO removes teammates.'
    if (!(await this.session(CEO_ID).confirm(REMOVE_TOOL, { name: raw, reason })))
      return 'Not removed: the Owner did not confirm it.'
    const key = (s: string): string => s.trim().toLowerCase().replace(/^the /, '')
    const [boss, member] = String(raw ?? '')
      .split('/')
      .map(key)
    const manager = this.managers().find((a) => key(a.name) === boss || a.id === boss)
    if (!manager)
      return `No manager named "${raw}". Managers: ${this.managers()
        .map((a) => a.name)
        .join(', ')}.`
    if (member) {
      const staff = manager.staff.filter((s) => key(s.name) !== member)
      if (staff.length === manager.staff.length)
        return `${manager.name} has no staff member named "${raw.split('/')[1]?.trim()}".`
      await this.update(manager.id, { staff })
      return `Removed ${raw.split('/')[1]?.trim()} from ${manager.name}'s staff (${reason}).`
    }
    const session = this.session(manager.id)
    session.clearQueue('the manager is being removed')
    if (session.busy) this.ceoStops.add(manager.id)
    session.stop()
    for (let i = 0; i < 20 && session.busy; i++) await new Promise((r) => setTimeout(r, 250))
    this.remove(manager.id)
    return `Removed ${manager.name} from the crew (${reason}). Their folder stays; their to-do items are yours to route.`
  }

  // stop_work: the CEO stops one manager's running task, or every manager's. Never its own:
  // that is the turn answering the Owner.
  private stopWork(name?: string): string {
    const key = name?.trim().toLowerCase().replace(/^the /, '')
    const stopped = this.managers().filter(
      (a) => this.session(a.id).busy && (!key || a.name.toLowerCase() === key || a.id === key)
    )
    for (const a of stopped) {
      this.ceoStops.add(a.id)
      this.session(a.id).stop()
    }
    if (!stopped.length)
      return key ? `Nothing stopped: no manager named "${name}" is working.` : 'Nobody is working.'
    return (
      `Stopped ${stopped.map((a) => a.name).join(', ')}. Anything queued for them waits until ` +
      'the Owner resumes or clears it in their Comms.'
    )
  }

  setHiring(patch: { enabled?: boolean; cap?: number }): void {
    const h = this.runtime.hiring
    if (patch.enabled !== undefined) h.enabled = !!patch.enabled
    if (patch.cap !== undefined) {
      const cap = Math.floor(Number(patch.cap))
      if (!Number.isFinite(cap) || cap < 0 || cap > 20) throw new Error('The limit is 0 to 20')
      h.cap = cap
    }
    this.saveHiring()
  }

  // The Hires list's Remove: stops the manager, then removes it. Its worktree and branch stay.
  async removeHire(hireId: string): Promise<void> {
    const rec = this.runtime.hiring.hires.find((r) => r.id === hireId)
    if (!rec?.agentId || rec.status !== 'hired') throw new Error('That hire is already gone')
    const session = this.session(rec.agentId)
    session.clearQueue('the manager is being removed')
    session.stop()
    for (let i = 0; i < 20 && session.busy; i++) await new Promise((r) => setTimeout(r, 250))
    this.remove(rec.agentId)
  }

  resumeQueue(id: string): void {
    this.session(id).resumeQueue()
  }

  compact(id: string): number {
    return this.session(id).compact()
  }

  clearQueue(id: string): void {
    this.session(id).clearQueue()
  }

  // One request out of a teammate's queue. Work the CEO handed out is reported to it as
  // cancelled. Returns what it asked for, for the Owner to change and send again.
  removeQueued(id: string, qid: string): string {
    const task = this.session(id).removeQueued(String(qid))
    if (!task) throw new Error('That request already started, or is gone')
    this.droppedTasks(id, [task], 'the Owner took it out of the queue')
    return task.display ?? task.prompt
  }

  moveQueuedFirst(id: string, qid: string): void {
    this.session(id).moveQueuedFirst(String(qid))
  }

  // Send now: the teammate stops what it is doing and takes this up; the rest of its queue
  // stays as it is. The CEO hears about it, as with any request made to a manager directly.
  async redirect(id: string, text: string, effort?: Effort, model?: string): Promise<void> {
    const prompt = String(text ?? '').trim()
    if (!prompt) throw new Error('Empty request')
    if (model !== undefined && !/^[\w.:-]{1,64}$/.test(model)) throw new Error('Unknown model')
    if (effort && !EFFORTS.includes(effort)) throw new Error('Unknown effort level')
    if (planBlock() && !(await this.checkPlan()).ok && planBlock()) throw new Error(PLAN_ONLY)
    const agent = this.agents.find((a) => a.id === id)
    if (!agent || isGuide(agent)) throw new Error(`Unknown agent: ${id}`)
    const session = this.session(id)
    const interrupting = session.busy
    session.redirect({
      prompt: interrupting
        ? 'The Owner interrupted the task you were on with this message. Follow it: it may ' +
          `change or replace what you were doing.\n\n${prompt}`
        : prompt,
      // Shown as the Owner typed it.
      ...(interrupting && { display: prompt }),
      source: 'owner',
      // The model and effort picked in the composer, as for a request sent the usual way.
      ...(model && { model }),
      ...(effort && { effort }),
      ...(isCeo(agent) ? { request: randomUUID() } : { followUp: true })
    })
    if (!isCeo(agent) && this.sessions.has(CEO_ID))
      this.board.deliver(
        CEO_ID,
        `The Owner ${interrupting ? 'interrupted' : 'asked'} ${agent.name} directly: ` +
          `"${clip(prompt, 300)}".`
      )
  }

  // ---- Policy: standing approval rules, standing hand-offs ----

  setPolicy(id: string, patch: Partial<AgentPolicy>): void {
    const agent = this.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`Unknown agent: ${id}`)
    if (isGuide(agent)) throw new Error(GUIDE_FIXED)
    const next: Partial<AgentPolicy> = {}
    if (patch.rules !== undefined) next.rules = cleanRules(patch.rules)
    if (patch.handoffs !== undefined)
      next.handoffs = cleanHandoffs(
        patch.handoffs,
        (to) => to !== id && !isGuide({ id: to }) && this.agents.some((a) => a.id === to)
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
    // Guide's answers are for the Owner alone: no hand-offs, away digest or CEO report.
    if (!source || isGuide(source)) return
    // The CEO finished with a to-do item without handing any of it out (it asked the Owner
    // something, say) or its turn failed: the item is open again rather than under way for
    // ever. Otherwise the item may now be done (ceoTurnEnd). A task that failed
    // fast and was re-sent counts, so the board is not asked here whether work is active.
    if (isCeo(source)) {
      const todo = this.runtime.todos.find(
        (t) => t.request === task.request && t.status === 'doing'
      )
      if (todo && task.request) {
        const verdict = ceoTurnEnd(
          outcome.ok,
          todo.finished ?? 0,
          this.board.active(task.request).length,
          this.session(CEO_ID).hasWorkFor(task.request, task),
          this.board.unretried(task.request)
        )
        if (verdict === 'done') this.patchTodo(todo.id, { status: 'done', doneAt: Date.now() })
        else if (verdict === 'open') this.patchTodo(todo.id, { status: 'open', request: undefined })
      }
    }
    // The CEO ended on a plain-text question: one hidden follow-up asks for choices instead.
    // Not when the Owner has already sent something next: that answers it, or moves on.
    if (
      isCeo(source) &&
      !this.runtime.away.on &&
      !this.session(CEO_ID).ownerWaiting &&
      !outcome.stopped &&
      !outcome.unfinished &&
      needsAskRetry(outcome.ok, outcome.text, !!outcome.asked, !!task.hidden)
    )
      this.session(CEO_ID).enqueue({
        prompt: ASK_RETRY_PROMPT,
        source: 'dm',
        hidden: true,
        request: task.request,
        resumeId: this.session(CEO_ID).snapshot().agent.sessionId ?? undefined
      })
    if (task.source === 'delegated') {
      outcome.ok
        ? this.board.completeDelegation(task.request, task.delegation)
        : this.board.failDelegation(task.request, task.delegation)
      // Tasks held for this one start, or never will.
      this.applySettled(
        this.board.settle(task.request, task.delegation, outcome.ok, outcome.text),
        `${source.name}'s task ${outcome.unfinished ? 'did not finish' : outcome.stopped ? 'was stopped' : 'failed'}`,
        !!outcome.stopped && this.ceoStops.has(id),
        source.name
      )
    }
    const handed = this.handOff(source, task, outcome)
    this.reportToCeo(source, task, outcome, handed)
    this.ceoStops.delete(id)
    if (task.source === 'delegated') this.todoTaskEnded(task.request, outcome.ok)
    // Once this task is really over, anything waiting for a free team can start.
    setTimeout(() => this.startWaitingTodos(), TODO_START_DELAY_MS)
  }

  // Queues the hand-offs that follow a finished task (and the away-mode record of it);
  // returns the names of those who got the result.
  private handOff(source: StoredAgent, task: QueuedTask, outcome: TaskOutcome): string[] {
    const id = source.id
    if (this.runtime.away.on && task.source !== 'dm')
      this.addAwayItem({
        kind: 'task',
        id: randomUUID(),
        ts: Date.now(),
        agentId: id,
        agentName: source.name,
        ok: outcome.ok,
        text: clip(outcome.text.replace(/\s+/g, ' ').trim() || task.prompt, 300),
        task: firstLine(task.prompt, 160)
      })
    if (!outcome.ok) return []
    // The one-off hand-off chosen with the task, then the standing ones (not for quick DM replies).
    const specs = [
      ...(task.handoff ? [{ ...task.handoff, standing: false }] : []),
      ...(task.source === 'dm'
        ? []
        : policyOf(source).handoffs.map((h) => ({ ...h, standing: true })))
    ].filter((h, i, all) => all.findIndex((x) => x.to === h.to) === i)
    if (!specs.length) return []
    const depth = (task.chain?.depth ?? 0) + 1
    const chain = task.chain?.id ?? randomUUID()
    const handed: string[] = []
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
        // A hand-off that follows a delegated task keeps its request, so it reports to the CEO.
        const pos = this.session(target.id).enqueue({
          prompt,
          source: 'handoff',
          from: `Hand-off from ${source.name}`,
          chain: { id: chain, depth },
          request: task.request
        })
        event.note = pos ? `Queued (position ${pos})` : 'Started'
        handed.push(target.name)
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
    return handed
  }

  // Work the CEO is waiting on: what it delegated, and hand-offs that followed.
  private forCeo(task: QueuedTask): boolean {
    return task.source === 'delegated' || (task.source === 'handoff' && !!task.request)
  }

  // A delegated task's result (or that of a hand-off that followed one) goes back to the CEO,
  // which is woken to tell the Owner. A task the Owner gave a manager directly is only noted,
  // for the CEO's next turn, and so is one that was stopped by hand: whoever stopped it knows.
  private reportToCeo(
    source: StoredAgent,
    task: QueuedTask,
    outcome: TaskOutcome,
    handed: string[]
  ): void {
    if (isCeo(source) || !this.sessions.has(CEO_ID)) return
    const summary = clip(outcome.text.replace(/\s+/g, ' ').trim() || '(no summary)', 3000)
    const result = outcome.stopped
      ? 'was stopped on'
      : outcome.unfinished
        ? 'did NOT FINISH'
        : outcome.ok
          ? 'finished'
          : 'FAILED'
    const passedOn = handed.length
      ? ` Their result was handed on to ${handed.join(' and ')} as a new task (a hand-off rule).`
      : ''
    if (this.forCeo(task)) {
      const what =
        task.source === 'delegated'
          ? 'the task you delegated'
          : 'the hand-off that followed a task you delegated'
      if (outcome.stopped) {
        const line = `${source.name} ${result} ${what}, before finishing it: "${clip(task.prompt, 300)}".`
        // The CEO stopped it itself (stop_work, removing the manager): it knows. Otherwise the
        // Owner did, and the CEO is woken to say what is unfinished, so nothing is left silent.
        if (this.ceoStops.delete(source.id)) {
          this.board.deliver(CEO_ID, line)
          return
        }
        this.board.deliver(CEO_ID, `${line} Their progress: ${summary}${passedOn}`, {
          prompt: STOPPED_PROMPT,
          from: source.name,
          display: `${source.name}'s task was stopped: ${clip(task.prompt, 160)}`,
          request: task.request
        })
        return
      }
      this.emit({ type: 'visit', from: source.id, to: CEO_ID, why: 'report' })
      this.board.deliver(
        CEO_ID,
        reportText(source.name, what, clip(task.prompt, 300), summary, passedOn, outcome),
        {
          prompt: outcome.unfinished ? NOT_FINISHED_PROMPT : REPORT_PROMPT,
          from: source.name,
          display:
            `${source.name} reported back${outcome.unfinished ? ' (not finished)' : outcome.ok ? '' : ' (failed)'}: ` +
            clip(firstLine(outcome.text, 200) || task.prompt, 200),
          request: task.request
        }
      )
      return
    }
    if (task.source === 'owner')
      this.board.deliver(
        CEO_ID,
        `${source.name} ${result} the Owner's direct request "${clip(task.prompt, 200)}": ${clip(summary, 400)}${passedOn}`
      )
  }

  private nameOf(id: string): string {
    return this.agents.find((a) => a.id === id)?.name ?? id
  }

  // Held tasks whose wait is over (Board.settle): the ones that may start are queued with the
  // reports they waited for; the ones that never will are marked failed and the CEO is woken
  // (or only noted, when it stopped the work itself), so nothing is left silently waiting.
  private applySettled(settled: Settled, why: string, quiet: boolean, by: string): void {
    for (const h of settled.start) {
      const target = this.agents.find((a) => a.id === h.managerId)
      if (!target) {
        settled.cancelled.push(h, ...this.board.settle(h.request, h.entry, false, '').cancelled)
        continue
      }
      this.session(target.id).enqueue({
        prompt: h.prompt,
        source: 'delegated',
        from: h.from,
        request: h.request,
        delegation: h.entry
      })
      this.emit({ type: 'visit', from: CEO_ID, to: target.id, why: 'delegate' })
    }
    for (const h of settled.cancelled) {
      this.board.failDelegation(h.request, h.entry)
      this.todoTaskEnded(h.request, false)
      if (!this.sessions.has(CEO_ID)) continue
      const what = clip(firstLine(h.prompt, 160), 160)
      this.board.deliver(
        CEO_ID,
        `${this.nameOf(h.managerId)} did not start the task you held for them ("${what}"): ${why}. It was cancelled.`,
        quiet
          ? undefined
          : {
              prompt: NOT_STARTED_PROMPT,
              from: by,
              display: `${this.nameOf(h.managerId)} could not start: ${what}`,
              request: h.request
            }
      )
    }
  }

  private taskList(tasks: QueuedTask[]): string {
    return tasks.map((t) => `"${clip(firstLine(t.prompt, 160), 160)}"`).join('; ')
  }

  // Tasks thrown out of a queue before they ran (Clear queue, Start fresh, Remove): a
  // to-do item one was for is open again, like one whose task failed, and what one was to tell
  // the agent (a manager's report to the CEO, say) waits as a note for its next turn.
  private unqueued(id: string, tasks: QueuedTask[]): void {
    for (const t of tasks) {
      if (t.source === 'delegated') {
        this.board.failDelegation(t.request, t.delegation)
        this.applySettled(
          this.board.settle(t.request, t.delegation, false, ''),
          `its task was thrown out of ${this.nameOf(id)}'s queue`,
          false,
          this.nameOf(id)
        )
      }
      if (t.source === 'delegated' || t.from === 'To-do') this.todoTaskEnded(t.request, false)
      if (t.note) this.board.deliver(id, t.note)
    }
  }

  // Delegated work thrown away from a queue without running (Clear queue, Reset,
  // Remove): the CEO is told, so it never reports it as in motion or done.
  private droppedTasks(id: string, tasks: QueuedTask[], why: string): void {
    this.unqueued(id, tasks)
    const source = this.agents.find((a) => a.id === id)
    const mine = tasks.filter((t) => this.forCeo(t))
    if (!source || !mine.length || !this.sessions.has(CEO_ID)) return
    const one = mine.length === 1
    this.board.deliver(
      CEO_ID,
      `${source.name}'s ${one ? 'task was' : `${mine.length} tasks were`} cancelled before ` +
        `starting (${why}): ${this.taskList(mine)}. The Owner did this from the dashboard; the ` +
        'work was not done.',
      {
        prompt:
          'That is the note above. Tell the Owner in one or two plain sentences which work was ' +
          'cancelled and offer to send it out again; start nothing unless they ask.',
        from: source.name,
        display: `${source.name}'s queued ${one ? 'task was' : 'tasks were'} cancelled (${why})`,
        request: mine[0].request
      }
    )
  }

  // ---- The plan's usage limit ----

  private rateLimit(id: string, info: RateLimit): void {
    if (info.status === 'rejected') this.holdForLimit(id, info.resetsAt ?? null)
    else this.releaseLimit()
  }

  // Claude refused a request because the plan's usage limit is reached: every queue is held
  // until the limit resets (or Claude allows a request again), with one notification. Running
  // tasks end on their own; the Owner can still resume a queue to try sooner.
  private holdForLimit(id: string, resetsAt: number | null): void {
    const until = resetsAt ? resetsAt * 1000 : null
    const reason = until ? `${LIMIT_REACHED} until ${timeText(until)}` : LIMIT_REACHED
    const fresh = !this.runtime.limit
    this.runtime = { ...this.runtime, limit: { until, reason } }
    this.saveRuntime()
    for (const s of this.sessions.values()) s.hold(reason)
    this.armLimit()
    if (!fresh) return
    const text = `${reason}. Nothing new starts until then; resume a queue to try sooner.`
    this.sessions.get(id)?.notice(text)
    this.emit({ agentId: id, type: 'budget_stop', text })
    this.addAwayItem({
      kind: 'budget',
      id: randomUUID(),
      ts: Date.now(),
      agentId: id,
      agentName: this.agents.find((a) => a.id === id)?.name ?? id,
      text
    })
  }

  private armLimit(): void {
    if (this.limitTimer) clearTimeout(this.limitTimer)
    this.limitTimer = null
    const until = this.runtime.limit?.until
    if (until === null || until === undefined) return
    const wait = Math.min(Math.max(until - Date.now(), 0), 2 ** 31 - 1)
    this.limitTimer = setTimeout(() => this.releaseLimit(), wait)
  }

  private releaseLimit(): void {
    if (this.limitTimer) clearTimeout(this.limitTimer)
    this.limitTimer = null
    const limit = this.runtime.limit
    if (!limit) return
    this.runtime = { ...this.runtime, limit: null }
    this.saveRuntime()
    for (const s of this.sessions.values()) s.release(limit.reason)
  }

  // ---- Plan only ----

  // Asks Claude how this computer is signed in (the sign-in notice and the periodic check
  // call this); queues held for the plan go on once it is fine.
  async checkPlan(): Promise<AccountCheck> {
    const result = await refreshPlan()
    if (!planBlock()) this.resumePlanPauses()
    return result
  }

  resumePlanPauses(): void {
    for (const s of this.sessions.values()) s.resumePlanPause()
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
      const digest: AwayDigest = {
        since: away.since ?? Date.now(),
        until: Date.now(),
        items: away.items,
        headline: away.items.length ? undefined : null
      }
      this.runtime.away = { on: false, since: null, items: [], digest }
      if (away.items.length) void this.headline(digest)
    }
    this.publishAway()
  }

  // The CEO sums the digest up for the Owner, once it has been shown; one short model call.
  private async headline(digest: AwayDigest): Promise<void> {
    const lines = digest.items.map((i) => {
      switch (i.kind) {
        case 'task':
          return `- ${i.agentName} ${i.ok ? 'finished' : 'failed'} the task${i.task ? ` "${i.task}"` : ''}: ${clip(i.text, 300)}`
        case 'denied':
          return `- ${i.agentName} wanted to use ${i.toolName} (${clip(i.summary, 120)}) but it was denied because the Owner was away`
        case 'budget':
          return `- ${i.agentName}: ${clip(i.text, 200)}`
        case 'handoff':
          return `- ${i.text}`
      }
    })
    const text = await this.ceoSays(
      'The Owner was away and is back. This is what happened in the crew while they were out:\n' +
        `${lines.join('\n')}\n\nSum it up for them in one or two plain sentences: what got done, ` +
        'what was turned down and may need their approval now, and anything that needs their ' +
        'attention. No preamble, no tools.'
    )
    const current = this.runtime.away.digest
    if (!current || current.since !== digest.since) return
    this.runtime.away = { ...this.runtime.away, digest: { ...current, headline: text } }
    this.publishAway()
  }

  // One short answer from the CEO, without tools, once it is free (it may be mid-report);
  // null when it can't be had.
  private ceoSays(prompt: string): Promise<string | null> {
    const ceo = this.sessions.get(CEO_ID)
    return ceo ? ceo.ask(prompt, CEO_SAYS_WAIT_MS) : Promise.resolve(null)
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
        `While the Owner was away, a request to use ${item.toolName} was denied` +
        `${item.agentName === agent.name ? '' : ` (asked by ${item.agentName})`}:\n` +
        `${clip(item.summary, 2000)}\n\n` +
        'The Owner has now approved it. Do that step now, finish whatever depended on it, and summarize.',
      source: 'approved',
      from: 'Owner (approved after away mode)',
      // It continues the conversation it was denied in, so the agent remembers what it was doing,
      // whatever ran since (older digests didn't record it: the Owner's last conversation).
      ...(item.sessionId ? { resumeId: item.sessionId } : { followUp: true }),
      grant: { toolName: item.toolName, key: item.key ?? item.summary }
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

  prStatus(id: string): Promise<PrStatus | null> {
    return pullRequestStatus(this.repoAgent(id).workdir)
  }

  // "Ask them to address it": the review feedback and failing checks go to the teammate as a task.
  async fixPr(id: string): Promise<number> {
    const a = this.repoAgent(id)
    const pr = await pullRequestStatus(a.workdir)
    if (!pr) throw new Error('There is no pull request for this branch yet')
    const failing = pr.checks.filter((c) => c.state === 'fail')
    if (!pr.feedback.length && !failing.length)
      throw new Error('There is no feedback or failing check to address')
    const notes = [
      ...pr.feedback.map(
        (f) => `- ${f.author}${f.where ? ` on ${f.where}` : ''}: ${clip(f.body, 1500)}`
      ),
      ...failing.map((c) => `- The check "${c.name}" fails${c.url ? ` (${c.url})` : ''}`)
    ].join('\n')
    return this.session(a.id).enqueue({
      prompt:
        `Address the feedback on your pull request #${pr.number} ("${pr.title}", ${pr.url}):\n\n` +
        `${clip(notes, 12000)}\n\n` +
        'Make the changes in your folder and save a checkpoint (git commit). Do not push: the ' +
        'Owner uploads it. Then summarise what you changed for each point.',
      source: 'owner',
      display: `Address the feedback on pull request #${pr.number}`
    })
  }

  async mergePr(id: string): Promise<CommandOutput> {
    const a = this.repoAgent(id)
    const pr = await pullRequestStatus(a.workdir)
    if (!pr || pr.state !== 'OPEN') throw new Error('There is no open pull request to merge')
    return mergePullRequest(a.workdir, pr.number)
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

  // The managers report one by one, then the CEO sums it up for the Owner (the headline).
  async startBriefing(): Promise<void> {
    if (this.briefing && !this.briefing.finishedAt) throw new Error('A briefing is already running')
    const card = (a: StoredAgent): BriefingUpdate => ({
      agentId: a.id,
      name: a.name,
      accent: a.accent,
      look: a.look,
      skin: a.skin ?? 0,
      status: 'waiting',
      text: ''
    })
    const ceo = this.agents.find(isCeo)
    const briefing: Briefing = {
      id: randomUUID(),
      startedAt: Date.now(),
      finishedAt: null,
      updates: this.managers().map(card),
      headline: ceo ? card(ceo) : null
    }
    const publish = (): void => {
      this.briefing = {
        ...briefing,
        updates: briefing.updates.map((u) => ({ ...u })),
        headline: briefing.headline && { ...briefing.headline }
      }
      this.emit({ type: 'briefing', briefing: this.briefing })
      // Written at every step, so a briefing cut short by quitting keeps what it had.
      try {
        writeJson(this.briefingFile, this.briefing)
      } catch (err) {
        console.warn('Could not save the briefing', err)
      }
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
    if (briefing.headline) {
      briefing.headline.status = 'speaking'
      publish()
      const said = briefing.updates.map((u) => `${u.name}: ${clip(u.text, 1500)}`).join('\n')
      briefing.headline.text =
        (briefing.updates.length
          ? await this.ceoSays(
              `Daily briefing. Your managers just gave their updates:\n${said}\n\nSum them up for ` +
                'the Owner in two plain sentences: what got done, what is in progress, and ' +
                'any decisions or approvals they need to give. No preamble, no tools.'
            )
          : null) ??
        (briefing.updates.length
          ? "I couldn't write a summary this time; the team's updates are below."
          : 'No managers to report yet; hire some with + Agent or Import.')
      briefing.headline.status = 'done'
      publish()
    }
    briefing.finishedAt = Date.now()
    publish()
  }

  stop(id: string): void {
    this.session(id).stop()
  }

  // Start fresh: the conversation so far is set aside in History, not thrown away.
  reset(id: string): void {
    const past = this.setAside(id)
    this.session(id).resetSession()
    if (past) this.keepPast(id, past)
    this.emitRoster()
  }

  // ---- History: past conversations, per teammate (history.json) ----

  // The conversation a teammate is in now, as a History entry; null when nothing was asked yet.
  private setAside(id: string): StoredPast | null {
    const { sessionId, model, log, totals } = this.session(id).persist()
    const tasks = log.flatMap((e) => (e.kind === 'task' ? [e] : []))
    if (!tasks.length) return null
    return {
      id: randomUUID(),
      title: firstLine(tasks[0].text, 80),
      startedAt: log[0].ts,
      endedAt: log[log.length - 1].ts,
      tasks: tasks.length,
      log,
      sessionId,
      model: model ?? null,
      totals
    }
  }

  private keepPast(id: string, past: StoredPast): void {
    // ponytail: the oldest are dropped past MAX_PAST per teammate; archive to files if that hurts.
    this.past[id] = [past, ...(this.past[id] ?? [])].slice(0, MAX_PAST)
    this.savePast()
  }

  private savePast(): void {
    if (this.frozen) return
    mkdirSync(this.dir, { recursive: true })
    writeJson(this.pastFile, this.past)
  }

  private loadPast(): void {
    try {
      const stored = existsSync(this.pastFile)
        ? JSON.parse(readFileSync(this.pastFile, 'utf8'))
        : null
      this.past = stored && typeof stored === 'object' ? stored : {}
    } catch (err) {
      console.warn(`Could not read ${this.pastFile}`, err)
      this.past = {}
    }
  }

  // Newest first. With a query: those whose title or any message contains it.
  history(id: string, query = ''): PastSummary[] {
    const q = query.trim().toLowerCase()
    const summary = ({ id, title, startedAt, endedAt, tasks }: StoredPast): PastSummary => ({
      id,
      title,
      startedAt,
      endedAt,
      tasks
    })
    return (this.past[id] ?? []).flatMap((p) => {
      if (!q || p.title.toLowerCase().includes(q)) return [summary(p)]
      for (const e of p.log) {
        const text = e.kind === 'result' ? e.result.text : 'text' in e ? e.text : ''
        const at = text.toLowerCase().indexOf(q)
        if (at >= 0)
          return [{ ...summary(p), snippet: clip(text.slice(Math.max(0, at - 30)), 120) }]
      }
      return []
    })
  }

  // Every teammate's conversations (their current one and those in History) that contain the
  // query, newest first: a search across the crew.
  searchConversations(query: string): ConversationHit[] {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    const hits: ConversationHit[] = []
    for (const a of this.agents) {
      const who = { agentId: a.id, agentName: a.name }
      const log = this.session(a.id).snapshot().log
      for (const e of log) {
        const text = e.kind === 'result' ? e.result.text : 'text' in e ? e.text : ''
        const at = text.toLowerCase().indexOf(q)
        if (at < 0) continue
        const first = log.find((x) => x.kind === 'task')
        hits.push({
          ...who,
          id: CURRENT_CONVERSATION,
          title: clip(first && 'text' in first ? first.text : 'Current conversation', 80),
          startedAt: log[0]?.ts ?? Date.now(),
          endedAt: log[log.length - 1]?.ts ?? Date.now(),
          tasks: log.filter((x) => x.kind === 'task').length,
          snippet: clip(text.slice(Math.max(0, at - 30)), 120)
        })
        break
      }
      for (const p of this.history(a.id, q)) hits.push({ ...who, ...p })
    }
    return hits.sort((x, y) => y.endedAt - x.endedAt).slice(0, 100)
  }

  pastConversation(id: string, pastId: string): PastConversation {
    if (pastId === CURRENT_CONVERSATION) {
      const log = this.session(id).snapshot().log
      return {
        id: CURRENT_CONVERSATION,
        title: 'Current conversation',
        startedAt: log[0]?.ts ?? Date.now(),
        endedAt: log[log.length - 1]?.ts ?? Date.now(),
        tasks: log.filter((x) => x.kind === 'task').length,
        log
      }
    }
    const p = (this.past[id] ?? []).find((x) => x.id === pastId)
    if (!p) throw new Error('That conversation is gone')
    const { id: _id, title, startedAt, endedAt, tasks, log } = p
    return { id: _id, title, startedAt, endedAt, tasks, log }
  }

  // Picks a past conversation up again; the current one takes its place in History.
  resumeConversation(id: string, pastId: string): void {
    const p = (this.past[id] ?? []).find((x) => x.id === pastId)
    if (!p) throw new Error('That conversation is gone')
    const current = this.setAside(id)
    this.session(id).resetSession(p)
    this.past[id] = this.past[id].filter((x) => x.id !== pastId)
    if (current) this.keepPast(id, current)
    else this.savePast()
    this.emitRoster()
  }

  removeConversation(id: string, pastId: string): void {
    this.past[id] = (this.past[id] ?? []).filter((x) => x.id !== pastId)
    this.savePast()
  }

  // The Owner wants a teammate's plan changed before it starts.
  revisePlan(id: string, requestId: string, note: string): void {
    const text = String(note ?? '')
      .trim()
      .slice(0, 2000)
    if (!text) throw new Error('Say what should change')
    this.session(id).revisePlan(requestId, text)
  }

  // With "always" and a rule, the rule is saved for the agent and applies from now on.
  // The Owner's picks for a teammate's question.
  answer(id: string, requestId: string, answers: Record<string, string>): void {
    this.session(id).answer(requestId, answers)
  }

  respond(
    id: string,
    requestId: string,
    decision: PermissionDecision,
    rule?: RuleSuggestion | null
  ): void {
    const session = this.session(id)
    // Settled meanwhile (stopped, away mode, answered elsewhere): nothing to save or answer.
    const request = session.request(requestId)
    if (!request) return
    // "Always" saves a standing rule the Owner can see in Config: the one they edited, else
    // the one suggested for the request.
    const chosen = decision === 'always' ? (rule?.tool ? rule : request.suggestedRule) : null
    const saved = chosen?.tool ? this.addRule(id, chosen) : undefined
    session.respond(requestId, decision, saved)
  }

  // A hand-picked folder replaces any worktree, so the agent no longer counts as on the repo.
  setWorkdir(id: string, workdir: string): void {
    if (isGuide({ id })) throw new Error(GUIDE_FIXED)
    this.session(id).setWorkdir(workdir)
    const agent = this.agents.find((a) => a.id === id)!
    agent.workdir = workdir
    agent.repo = null
    this.save()
    this.emitRoster()
  }

  // Delegation and messages find teammates by name, so no two may share one.
  private assertUniqueName(name: string, exceptId?: string): void {
    const key = name.trim().toLowerCase()
    const other = this.agents.find((a) => a.id !== exceptId && a.name.trim().toLowerCase() === key)
    if (other)
      throw new Error(`There is already a teammate called ${other.name}; pick another name`)
  }

  add(input: NewAgentInput): string {
    const name = input.name.trim().slice(0, 12)
    if (!name) throw new Error('Agent needs a name')
    this.assertUniqueName(name)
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
      look: autoLook(id, this.managers()),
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
      ([...this.agents, ...this.restingAgents()].some((a) => a.id === 'web-designer')
        ? `web-designer-${randomUUID().slice(0, 4)}`
        : 'web-designer')
    const agent: StoredAgent = {
      ...SETTING_DEFAULTS,
      ...DEMO_AGENT,
      // The exact path, so an unusual folder name can't be misread into a stray copy.
      instructions: `${DEMO_AGENT.instructions} Your folder is ${dir}; the file's full path is ${join(dir, 'index.html')}.`,
      id,
      accent: existing?.accent ?? this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0),
      look: existing?.look ?? autoLook(id, this.managers()),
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
    if (isCeo({ id })) throw new Error("The CEO can't be removed; every crew has one")
    if (isGuide({ id })) throw new Error("Guide can't be removed; it's there to help")
    const session = this.session(id)
    if (session.busy) throw new Error('Stop the agent before removing it')
    // Delegated work still queued is reported to the CEO as cancelled.
    session.clearQueue('the agent was removed')
    // Tasks held for them (delegate's `after`) never start, nor what waited for those.
    const name = this.nameOf(id)
    this.applySettled(
      { start: [], cancelled: this.board.dropHeld(id) },
      `${name} was removed from the crew`,
      false,
      name
    )
    this.sessions.delete(id)
    this.agents = this.agents.filter((a) => a.id !== id)
    if (this.runtime.schedules.some((s) => s.agentId === id))
      this.setSchedules(this.runtime.schedules.filter((s) => s.agentId !== id))
    // Their to-do items stay, for the CEO to route to someone else.
    if (this.runtime.todos.some((t) => t.agentId === id))
      this.setTodos(this.runtime.todos.map((t) => (t.agentId === id ? { ...t, agentId: null } : t)))
    if (markRemoved(this.runtime.hiring, id)) this.saveHiring()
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
      skin: a.skin ?? 0,
      extraDirs: isCeo(a) ? this.projectDirs() : (a.extraDirs ?? []),
      workdir: a.workdir,
      model: a.model,
      // A fresh conversation per task (what the Owner types continues the last); the CEO keeps
      // one per day; Guide keeps its own going.
      conversation: isCeo(a) ? 'day' : isGuide(a) ? undefined : 'task',
      access: isCeo(a) ? 'auto' : a.access,
      // Switched-off connectors and skills are deny rules like any blocked tool: a call to
      // one is refused, whatever the access mode or approval rules say.
      blockedTools: [
        ...(isCeo(a) ? [] : a.blockedTools),
        ...(a.blockedConnectors ?? []).map((n) => `mcp__${connectorToolName(n)}`),
        ...(isCeo(a) ? [] : (a.blockedSkills ?? [])).map((n) => `Skill(${n})`)
      ],
      staff: isCeo(a) ? [] : a.staff,
      persona: persona(a, isCeo(a) ? this.projectDirs() : []),
      rules: policyOf(a).rules,
      ...(isGuide(a) && {
        tools: [],
        guide: {
          prompt: () => guidePrompt(this.guideState()),
          server: () => pointServer((target, name) => this.point(target, name)),
          tool: GUIDE_TOOL
        }
      })
    }
  }

  // ---- Guide ----

  // What Guide is told about the Owner's situation, read fresh for each question.
  private guideState(): Parameters<typeof guidePrompt>[0] {
    const snaps = this.agentSnapshots()
    return {
      crewName: this.host.name(),
      roster: snaps
        .filter((s) => !isGuide(s.agent))
        .flatMap((s) => [
          s.agent,
          ...s.staff.map((p) => s.subagents.find((x) => x.id === p.id) ?? p)
        ])
        .map((a) => ({
          name: a.name,
          role: a.role,
          status: a.status,
          queued: a.queued,
          ceo: isCeo(a)
        })),
      approvals: snaps.reduce((n, s) => n + s.permissions.length, 0),
      away: this.runtime.away.on,
      tourDone: loadTour().done,
      platform: process.platform
    }
  }

  // point_at: tells the dashboard to highlight one of the allowed targets; nothing else.
  private point(target: string, name?: string): string {
    if (target !== 'roster row') {
      this.emit({ type: 'point', target })
      return `Highlighted the ${target} for a few seconds.`
    }
    const key = name?.toLowerCase().replace(/^the /, '') ?? ''
    const who = this.agents.find((a) => a.name.toLowerCase() === key || a.id === key)
    if (!who) return `No teammate called "${name ?? ''}" in the crew list.`
    this.emit({ type: 'point', target, agent: who.id })
    return `Highlighted ${who.name} in the crew list for a few seconds.`
  }

  private start(a: StoredAgent, restored?: StoredSession): void {
    const id = a.id
    this.sessions.set(
      id,
      new AgentSession(
        this.config(a),
        (event) => this.emit({ agentId: id, ...event }),
        // Guide gets no crew board: no crew tools, notes or messages.
        isGuide(a) ? undefined : this.board.forAgent(id),
        {
          away: () => this.runtime.away.on,
          planBlock: () => planBlock(),
          planReady: () => planReady(),
          changed: () => this.scheduleSave(),
          taskEnded: (task, outcome) => this.taskEnded(id, task, outcome),
          dropped: (tasks, why) => this.droppedTasks(id, tasks, why),
          denied: (toolName, summary, agentName, key, sessionId) =>
            this.addAwayItem({
              kind: 'denied',
              id: randomUUID(),
              ts: Date.now(),
              agentId: id,
              agentName,
              toolName,
              summary: clip(summary, 2000),
              key,
              sessionId,
              approved: false
            }),
          rateLimit: (info) => this.rateLimit(id, info),
          // The CEO and Guide never wait for a slot: their turns are short.
          ...(!isCeo(a) &&
            !isGuide(a) && {
              runSlot: (signal, waiting) => this.runSlot(signal, waiting)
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

  // ---- Run slots: at most N managers work at once ----

  private slotsUsed = 0
  private slotWaiters: { grant: () => void; signal: AbortSignal }[] = []

  private runSlot(signal: AbortSignal, waiting: () => void): Promise<() => void> {
    return new Promise((resolve) => {
      const grant = (): void => {
        this.slotsUsed++
        let released = false
        resolve(() => {
          if (released) return
          released = true
          this.slotsUsed--
          this.nextSlot()
        })
      }
      if (this.slotsUsed < this.runtime.slots) return grant()
      const waiter = { grant, signal }
      this.slotWaiters.push(waiter)
      waiting()
      // Stopped while waiting: it gives up its place and holds no slot.
      signal.addEventListener(
        'abort',
        () => {
          this.slotWaiters = this.slotWaiters.filter((w) => w !== waiter)
          resolve(() => undefined)
        },
        { once: true }
      )
    })
  }

  private nextSlot(): void {
    while (this.slotsUsed < this.runtime.slots && this.slotWaiters.length) {
      const next = this.slotWaiters.shift()!
      if (!next.signal.aborted) next.grant()
    }
  }

  setSlots(n: number): void {
    const slots = Math.floor(Number(n))
    if (!Number.isFinite(slots) || slots < 1 || slots > MAX_SLOTS)
      throw new Error(`Between 1 and ${MAX_SLOTS} managers at once`)
    this.runtime = { ...this.runtime, slots }
    this.saveRuntime()
    this.emit({ type: 'slots', slots })
    this.nextSlot()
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
      mkdirSync(this.dir, { recursive: true })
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
      mkdirSync(this.dir, { recursive: true })
      writeJson(this.runtimeFile, this.runtime)
    } catch (err) {
      console.warn('Could not save runtime state', err)
    }
  }

  private loadRuntime(): void {
    try {
      if (!existsSync(this.runtimeFile)) return
      const stored = JSON.parse(readFileSync(this.runtimeFile, 'utf8')) as Partial<Runtime>
      const limit = stored.limit
      this.runtime = {
        away: { ...this.runtime.away, ...stored.away },
        handoffs: Array.isArray(stored.handoffs) ? stored.handoffs : [],
        repos: Array.isArray(stored.repos) ? stored.repos : [],
        limit:
          limit && typeof limit.reason === 'string'
            ? { until: typeof limit.until === 'number' ? limit.until : null, reason: limit.reason }
            : null,
        autoBriefing: stored.autoBriefing !== false,
        project: storedProject(stored.project),
        hiring: cleanHiring(stored.hiring),
        slots:
          Number.isInteger(stored.slots) && stored.slots! >= 1 && stored.slots! <= MAX_SLOTS
            ? stored.slots!
            : DEFAULT_SLOTS,
        schedules: Array.isArray(stored.schedules) ? stored.schedules : [],
        trophies: Array.isArray(stored.trophies)
          ? stored.trophies.filter((t) => typeof t === 'string')
          : [],
        todos: Array.isArray(stored.todos) ? stored.todos : [],
        rev: Number(stored.rev) || 0
      }
      // A digest saved while its headline was still being written (or by an older version)
      // has none; an undefined headline would read as "still writing".
      const digest = this.runtime.away.digest
      if (digest && digest.headline === undefined)
        this.runtime.away = { ...this.runtime.away, digest: { ...digest, headline: null } }
    } catch (err) {
      console.warn(`Could not read ${this.runtimeFile}`, err)
      // Unreadable, so nothing says which roster updates ran: the move to Auto is not repeated
      // (see load). The CEO's budget step is: it only touches a CEO still on the old budget.
      this.runtime.rev = 1
    }
  }

  private emitRoster(): void {
    // The CEO also works in the managers' project folders, which a roster change can change.
    const ceo = this.agents.find(isCeo)
    if (ceo) this.sessions.get(CEO_ID)?.applyConfig(this.config(ceo))
    this.emit({ type: 'roster', agents: this.agentSnapshots() })
  }

  // Where the crew's project lives, for the CEO's own small jobs: each manager's repo, or the
  // folder picked for them. Never a manager's worktree or the folder the app made for them.
  private projectDirs(): string[] {
    return [
      ...new Set(
        this.managers().flatMap(
          (m) => m.repo ?? (m.workdir !== this.defaultWorkdir(m.id) ? m.workdir : [])
        )
      )
    ]
  }

  private defaultWorkdir(id: string): string {
    return is.dev ? resolve('sandbox', id) : join(app.getPath('userData'), 'workspaces', id)
  }

  private load(): StoredAgent[] {
    const crew: StoredAgent[] = [
      this.ceoAgent(),
      this.guideAgent(),
      ...DEFAULT_CREW.map((a) => ({
        ...a,
        ...SETTING_DEFAULTS,
        workdir: this.defaultWorkdir(a.id)
      }))
    ]
    if (existsSync(this.file)) {
      let raw = ''
      try {
        raw = readFileSync(this.file, 'utf8')
        const stored = JSON.parse(raw) as StoredAgent[]
        if (!Array.isArray(stored)) throw new Error('not a list of agents')
        if (stored.length) {
          this.ownCeoFolder(stored)
          // Once per crew: teammates saved on "Ask first", the old default, move to Auto, the
          // new one. Other picks are kept, and Guide never changes.
          if (this.runtime.rev < 1) {
            const asking = stored.filter((a) => a.access === 'default' && !isGuide(a))
            for (const a of asking) a.access = 'auto'
            if (asking.length) writeJson(this.file, stored)
            this.runtime.rev = 1
            this.saveRuntime()
          }
          // (Revision 2 once moved the CEO's old budget; budgets no longer exist.)
          if (this.runtime.rev < 2) {
            this.runtime.rev = 2
            this.saveRuntime()
          }
          // A crew saved before the CEO was an agent gets one, written first in the roster
          // file with the other agents' data left exactly as it was.
          if (!stored.some(isCeo)) writeJson(this.file, [this.ceoAgent(), ...stored])
          // Crews saved before Guide existed get one too, after the CEO, the same way.
          if (!stored.some(isGuide))
            writeJson(
              this.file,
              this.withGuide(stored.some(isCeo) ? stored : [this.ceoAgent(), ...stored])
            )
          // Guide's stored settings never count: a fresh copy goes in (see withGuide).
          const agents = this.withGuide(
            this.withCeo(
              withLooks(
                stored.filter((a) => !isGuide(a)).map((a) => ({ ...SETTING_DEFAULTS, ...a }))
              )
            )
          )
          return agents
        }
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
    // A new crew starts on Auto and the CEO's new budget already: nothing to move over.
    this.runtime.rev = 2
    this.saveRuntime()
    return crew
  }

  private save(): void {
    mkdirSync(this.dir, { recursive: true })
    writeJson(this.file, this.agents)
  }

  // The CEO's folder is its crew's own, so its Project notes are too.
  private ceoAgent(): StoredAgent {
    return { ...CEO_AGENT, workdir: this.defaultWorkdir(`${CEO_ID}-${basename(this.dir)}`) }
  }

  // A CEO saved with another folder (the one every crew's CEO used to share, or that of the
  // crew which made this one) moves to its own. Project notes in the old shared folder are
  // copied along; that folder is left as it is.
  private ownCeoFolder(stored: StoredAgent[]): void {
    const ceo = stored.find(isCeo)
    const own = this.ceoAgent().workdir
    if (!ceo || ceo.workdir === own) return
    const notes = join(this.defaultWorkdir(CEO_ID), 'CLAUDE.md')
    if (ceo.workdir === dirname(notes) && existsSync(notes)) {
      mkdirSync(own, { recursive: true })
      if (!existsSync(join(own, 'CLAUDE.md'))) copyFileSync(notes, join(own, 'CLAUDE.md'))
    }
    ceo.workdir = own
    writeJson(this.file, stored)
  }

  // Guide's settings never change, so a fresh copy replaces whatever was stored.
  private guideAgent(): StoredAgent {
    return { ...GUIDE_AGENT, workdir: join(app.getPath('userData'), 'guide') }
  }

  // The roster with Guide right after the CEO.
  private withGuide(agents: StoredAgent[]): StoredAgent[] {
    const rest = agents.filter((a) => !isGuide(a))
    const at = rest.findIndex(isCeo) + 1
    return [...rest.slice(0, at), this.guideAgent(), ...rest.slice(at)]
  }

  // The roster with the CEO first (added when a saved crew has none; see load).
  private withCeo(agents: StoredAgent[]): StoredAgent[] {
    const at = agents.findIndex(isCeo)
    if (at < 0) return [this.ceoAgent(), ...agents]
    if (at > 0) agents.unshift(...agents.splice(at, 1))
    return agents
  }
}

export function isTeam(value: string): value is TeamId {
  return TEAMS.some((t) => t.id === value)
}

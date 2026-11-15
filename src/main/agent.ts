import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { STAFF_ASK_RULE } from './ask'
import { attachmentsDir, imagePrompt } from './attachments'
import { claudeBinary } from './claudeBinary'
import type {
  AgentDefinition,
  McpServerConfig,
  PermissionResult,
  Query,
  SDKMessage
} from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentEvent,
  AgentInfo,
  AccessMode,
  AgentSnapshot,
  AgentUsage,
  ApprovalRule,
  ChecklistItem,
  Effort,
  AgentStatus,
  HandoffSpec,
  ToolRef,
  LogEntry,
  LookId,
  PermissionDecision,
  PermissionRequest,
  QueuedItem,
  RateLimit,
  StaffMember,
  TaskResult,
  TeamId,
  Usage
} from '../shared/types'
import { PAUSED_BUDGET, PAUSED_PLAN, PAUSED_RESTART, PAUSED_STOP } from '../shared/types'
import { cap, describe } from '../shared/describe'
import type { Coordination } from './board'
import {
  addUsage,
  dayKey,
  describeRule,
  emptyAgentUsage,
  matchRule,
  rollDay,
  suggestRule
} from './policy'

interface PendingPermission {
  request: PermissionRequest
  resolve: (result: PermissionResult) => void
  askerKey?: string
  // The SDK's abort signal for the request and the listener answering it, removed on settle.
  signal: AbortSignal
  onAbort: () => void
}

export interface AgentConfig {
  id: string
  name: string
  role: string
  persona: string
  workdir: string
  team: TeamId
  accent: number
  look: LookId
  skin: number
  // Other folders it may also read and change (see AgentSettings.extraDirs).
  extraDirs: string[]
  model: string | null
  // Which conversation a task continues: 'task' starts each one fresh (what the Owner types continues
  // the last), 'day' keeps one for the local day; absent, every task continues the last one.
  conversation?: 'task' | 'day'
  access: AccessMode
  blockedTools: string[]
  // The built-in tools the session may use; absent means Claude Code's usual set.
  tools?: string[]
  staff: StaffMember[]
  rules: ApprovalRule[]
  // Guide only (see guide.ts): its own system prompt, built per task, and the point_at server
  // instead of Claude Code's prompt, settings and the crew tools; decide() allows nothing else.
  guide?: { prompt: () => string; server: () => Promise<McpServerConfig>; tool: string }
}

export type SessionSnapshot = Omit<AgentSnapshot, 'settings' | 'policy'>

// A task waiting to run (or running), with where it came from and what follows it.
// 'owner': sent by the Owner from the dashboard. 'delegated': handed out by the CEO.
export interface QueuedTask {
  prompt: string
  effort?: Effort
  // A model picked for this task alone; the agent's own setting otherwise.
  model?: string
  source?: 'owner' | 'delegated' | 'handoff' | 'dm' | 'approved'
  // Shown instead of "You" on the task bubble, e.g. "Hand-off from Ada".
  from?: string
  // Shown in the task bubble instead of the prompt, when the prompt is the app's own wording
  // (a wake-up to read a note) rather than something a person wrote.
  display?: string
  // The Owner's request to the CEO this task belongs to: set on the CEO's own tasks, on the
  // tasks it delegates for them and on the wake-ups that report the results back.
  request?: string
  // A one-off hand-off chosen when the task was sent.
  handoff?: HandoffSpec | null
  // Hand-off chains: every task in a chain shares the id; depth counts hand-offs so far.
  chain?: { id: string; depth: number }
  // A one-shot approval for an action the Owner approved after it was denied in away mode.
  grant?: { toolName: string; key: string }
  // Interrupted by an app restart; resumed with a note to continue.
  resumed?: boolean
  // The app's own follow-up (see needsAskRetry): no task bubble, and never answered with another.
  hidden?: boolean
  // What the Owner typed: continues the Owner's last conversation with this teammate instead of
  // starting a fresh one.
  followUp?: boolean
  // The conversation this task continues, whatever else ran since: the one it started itself
  // (set when it starts, so a restart carries on in it), or the one an Approve now was denied in.
  resumeId?: string
  // Plan first: the teammate may only read and plan until the Owner approves its plan.
  plan?: boolean
  // Names the task while it waits in the queue (see removeQueued and friends).
  qid?: string
  // The message a wake-up carries in its prompt: if the task is thrown out of the queue before
  // it runs, this still reaches the agent, as a note for its next turn.
  note?: string
  // Its bubble is already in the chat: a task held back after it began isn't shown twice.
  shown?: boolean
  // For a delegated task: its entry on the board's delegation list, marked failed if the task
  // fails, is stopped or is thrown out of the queue (see Board.failDelegation).
  delegation?: string
}

// What survives an app restart.
export interface StoredSession {
  sessionId: string | null
  // The local day the conversation started (see AgentConfig.conversation).
  sessionDay?: string | null
  // The conversation of the Owner's own last task, which what they type next continues.
  ownerSessionId?: string | null
  // How full that conversation's context was after its last reply.
  context?: { used: number; window: number } | null
  model?: string | null
  log: LogEntry[]
  queue: QueuedTask[]
  current: QueuedTask | null
  paused: string | null
  usage: AgentUsage
  totals: SessionTotals | null
  checklist?: ChecklistItem[]
}

// The SDK's running totals for one session: results report them cumulatively across resumes.
interface SessionTotals {
  sessionId: string
  costUsd: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export interface TaskOutcome {
  ok: boolean
  text: string
  // The task's usage, when it ended with a result.
  usage?: Usage
  // Stopped by hand (Stop, Send now, the CEO's stop_work) rather than finished or failed.
  stopped?: boolean
  // Ended while this was still running in the background (it outlasted the wait limit, or the
  // session ended first): the report says NOT FINISHED rather than finished.
  unfinished?: string
  // The turn used AskUserQuestion at least once.
  asked?: boolean
}

// What the session needs from the crew around it.
export interface SessionHooks {
  away(): boolean
  // Why no task may start (not on a Claude plan), null when it may; undefined while the first
  // account check is still running.
  planBlock(): string | null | undefined
  // Resolves once the first account check is done.
  planReady(): Promise<void>
  // Something worth persisting changed.
  changed(): void
  taskEnded(task: QueuedTask, outcome: TaskOutcome): void
  // Queued tasks thrown away without running (the queue was cleared, the session reset or
  // the agent removed).
  dropped(tasks: QueuedTask[], why: string): void
  // A request denied because the Owner is away.
  // A request denied because the Owner is away; `key` is what its "Approve now" grant must match.
  // `sessionId` is the conversation it was denied in, which Approve now continues.
  denied(
    toolName: string,
    summary: string,
    agentName: string,
    key: string,
    sessionId: string | null
  ): void
  // The plan's usage limit was reached (status 'rejected') or is fine again.
  rateLimit(info: RateLimit): void
  // One of the crew's run slots (at most N managers work at once): resolves with its release
  // once one is free; `waiting` is called first if it has to wait. Absent: no limit.
  runSlot?(signal: AbortSignal, waiting: () => void): Promise<() => void>
}

export { PAUSED_RESTART }

// Whether a queue held by a restart can carry on without the Owner: every task in it is work
// the CEO delegated for a request the Owner already made. Anything else (what the Owner or a
// teammate typed, a hand-off, an approved action) waits for the Owner to resume it.
export const resumesAlone = (queue: Pick<QueuedTask, 'source'>[]): boolean =>
  queue.length > 0 && queue.every((t) => t.source === 'delegated')

// The conversation a task continues, or undefined for a fresh one. A task that names its own
// (one restarted after it began, or an Approve now) goes back to it; what the Owner types continues
// their last; otherwise it is as the member's conversation setting says. Other work that ran
// in between (a DM, a delegated task) doesn't move the Owner's chat or an Approve now elsewhere.
export function resumeFor(
  task: Pick<QueuedTask, 'resumeId' | 'followUp'>,
  config: Pick<AgentConfig, 'conversation'>,
  last: { sessionId: string | null; sessionDay: string | null; ownerSessionId: string | null },
  today = dayKey()
): string | undefined {
  if (task.resumeId) return task.resumeId
  if (task.followUp) return last.ownerSessionId ?? last.sessionId ?? undefined
  if (!config.conversation) return last.sessionId ?? undefined
  if (config.conversation === 'day' && last.sessionDay === today) return last.sessionId ?? undefined
  return undefined
}

const SLOT_WAIT = 'Waiting for a run slot'
// A spawn tool's placeholder result when its subagent carries on in the background.
const BACKGROUNDED = /running in the background/i
const LOG_KEEP = 300
const STREAM_EVERY_MS = 60
const MAX_CHECKLIST = 30
// How long a task may wait on commands left running in the background before it ends as NOT
// FINISHED, and how often the wait on the roster is refreshed. The environment overrides are
// for tests.
const BG_LIMIT_MS = Number(process.env.CREW_BG_LIMIT_MS) || 45 * 60_000
const BG_TICK_MS = Number(process.env.CREW_BG_TICK_MS) || 15_000
const CHECKLIST_NUDGE_AT = 3
// Managers' commands run with CREW_TEST=1, so an app a manager launches to test a change opens
// without taking the Owner's keyboard (src/main/testMode.ts). To show the Owner the app, a
// manager gives them the command with a Run button instead (src/main/commands.ts), which runs
// with the app's own environment and no CREW_TEST; the manager persona says so.
function managerBinary(): ReturnType<typeof claudeBinary> {
  const bin = claudeBinary()
  return { ...bin, env: { ...bin.env, CREW_TEST: '1' } }
}
// How a teammate in plan mode presents its plan: a request for the Owner's go-ahead.
const PLAN_TOOL = 'ExitPlanMode'
const AWAY_QUESTION_MESSAGE =
  'The Owner is away and cannot answer right now. Pick the most sensible option yourself, say ' +
  'which one you picked and why, and carry on.'

// The first option of each question: what "go with the suggestion" means for a question.
function suggestedAnswers(input: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  const questions = Array.isArray(input.questions)
    ? (input.questions as { question?: unknown; options?: { label?: unknown }[] }[])
    : []
  for (const q of questions) {
    const label = q.options?.[0]?.label
    if (typeof q.question === 'string' && typeof label === 'string') out[q.question] = label
  }
  return out
}

const AWAY_MESSAGE =
  "The Owner is away and can't approve this right now, so it was denied. Don't retry it or look " +
  "for a workaround: skip this step, note in your final summary that it needs the Owner's " +
  'approval, and carry on with the rest of the task.'
const RESUME_NOTE =
  'The Claude Crew app restarted while you were working on the task below. Check what you ' +
  'already did and continue where you left off. Anything you left running in the background ' +
  'was stopped by the restart: run it again if you still need its result.\n\nTask: '

interface Subagent {
  info: AgentInfo
  taskId?: string
  backgrounded: boolean
  finished: boolean
}

const SPAWN_TOOLS = new Set(['Task', 'Agent'])
const SUBAGENT_TEAMS: Record<string, TeamId> = { Explore: 'research', Plan: 'product' }
const SUBAGENT_NAMES: Record<string, string> = { Explore: 'Explorer', Plan: 'Planner' }
const SUB_LINGER_MS = 2500
const CREW_TOOLS = 'mcp__crew'
// The CEO removing a teammate: the one crew tool that always waits for the Owner's OK.
export const REMOVE_TOOL = 'mcp__crew__remove_teammate'
const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'TodoWrite']

function staffAccent(key: string): number {
  return [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 997, 7)
}
const BRIEFING_PROMPT =
  'Daily briefing with the CEO and the Owner. Give a one or two sentence standup update in plain text: ' +
  'what you have done, what is in progress, and any blockers or decisions you need from the ' +
  'Owner. Do not use any tools.'
const ASK_TIMEOUT_MS = 3 * 60 * 1000
const ASK_POLL_MS = 1000

function subagentName(type?: string): string {
  if (!type || type === 'general-purpose') return 'Helper'
  if (SUBAGENT_NAMES[type]) return SUBAGENT_NAMES[type]
  const last = type.split(':').pop()!.replace(/[-_]+/g, ' ').trim()
  return (last.charAt(0).toUpperCase() + last.slice(1)).slice(0, 10)
}

const TOOL_SUMMARY_KEYS = [
  'command',
  'file_path',
  'pattern',
  'url',
  'query',
  'description',
  'prompt'
]

function summarizeToolInput(input: Record<string, unknown>): string {
  for (const key of TOOL_SUMMARY_KEYS) {
    if (typeof input[key] === 'string') return input[key] as string
  }
  return JSON.stringify(input)
}

// A tool call as the roster, the map and the chat keep it: its name, its one-string summary
// and, for a command, the teammate's own one-line description of it.
function toolRef(name: string, input: Record<string, unknown>): ToolRef {
  const line = name === 'Bash' && typeof input.description === 'string' ? input.description : ''
  const about = line.split('\n')[0].trim().slice(0, 120)
  return { name, summary: summarizeToolInput(input), ...(about && { about }) }
}

// The status line for a step, in the chat's words: "Running a command: build the site".
const doing = (name: string, input: Record<string, unknown>, workdir: string): string =>
  cap(describe(name, input, workdir).doing)
const wants = (name: string, input: Record<string, unknown>, workdir: string): string =>
  `Wants to ${describe(name, input, workdir).ask}`

// What a one-shot grant after away mode must match: the exact action, as a hash. For a
// Write or Edit that is the path and the text it writes, so an approved write can't land
// different content with no card; for anything else the summary (a Bash command in full).
function grantKey(toolName: string, input: Record<string, unknown>): string {
  const body = /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(toolName)
    ? [
        input.file_path,
        input.notebook_path,
        input.content,
        input.old_string,
        input.new_string,
        input.edits,
        input.new_source
      ]
    : [summarizeToolInput(input)]
  return createHash('sha1').update(JSON.stringify(body)).digest('hex')
}

// What a task that ended on the plan's usage limit reports to whoever sent it (the CEO, the
// Owner): plain words, so it reads as a limit to wait out and not as a crash.
export function usageLimitText(limit: RateLimit, detail: string): string {
  const when = limit.resetsAt
    ? ` It resets ${new Date(limit.resetsAt * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`
    : ''
  const extra = detail.replace(/^: /, '').trim()
  return (
    "Stopped: the Claude plan's usage limit is reached (not a crash)." +
    when +
    ' Nothing new starts until then; resend the task afterwards.' +
    (extra ? ` Claude said: ${extra}` : '')
  )
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((c) => (c?.type === 'text' ? c.text : `[${c?.type}]`)).join('\n')
  }
  return ''
}

export class AgentSession {
  private info: AgentInfo
  private log: LogEntry[] = []
  // Requests waiting on the Owner, oldest first; the dashboard shows the oldest.
  private pending = new Map<string, PendingPermission>()
  private abort: AbortController | null = null
  // Forks answering a question (briefing updates, the CEO's summaries); stop() aborts them.
  private asks = new Set<AbortController>()
  private subs = new Map<string, Subagent>()
  // Bash calls awaiting their result; each is followed by a git check of what it changed.
  private bashCalls = new Set<string>()
  private queue: QueuedTask[] = []
  private current: QueuedTask | null = null
  private usage: AgentUsage = emptyAgentUsage()
  private totals: SessionTotals | null = null
  private sessionDay: string | null = null
  private ownerSessionId: string | null = null
  // The model's context window as the SDK last reported it (200K until it says).
  private contextWindow = 200_000
  private grants: { toolName: string; key: string }[] = []
  private shuttingDown = false
  // Per run: whether the task got past the plan check and the SDK session started, and how
  // the task ended.
  private started = false
  private sawInit = false
  // The task was told once that Auto isn't available (see checkAuto).
  private autoMissing = false
  // The running task is being stopped for a new instruction, not by Stop (see redirect).
  private redirecting = false
  private checklist: ChecklistItem[] = []
  // This task: tool calls so far, and whether it has reported a checklist.
  private steps = 0
  private listed = false
  // The last thing the teammate said this task, kept for the report if a cap cuts it short.
  private lastSaid = ''
  private askedTool = false
  // Set while the plan's usage limit is rejecting requests, so a task that ends on it says so.
  private limitHit: RateLimit | null = null
  private streamed: { text: string; thinking: boolean } | null = null
  private streamTimer: ReturnType<typeof setTimeout> | undefined
  private outcome: TaskOutcome | null = null
  // The latest result that came while staff still worked in the background: the SDK sends
  // another when they report back, and only that one ends the task.
  private interim: { ts: number; result: TaskResult } | null = null
  // Commands and monitors the manager started in the background that are still running (the
  // SDK's live set), and when the task began waiting on them.
  private bg = new Map<string, { description: string }>()
  private waitSince: number | null = null
  private bgTimer: ReturnType<typeof setInterval> | undefined
  private live: Query | null = null

  constructor(
    private config: AgentConfig,
    private emit: (event: AgentEvent) => void,
    private coord?: Coordination,
    private hooks?: SessionHooks,
    restored?: StoredSession | null
  ) {
    // A folder that can't be reached right now (an unplugged drive, say) must not stop the app
    // from opening: a task sent there says so instead (see run).
    try {
      mkdirSync(config.workdir, { recursive: true })
    } catch {
      // tried again when a task starts
    }
    this.info = {
      id: config.id,
      name: config.name,
      role: config.role,
      workdir: config.workdir,
      model: null,
      sessionId: null,
      status: 'idle',
      running: false,
      tool: null,
      activity: 'Waiting for a task',
      team: config.team,
      parentId: null,
      accent: config.accent,
      look: config.look,
      skin: config.skin,
      queued: 0,
      kind: 'manager',
      paused: null
    }
    if (restored) {
      this.checklist = restored.checklist ?? []
      this.log = restored.log ?? []
      this.usage = rollDay({ ...emptyAgentUsage(), ...restored.usage })
      this.totals = restored.totals ?? null
      this.sessionDay = restored.sessionDay ?? null
      this.ownerSessionId = restored.ownerSessionId ?? null
      // A task cut off by quitting goes back to the front, marked to carry on. Tasks saved
      // before the CEO became an agent called the Owner's requests 'ceo'.
      this.queue = [
        ...(restored.current ? [{ ...restored.current, resumed: true, shown: false }] : []),
        ...(restored.queue ?? [])
      ].map((t) => ((t.source as string) === 'ceo' ? { ...t, source: 'owner' as const } : t))
      this.info = {
        ...this.info,
        sessionId: restored.sessionId ?? null,
        context: restored.context ?? null,
        model: restored.model ?? null,
        queued: this.queue.length,
        // Older versions held the queue at a daily budget; there are no budgets now, so that
        // hold comes back as an ordinary restart hold.
        paused: this.queue.length
          ? restored.paused && restored.paused !== PAUSED_BUDGET
            ? restored.paused
            : PAUSED_RESTART
          : null,
        activity: this.queue.length ? 'Queue paused' : this.info.activity
      }
    }
  }

  snapshot(): SessionSnapshot {
    return {
      agent: this.info,
      staff: this.staffInfos(),
      subagents: this.subagentList(),
      log: this.log,
      permission: this.oldestPending()?.request ?? null,
      permissions: this.pendingRequests(),
      usage: this.usage,
      checklist: this.checklist,
      queue: this.queueItems()
    }
  }

  persist(): StoredSession {
    const log = this.log
      .slice(-LOG_KEEP)
      .map((e) =>
        e.kind === 'tool_result' && e.text.length > 1500 ? { ...e, text: e.text.slice(0, 1500) } : e
      )
    // A task still waiting for the account check hasn't started: it goes back on the queue.
    const waiting = this.busy && !this.started && this.current ? [this.current] : []
    return {
      sessionId: this.info.sessionId,
      sessionDay: this.sessionDay,
      ownerSessionId: this.ownerSessionId,
      context: this.info.context ?? null,
      model: this.info.model,
      log,
      queue: [...waiting, ...this.queue],
      current: this.busy && this.started ? this.current : null,
      paused: this.info.paused ?? null,
      usage: this.usage,
      totals: this.totals,
      checklist: this.checklist
    }
  }

  // The steps of the work in hand, as the teammate reports them (the crew's checklist tool, or
  // Claude's own to-do tool where a version has one). Kept until it reports a new list.
  setChecklist(items: ChecklistItem[]): void {
    this.listed = true
    this.checklist = items
      .filter((i) => i && typeof i.text === 'string' && i.text.trim())
      .slice(0, MAX_CHECKLIST)
      .map((i) => ({
        text: i.text.trim().slice(0, 200),
        status: i.status === 'completed' || i.status === 'in_progress' ? i.status : 'pending'
      }))
    this.emit({ type: 'checklist', items: this.checklist })
    this.hooks?.changed()
  }

  get paused(): boolean {
    return !!this.info.paused
  }

  get busy(): boolean {
    return this.abort !== null
  }

  // The task being worked on right now, if any.
  get runningTask(): QueuedTask | null {
    return this.busy ? this.current : null
  }

  // Whether something the Owner sent is waiting in the queue.
  get ownerWaiting(): boolean {
    return this.queue.some((t) => t.source === 'owner')
  }

  // Whether a task for this request is running or waiting, other than `except`.
  hasWorkFor(request: string, except?: QueuedTask): boolean {
    return (
      (this.busy && this.current !== except && this.current?.request === request) ||
      this.queue.some((t) => t !== except && t.request === request)
    )
  }

  // Takes effect from the next task; the running one keeps its options.
  applyConfig(config: AgentConfig): void {
    this.config = { ...config, workdir: this.config.workdir }
    this.update({
      name: config.name,
      role: config.role,
      team: config.team,
      accent: config.accent,
      look: config.look,
      skin: config.skin
    })
  }

  setWorkdir(workdir: string): void {
    if (this.busy) throw new Error('Cannot change workdir while a task is running')
    this.config.workdir = workdir
    this.totals = null
    this.ownerSessionId = null
    this.update({ workdir, sessionId: null })
    this.hooks?.changed()
  }

  // Starts a new conversation, or picks a past one up again (see Crew.resumeConversation).
  resetSession(past?: Pick<StoredSession, 'sessionId' | 'model' | 'log' | 'totals'>): void {
    if (this.busy) throw new Error('Cannot reset while a task is running')
    const dropped = this.queue
    this.checklist = []
    this.emit({ type: 'checklist', items: [] })
    this.log = past?.log ?? []
    this.queue = []
    this.totals = past?.totals ?? null
    // A conversation picked up from History is the one the Owner's next message continues.
    this.ownerSessionId = past?.sessionId ?? null
    this.subs.clear()
    this.emitSubs()
    this.update({
      sessionId: past?.sessionId ?? null,
      model: past?.model ?? this.info.model,
      status: 'idle',
      activity: 'Waiting for a task',
      queued: 0,
      paused: null
    })
    this.hooks?.changed()
    if (dropped.length) this.hooks?.dropped(dropped, 'the session was reset')
  }

  // Quitting: the running task and the queue are saved (see persist) and resumed on restart.
  shutdown(): void {
    this.shuttingDown = true
    this.stop()
  }

  resumeQueue(): void {
    if (!this.info.paused) return
    this.update({ paused: null })
    this.hooks?.changed()
    if (!this.busy) this.next()
  }

  // After a restart: carries on by itself if all that is queued is the CEO's delegated work.
  resumeDelegated(): void {
    if (this.info.paused === PAUSED_RESTART && resumesAlone(this.queue)) this.resumeQueue()
  }

  clearQueue(why = 'the queue was cleared'): void {
    const dropped = this.queue
    this.queue = []
    this.update({
      queued: 0,
      paused: null,
      activity: this.busy ? this.info.activity : 'Queue cleared'
    })
    this.hooks?.changed()
    if (dropped.length) this.hooks?.dropped(dropped, why)
  }

  // The account check turned out fine: a queue held for it goes on.
  resumePlanPause(): void {
    if (this.info.paused === PAUSED_PLAN) this.resumeQueue()
  }

  // Holds the queue for a crew-wide reason (the plan's usage limit), unless it is already
  // paused; the running task goes on. release() with the same reason lets it go.
  hold(reason: string): void {
    if (this.info.paused) return
    this.update({ paused: reason, activity: this.busy ? this.info.activity : reason })
    this.hooks?.changed()
  }

  release(reason: string): void {
    if (this.info.paused === reason) this.resumeQueue()
  }

  // A request still waiting on the Owner, or undefined once it is settled.
  request(requestId: string): PermissionRequest | undefined {
    return this.pending.get(requestId)?.request
  }

  async run(task: QueuedTask): Promise<void> {
    if (this.busy) throw new Error(`${this.info.name} is already working on a task`)
    // Plan only: a computer known to bill Claude another way holds the queue right away;
    // while the first account check is still running, the task waits for it below.
    let blocked = this.hooks?.planBlock() ?? null
    if (blocked) return this.holdForPlan(task, blocked)
    this.usage = rollDay(this.usage)
    const prompt = task.resumed ? RESUME_NOTE + task.prompt : task.prompt

    this.abort = new AbortController()
    this.current = task
    this.started = false
    this.outcome = null
    this.update({ running: true, paused: null, queued: this.queue.length })
    this.setStatus('thinking', 'Getting started…')
    // The request shows in the chat at once, before the session is up.
    if (!task.shown && !task.hidden) {
      task.shown = true
      const shown = task.display ?? task.prompt
      this.push({
        kind: 'task',
        ts: Date.now(),
        text: task.resumed ? `${shown}\n\n(Resumed after a restart.)` : shown,
        effort: task.effort,
        ...(task.from && { from: task.from }),
        ...(task.source === 'delegated' && { delegated: true }),
        ...(task.plan && { plan: true })
      })
    }
    this.hooks?.changed()
    // Why the task ended without a result (the SDK threw), for the report to the CEO.
    let failure: string | null = null
    let held = false
    let release: (() => void) | null = null

    try {
      try {
        mkdirSync(this.config.workdir, { recursive: true })
      } catch {
        throw new Error(
          `Can't open this teammate's folder (${this.config.workdir}). Is its drive connected?`
        )
      }
      if (blocked === undefined && this.hooks) {
        await this.hooks.planReady()
        blocked = this.hooks.planBlock() ?? null
        if (this.abort.signal.aborted) throw new Error('Stopped')
        if (blocked) {
          held = true
          return
        }
      }
      if (this.hooks?.runSlot) {
        release = await this.hooks.runSlot(this.abort.signal, () =>
          this.setStatus('waiting_slot', SLOT_WAIT)
        )
        if (this.abort.signal.aborted) throw new Error('Stopped')
      }
      this.started = true
      if (task.grant) this.grants.push(task.grant)
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const coord = this.coord
      let notes: string | null = null
      if (coord) {
        await coord.sync(true).catch(() => undefined)
        coord.beginTask(task.source === 'dm', task.request)
        notes = coord.drainNotes()
        if (notes) this.push({ kind: 'board', ts: Date.now(), text: notes })
      }
      // Each attempt gets its own crew MCP server instance, and its own copy of any pictures.
      const start = async (resume: string | undefined): Promise<ReturnType<typeof query>> =>
        query({
          prompt: imagePrompt(prompt),
          options: {
            ...managerBinary(),
            cwd: this.config.workdir,
            // Files the Owner pasted into a request are theirs to read without asking.
            additionalDirectories: [attachmentsDir(), ...this.config.extraDirs],
            resume,
            abortController: this.abort!,
            permissionMode: task.plan ? 'plan' : this.config.access,
            model: task.model ?? this.config.model ?? undefined,
            effort: task.effort,
            includePartialMessages: true,
            tools: this.config.tools,
            disallowedTools: this.config.blockedTools,
            agents: this.config.staff.length ? this.staffDefinitions() : undefined,
            systemPrompt: this.config.guide?.prompt() ?? {
              type: 'preset',
              preset: 'claude_code',
              append: [this.config.persona, coord?.context(), notes && `Notes for you:\n${notes}`]
                .filter(Boolean)
                .join('\n\n')
            },
            ...(this.config.guide && {
              mcpServers: { guide: await this.config.guide.server() },
              settingSources: [],
              strictMcpConfig: true
            }),
            ...(coord && {
              mcpServers: { crew: await coord.server() },
              // Crew tools never ask and skip Auto's check: allowedTools approves them before
              // canUseTool is consulted. Removing a teammate asks from its handler (see confirm).
              allowedTools: [CREW_TOOLS],
              // Board notes (conflicts, other agents' claims) reach the model mid-task.
              hooks: {
                PostToolUse: [
                  {
                    hooks: [
                      async (input) => {
                        // Only a call that was allowed and ran gets here, so this is where an
                        // edit counts as a touch on the board (a refused one holds nothing).
                        if (
                          input.hook_event_name === 'PostToolUse' &&
                          input.tool_input &&
                          typeof input.tool_input === 'object'
                        )
                          coord.observe(
                            input.tool_name,
                            input.tool_input as Record<string, unknown>
                          )
                        // A subagent's tool call: leave the notes for the manager to read.
                        if (input.agent_id) return {}
                        const board = coord.drainNotes()
                        if (board) this.push({ kind: 'board', ts: Date.now(), text: board })
                        const note = [board, this.checklistNudge()].filter(Boolean).join('\n\n')
                        return note
                          ? {
                              hookSpecificOutput: {
                                hookEventName: 'PostToolUse' as const,
                                additionalContext: note
                              }
                            }
                          : {}
                      }
                    ]
                  }
                ]
              }
            }),
            canUseTool: (toolName, input, { signal, agentID }) =>
              toolName.startsWith(`${CREW_TOOLS}__`)
                ? Promise.resolve({ behavior: 'allow', updatedInput: input })
                : this.decide(toolName, input, signal, agentID)
          }
        })
      const resume = resumeFor(task, this.config, {
        sessionId: this.info.sessionId,
        sessionDay: this.sessionDay,
        ownerSessionId: this.ownerSessionId
      })
      this.sawInit = false
      this.autoMissing = false
      this.steps = 0
      this.listed = false
      this.lastSaid = ''
      this.askedTool = false
      this.limitHit = null
      this.bg.clear()
      this.stopWait()
      try {
        this.live = await start(resume)
        for await (const msg of this.live) this.handle(msg)
      } catch (err) {
        // The saved conversation is gone (e.g. deleted from ~/.claude): start a fresh one.
        const missing = /No conversation found/i.test(String((err as Error)?.message ?? err))
        if (!resume || this.sawInit || !missing || this.abort?.signal.aborted) throw err
        this.totals = null
        task.resumeId = undefined
        this.update({ sessionId: null })
        this.notice("Couldn't find the previous conversation, so this task starts a new session.")
        this.live = await start(undefined)
        for await (const msg of this.live) this.handle(msg)
      }
      // The session ended without the staff in the background reporting back.
      if (this.interim && !this.outcome) {
        const still = this.bgNames()
        this.complete(this.interim.result, still || undefined)
      }
    } catch (err) {
      if (this.abort?.signal.aborted) {
        if (!this.shuttingDown)
          this.push({
            kind: 'error',
            ts: Date.now(),
            text: this.redirecting ? 'Interrupted: you sent a new instruction' : 'Task stopped'
          })
        this.setStatus('idle', 'Stopped')
      } else if (!this.outcome) {
        // Error results (limits, failures) were already reported by handle(); the SDK then throws.
        failure = String(err instanceof Error ? err.message : err)
        this.push({ kind: 'error', ts: Date.now(), text: failure })
        this.setStatus('failed', 'Something went wrong')
      }
    } finally {
      release?.()
      this.clearPending({ behavior: 'deny', message: 'Session ended' })
      const aborted = this.abort.signal.aborted
      for (const id of this.subs.keys()) this.finishSub(id, !aborted)
      this.abort = null
      const task = this.current!
      this.current = null
      this.grants = []
      this.interim = null
      this.stopWait()
      this.bg.clear()
      this.live = null
      if (held) {
        // Not on a Claude plan after all: the task waits at the front of the queue.
        this.holdForPlan(task, blocked!)
      } else if (!this.shuttingDown) {
        // Quitting: leave the queue as persisted so it resumes on restart.
        const finished =
          this.info.status === 'done'
            ? 'Task complete'
            : this.info.status === 'failed'
              ? 'Task failed'
              : this.info.activity
        // Stop keeps the queue, on hold until the Owner resumes or clears it. An interruption
        // (see redirect) lets it run on: the new instruction is at its front.
        const hold = aborted && !this.redirecting && this.queue.length > 0
        this.redirecting = false
        this.update({
          running: false,
          activity: finished,
          queued: this.queue.length,
          ...(hold && { paused: PAUSED_STOP })
        })
        const outcome = this.outcome ?? {
          ok: false,
          text: aborted
            ? `Stopped.${this.progressNote()}`
            : failure
              ? `Session error: ${failure}`
              : 'Session error'
        }
        this.hooks?.taskEnded(task, {
          ...outcome,
          asked: this.askedTool,
          ok: outcome.ok && !aborted,
          ...(aborted && { stopped: true })
        })
        this.hooks?.changed()
        this.next()
      }
    }
  }

  // Not on a Claude plan: the task waits at the front and the queue is held until the Owner
  // signs in (resumePlanPause) or resumes it.
  private holdForPlan(task: QueuedTask, text: string): void {
    this.queue.unshift(task)
    this.update({
      running: false,
      status: 'idle',
      paused: PAUSED_PLAN,
      queued: this.queue.length,
      activity: PAUSED_PLAN
    })
    this.push({ kind: 'error', ts: Date.now(), text })
    this.hooks?.changed()
  }

  // Starts the next queued task, unless the queue is paused.
  private next(): void {
    if (this.info.paused || !this.queue.length) return
    setTimeout(() => {
      // Something else may have started in the gap, the queue was paused or cleared, or the
      // session was shut down (its queue is saved and resumes later).
      if (this.busy || this.info.paused || this.shuttingDown) return
      const next = this.queue.shift()
      if (!next) return
      this.update({ queued: this.queue.length })
      void this.run(next)
    }, 0)
  }

  // Send now: a busy teammate drops what it is doing for this, and the rest of its queue
  // stays. An idle one simply starts on it.
  redirect(task: QueuedTask): void {
    if (!this.busy) return void this.enqueue(task)
    this.queue.unshift(task)
    this.redirecting = true
    // A queue on hold would keep the new instruction waiting too.
    this.update({ queued: this.queue.length, paused: null })
    this.stop()
  }

  // ---- One request in the queue: take it out, move it to the front, or take it back ----

  // Out of the queue; returns it, so the crew can tell the CEO about delegated work.
  removeQueued(qid: string): QueuedTask | null {
    const at = this.queue.findIndex((t) => t.qid === qid)
    if (at < 0) return null
    const [task] = this.queue.splice(at, 1)
    this.update({ queued: this.queue.length, ...(!this.queue.length && { paused: null }) })
    this.hooks?.changed()
    return task
  }

  moveQueuedFirst(qid: string): void {
    const at = this.queue.findIndex((t) => t.qid === qid)
    if (at <= 0) return
    this.queue.unshift(...this.queue.splice(at, 1))
    this.update({ queued: this.queue.length })
    this.hooks?.changed()
  }

  // Runs now if idle, otherwise queues; returns the position in the queue (0 = started now).
  // A task from the Owner also resumes a paused queue; other tasks wait behind the pause.
  enqueue(task: QueuedTask): number {
    if (!this.busy && (!this.info.paused || task.source === 'owner')) {
      if (this.info.paused) this.update({ paused: null })
      void this.run(task)
      // run() refuses at once, holding the queue, when the agent is over its daily budget or
      // the computer is known not to be on a Claude plan.
      return this.busy ? 0 : this.queue.length
    }
    this.queue.push(task)
    this.update({ queued: this.queue.length })
    this.hooks?.changed()
    return this.queue.length
  }

  async briefingUpdate(): Promise<string> {
    const lastTask = [...this.log].reverse().find((e) => e.kind === 'task')
    const lastReply = [...this.log].reverse().find((e) => e.kind === 'text')
    const fromState = (): string => {
      const queued = this.queue.length
        ? ` ${this.queue.length} more request(s) queued after this.`
        : ''
      if (this.busy && lastTask) {
        return `Heads-down on "${lastTask.text.slice(0, 160)}". Right now: ${this.info.activity}.${queued}`
      }
      if (lastTask) {
        const reply = lastReply ? ` Latest: ${lastReply.text.split('\n')[0].slice(0, 200)}` : ''
        return `Last task was "${lastTask.text.slice(0, 160)}".${reply}`
      }
      return 'Nothing on my plate yet — ready for assignments.'
    }
    if (this.busy || !this.info.sessionId) return fromState()
    return (await this.ask(BRIEFING_PROMPT)) ?? fromState()
  }

  // One question, answered in a single turn without tools, in a fork of this agent's
  // conversation (or a fresh one when it has none), so the main session is untouched. Used
  // for briefing updates and the CEO's summaries. A busy agent is given up to `waitMs` to
  // finish its task first; null when it is still busy or the call fails. Not tallied as a task.
  async ask(prompt: string, waitMs = 0): Promise<string | null> {
    const until = Date.now() + waitMs
    while (this.busy && Date.now() < until && !this.shuttingDown)
      await new Promise((r) => setTimeout(r, ASK_POLL_MS))
    if (this.busy) return null
    // A hung fork must not leave the caller stuck; stop() also aborts it.
    const abort = new AbortController()
    this.asks.add(abort)
    const timer = setTimeout(() => abort.abort(), ASK_TIMEOUT_MS)
    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const q = query({
        prompt,
        options: {
          ...managerBinary(),
          cwd: this.config.workdir,
          ...(this.info.sessionId && { resume: this.info.sessionId, forkSession: true }),
          abortController: abort,
          model: this.config.model ?? undefined,
          maxTurns: 1,
          tools: [],
          allowedTools: [],
          systemPrompt: { type: 'preset', preset: 'claude_code', append: this.config.persona },
          canUseTool: async () => ({ behavior: 'deny', message: 'No tools for this answer.' })
        }
      })
      const parts: string[] = []
      for await (const msg of q) {
        if (msg.type !== 'assistant' || msg.parent_tool_use_id) continue
        for (const block of msg.message.content) if (block.type === 'text') parts.push(block.text)
      }
      return parts.join('\n').trim() || null
    } catch {
      return null
    } finally {
      clearTimeout(timer)
      this.asks.delete(abort)
    }
  }

  // A line in this agent's feed from outside its own session (e.g. a crew board message).
  // Compact: the conversation is summed up to free room in its context, with /compact run in it.
  compact(): number {
    if (this.busy) throw new Error('Wait for the task to finish, or stop it, before compacting')
    if (!this.info.sessionId) throw new Error('There is no conversation to compact yet')
    return this.enqueue({
      prompt: '/compact',
      source: 'owner',
      display: 'Compact the conversation',
      resumeId: this.info.sessionId,
      effort: 'low'
    })
  }

  notice(text: string): void {
    this.push({ kind: 'board', ts: Date.now(), text })
  }

  stop(): void {
    this.clearPending({ behavior: 'deny', message: 'Stopped by user', interrupt: true })
    this.abort?.abort()
    for (const a of this.asks) a.abort()
  }

  // Away mode just turned on: nothing waits for the Owner any more. A question is left to
  // the agent, like one asked while away.
  denyPendingForAway(): void {
    for (const p of [...this.pending.values()]) {
      const question = p.request.toolName === 'AskUserQuestion'
      this.awayDeny(p.request.toolName, p.request.input, p.request.agentName)
      this.settle(p.request.id, {
        behavior: 'deny',
        message: question ? AWAY_QUESTION_MESSAGE : AWAY_MESSAGE
      })
    }
    if (this.info.status === 'waiting_approval') this.setStatus('thinking', 'Skipped (Owner away)')
  }

  // The Owner wants the plan changed: the teammate revises it and presents it again.
  revisePlan(requestId: string, note: string): void {
    const p = this.pending.get(requestId)
    if (!p || p.request.toolName !== PLAN_TOOL) return
    this.push({
      kind: 'permission',
      ts: Date.now(),
      toolName: PLAN_TOOL,
      decision: 'deny',
      by: `asked for changes: ${note}`
    })
    this.settle(requestId, {
      behavior: 'deny',
      message:
        `The Owner read your plan and wants it changed before you start: ${note}\n` +
        'Revise the plan and present it again for approval.'
    })
    this.setStatus('thinking', 'Revising the plan')
  }

  // The Owner's picks for an AskUserQuestion go back to the agent as the tool's `answers`.
  answer(requestId: string, answers: Record<string, string>, by = 'answered'): void {
    const p = this.pending.get(requestId)
    if (!p || p.request.toolName !== 'AskUserQuestion') return
    const summary = Object.values(answers).join(' · ')
    this.push({
      kind: 'permission',
      ts: Date.now(),
      toolName: p.request.toolName,
      decision: 'allow',
      by: `${by}: ${summary}`.slice(0, 300)
    })
    this.settle(requestId, {
      behavior: 'allow',
      updatedInput: { ...p.request.input, answers }
    })
  }

  private skipQuestion(requestId: string): void {
    const p = this.pending.get(requestId)
    if (!p) return
    this.push({
      kind: 'permission',
      ts: Date.now(),
      toolName: p.request.toolName,
      decision: 'deny',
      by: 'skipped'
    })
    this.settle(requestId, {
      behavior: 'deny',
      message:
        'The Owner skipped this question. Choose the most sensible option yourself, say which ' +
        'one you chose, and continue.'
    })
  }

  respond(requestId: string, decision: PermissionDecision, ruleSaved?: string): void {
    const p = this.pending.get(requestId)
    if (!p) return
    if (p.request.toolName === 'AskUserQuestion') {
      // Allow or Always from a generic control means "go with the suggestions"; Deny skips.
      if (decision === 'deny') return this.skipQuestion(requestId)
      return this.answer(requestId, suggestedAnswers(p.request.input), 'went with the suggestions')
    }
    this.push({
      kind: 'permission',
      ts: Date.now(),
      toolName: p.request.toolName,
      decision,
      ...(ruleSaved && { by: `saved rule: ${ruleSaved}` })
    })
    const plan = p.request.toolName === PLAN_TOOL
    this.settle(
      requestId,
      decision === 'deny'
        ? {
            behavior: 'deny',
            message: plan
              ? 'The Owner turned this plan down. Do not start on it; say so and end your turn.'
              : 'The user denied this action from the Claude Crew dashboard.'
          }
        : plan && this.config.access === 'plan'
          ? // A plan-only teammate never moves on to doing the work.
            {
              behavior: 'deny',
              message:
                'The Owner has read your plan and is happy with it. You only plan: do not ' +
                'start on it. End your turn with the plan as your answer.'
            }
          : plan
            ? // Approved: the work goes on with the teammate's usual access.
              {
                behavior: 'allow',
                updatedInput: p.request.input,
                updatedPermissions: [
                  { type: 'setMode', mode: this.config.access, destination: 'session' }
                ]
              }
            : // Standing approvals are the app's own rules (shown in Profile, matched in decide);
              // Claude's suggested permissions are never passed on, since they would write
              // <workdir>/.claude/settings.local.json, which the Owner never sees.
              { behavior: 'allow', updatedInput: p.request.input }
    )
    const tool = toolRef(p.request.toolName, p.request.input)
    const running = doing(p.request.toolName, p.request.input, this.config.workdir)
    if (p.askerKey && this.subs.has(p.askerKey)) {
      this.updateSub(
        p.askerKey,
        decision === 'deny'
          ? { status: 'thinking', tool: null, activity: 'Action denied' }
          : { status: 'running_tool', tool, activity: running }
      )
      return
    }
    // Another of the manager's own requests is already on screen: it is still waiting.
    const waiting = [...this.pending.values()].find(
      (q) => !q.askerKey || !this.subs.has(q.askerKey)
    )
    if (waiting) {
      const r = waiting.request
      this.setStatus(
        'waiting_approval',
        wants(r.toolName, r.input, this.config.workdir),
        toolRef(r.toolName, r.input)
      )
    } else if (decision === 'deny') this.setStatus('thinking', 'Action denied')
    else this.setStatus('running_tool', running, tool)
  }

  // The Owner's yes or no to one action of the running task, asked whatever the access mode
  // (removing a teammate). No task running: no.
  async confirm(toolName: string, input: Record<string, unknown>): Promise<boolean> {
    if (!this.abort) return false
    return (await this.decide(toolName, input, this.abort.signal)).behavior === 'allow'
  }

  // Standing rules and one-shot grants first; in away mode anything else is denied, never allowed.
  private decide(
    toolName: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    agentID?: string
  ): Promise<PermissionResult> {
    const allow: PermissionResult = { behavior: 'allow', updatedInput: input }
    // Guide may point at the screen and nothing else, ever (no approvals, rules or grants).
    if (this.config.guide)
      return Promise.resolve(
        toolName === this.config.guide.tool
          ? allow
          : { behavior: 'deny', message: 'Guide has no tools: answer in words.' }
      )
    if (toolName.startsWith(`${CREW_TOOLS}__`) && toolName !== REMOVE_TOOL)
      return Promise.resolve(allow)
    // A question for the Owner: no rule can answer it; while they're away, the agent decides.
    if (toolName === 'AskUserQuestion') {
      if (this.hooks?.away()) {
        const asker = this.subagentFor(agentID)?.[1].info.name ?? this.info.name
        this.awayDeny(toolName, input, asker)
        return Promise.resolve({ behavior: 'deny', message: AWAY_QUESTION_MESSAGE })
      }
      return this.requestPermission(toolName, input, signal, agentID)
    }
    const key = grantKey(toolName, input)
    const grant = this.grants.findIndex((g) => g.toolName === toolName && g.key === key)
    if (grant >= 0) {
      this.grants.splice(grant, 1)
      this.push({
        kind: 'permission',
        ts: Date.now(),
        toolName,
        decision: 'allow',
        by: 'approved after away mode'
      })
      return Promise.resolve(allow)
    }
    // No standing rule ever covers removing a teammate.
    const rule =
      toolName === REMOVE_TOOL
        ? null
        : matchRule(this.config.rules, toolName, input, this.config.workdir)
    if (rule) {
      this.push({
        kind: 'permission',
        ts: Date.now(),
        toolName,
        decision: 'allow',
        by: `rule: ${describeRule(rule)}`
      })
      return Promise.resolve(allow)
    }
    if (this.hooks?.away()) {
      const asker = this.subagentFor(agentID)?.[1].info.name ?? this.info.name
      this.awayDeny(toolName, input, asker)
      return Promise.resolve({ behavior: 'deny', message: AWAY_MESSAGE })
    }
    return this.requestPermission(toolName, input, signal, agentID)
  }

  private awayDeny(toolName: string, input: Record<string, unknown>, asker: string): void {
    this.push({ kind: 'permission', ts: Date.now(), toolName, decision: 'deny', by: 'Owner away' })
    // A question has no action to "approve now" later: the agent picks an option itself.
    if (toolName !== 'AskUserQuestion')
      this.hooks?.denied(
        toolName,
        summarizeToolInput(input),
        asker,
        grantKey(toolName, input),
        this.info.sessionId
      )
  }

  private requestPermission(
    toolName: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    agentID?: string
  ): Promise<PermissionResult> {
    return new Promise((resolve) => {
      const found = this.subagentFor(agentID)
      const asker = found?.[1].info
      const request: PermissionRequest = {
        id: randomUUID(),
        toolName,
        input,
        // "Always allow" can always save a standing rule, even without SDK suggestions.
        // A question or a plan is answered each time: there is nothing to always allow.
        canAlwaysAllow:
          toolName !== 'AskUserQuestion' && toolName !== PLAN_TOOL && toolName !== REMOVE_TOOL,
        agentId: asker?.id ?? this.info.id,
        agentName: asker?.name ?? this.info.name,
        suggestedRule:
          toolName === 'AskUserQuestion' || toolName === PLAN_TOOL || toolName === REMOVE_TOOL
            ? null
            : suggestRule(toolName, input, this.config.workdir)
      }
      const onAbort = (): void => this.settle(request.id, { behavior: 'deny', message: 'Aborted' })
      this.pending.set(request.id, { request, resolve, askerKey: found?.[0], signal, onAbort })
      signal.addEventListener('abort', onAbort)
      // Later requests queue behind the one on screen (`permission`); `requests` lists them all.
      this.emitPermissions()
      const tool = toolRef(toolName, input)
      const activity =
        toolName === 'AskUserQuestion'
          ? 'Has a question for you'
          : toolName === PLAN_TOOL
            ? 'Has a plan for you'
            : wants(toolName, input, this.config.workdir)
      if (found) {
        this.updateSub(found[0], {
          status: 'waiting_approval',
          tool,
          activity
        })
      } else this.setStatus('waiting_approval', activity, tool)
    })
  }

  private oldestPending(): PendingPermission | undefined {
    return this.pending.values().next().value
  }

  private pendingRequests(): PermissionRequest[] {
    return [...this.pending.values()].map((p) => p.request)
  }

  private emitPermissions(): void {
    this.emit({
      type: 'permission',
      request: this.oldestPending()?.request ?? null,
      requests: this.pendingRequests()
    })
  }

  // Answers one request; the next one (if any) takes its place on screen.
  private settle(requestId: string, result: PermissionResult): void {
    const p = this.pending.get(requestId)
    if (!p) return
    this.pending.delete(requestId)
    p.signal.removeEventListener('abort', p.onAbort)
    p.resolve(result)
    this.emitPermissions()
  }

  private clearPending(result: PermissionResult): void {
    if (!this.pending.size) return
    const all = [...this.pending.values()]
    this.pending.clear()
    for (const p of all) {
      p.signal.removeEventListener('abort', p.onAbort)
      p.resolve(result)
    }
    this.emitPermissions()
  }

  // Adds this task's usage and returns the task's total so far. Results carry the session's
  // running totals (resumes included), so the task's share is the growth since the last result
  // of the same session.
  private tally(msg: Extract<SDKMessage, { type: 'result' }>): Usage {
    const models = Object.values(msg.modelUsage ?? {})
    const sum = (f: (m: (typeof models)[number]) => number): number =>
      models.reduce((n, m) => n + (f(m) || 0), 0)
    const now: SessionTotals = {
      sessionId: msg.session_id,
      costUsd: msg.total_cost_usd || 0,
      inputTokens: sum((m) => m.inputTokens),
      outputTokens: sum((m) => m.outputTokens),
      cacheReadTokens: sum((m) => m.cacheReadInputTokens),
      cacheWriteTokens: sum((m) => m.cacheCreationInputTokens)
    }
    const base = this.totals?.sessionId === now.sessionId ? this.totals : null
    const grew =
      !!base &&
      now.costUsd >= base.costUsd &&
      now.inputTokens >= base.inputTokens &&
      now.outputTokens >= base.outputTokens
    const d = (k: Exclude<keyof SessionTotals, 'sessionId'>): number =>
      grew ? now[k] - base![k] : now[k]
    const counted = !!(this.outcome || this.interim)
    const task: Usage = {
      costUsd: d('costUsd'),
      inputTokens: d('inputTokens'),
      outputTokens: d('outputTokens'),
      cacheReadTokens: d('cacheReadTokens'),
      cacheWriteTokens: d('cacheWriteTokens'),
      turns: msg.num_turns || 0,
      // A task can end in more than one result (e.g. a staff member kept working in the
      // background, then reported back); it still counts once.
      tasks: counted ? 0 : 1
    }
    // Crashed runs report zeros; keep the last real totals as the baseline.
    if (now.costUsd > 0 || now.inputTokens > 0) this.totals = now
    const u = rollDay(this.usage)
    const lastTask = counted && u.lastTask ? addUsage(u.lastTask, task) : task
    this.usage = {
      ...u,
      today: addUsage(u.today, task),
      total: addUsage(u.total, task),
      lastTask
    }
    this.emit({ type: 'usage', usage: this.usage })
    return lastTask
  }

  // Staff still at work in the background, as a status line.
  private waitingFor(): string | null {
    const names = new Set([
      ...[...this.subs.values()]
        .filter((s) => s.backgrounded && !s.finished)
        .map((s) => s.info.name),
      ...this.bgLabels()
    ])
    if (!names.size) return null
    const mins = this.waitSince ? Math.floor((Date.now() - this.waitSince) / 60_000) : 0
    return `Waiting for ${[...names].join(' and ')}${mins >= 1 ? `, ${mins} min` : ''}`
  }

  // The commands and monitors still running in the background, as short names.
  private bgLabels(): string[] {
    return [...this.bg.values()].map((b) => b.description.replace(/\s+/g, ' ').trim().slice(0, 60))
  }

  private bgNames(): string {
    return this.bgLabels().join(' and ')
  }

  // The set of background work changed (the SDK sends the whole live set, or one started or
  // ended): once nothing is left the wait is over, and the SDK wakes the manager for a new turn.
  private bgChanged(): void {
    if (!this.interim || this.outcome) return
    if (!this.waitingFor()) this.stopWait()
    this.setStatus('thinking', this.waitingFor() ?? 'Thinking…')
  }

  // Starts the clock on a wait: the roster shows the minutes, and a command that outlasts the
  // limit ends the task as NOT FINISHED (see expireWait).
  private startWait(ts: number): void {
    this.waitSince ??= ts
    if (this.bgTimer) return
    this.bgTimer = setInterval(() => {
      if (this.outcome || !this.interim) return this.stopWait()
      if (this.bg.size && Date.now() - (this.waitSince ?? Date.now()) >= BG_LIMIT_MS)
        return this.expireWait()
      const label = this.waitingFor()
      if (label) this.setStatus('thinking', label)
    }, BG_TICK_MS)
  }

  private stopWait(): void {
    if (this.bgTimer) clearInterval(this.bgTimer)
    this.bgTimer = undefined
    this.waitSince = null
  }

  // A background command ran past the limit: stop it and end the task as NOT FINISHED, so the
  // report says what was left running instead of "finished" (or the task waiting for ever).
  private expireWait(): void {
    if (!this.interim || this.outcome) return
    const what = this.bgNames()
    const ids = [...this.bg.keys()]
    const mins = Math.round((Date.now() - (this.waitSince ?? Date.now())) / 60_000)
    this.stopWait()
    for (const id of ids) void this.live?.stopTask(id).catch(() => undefined)
    this.notice(`Stopped waiting: ${what} was still running after ${mins} min.`)
    const { result, ts } = this.interim
    this.complete(
      {
        ...result,
        ok: false,
        durationMs: result.durationMs + Date.now() - ts,
        text: `NOT FINISHED: ${what} was still running after ${mins} min and was stopped.\n\n${result.text}`
      },
      what
    )
    // End the session: nothing else is coming.
    this.live?.close()
  }

  // One result bubble per task, however many results the SDK sent for it.
  private complete(result: TaskResult, unfinished?: string): void {
    const ok = result.ok && !unfinished
    this.outcome = {
      ok,
      text: result.text,
      usage: result.usage,
      ...(unfinished && { unfinished })
    }
    this.push({ kind: 'result', ts: Date.now(), result: { ...result, ok } })
    this.setStatus(ok ? 'done' : 'failed', 'Finishing up…')
  }

  // A teammate set to Auto whose session runs in another mode (Auto isn't offered for every
  // model or plan): said once per task. A plan-first task is in plan mode on purpose.
  private checkAuto(mode: string | undefined): void {
    if (this.config.access !== 'auto' || this.current?.plan || this.autoMissing) return
    if (!mode || mode === 'auto' || mode === 'plan') return
    this.autoMissing = true
    this.notice("Auto isn't available here, so they ask first.")
  }

  private handle(msg: SDKMessage): void {
    const ts = Date.now()
    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init') {
          this.sawInit = true
          if (msg.session_id !== this.info.sessionId) this.sessionDay = dayKey()
          // The task now has a conversation of its own to come back to; one the Owner typed
          // (not one sent for them, like a schedule) is also what their next message continues.
          if (this.current) {
            this.current.resumeId = msg.session_id
            if (this.current.source === 'owner' && !this.current.from)
              this.ownerSessionId = msg.session_id
          }
          // A new conversation starts empty; a continued one keeps its last reading.
          this.update({
            model: msg.model,
            sessionId: msg.session_id,
            ...(msg.session_id !== this.info.sessionId && { context: null })
          })
          this.hooks?.changed()
          this.checkAuto(msg.permissionMode)
        } else if (msg.subtype === 'status') {
          this.checkAuto(msg.permissionMode)
        } else if (msg.subtype === 'permission_denied') {
          // Refused outright, by Auto's check or by a block rule (a switched-off skill or
          // connector, in any access mode): it never reached the Owner (see decide).
          this.push({
            kind: 'permission',
            ts,
            toolName: msg.tool_name,
            decision: 'deny',
            by: msg.decision_reason_type === 'classifier' ? 'Auto mode' : 'blocked without asking'
          })
        } else if (msg.subtype === 'compact_boundary') {
          const { pre_tokens: before, post_tokens: after } = msg.compact_metadata
          const k = (n: number): string => `${Math.round(n / 1000)}K`
          this.update({
            context: { used: after ?? 0, window: this.info.context?.window ?? this.contextWindow }
          })
          this.notice(
            `Conversation compacted${after !== undefined ? `: ${k(before)} → ${k(after)} tokens` : ''}.`
          )
        } else if (msg.subtype === 'background_tasks_changed') {
          // Commands and monitors the manager left running: the task is not over while they are.
          this.bg.clear()
          for (const t of msg.tasks)
            if (!t.ambient && t.task_type !== 'local_agent')
              this.bg.set(t.task_id, { description: t.description })
          this.bgChanged()
        } else if (msg.subtype === 'task_started') {
          if (msg.task_type === 'local_bash' && msg.is_backgrounded === true) {
            this.bg.set(msg.task_id, { description: msg.description })
            this.bgChanged()
          }
          const sub = msg.tool_use_id ? this.subs.get(msg.tool_use_id) : undefined
          if (sub) {
            sub.taskId = msg.task_id
            sub.backgrounded = !!msg.is_backgrounded
          }
        } else if (msg.subtype === 'task_notification') {
          if (this.bg.delete(msg.task_id)) this.bgChanged()
          const id =
            msg.tool_use_id ??
            [...this.subs.entries()].find(([, s]) => s.taskId === msg.task_id)?.[0]
          if (id) this.finishSub(id, msg.status === 'completed')
          // Reported back after the manager's turn ended: the manager picks the task up again.
          if (this.interim && !this.outcome)
            this.setStatus('thinking', this.waitingFor() ?? 'Thinking…')
        }
        break
      case 'stream_event': {
        // Staff's words stay with the manager; only the manager's own reply is shown live.
        if (msg.parent_tool_use_id || msg.event.type !== 'content_block_delta') break
        const delta = msg.event.delta
        if (delta.type === 'text_delta') this.stream(delta.text, false)
        else if (delta.type === 'thinking_delta') this.stream(delta.thinking, true)
        break
      }
      case 'assistant':
        if (msg.parent_tool_use_id) {
          this.handleSubagentAssistant(msg.parent_tool_use_id, msg.message.content)
          break
        }
        {
          // Everything the model read for this reply is what the conversation holds now.
          const u = msg.message.usage as
            | {
                input_tokens?: number
                cache_read_input_tokens?: number | null
                cache_creation_input_tokens?: number | null
              }
            | undefined
          const used =
            (u?.input_tokens ?? 0) +
            (u?.cache_read_input_tokens ?? 0) +
            (u?.cache_creation_input_tokens ?? 0)
          if (used > 0)
            this.update({
              context: { used, window: this.info.context?.window ?? this.contextWindow }
            })
        }
        for (const block of msg.message.content) {
          if (block.type === 'text' && block.text.trim()) {
            this.push({ kind: 'text', ts, text: block.text })
            this.lastSaid = block.text
            this.setStatus('thinking', 'Thinking…')
          } else if (block.type === 'tool_use') {
            const input = (block.input ?? {}) as Record<string, unknown>
            const tool = toolRef(block.name, input)
            if (block.name === 'AskUserQuestion') this.askedTool = true
            this.push({ kind: 'tool_use', ts, toolUseId: block.id, ...tool })
            if (block.name === 'TodoWrite' && Array.isArray(input.todos))
              this.setChecklist(
                (input.todos as { content?: unknown; status?: unknown }[]).map((t) => ({
                  text: String(t?.content ?? ''),
                  status: t?.status as ChecklistItem['status']
                }))
              )
            if (block.name === 'Bash') this.bashCalls.add(block.id)
            if (SPAWN_TOOLS.has(block.name)) this.spawnSub(block.id, input)
            this.setStatus('running_tool', doing(block.name, input, this.config.workdir), tool)
          }
        }
        break
      case 'user': {
        if (msg.parent_tool_use_id) {
          this.updateSub(msg.parent_tool_use_id, {
            status: 'thinking',
            tool: null,
            activity: 'Thinking…'
          })
          break
        }
        const content = msg.message.content
        if (!Array.isArray(content)) break
        for (const block of content) {
          if (block.type !== 'tool_result') continue
          const text = toolResultText(block.content)
          // A shell command may have edited files or switched branch: ask git what changed.
          if (this.bashCalls.delete(block.tool_use_id))
            void this.coord?.sync().catch(() => undefined)
          const sub = this.subs.get(block.tool_use_id)
          // Without a task_started message, the placeholder result is the only sign that the
          // staff member carries on in the background (and will report back later).
          if (sub && !sub.backgrounded && BACKGROUNDED.test(text)) sub.backgrounded = true
          if (sub && !sub.backgrounded) this.finishSub(block.tool_use_id, !block.is_error)
          this.push({
            kind: 'tool_result',
            ts,
            toolUseId: block.tool_use_id,
            isError: !!block.is_error,
            text: text.slice(0, 4000)
          })
        }
        this.setStatus('thinking', 'Thinking…')
        break
      }
      case 'rate_limit_event': {
        const r = msg.rate_limit_info
        const rateLimit: RateLimit = {
          status: r.status,
          type: r.rateLimitType,
          utilization: r.utilization,
          resetsAt: r.resetsAt
        }
        this.emit({ type: 'rate_limit', rateLimit })
        this.limitHit = r.status === 'rejected' ? rateLimit : null
        this.hooks?.rateLimit(rateLimit)
        break
      }
      case 'result': {
        // A result before the session started is a startup failure (e.g. a missing
        // conversation to resume); run() reports or retries it.
        if (!this.sawInit) break
        // A "success" can still be an error (e.g. "Not logged in"): is_error says so.
        const ok = msg.subtype === 'success' && !msg.is_error
        // The model's context window, for the context meter: the teammate's own model's when
        // the SDK lists it, else the largest it reports.
        const models = msg.modelUsage ?? {}
        const own = this.info.model ? models[this.info.model]?.contextWindow : undefined
        const windows = (own ? [own] : Object.values(models).map((m) => m.contextWindow)).filter(
          (n) => n > 0
        )
        if (windows.length) {
          this.contextWindow = Math.max(...windows)
          if (this.info.context)
            this.update({ context: { ...this.info.context, window: this.contextWindow } })
        }
        // The whole task so far, which may span several results.
        const usage = this.tally(msg)
        const errors = 'errors' in msg && msg.errors?.length ? `: ${msg.errors.join('; ')}` : ''
        const text =
          msg.subtype === 'success' && !(this.limitHit && !ok)
            ? msg.result
            : this.limitHit
              ? usageLimitText(this.limitHit, msg.subtype === 'success' ? msg.result : errors) +
                this.progressNote()
              : `${msg.subtype.replace(/_/g, ' ')}${errors}`
        const result: TaskResult = {
          ok,
          // From the task's start: the staff's time in the background counts too.
          durationMs: this.interim
            ? this.interim.result.durationMs + ts - this.interim.ts
            : msg.duration_ms,
          turns: usage.turns,
          text,
          usage
        }
        // The SDK ends the manager's turn while staff work in the background; the manager's
        // reply is already in the feed as a message, and the task goes on until they report.
        const waiting = ok && this.waitingFor()
        if (waiting) {
          this.interim = { ts, result }
          this.startWait(ts)
          this.setStatus('thinking', this.waitingFor() ?? waiting)
          break
        }
        // A result after the task was already marked done: staff we didn't know were in the
        // background reported back. The outcome moves on; the bubble isn't repeated.
        if (this.outcome) {
          this.outcome = { ok, text, usage }
          break
        }
        this.complete(result)
        break
      }
    }
  }

  // What got done before a usage limit cut the task short, for the report: the checklist and the last
  // thing said, so whoever reads it (the CEO, the Owner) can tell what is left.
  private progressNote(): string {
    const steps =
      this.listed && this.checklist.length
        ? '\nChecklist: ' +
          this.checklist
            .map(
              (i) =>
                `[${i.status === 'completed' ? 'x' : i.status === 'in_progress' ? '~' : ' '}] ${i.text}`
            )
            .join('; ')
        : ''
    const said = this.lastSaid.replace(/\s+/g, ' ').trim()
    const last = said
      ? `\nLast message: ${said.length > 1500 ? said.slice(0, 1499) + '…' : said}`
      : ''
    return `${steps}${last}\nThe task is probably unfinished: continue it or hand the rest on.`
  }

  private subagentList(): AgentInfo[] {
    return [...this.subs.values()].map((s) => s.info)
  }

  private emitSubs(): void {
    this.emit({ type: 'subagents', subagents: this.subagentList() })
  }

  // The subagent a request came from: by its task id, or the only live one whose id isn't
  // known yet (one known to be someone else is never assumed).
  private subagentFor(agentID?: string): [string, Subagent] | undefined {
    if (!agentID) return undefined
    const live = [...this.subs.entries()].filter(([, s]) => !s.finished)
    return (
      live.find(([, s]) => s.taskId === agentID) ??
      (live.length === 1 && !live[0][1].taskId ? live[0] : undefined)
    )
  }

  private staffInfo(m: StaffMember): AgentInfo {
    return {
      id: `${this.config.id}:${m.key}`,
      name: m.name,
      role: m.role,
      workdir: this.config.workdir,
      model: m.model,
      sessionId: null,
      status: 'idle',
      running: false,
      tool: null,
      activity: 'At their desk',
      team: this.config.team,
      parentId: this.config.id,
      accent: staffAccent(m.key),
      queued: 0,
      kind: 'staff'
    }
  }

  private staffInfos(): AgentInfo[] {
    return this.config.staff.map((m) => this.staffInfo(m))
  }

  private staffDefinitions(): Record<string, AgentDefinition> {
    return Object.fromEntries(
      this.config.staff.map((m) => [
        m.key,
        {
          description: `${m.name}, ${m.role}. Delegate work in this area to ${m.name}.`,
          prompt: [
            `You are ${m.name}, ${m.role}, reporting to ${this.config.name}.`,
            STAFF_ASK_RULE,
            m.instructions
          ]
            .filter(Boolean)
            .join(' '),
          model: m.model ?? undefined,
          tools: m.readOnly ? READ_ONLY_TOOLS : undefined
        }
      ])
    )
  }

  private spawnSub(toolUseId: string, input: Record<string, unknown>): void {
    const type = typeof input.subagent_type === 'string' ? input.subagent_type : undefined
    const member = this.config.staff.find((m) => m.key === type)
    const busy = (id: string): boolean =>
      [...this.subs.values()].some((s) => !s.finished && s.info.id === id)
    // Asked to run in the background: known before any task_started message says so.
    const backgrounded = input.run_in_background === true
    if (member && !busy(`${this.config.id}:${member.key}`)) {
      this.subs.set(toolUseId, {
        backgrounded,
        finished: false,
        info: {
          ...this.staffInfo(member),
          status: 'thinking',
          running: true,
          activity: typeof input.description === 'string' ? input.description : 'Starting…'
        }
      })
      this.emitSubs()
      return
    }
    this.subs.set(toolUseId, {
      backgrounded,
      finished: false,
      info: {
        id: toolUseId,
        name: subagentName(type),
        role: typeof input.description === 'string' ? input.description : 'Subagent',
        workdir: this.config.workdir,
        model: null,
        sessionId: null,
        status: 'thinking',
        running: true,
        tool: null,
        activity: 'Starting…',
        team: (type && SUBAGENT_TEAMS[type]) || this.config.team,
        parentId: this.info.id,
        accent: this.config.accent + 1 + this.subs.size,
        queued: 0,
        kind: 'contractor'
      }
    })
    this.emitSubs()
  }

  private handleSubagentAssistant(parentId: string, content: unknown[]): void {
    for (const block of content as {
      type: string
      text?: string
      name?: string
      input?: unknown
    }[]) {
      if (block.type === 'text' && block.text?.trim()) {
        this.updateSub(parentId, { status: 'thinking', tool: null, activity: 'Thinking…' })
      } else if (block.type === 'tool_use' && block.name) {
        const input = (block.input ?? {}) as Record<string, unknown>
        this.updateSub(parentId, {
          status: 'running_tool',
          tool: toolRef(block.name, input),
          activity: doing(block.name, input, this.config.workdir)
        })
      }
    }
  }

  private updateSub(id: string, patch: Partial<AgentInfo>): void {
    const sub = this.subs.get(id)
    if (!sub || sub.finished) return
    const awaitingApproval =
      sub.info.status === 'waiting_approval' &&
      [...this.pending.values()].some((p) => p.askerKey === id)
    if (awaitingApproval && patch.status !== 'waiting_approval') return
    sub.info = { ...sub.info, ...patch }
    this.emitSubs()
  }

  private finishSub(id: string, ok: boolean): void {
    const sub = this.subs.get(id)
    if (!sub || sub.finished) return
    sub.info = {
      ...sub.info,
      status: ok ? 'done' : 'failed',
      running: false,
      tool: null,
      activity: ok ? 'Task complete' : 'Task failed'
    }
    sub.finished = true
    this.emitSubs()
    setTimeout(() => {
      if (this.subs.get(id) !== sub) return
      this.subs.delete(id)
      this.emitSubs()
    }, SUB_LINGER_MS)
  }

  // A task that turns out to take several steps, with no checklist yet: one reminder, after
  // the third tool call. A quick task never sees it. Managers only: the CEO and Guide have no
  // checklist tool.
  private checklistNudge(): string | null {
    if (this.config.conversation !== 'task' || this.listed || ++this.steps !== CHECKLIST_NUDGE_AT)
      return null
    return (
      'The Owner follows your progress on a checklist and you have not made one for this ' +
      'task. Call the checklist tool now with every step (done ones as completed), and keep ' +
      'it up to date as you go.'
    )
  }

  // Words of the message being written, sent on in small batches rather than one event each.
  private stream(text: string, thinking: boolean): void {
    if (this.streamed && this.streamed.thinking !== thinking) this.flushStream()
    this.streamed = { text: (this.streamed?.text ?? '') + text, thinking }
    this.streamTimer ??= setTimeout(() => this.flushStream(), STREAM_EVERY_MS)
  }

  private flushStream(): void {
    clearTimeout(this.streamTimer)
    this.streamTimer = undefined
    if (this.streamed) this.emit({ type: 'stream', ...this.streamed })
    this.streamed = null
  }

  private push(entry: LogEntry): void {
    // The entry replaces whatever was streamed so far; words still waiting would only repeat it.
    clearTimeout(this.streamTimer)
    this.streamTimer = undefined
    this.streamed = null
    this.log.push(entry)
    this.emit({ type: 'log', entry })
    this.hooks?.changed()
  }

  private setStatus(status: AgentStatus, activity: string, tool: ToolRef | null = null): void {
    // While one of the manager's own requests is on screen, progress from parallel tool calls
    // must not hide it.
    const waiting = [...this.pending.values()].some(
      (q) => !q.askerKey || !this.subs.has(q.askerKey)
    )
    if (waiting && (status === 'thinking' || status === 'running_tool')) return
    // A late message after the task finished (e.g. a background command reporting back) must
    // not turn "Done" back into "Thinking…" with nothing running.
    if (this.outcome && (status === 'thinking' || status === 'running_tool')) return
    this.update({ status, activity, tool })
  }

  private update(patch: Partial<AgentInfo>): void {
    this.info = { ...this.info, ...patch }
    this.emit({ type: 'agent', agent: this.info })
    // Every change to the queue comes with its new length.
    if ('queued' in patch) this.emit({ type: 'queue', items: this.queueItems() })
  }

  private queueItems(): QueuedItem[] {
    return this.queue.map((t) => ({
      id: (t.qid ??= randomUUID()),
      text: (t.display ?? t.prompt).slice(0, 600),
      ...(t.from ? { from: t.from } : t.source === 'delegated' ? { from: 'CEO' } : {}),
      own: t.source === 'owner' && !t.from && !t.display
    }))
  }
}

import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { currentBranch, run } from './git'
import type { Decision } from './hiring'
import type {
  BoardClaim,
  BoardConflict,
  BoardState,
  RequestProgress,
  RequestTask,
  ChecklistItem,
  CrewEvent,
  HireSpec,
  ProjectPlan
} from '../shared/types'

const TOUCH_TTL_MS = 2 * 60 * 60 * 1000
const CLAIM_TTL_MS = 24 * 60 * 60 * 1000
const CONFLICT_REPEAT_MS = 30 * 60 * 1000
const MAX_POSTS = 50
const MAX_CONFLICTS = 30
// Caps agent-to-agent chatter so two agents can't burn plan usage messaging each other.
const MAX_DMS_PER_TASK = 3
// Caps how many to-do items one task can add, so the Owner's list isn't flooded.
const MAX_TODOS_PER_TASK = 3
const MAX_DM_CHARS = 1000
// Notes waiting for an agent (the CEO collects one per direct request); older ones are dropped.
const MAX_NOTES = 20
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
// Writes via a temp file and a rename, so a crash mid-write can't leave half a file behind.
// On Windows the rename fails with EPERM or EBUSY while an indexer or antivirus has the file
// open, so it is tried again a few times.
export function writeJson(file: string, value: unknown): void {
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2))
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(`${file}.tmp`, file)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY')) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (attempt + 1))
    }
  }
}

export interface BoardAgent {
  id: string
  name: string
  workdir: string
  repo: string | null
  // The CEO delegates through the board instead of claiming files.
  ceo: boolean
}

// A short task that starts an idle agent on a note waiting for it.
export interface WakeTask {
  prompt: string
  // Shown on the task bubble instead of "You".
  from?: string
  // Shown in the task bubble instead of the prompt (see QueuedTask.display).
  display?: string
  // The Owner's request this follows up (see QueuedTask.request).
  request?: string
  // The message this wakes the agent to read (see QueuedTask.note).
  note?: string
}

// What the board needs from the crew to deliver direct messages and the CEO's delegations.
export interface BoardHooks {
  // Adds a line to an agent's feed.
  log(agentId: string, text: string): void
  // A manager's steps for the work in hand, for the Owner to follow.
  checklist(agentId: string, steps: ChecklistItem[]): void
  // The to-do list (see Crew): add an item, read the queue, and the CEO taking one up. Each
  // returns what its tool answers.
  addTodo(from: BoardAgent, summary: string, details: string, manager?: string): string
  todoReport(): string
  startTodo(from: BoardAgent, id: string): string
  closeTodo(
    item: string,
    as: 'done' | 'obsolete' | 'merged',
    into: string | undefined,
    note: string
  ): string
  // Starts a task if the agent is idle; false if it is busy. With `queue`, a busy agent (or a
  // paused queue) gets the task queued instead, so it is never lost; false only for an agent
  // that is gone.
  wake(agentId: string, task: WakeTask, queue?: boolean): boolean
  // The crew for the CEO's list_crew tool: who does what, and who is busy with what.
  crewReport(): string
  // The CEO hands a task to a manager; returns what the delegate tool answers.
  delegate(
    from: BoardAgent,
    manager: string,
    task: string,
    context: string,
    after: string[]
  ): string
  // While planning a new project: the CEO's plan and team go to the Owner to approve.
  proposeTeam(plan: ProjectPlan): string
  // While planning a new project with the Owner's own material: the CEO's short summary of it.
  saveBackground(summary: string): string
  // A manager asks the CEO to hire; returns what request_hire answers.
  requestHire(from: BoardAgent, spec: Partial<HireSpec>, why: string): string
  // The CEO approves or declines a request (or hires on its own); returns what hire answers.
  hire(from: BoardAgent, decision: Decision): Promise<string>
  // The CEO removes a manager or a staff member, once the Owner has approved it.
  removeTeammate(from: BoardAgent, name: string, reason: string): Promise<string>
  // The CEO stops a manager's running task, or everyone's; returns what stop_work answers.
  stopWork(manager?: string): string
}

// One agent's handle on the board: its MCP tools, its task context and notes waiting for it.
export interface Coordination {
  server(): Promise<McpServerConfig>
  // The board as it stands, for the system prompt; notes are drained separately.
  context(): string
  drainNotes(): string | null
  // Call when a task starts: resets the per-task message budget. `woken` says the task was
  // started by a message or a report, so it can't wake anyone else (no wake-up loops), except
  // to answer the CEO. `request` is the Owner's request the task belongs to, which a message
  // sent from it carries on.
  beginTask(woken: boolean, request?: string): void
  observe(toolName: string, input: Record<string, unknown>): void
  // Reads the real branch and changed files from git. With `baseline` it only records where the
  // agent starts (no edits are attributed, no branch conflict is raised); otherwise whatever
  // changed since the last call is credited to the agent. Call it after a Bash command ran.
  sync(baseline?: boolean): Promise<void>
}

interface Held {
  resource: string
  how: string
  you: string
}

const EMPTY: BoardState = { claims: [], posts: [], touches: [], branches: {}, conflicts: [] }

// What board.json holds beyond the board the dashboard shows: notes waiting for agents and
// the CEO's delegations per request of the Owner's, so a restart loses neither.
interface StoredBoard extends BoardState {
  notes?: Record<string, string[]>
  delegations?: Record<string, string[]>
  titles?: Record<string, string>
  held?: HeldTask[]
}

// A delegated task that waits for other delegations to finish OK before it starts (delegate's
// `after`). `after` holds the delegations it still waits for, `reports` the ones that finished.
export interface HeldTask {
  id: string
  request: string
  // The delegation entry of this task itself.
  entry: string
  managerId: string
  // The brief the manager will be handed.
  prompt: string
  from: string
  after: string[]
  reports: { entry: string; text: string }[]
}

// What settle() decided: tasks that may start now, and tasks that never will.
export interface Settled {
  start: (HeldTask & { prompt: string })[]
  cancelled: HeldTask[]
}
// Put before a delegation that failed, so it no longer matches its manager's id.
const FAILED_MARK = 'failed:'
// Put before a delegation whose manager reported it finished; it stays on the list and still
// blocks the same task being sent twice.
const DONE_MARK = 'done:'
// Put before a delegation held back until others finish (see HeldTask).
const WAIT_MARK = 'waiting:'
const unmarked = (d: string): string =>
  d.startsWith(FAILED_MARK)
    ? d.slice(FAILED_MARK.length)
    : d.startsWith(DONE_MARK)
      ? d.slice(DONE_MARK.length)
      : d.startsWith(WAIT_MARK)
        ? d.slice(WAIT_MARK.length)
        : d
// What a manager is handed for a delegated task: the CEO's task and context, plus what the CEO
// can forget to say: the Owner's own words and what the others are doing for the same request.
export function delegationBrief(
  task: string,
  context: string,
  ownerRequest: string | undefined,
  others: { name: string; task: string }[]
): string {
  const short = (t: string, n: number): string => {
    const one = t.replace(/\s+/g, ' ').trim()
    return one.length > n ? `${one.slice(0, n - 1)}…` : one
  }
  return [
    task,
    context && `Context from the CEO: ${context}`,
    ownerRequest && `The Owner's request this is part of: "${short(ownerRequest, 1000)}"`,
    others.length &&
      'Others on the same request (do not redo their work; message_agent them if you depend on it):\n' +
        others
          .slice(-8)
          .map((o) => `- ${o.name}: ${short(o.task, 200)}`)
          .join('\n')
  ]
    .filter(Boolean)
    .join('\n\n')
}
// Said to the CEO when a manager's task failed, and in its standing instructions: the failure
// goes to the Owner, the CEO doesn't quietly do the manager's job (that would hide it).
export const FAILURE_RULE =
  'If a manager keeps failing a task, tell the Owner plainly which task failed, who it was ' +
  "for and what went wrong, and let them decide. Never do that manager's work yourself to " +
  "cover for it, and never present your own reading or guess as the manager's result."
// A manager's report as the CEO reads it. Work still running at the end leads with NOT
// FINISHED, so it can't be taken for a finished report; a failure adds the failure rule.
export function reportText(
  name: string,
  what: string,
  task: string,
  summary: string,
  passedOn: string,
  outcome: { ok: boolean; stopped?: boolean; unfinished?: string }
): string {
  const result = outcome.unfinished ? 'did NOT FINISH' : outcome.ok ? 'finished' : 'FAILED'
  return (
    (outcome.unfinished ? `NOT FINISHED: ${outcome.unfinished} still running. ` : '') +
    `${name} ${result} ${what}: "${task}". Their summary: ${summary}${passedOn}` +
    (outcome.ok || outcome.unfinished ? '' : ` ${FAILURE_RULE}`)
  )
}
const clipTitle = (t: string): string => {
  const one = t.replace(/\s+/g, ' ').trim()
  return one.length > 120 ? one.slice(0, 119) + '…' : one
}
// Requests whose delegations are remembered; the oldest are forgotten past this.
const MAX_REQUESTS = 50

// Agents sharing a repo (each in its own worktree) share a scope; paths are relative to it.
const scopeOf = (a: BoardAgent): string => a.repo ?? a.workdir

const label = (r: string): string =>
  r.startsWith('branch:') ? `branch ${r.slice(7)}` : r.startsWith('pr:') ? `PR #${r.slice(3)}` : r

export function globRe(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (ch === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'
      i += glob[i + 2] === '/' ? 2 : 1
    } else if (ch === '*') re += '[^/]*'
    else if (ch === '?') re += '[^/]'
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

// Paths, directories and globs overlap when one could name a file the other also names.
// "." is the repo root and overlaps every path.
export function overlaps(a: string, b: string): boolean {
  if (a === b) return true
  if (/^(branch|pr):/.test(a) || /^(branch|pr):/.test(b)) return false
  if (a === '.' || b === '.' || !a || !b) return true
  const wildA = /[*?]/.test(a)
  const wildB = /[*?]/.test(b)
  if (!wildA && !wildB) return a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  if (wildA && !wildB) return globRe(a).test(b)
  if (!wildA && wildB) return globRe(b).test(a)
  // Two globs: a file matching both must start with both literal prefixes and end with both
  // literal suffixes (so "*.ts" and "**/*.md" don't overlap).
  const [sa, sb] = [a.split(/[*?]/), b.split(/[*?]/)]
  const [pa, pb, ea, eb] = [sa[0], sb[0], sa[sa.length - 1], sb[sb.length - 1]]
  return (pa.startsWith(pb) || pb.startsWith(pa)) && (ea.endsWith(eb) || eb.endsWith(ea))
}

function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min}m ago` : `${Math.round(min / 60)}h ago`
}

const text = (t: string): { content: { type: 'text'; text: string }[] } => ({
  content: [{ type: 'text', text: t }]
})

export class Board {
  private state: BoardState = EMPTY
  private notes = new Map<string, string[]>()
  // Per request of the Owner's: "<manager id>\n<task>" for each task the CEO handed out.
  private delegations = new Map<string, string[]>()
  // The Owner's words for each of those requests, for the Board's list of requests.
  private titles = new Map<string, string>()
  // Delegations held back until others finish (delegate's `after`).
  private held: HeldTask[] = []
  private sent = new Map<string, number>()
  // To-do items each agent added during its current task (see MAX_TODOS_PER_TASK).
  private suggested = new Map<string, number>()
  // Agents whose current task was started by a direct message or a report.
  private wokenTask = new Set<string>()
  // The Owner's request each agent's current task belongs to, so its messages keep the link.
  private requestOf = new Map<string, string>()
  // Per agent: the files git showed as changed at the last sync, to spot what a command changed.
  private snapshots = new Map<string, Map<string, string>>()
  private syncedAt = new Map<string, number>()

  constructor(
    private file: string,
    private agents: () => BoardAgent[],
    private emit: (event: CrewEvent) => void,
    private hooks: BoardHooks
  ) {
    try {
      if (existsSync(file)) {
        const { notes, delegations, titles, held, ...state } = JSON.parse(
          readFileSync(file, 'utf8')
        ) as StoredBoard
        this.state = { ...EMPTY, ...state }
        for (const [id, lines] of Object.entries(notes ?? {}))
          if (Array.isArray(lines))
            this.notes.set(
              id,
              lines.filter((l) => typeof l === 'string')
            )
        for (const [req, list] of Object.entries(delegations ?? {}))
          if (Array.isArray(list)) this.delegations.set(req, list)
        if (Array.isArray(held)) this.held = held.filter((h) => h && Array.isArray(h.after))
        for (const [req, title] of Object.entries(titles ?? {}))
          if (typeof title === 'string') this.titles.set(req, title)
      }
    } catch {
      this.state = EMPTY
    }
  }

  // ---- The CEO's delegations, per request of the Owner's ----

  delegated(request: string): string[] {
    return this.delegations.get(request) ?? []
  }

  // Returns the entry it recorded, for failDelegation.
  recordDelegation(request: string, managerId: string, task: string, title?: string): string {
    if (title && !this.titles.has(request)) this.titles.set(request, clipTitle(title))
    const entry = `${managerId}\n${task}`
    const list = [...this.delegated(request), entry]
    this.delegations.delete(request)
    this.delegations.set(request, list)
    while (this.delegations.size > MAX_REQUESTS) {
      const oldest = this.delegations.keys().next().value!
      this.delegations.delete(oldest)
      this.titles.delete(oldest)
    }
    this.changed()
    return entry
  }

  // A delegated task that failed, was stopped or never ran stays on the list, but marked: the
  // CEO may send the same task again, and active() leaves it out.
  failDelegation(request: string | undefined, entry: string | undefined): void {
    this.markDelegation(request, entry, FAILED_MARK)
  }

  // The manager reported the task finished: it stays on the list, and shows as done on the Board.
  completeDelegation(request: string | undefined, entry: string | undefined): void {
    this.markDelegation(request, entry, DONE_MARK)
  }

  private markDelegation(
    request: string | undefined,
    entry: string | undefined,
    mark: string
  ): void {
    const list = request ? this.delegations.get(request) : undefined
    const at = list && entry ? list.findIndex((d) => d === entry || d === WAIT_MARK + entry) : -1
    if (!request || !list || at < 0) return
    this.delegations.set(
      request,
      list.map((d, i) => (i === at ? mark + unmarked(d) : d))
    )
    this.changed()
  }

  // ---- Delegations that wait for others (delegate's `after`) ----

  // The open delegations (queued, running or held) a manager has for a request: what `after`
  // names. `finished` says whether they have finished one already.
  openFor(request: string, managerId: string): { entries: string[]; finished: boolean } {
    const mine = this.delegated(request).filter((d) => unmarked(d).split('\n')[0] === managerId)
    return {
      entries: mine
        .filter((d) => !d.startsWith(FAILED_MARK) && !d.startsWith(DONE_MARK))
        .map(unmarked),
      finished: mine.some((d) => d.startsWith(DONE_MARK))
    }
  }

  // Marks the delegation as waiting and keeps what is needed to start it later.
  hold(task: Omit<HeldTask, 'reports'>): void {
    const list = this.delegations.get(task.request)
    const at = list ? list.indexOf(task.entry) : -1
    if (!list || at < 0) return
    this.delegations.set(
      task.request,
      list.map((d, i) => (i === at ? WAIT_MARK + d : d))
    )
    this.held.push({ ...task, reports: [] })
    this.changed()
  }

  // Held tasks (of a request, or all) that have not started.
  heldTasks(request?: string): HeldTask[] {
    return this.held.filter((h) => !request || h.request === request)
  }

  // A delegation ended. Held tasks waiting for it move on if it finished OK and nothing else
  // is awaited (they start, with the finished reports added to their brief); if it did not,
  // they are cancelled and marked failed. Returns both lists; the caller starts or reports them.
  settle(
    request: string | undefined,
    entry: string | undefined,
    ok: boolean,
    report: string
  ): Settled {
    const out: Settled = { start: [], cancelled: [] }
    if (!request || !entry) return out
    for (const h of this.held.filter((x) => x.request === request && x.after.includes(entry))) {
      if (!ok) {
        this.held = this.held.filter((x) => x !== h)
        this.markDelegation(h.request, h.entry, FAILED_MARK)
        out.cancelled.push(h)
        // Whatever waited for this one can't start either.
        const more = this.settle(request, h.entry, false, report)
        out.cancelled.push(...more.cancelled)
        continue
      }
      h.after = h.after.filter((e) => e !== entry)
      h.reports.push({ entry, text: report })
      if (h.after.length) continue
      this.held = this.held.filter((x) => x !== h)
      const list = this.delegations.get(h.request)
      if (list)
        this.delegations.set(
          h.request,
          list.map((d) => (d === WAIT_MARK + h.entry ? h.entry : d))
        )
      out.start.push({
        ...h,
        prompt:
          h.prompt +
          '\n\nThe work you were waiting for has finished. Their reports:\n' +
          h.reports
            .map((r) => `- ${r.entry.split('\n')[0]}: ${r.text.replace(/\s+/g, ' ').trim()}`)
            .join('\n')
      })
    }
    this.changed()
    return out
  }

  // A manager was removed: its held tasks never start, nor whatever waits for them.
  dropHeld(managerId: string): HeldTask[] {
    const out: HeldTask[] = []
    for (const h of this.held.filter((x) => x.managerId === managerId)) {
      if (!this.held.includes(h)) continue
      this.held = this.held.filter((x) => x !== h)
      this.markDelegation(h.request, h.entry, FAILED_MARK)
      out.push(h, ...this.settle(h.request, h.entry, false, '').cancelled)
    }
    if (out.length) this.changed()
    return out
  }

  // At startup: held tasks whose request is gone (nothing to report on, so they just go) or whose
  // manager is not in the crew any more never start, nor what waits for them. Returns the ones
  // to report, as dropHeld does.
  dropOrphanedHeld(managerIds: string[]): HeldTask[] {
    const noRequest = this.held.filter((h) => !this.delegations.has(h.request))
    if (noRequest.length) {
      this.held = this.held.filter((h) => !noRequest.includes(h))
      this.changed()
    }
    const gone = new Set(this.held.map((h) => h.managerId).filter((id) => !managerIds.includes(id)))
    return [...gone].flatMap((id) => this.dropHeld(id))
  }

  // What the Board shows: each request with its tasks, newest request first.
  requests(): RequestProgress[] {
    return [...this.delegations.entries()].reverse().map(([id, list]) => ({
      id,
      title: this.titles.get(id) ?? '',
      tasks: list.map((d): RequestTask => {
        const status = d.startsWith(FAILED_MARK)
          ? 'failed'
          : d.startsWith(DONE_MARK)
            ? 'done'
            : d.startsWith(WAIT_MARK)
              ? 'waiting'
              : 'working'
        const [agentId, ...rest] = unmarked(d).split('\n')
        const waitingOn =
          status === 'waiting'
            ? this.held
                .find((h) => h.request === id && h.entry === unmarked(d))
                ?.after.map((e) => e.split('\n')[0])
            : undefined
        return { agentId, task: rest.join('\n'), status, ...(waitingOn && { waitingOn }) }
      })
    }))
  }

  // Whether this manager already has this exact task (queued, running or finished) for the request.
  hasDelegation(request: string, managerId: string, task: string): boolean {
    const same = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase()
    return this.active(request).some(
      (d) => d.split('\n')[0] === managerId && same(d.slice(managerId.length + 1)) === same(task)
    )
  }

  // Failed delegations of a request that no later delegation to the same manager replaced:
  // the CEO has not re-sent that work. (A reworded re-send counts; it is the same manager.)
  unretried(request: string): number {
    const list = this.delegated(request)
    return list.filter(
      (d, i) =>
        d.startsWith(FAILED_MARK) &&
        !list
          .slice(i + 1)
          .some(
            (l) =>
              !l.startsWith(FAILED_MARK) &&
              unmarked(l).split('\n')[0] === unmarked(d).split('\n')[0]
          )
    ).length
  }

  // The delegations that are queued, running or finished (not the failed ones).
  active(request: string): string[] {
    return this.delegated(request)
      .filter((d) => !d.startsWith(FAILED_MARK))
      .map(unmarked)
  }

  snapshot(): BoardState {
    this.prune()
    return { ...this.state, requests: this.requests() }
  }

  forAgent(id: string): Coordination {
    const me = (): BoardAgent => {
      const a = this.agents().find((x) => x.id === id)
      if (!a) throw new Error(`Unknown agent: ${id}`)
      return a
    }
    return {
      server: () => this.server(me),
      context: () =>
        me().ceo
          ? [
              'Crew tools: list_crew shows every manager, their team and what they are doing; ' +
                'delegate hands a task to one of them (they start at once if idle, else it queues); ' +
                'read_board shows what the crew has posted, claimed and edited; post_update notes ' +
                `what you set in motion; message_agent sends a short note (at most ${MAX_DMS_PER_TASK} ` +
                'per task). The to-do list holds work for later: read_todos shows it, add_todo notes ' +
                'something the Owner wants kept for later, and start_todo takes an item up when the ' +
                'Owner asks you to start it (then delegate it), and close_todo closes an item that is ' +
                'done, obsolete or folded into another. After each report that finishes or merges ' +
                'work, call read_todos and close the items it completed or made obsolete. Managers: ' +
                `${
                  this.agents()
                    .filter((a) => a.id !== id)
                    .map((a) => a.name)
                    .join(', ') || 'none yet'
                }.`,
              `Current board:\n${this.render(id)}`
            ].join('\n\n')
          : [
              'Shared work board: other crew agents work in parallel on the same projects. Stay in sync ' +
                'with the crew tools: claim a resource before you change it (a file path, directory or ' +
                'glob, "branch:<name>" or "pr:<number>"), release it when you are done, post_update ' +
                'when you start or finish a piece of work, and read_board for the latest picture. The ' +
                'Owner follows your progress on a checklist, so unless the task is a single quick ' +
                'action, begin by calling checklist with your steps, and call it again with the ' +
                'whole list each time a step starts or is done, ending with every step completed. A ' +
                'fix or improvement you notice outside the task in hand goes on the to-do list with ' +
                `add_todo (at most ${MAX_TODOS_PER_TASK} per task) instead of being done unasked. The ` +
                "app also warns you when your edits overlap someone else's; coordinate before you " +
                'change anything another agent holds. To ask or tell another agent something directly, ' +
                `use message_agent (at most ${MAX_DMS_PER_TASK} per task, keep it short). Crew: ` +
                `${
                  this.agents()
                    .filter((a) => a.id !== id)
                    .map((a) => a.name)
                    .join(', ') || 'nobody else'
                }.`,
              `Current board:\n${this.render(id)}`
            ].join('\n\n'),
      drainNotes: () => this.drain(id),
      beginTask: (woken, request) => {
        this.sent.delete(id)
        this.suggested.delete(id)
        if (request) this.requestOf.set(id, request)
        else this.requestOf.delete(id)
        if (woken) this.wokenTask.add(id)
        else this.wokenTask.delete(id)
      },
      observe: (toolName, input) => {
        const agent = me()
        if (EDIT_TOOLS.has(toolName)) {
          const raw = input.file_path ?? input.notebook_path
          if (typeof raw === 'string') this.touch(agent, raw)
        }
        // Bash is not parsed: its effects are read from git by sync() once the command is done.
      },
      sync: (baseline) => this.sync(me(), baseline === true)
    }
  }

  private async server(me: () => BoardAgent): Promise<McpServerConfig> {
    const { createSdkMcpServer, tool } = await import('@anthropic-ai/claude-agent-sdk')
    const { z } = await import('zod')
    // The CEO runs the crew: it lists and delegates instead of claiming files.
    const ceoTools = [
      tool(
        'list_crew',
        'List the crew: every manager with their role, team, staff, what they are doing right now and what is queued for them.',
        {},
        async () => text(this.hooks.crewReport())
      ),
      tool(
        'delegate',
        "Hand a task to a manager by name. They start right away if they are free, otherwise it queues behind their current work. Their result reaches you in your notes when they finish (you'll be woken to report it), so don't wait for it: reply to the Owner and end your turn.",
        {
          manager: z.string().describe("The manager's name"),
          task: z
            .string()
            .describe(
              "The task, in full: pass the Owner's wording on faithfully (names, colours, file names, constraints)"
            ),
          context: z
            .string()
            .optional()
            .describe('Anything else they need to know, e.g. what the Owner is trying to achieve'),
          after: z
            .array(z.string())
            .optional()
            .describe(
              "Names of managers whose tasks (that you already handed out for this request) this one needs the result of. It starts only when all of those finish OK, with their reports added to the brief; if one fails or is stopped it never starts and you're woken. Use it whenever this step depends on another step's result, instead of handing both out at once."
            )
        },
        async ({ manager, task, context, after }) =>
          text(this.hooks.delegate(me(), manager, task.trim(), (context ?? '').trim(), after ?? []))
      ),
      tool(
        'save_background',
        "Only when the Owner brought in notes from their own Claude work while setting up a new project: save your short summary of that material (plain words, up to about 15 lines) as the opening 'Background' section of the project notes. Call it once, before you ask the Owner anything. Call it again to replace it.",
        {
          summary: z
            .string()
            .describe(
              'Who the Owner is, what they are making, what is already decided, their tone and preferences, and what to avoid'
            )
        },
        async ({ summary }) => text(this.hooks.saveBackground(summary.trim()))
      ),
      tool(
        'propose_team',
        "Only while setting up a crew for a new or imported project with the Owner: show them your plan and the team you'd hire for it, with each manager's settings, as a card they approve. Call it again to replace the proposal after they ask for changes. After calling it, tell the Owner in one or two sentences to look at the card, and end your turn.",
        {
          plan: z
            .string()
            .describe(
              'The plan in plain words for a beginner: what will be made, the main parts, and the first steps, in three to five short lines'
            ),
          managers: z
            .array(
              z.object({
                name: z
                  .string()
                  .describe('A short job title used as their name, one word, e.g. "Builder"'),
                team: z.enum(['engineering', 'research', 'product', 'ops', 'design']),
                role: z.string().describe('Two to four words, e.g. "Writes the website"'),
                purpose: z.string().describe('One sentence: what they own in this project'),
                instructions: z
                  .string()
                  .optional()
                  .describe('How they should work: conventions, what to check, what to avoid'),
                personality: z
                  .enum(['balanced', 'terse', 'friendly', 'thorough', 'bold'])
                  .optional(),
                model: z
                  .enum(['haiku', 'sonnet', 'opus'])
                  .optional()
                  .describe('Leave out for the usual model'),
                scope: z
                  .array(z.string())
                  .optional()
                  .describe('Imported projects: the repo paths they own'),
                staff: z
                  .array(
                    z.object({
                      name: z.string().describe('One word, e.g. "Tester"'),
                      role: z.string(),
                      instructions: z.string(),
                      readOnly: z.boolean().describe('True when they only need to read')
                    })
                  )
                  .max(4)
                  .optional()
                  .describe('Helpers for focused, repeated work in their area')
              })
            )
            .min(1)
            .max(10)
            .describe('The managers, each with a clear part of the work'),
          notes: z
            .string()
            .optional()
            .describe(
              "New projects: the project's CLAUDE.md, what everyone on the team should know"
            )
        },
        async ({ plan, managers, notes }) =>
          text(
            this.hooks.proposeTeam({
              summary: plan,
              notes: notes ?? '',
              managers: managers.map((m) => ({
                instructions: '',
                personality: 'balanced',
                model: null,
                scope: [],
                staff: [],
                ...m
              }))
            })
          )
      ),
      tool(
        'read_todos',
        "Read the crew's to-do list: every open item with its number, whose list it is on, who suggested it and its details.",
        {},
        async () => text(this.hooks.todoReport())
      ),
      tool(
        'start_todo',
        'Take up a to-do item because the Owner asked you to: it is marked as under way and you get its details and whose it is, to hand out with delegate. The app marks it done when that work is reported back. Call it again when you continue or re-send an item that is already under way from a new request of the Owner.',
        { item: z.string().describe('The item number, from read_todos') },
        async ({ item }) => text(this.hooks.startTodo(me(), item))
      ),
      tool(
        'close_todo',
        'Close a to-do item that is finished, no longer needed, or folded into another item. It moves to the Done list with your label and note; the Owner can reopen it. Use it when a report shows an item is done or made pointless by other work, and when the Owner asks you to tidy the list.',
        {
          item: z.string().describe('The item number, from read_todos'),
          as: z.enum(['done', 'obsolete', 'merged']),
          into: z
            .string()
            .optional()
            .describe('For merged: the number of the item it is folded into'),
          note: z.string().describe('One line: why it is closed')
        },
        async ({ item, as, into, note }) => text(this.hooks.closeTodo(item, as, into, note))
      ),
      tool(
        'hire',
        "Hire a new manager, or answer a manager's request_hire. Hiring is off unless the Owner turned it on, and the number of hires is limited. Approve only when the work is ongoing or no existing manager (see list_crew) could do it; decline when someone free could. Pass the request id from the note you were given; leave it out to hire on your own, and then give name, role, team and purpose. After approving, hand the new manager a first task with delegate.",
        {
          decision: z.enum(['approve', 'decline']),
          reason: z.string().describe('One line: why. The requesting manager is told this'),
          request: z.string().optional().describe("The request id from the manager's note"),
          name: z.string().optional().describe('Short job title, 12 characters at most'),
          role: z.string().optional().describe('Two to four words'),
          team: z.enum(['engineering', 'research', 'product', 'ops', 'design']).optional(),
          purpose: z.string().optional().describe('One sentence: what they own'),
          why: z.string().optional().describe('For your own hire: why it is needed')
        },
        async ({ decision, reason, request, name, role, team, purpose, why }) =>
          text(
            await this.hooks.hire(me(), {
              decision,
              reason,
              request,
              why,
              spec: { name, role, team, purpose }
            })
          )
      ),
      tool(
        'remove_teammate',
        "Remove a manager or one of a manager's staff from the crew. Only when the Owner asked for it, or when you think it is needed and say so: either way the Owner is asked to confirm before it happens, and can say no. A manager's folder, worktree and to-do items stay; work queued for them is cancelled. Name the manager, or the staff member as 'Manager/Staff'.",
        {
          name: z.string().describe("The manager's name, or 'Manager/Staff' for a staff member"),
          reason: z.string().describe('One line: why, for the Owner to read before confirming')
        },
        async ({ name, reason }) => text(await this.hooks.removeTeammate(me(), name, reason))
      ),
      tool(
        'stop_work',
        'Stop what a manager is doing right now, or every manager when no name is given. Only when the Owner asked for it. Their queued tasks are kept, on hold, until the Owner resumes or clears them.',
        {
          manager: z.string().optional().describe("The manager's name; leave out to stop everyone")
        },
        async ({ manager }) => text(this.hooks.stopWork(manager))
      )
    ]
    const claimTools = [
      tool(
        'checklist',
        'Show the Owner the steps of the work in hand and how far you are. Pass the whole list every time: all steps when you start, then again whenever a step starts (in_progress) or is done (completed). Use it for any task that is more than a single quick action.',
        {
          steps: z
            .array(
              z.object({
                text: z.string().describe('The step, in a few plain words'),
                status: z.enum(['pending', 'in_progress', 'completed'])
              })
            )
            .describe('Every step, in order')
        },
        async ({ steps }) => {
          this.hooks.checklist(me().id, steps)
          return text('Shown to the Owner.')
        }
      ),
      tool(
        'claim',
        'Claim a resource so other agents know you are changing it: a file path, directory or glob (e.g. "src/main/**"), "branch:<name>" or "pr:<number>". Warns you if someone else holds or recently edited it.',
        { resource: z.string() },
        async ({ resource }) => {
          const agent = me()
          const res = this.normalize(agent, resource)
          const scope = scopeOf(agent)
          const found = this.check(agent, res, 'claimed')
          this.state.claims = [
            ...this.state.claims.filter(
              (c) => !(c.agentId === agent.id && c.resource === res && c.scope === scope)
            ),
            { agentId: agent.id, agentName: agent.name, resource: res, scope, ts: Date.now() }
          ]
          this.changed()
          return text(this.reply(`Claimed ${label(res)}.`, found))
        }
      ),
      tool(
        'request_hire',
        'Ask the CEO to hire a new manager when you have ongoing work no one on the crew can take. This only sends a request; the CEO decides and you get a note with the answer. Hiring is off unless the Owner turned it on, and the number of hires is limited.',
        {
          name: z.string().describe('Short job title, 12 characters at most, e.g. "QA"'),
          role: z.string().describe('Two to four words, e.g. "Tests the app"'),
          team: z.enum(['engineering', 'research', 'product', 'ops', 'design']),
          purpose: z.string().describe('One sentence: what they would own'),
          why: z.string().describe('One or two sentences: why the current crew cannot do this')
        },
        async ({ name, role, team, purpose, why }) =>
          text(this.hooks.requestHire(me(), { name, role, team, purpose }, why))
      ),
      tool(
        'release',
        'Release a resource you claimed, or "*" to release all your claims.',
        { resource: z.string() },
        async ({ resource }) => {
          const agent = me()
          const res = resource.trim() === '*' ? '*' : this.normalize(agent, resource)
          const before = this.state.claims.length
          this.state.claims = this.state.claims.filter(
            (c) => !(c.agentId === agent.id && (res === '*' || c.resource === res))
          )
          const released = before - this.state.claims.length
          this.changed()
          return text(released ? `Released ${released} claim(s).` : 'You held no such claim.')
        }
      )
    ]
    const addTodo = tool(
      'add_todo',
      me().ceo
        ? "Put something on the crew's to-do list for later, when the Owner asks you to note it rather than do it now. Name the manager whose list it belongs on, or leave that out to route it when it is started."
        : `Put a fix or improvement you noticed on the to-do list instead of doing it, when it is outside the task in hand. It goes on your own list with its details, and the Owner and the CEO see the summary. At most ${MAX_TODOS_PER_TASK} per task.`,
      {
        summary: z.string().describe('One plain line, 12 words at most'),
        details: z
          .string()
          .describe(
            'What to do and why, with the files or places involved: enough to act on later'
          ),
        ...(me().ceo && {
          manager: z.string().optional().describe('The manager whose list it goes on, by name')
        })
      },
      async (input) => {
        const agent = me()
        const added = this.suggested.get(agent.id) ?? 0
        if (added >= MAX_TODOS_PER_TASK)
          return text(
            `Not added: you already put ${MAX_TODOS_PER_TASK} items on the list this task. Mention anything else in your reply instead.`
          )
        const answer = this.hooks.addTodo(
          agent,
          input.summary,
          input.details,
          (input as { manager?: string }).manager
        )
        if (answer.startsWith('Added')) this.suggested.set(agent.id, added + 1)
        return text(answer)
      }
    )
    return createSdkMcpServer({
      name: 'crew',
      alwaysLoad: true,
      tools: [
        ...(me().ceo ? ceoTools : claimTools),
        addTodo,
        tool(
          'post_update',
          'Post a short status update to the shared crew board: what you are doing or just finished, with the files, branch or PR involved.',
          {
            summary: z.string().describe('One or two sentences'),
            files: z.array(z.string()).optional().describe('Files you are changing'),
            branch: z.string().optional(),
            pr: z.string().optional().describe('PR number or URL')
          },
          async ({ summary, files, branch, pr }) => {
            const agent = me()
            const paths = (files ?? []).map((f) => this.normalize(agent, f))
            const prRes = pr ? this.normalize(agent, `pr:${pr}`) : null
            this.state.posts = [
              {
                agentId: agent.id,
                agentName: agent.name,
                summary: summary.slice(0, 500),
                files: paths,
                branch: branch ?? null,
                pr: prRes ? prRes.slice(3) : null,
                ts: Date.now()
              },
              ...this.state.posts
            ].slice(0, MAX_POSTS)
            const found = [
              ...paths.flatMap((p) => this.check(agent, p, 'is changing')),
              ...(branch ? this.check(agent, `branch:${branch}`, 'is working on') : []),
              ...(prRes ? this.check(agent, prRes, 'is working on') : [])
            ]
            this.changed()
            return text(this.reply('Update posted.', found))
          }
        ),
        tool('read_board', 'Read the shared crew board.', {}, async () =>
          text(this.render(me().id))
        ),
        tool(
          'message_agent',
          `Send a short direct message to another crew agent by name. They see it after their current tool call, or when their next task starts; an idle agent is started on a short follow-up. At most ${MAX_DMS_PER_TASK} messages per task.`,
          { name: z.string().describe('Agent name'), text: z.string().describe('The message') },
          async ({ name, text: body }) => text(this.message(me(), name, body))
        )
      ]
    })
  }

  private message(from: BoardAgent, name: string, body: string): string {
    const key = name.trim().toLowerCase()
    const to = this.agents().find((a) => a.name.toLowerCase() === key || a.id === key)
    if (!to)
      return `No agent named "${name}". Crew: ${this.agents()
        .map((a) => a.name)
        .join(', ')}.`
    if (to.id === from.id) return 'That is you.'
    const sent = this.sent.get(from.id) ?? 0
    if (sent >= MAX_DMS_PER_TASK)
      return `Not sent: you already sent ${MAX_DMS_PER_TASK} messages this task. Carry on with your work.`
    this.sent.set(from.id, sent + 1)
    const msg = body.trim().slice(0, MAX_DM_CHARS)
    const line = `DM from ${from.name}: ${msg}`
    this.hooks.log(from.id, `DM to ${to.name}: ${msg}`)
    this.emit({ type: 'visit', from: from.id, to: to.id, why: 'message' })
    const display = `Message from ${from.name}: ${msg}`
    // A message to the CEO always starts a task (queued behind its current one), so a manager's
    // "I'm blocked" is never a note nobody reads, and it carries the Owner's request so the CEO
    // can tie it to the work. A woken manager may answer the CEO: the CEO's own wake-up can't
    // wake anyone, which ends the chain.
    if (
      to.ceo &&
      this.hooks.wake(
        to.id,
        {
          prompt:
            `${line}\n\nAct on it: decide, answer ${from.name} with message_agent or delegate ` +
            'the next step. Tell the Owner only what they need to know or decide.',
          from: from.name,
          display,
          request: this.requestOf.get(from.id),
          note: line
        },
        true
      )
    )
      return `Sent. ${to.name} will read it now, or after their current task if busy.`
    this.note(to.id, line)
    // Any other task started by a message can't start another, so agents can't wake each other
    // in a loop.
    const woke =
      !this.wokenTask.has(from.id) &&
      this.hooks.wake(to.id, {
        prompt:
          `${from.name} sent you a direct message (in your notes). Handle it briefly; ` +
          'reply with message_agent only if they need an answer.',
        from: from.name,
        display,
        request: this.requestOf.get(from.id)
      })
    return woke
      ? `Sent. ${to.name} was idle and has started a short task to read it.`
      : `Sent. ${to.name} will see it after their current tool call, or at their next task.`
  }

  // A note for an agent from the crew itself (a delegated task's result, a request the Owner
  // made directly): read at the agent's next tool call or task. With `wake`, the agent is
  // started on it right away, with the note in the message itself so it can't be missed; a
  // busy agent or a paused queue gets it as the next task instead (the queue is saved, so a
  // restart keeps it). True when the task was started or queued.
  deliver(agentId: string, line: string, wake?: WakeTask): boolean {
    if (
      wake &&
      this.hooks.wake(agentId, { ...wake, prompt: `${line}\n\n${wake.prompt}`, note: line }, true)
    )
      return true
    this.note(agentId, line)
    return false
  }

  private normalize(agent: BoardAgent, raw: string): string {
    // Board paths always use "/", so Windows paths compare like everyone else's.
    const r = (process.platform === 'win32' ? raw.replace(/\\/g, '/') : raw).trim()
    const pr = /^(?:pr[:\s#]*|#)(\d+)$/i.exec(r) ?? /\/pull\/(\d+)/.exec(r)
    if (pr) return `pr:${pr[1]}`
    const branch = /^branch:\s*(.+)$/i.exec(r)
    if (branch) return `branch:${branch[1].trim()}`
    // The repo root itself ("", ".", "./" or the workdir) is ".", which overlaps everything.
    if (isAbsolute(r)) {
      for (const base of [agent.workdir, agent.repo]) {
        if (!base) continue
        const rel = relative(base, r)
        if (!rel.startsWith('..') && !isAbsolute(rel)) return rel.split(sep).join('/') || '.'
      }
      return r.replace(/(.)\/+$/, '$1')
    }
    return r.replace(/^\.\//, '').replace(/\/+$/, '') || '.'
  }

  private touch(agent: BoardAgent, raw: string): void {
    // The CEO's small jobs happen in a manager's project folder, not its own: its edit counts
    // as one made there, so it is checked against what the managers hold in that folder.
    const home =
      agent.ceo &&
      isAbsolute(raw) &&
      this.agents().find((o) => !o.ceo && !isAbsolute(this.normalize(o, raw)))
    if (home) agent = { ...agent, workdir: scopeOf(home), repo: home.repo }
    const path = this.normalize(agent, raw)
    const scope = scopeOf(agent)
    this.state.touches = [
      ...this.state.touches.filter(
        (t) => !(t.agentId === agent.id && t.path === path && t.scope === scope)
      ),
      { agentId: agent.id, agentName: agent.name, path, scope, ts: Date.now() }
    ]
    this.check(agent, path, 'is editing', true)
    this.changed()
  }

  // Files git reports as changed in the agent's folder, each with a fingerprint (status, size,
  // mtime) so editing an already-modified file again still shows up. Null outside a repo.
  private async gitFiles(agent: BoardAgent): Promise<Map<string, string> | null> {
    let out: string
    try {
      // Not git(): its trimming would eat the leading space of " M file".
      out = (
        await run('git', ['-C', agent.workdir, 'status', '--porcelain=v1', '-z', '-uall'], {
          maxBuffer: 4 * 1024 * 1024
        })
      ).stdout
    } catch {
      return null
    }
    const snap = new Map<string, string>()
    const parts = out.split('\0')
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i]
      if (entry.length < 4) continue
      const path = entry.slice(3)
      // A rename or copy is followed by the path it came from.
      if (entry[0] === 'R' || entry[0] === 'C') i++
      let stamp = ''
      try {
        const st = statSync(join(agent.workdir, path))
        stamp = `${st.size}:${st.mtimeMs}`
      } catch {
        // deleted
      }
      snap.set(path, `${entry.slice(0, 2)}:${stamp}`)
    }
    return snap
  }

  private async sync(agent: BoardAgent, baseline: boolean): Promise<void> {
    const branch = await currentBranch(agent.workdir)
    if (branch) this.setBranch(agent, branch, !baseline)
    const snap = await this.gitFiles(agent)
    const before = this.snapshots.get(agent.id)
    const since = this.syncedAt.get(agent.id) ?? 0
    this.syncedAt.set(agent.id, Date.now())
    if (snap) this.snapshots.set(agent.id, snap)
    else this.snapshots.delete(agent.id)
    if (baseline || !snap || !before) return
    // Agents sharing one folder see each other's changes in git; a file someone else touched
    // since this agent last looked is theirs, not this agent's.
    const theirs = (path: string): boolean =>
      this.state.touches.some(
        (t) =>
          t.agentId !== agent.id &&
          t.ts >= since &&
          this.agents().some((o) => o.id === t.agentId && o.workdir === agent.workdir) &&
          t.path === this.normalize(agent, path)
      )
    for (const [path, stamp] of snap)
      if (before.get(path) !== stamp && !theirs(path)) this.touch(agent, path)
  }

  // `announce` is false when only noting where the agent starts: being on a branch at the start
  // of a task is not a switch, so it must not raise a conflict.
  private setBranch(agent: BoardAgent, branch: string, announce = true): void {
    // "HEAD" means detached: on no branch, so it can't collide with anyone's.
    if ((this.state.branches[agent.id] ?? 'HEAD') === branch) return
    const branches = { ...this.state.branches, [agent.id]: branch }
    if (branch === 'HEAD') delete branches[agent.id]
    this.state.branches = branches
    if (announce && branch !== 'HEAD') this.check(agent, `branch:${branch}`, 'switched to', true)
    this.changed()
  }

  // What other agents hold that could collide with `resource`; each hit becomes a conflict.
  private check(
    agent: BoardAgent,
    resource: string,
    verb: string,
    notifySelf = false
  ): BoardConflict[] {
    this.prune()
    const scope = scopeOf(agent)
    const found: BoardConflict[] = []
    for (const other of this.agents()) {
      if (other.id === agent.id) continue
      if (scopeOf(other) !== scope && !isAbsolute(resource)) continue
      const branch = this.state.branches[other.id]
      // Absolute paths (outside any repo) are compared across scopes.
      const held: Held[] = [
        ...this.state.claims
          .filter((c) => c.agentId === other.id && (c.scope === scope || isAbsolute(c.resource)))
          .map((c) => ({ resource: c.resource, how: 'has claimed', you: 'claimed' })),
        ...this.state.touches
          .filter((t) => t.agentId === other.id && (t.scope === scope || isAbsolute(t.path)))
          .map((t) => ({ resource: t.path, how: 'is editing', you: 'are editing' })),
        ...(branch && branch !== 'HEAD'
          ? [{ resource: `branch:${branch}`, how: 'is on', you: 'are on' }]
          : [])
      ]
      const hit = held.find((h) => overlaps(resource, h.resource))
      if (!hit) continue
      const conflict = this.conflict(agent, other, resource, hit, verb, notifySelf)
      if (conflict) found.push(conflict)
    }
    return found
  }

  private conflict(
    agent: BoardAgent,
    other: BoardAgent,
    resource: string,
    hit: Held,
    verb: string,
    notifySelf: boolean
  ): BoardConflict | null {
    const pair = [agent.id, other.id].sort().join('|')
    const repeat = this.state.conflicts.some(
      (c) =>
        [...c.agentIds].sort().join('|') === pair &&
        overlaps(c.resource, hit.resource) &&
        Date.now() - c.ts < CONFLICT_REPEAT_MS
    )
    if (repeat) return null
    const on = (id: string): string => {
      const b = this.state.branches[id]
      return b && !resource.startsWith('branch:') ? ` on branch ${b}` : ''
    }
    const conflict: BoardConflict = {
      id: randomUUID(),
      agentIds: [agent.id, other.id],
      resource: hit.resource,
      text: `${agent.name} ${verb} ${label(resource)}${on(agent.id)}, but ${other.name} ${hit.how} ${label(hit.resource)}${on(other.id)}.`,
      ts: Date.now()
    }
    this.state.conflicts = [conflict, ...this.state.conflicts].slice(0, MAX_CONFLICTS)
    this.note(
      other.id,
      `${agent.name} ${verb} ${label(resource)}${on(agent.id)}, which overlaps ${label(hit.resource)} that you ${hit.you}. Coordinate before changing it.`
    )
    if (notifySelf)
      this.note(
        agent.id,
        `${other.name} ${hit.how} ${label(hit.resource)}${on(other.id)}. Coordinate before changing ${label(resource)}.`
      )
    this.emit({ type: 'conflict', conflict })
    return conflict
  }

  private reply(done: string, found: BoardConflict[]): string {
    if (!found.length) return done
    return `${done} Heads up, this overlaps other agents' work:\n${found.map((c) => `- ${c.text}`).join('\n')}\nCoordinate before changing it (check read_board).`
  }

  private note(agentId: string, line: string): void {
    const all = [...(this.notes.get(agentId) ?? []), line]
    this.notes.set(agentId, all.slice(-MAX_NOTES))
    // Never silent: the agent's feed says which notes it will not see.
    if (all.length > MAX_NOTES)
      this.hooks.log(
        agentId,
        `Note limit reached (${MAX_NOTES}): dropped the oldest unread note: ${all[all.length - MAX_NOTES - 1].slice(0, 200)}`
      )
    this.save()
  }

  private drain(agentId: string): string | null {
    const lines = this.notes.get(agentId)
    if (!lines?.length) return null
    this.notes.delete(agentId)
    this.save()
    return `[Crew board] ${lines.join('\n[Crew board] ')}`
  }

  private render(forId: string): string {
    this.prune()
    const s = this.state
    const viewer = this.agents().find((a) => a.id === forId)
    const scope = viewer ? scopeOf(viewer) : null
    // The CEO oversees every project, so it sees the whole board.
    const inScope = (sc: string): boolean => !!viewer?.ceo || sc === scope
    const mine = (id: string): string => (id === forId ? ' (you)' : '')
    const claims = s.claims
      .filter((c) => inScope(c.scope))
      .map(
        (c: BoardClaim) =>
          `- ${c.agentName}${mine(c.agentId)} claimed ${label(c.resource)} (${ago(c.ts)})`
      )
    const names = new Map(this.agents().map((a) => [a.id, a.name]))
    const branches = Object.entries(s.branches)
      .filter(([id]) => names.has(id))
      .map(([id, b]) => `- ${names.get(id)}${mine(id)} is on branch ${b}`)
    const touches = s.touches
      .filter((t) => t.agentId !== forId && inScope(t.scope))
      .slice(-15)
      .map((t) => `- ${t.agentName} edited ${t.path} (${ago(t.ts)})`)
    const posts = s.posts.slice(0, 10).map((p) => {
      const extra = [
        p.files.length && `files: ${p.files.join(', ')}`,
        p.branch && `branch ${p.branch}`,
        p.pr && `PR #${p.pr}`
      ]
        .filter(Boolean)
        .join('; ')
      return `- ${p.agentName}${mine(p.agentId)} (${ago(p.ts)}): ${p.summary}${extra ? ` [${extra}]` : ''}`
    })
    const conflicts = s.conflicts
      .filter((c) => c.agentIds.includes(forId) && Date.now() - c.ts < CONFLICT_REPEAT_MS)
      .map((c) => `- ${c.text}`)
    const section = (title: string, lines: string[]): string =>
      `${title}:\n${lines.length ? lines.join('\n') : '- none'}`
    return [
      section('Claims', claims),
      section('Branches', branches),
      section("Others' recent edits", touches),
      section('Updates', posts),
      conflicts.length ? section('Your open conflicts', conflicts) : ''
    ]
      .filter(Boolean)
      .join('\n')
  }

  private prune(): void {
    const now = Date.now()
    const ids = new Set(this.agents().map((a) => a.id))
    this.state = {
      ...this.state,
      claims: this.state.claims.filter((c) => ids.has(c.agentId) && now - c.ts < CLAIM_TTL_MS),
      touches: this.state.touches.filter((t) => ids.has(t.agentId) && now - t.ts < TOUCH_TTL_MS)
    }
  }

  private changed(): void {
    this.prune()
    this.save()
    this.emit({ type: 'board', board: { ...this.state, requests: this.requests() } })
  }

  private save(): void {
    const stored: StoredBoard = {
      ...this.state,
      notes: Object.fromEntries(this.notes),
      delegations: Object.fromEntries(this.delegations),
      titles: Object.fromEntries(this.titles),
      held: this.held
    }
    try {
      writeJson(this.file, stored)
    } catch (err) {
      console.warn('Could not save the board', err)
    }
  }
}

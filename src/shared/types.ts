export type AgentStatus =
  | 'idle'
  | 'thinking'
  | 'running_tool'
  | 'waiting_approval'
  | 'done'
  | 'failed'
  // A task is ready but every run slot is taken (at most N managers work at once).
  | 'waiting_slot'

// Why a queue is held when the agent is over its daily budget.
export const PAUSED_BUDGET = 'Daily budget reached'
// The other reasons a queue is held (see AgentInfo.paused): the app restarted, the Owner
// stopped the running task, or this computer isn't on a Claude plan.
export const PAUSED_RESTART = 'Paused after the app restarted'
export const PAUSED_STOP = 'Stopped'
export const PAUSED_PLAN = 'Not on a Claude plan'

// The CEO: a permanent AI agent that takes the Owner's (the user's) requests, hands the work
// to the managers and reports back. Every crew has exactly one, with this id.
export const CEO_ID = 'ceo'
// Guide: a permanent helper that answers questions about the app (see src/main/guide.ts). It
// has no tools, works for nobody but the Owner and isn't part of the crew the CEO runs.
export const GUIDE_ID = 'guide'

export type TeamId = 'engineering' | 'research' | 'product' | 'ops' | 'design'

export const TEAMS: { id: TeamId; name: string }[] = [
  { id: 'engineering', name: 'Engineering' },
  { id: 'research', name: 'Research' },
  { id: 'product', name: 'Product' },
  { id: 'ops', name: 'Ops' },
  { id: 'design', name: 'Design' }
]

export type RoomKind = 'team' | 'office' | 'hangout' | 'lobby' | 'ceo' | 'briefing' | 'hall'

export interface RoomSpec {
  id: string
  name: string
  kind: RoomKind
  x: number
  y: number
  w: number
  h: number
  owner?: string
  // An office's department, which sets its colours (auto-arranged offices have one).
  team?: TeamId
  seats?: number
}

export interface OfficeLayout {
  rooms: RoomSpec[]
  auto?: boolean
}

// Smallest size (in tiles) at which each kind of room still fits its furniture.
export const MIN_ROOM: Record<RoomKind, { w: number; h: number }> = {
  team: { w: 10, h: 7 },
  office: { w: 10, h: 6 },
  hangout: { w: 11, h: 8 },
  lobby: { w: 8, h: 6 },
  ceo: { w: 9, h: 6 },
  briefing: { w: 8, h: 6 },
  hall: { w: 1, h: 1 }
}

export const REQUIRED_ROOMS: RoomKind[] = ['hangout', 'lobby', 'ceo', 'briefing']

export interface ToolRef {
  name: string
  summary: string
  // A command's one-line description, as the teammate wrote it; shown in place of the command.
  about?: string
}

export interface AgentInfo {
  id: string
  name: string
  role: string
  workdir: string
  model: string | null
  sessionId: string | null
  status: AgentStatus
  running: boolean
  tool: ToolRef | null
  activity: string
  team: TeamId
  parentId: string | null
  accent: number
  // Managers only; staff and contractors share a plain look.
  look?: LookId
  // Skin tone, an index into SKIN_TONES; absent is the first.
  skin?: number
  // How full the conversation's context is, in tokens, as of the last reply; absent until
  // one, and after a fresh conversation starts.
  context?: { used: number; window: number } | null
  queued: number
  kind: 'manager' | 'staff' | 'contractor'
  // Why the queue is on hold (after a restart, or a budget stop); null or absent when it runs.
  paused?: string | null
}

export interface PermissionRequest {
  id: string
  toolName: string
  input: Record<string, unknown>
  canAlwaysAllow: boolean
  agentId: string
  agentName: string
  // What "Always allow" would save as a standing rule for this agent.
  suggestedRule?: RuleSuggestion | null
}

export interface RateLimit {
  status: 'allowed' | 'allowed_warning' | 'rejected'
  type?: string
  utilization?: number
  resetsAt?: number
}

export interface TaskResult {
  ok: boolean
  durationMs: number
  turns: number
  text: string
  usage?: Usage
}

export type LogEntry =
  | {
      kind: 'task'
      ts: number
      text: string
      effort?: Effort
      from?: string
      // Handed out by the CEO on the Owner's behalf.
      delegated?: boolean
      // Plan first: nothing changes until the Owner approves the plan.
      plan?: boolean
    }
  | { kind: 'text'; ts: number; text: string }
  | {
      kind: 'tool_use'
      ts: number
      toolUseId: string
      name: string
      summary: string
      // A command's one-line description, as the teammate wrote it (see ToolRef).
      about?: string
    }
  | { kind: 'tool_result'; ts: number; toolUseId: string; isError: boolean; text: string }
  | {
      kind: 'permission'
      ts: number
      toolName: string
      decision: 'allow' | 'always' | 'deny'
      // Who decided when it wasn't the Owner live, e.g. "rule: npm test" or "Owner away".
      by?: string
    }
  | { kind: 'result'; ts: number; result: TaskResult }
  | { kind: 'error'; ts: number; text: string }
  | { kind: 'board'; ts: number; text: string }

export type AgentEvent =
  | { type: 'agent'; agent: AgentInfo }
  | { type: 'subagents'; subagents: AgentInfo[] }
  | { type: 'log'; entry: LogEntry }
  // A few more words of the reply (or of the thinking before it) being written right now. The
  // finished message still arrives whole as a 'log' entry, which replaces what was streamed.
  | { type: 'stream'; text: string; thinking: boolean }
  | { type: 'checklist'; items: ChecklistItem[] }
  | { type: 'queue'; items: QueuedItem[] }
  | { type: 'permission'; request: PermissionRequest | null; requests?: PermissionRequest[] }
  | { type: 'rate_limit'; rateLimit: RateLimit }
  | { type: 'usage'; usage: AgentUsage }
  | { type: 'budget_stop'; text: string }

export type AccessMode = 'default' | 'acceptEdits' | 'auto' | 'plan'
export type Personality = 'balanced' | 'terse' | 'friendly' | 'thorough' | 'bold'

export const ACCESS_MODES: { id: AccessMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Ask first', hint: 'Risky actions wait for your approval' },
  {
    id: 'acceptEdits',
    label: 'Auto-approve edits',
    hint: 'File edits go through; commands still ask'
  },
  { id: 'auto', label: 'Auto', hint: 'A classifier approves safe actions and asks when unsure' },
  { id: 'plan', label: 'Plan only', hint: 'Can read and plan, but never changes anything' }
]

export const PERSONALITIES: { id: Personality; label: string; prompt: string }[] = [
  { id: 'balanced', label: 'Balanced', prompt: '' },
  { id: 'terse', label: 'Terse', prompt: 'Be extremely concise in every message.' },
  { id: 'friendly', label: 'Friendly', prompt: 'Be warm and upbeat when you communicate.' },
  {
    id: 'thorough',
    label: 'Thorough',
    prompt: 'Be meticulous: verify your work and explain important trade-offs.'
  },
  {
    id: 'bold',
    label: 'Bold',
    prompt: 'Bias toward action and make reasonable calls without asking.'
  }
]

// What a manager wears on the map, so leads are easy to tell apart. Staff share a plain look,
// the CEO keeps the crown and the Owner has a look of their own.
export type LookId =
  | 'cap'
  | 'beanie'
  | 'headphones'
  | 'glasses'
  | 'bun'
  | 'spiky'
  | 'beret'
  | 'hood'
  | 'tophat'
  | 'cowboy'
  | 'mohawk'
  | 'bow'
  | 'viking'

// The skin tones a manager can have on the map, lightest first (the default).
export const SKIN_TONES = ['Light', 'Medium', 'Tan', 'Dark']

export const LOOKS: { id: LookId; name: string }[] = [
  { id: 'cap', name: 'Cap' },
  { id: 'beanie', name: 'Beanie' },
  { id: 'headphones', name: 'Headphones' },
  { id: 'glasses', name: 'Glasses' },
  { id: 'bun', name: 'Bun' },
  { id: 'spiky', name: 'Spiky hair' },
  { id: 'beret', name: 'Beret' },
  { id: 'hood', name: 'Hood' },
  { id: 'tophat', name: 'Top hat' },
  { id: 'cowboy', name: 'Cowboy hat' },
  { id: 'mohawk', name: 'Mohawk' },
  { id: 'bow', name: 'Bow' },
  { id: 'viking', name: 'Horned helmet' }
]

export const TOOL_GROUPS: { id: string; label: string; tools: string[] }[] = [
  { id: 'shell', label: 'Shell commands', tools: ['Bash'] },
  { id: 'edit', label: 'Edit files', tools: ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'] },
  { id: 'web', label: 'Web access', tools: ['WebFetch', 'WebSearch'] },
  { id: 'agents', label: 'Spawn subagents', tools: ['Task', 'Agent'] }
]

export interface StaffMember {
  key: string
  name: string
  role: string
  instructions: string
  model: string | null
  readOnly: boolean
}

export const MAX_STAFF = 8

export interface GitStatus {
  branch: string
  base: string
  changed: number
  ahead: number
  behind: number
}

export interface ProposedStaff {
  name: string
  role: string
  instructions: string
  readOnly: boolean
}

export interface ProposedManager {
  name: string
  team: TeamId
  role: string
  purpose: string
  scope: string[]
  instructions: string
  staff: ProposedStaff[]
}

export interface OrgProposal {
  project: string
  summary: string
  managers: ProposedManager[]
}

// A project started from scratch (New project): its folder, the Owner's idea, and the plan and
// team the CEO proposes while planning it with the Owner. 'planning' until the Owner hires the
// proposed team, 'hired' after.
// A proposed manager with the settings the CEO chose for them.
export interface PlannedManager extends ProposedManager {
  personality: Personality
  model: string | null
}

export interface ProjectPlan {
  summary: string
  managers: PlannedManager[]
  // The project notes (CLAUDE.md) the team gets; New project only.
  notes: string
}

export interface ProjectState {
  name: string
  dir: string
  idea: string
  git: boolean
  stage: 'planning' | 'hired'
  plan: ProjectPlan | null
  // Set up with Import: an existing repo, which the app doesn't write PLAN.md or CLAUDE.md in.
  imported?: boolean
  // New project: notes the Owner brought in from their Claude work (see readMaterial and
  // writeMaterial in main/project.ts), and the CEO's short summary of them, which opens the
  // project notes (CLAUDE.md). `work` counts the code, text and data files copied into the project;
  // `uncommitted` is why git could not commit them (they are in the folder, not in the branches).
  material?: { files: number; skipped: number; work?: number; uncommitted?: string }
  background?: string
}

// How the CEO sets up a new crew: a planning session of detailed questions, or from the
// Owner's own description. null: the CEO asks which.
export type SetupPath = 'session' | 'describe'

// What the Owner brings in at New project: pasted notes, a folder of notes, and a chat moved
// from Claude (its handoff pasted, or the zip Claude made). Folders and zips are paths the
// Owner picked in this run.
export interface MaterialInput {
  text?: string
  folder?: string
  handoffText?: string
  handoffZip?: string
}

export interface NewProjectInput {
  name: string
  idea: string
  // The folder the project's own folder is made in.
  parent: string
  path?: SetupPath | null
  // Optional: the Owner's own Claude work, to copy into the project and read before planning.
  material?: MaterialInput
}

// 'new' starts another crew for the project and puts it on screen; the current one keeps working.
export type ImportMode = 'add' | 'new'

// A crew, for the crew picker. Every crew runs at the same time; one is on screen.
export interface CrewSummary {
  id: string
  name: string
  managers: number
  // Folder names of the repos its managers work in.
  projects: string[]
  // Teammates on a task right now, and requests waiting for the Owner.
  working: number
  approvals: number
  // Requests held since the app restarted, waiting for Resume or Clear.
  held: number
}

export interface CrewList {
  // The crew on screen.
  active: string
  crews: CrewSummary[]
}

export interface AgentSettings {
  name: string
  role: string
  team: TeamId
  accent: number
  look: LookId
  // Skin tone, an index into SKIN_TONES; absent is the first (managers only).
  skin?: number
  // Other folders (another repo, say) they may also read and change, besides their own.
  extraDirs?: string[]
  purpose: string
  instructions: string
  model: string | null
  access: AccessMode
  blockedTools: string[]
  personality: Personality
  repo: string | null
  staff: StaffMember[]
  // Connectors and skills this teammate may not use (see Capabilities); the rest are theirs.
  blockedConnectors: string[]
  blockedSkills: string[]
}

// What a teammate gets from this computer's Claude setup besides its own tools: connectors
// (MCP servers: your claude.ai connectors, plugins', a project's) and skills (yours, your
// plugins' and the project's; Claude's built-in ones aren't listed).
export interface Capabilities {
  connectors: {
    name: string
    status: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled'
    // Where it is set up: claude.ai, a plugin, the project, your own settings.
    from: string
  }[]
  skills: { name: string; description: string }[]
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export interface ModelOption {
  value: string
  label: string
  description: string
  efforts: Effort[]
}

// One step of the checklist a teammate keeps for the Owner while it works (see the crew's
// checklist tool in board.ts).
export interface ChecklistItem {
  text: string
  status: 'pending' | 'in_progress' | 'completed'
}

// A request waiting in a teammate's queue, as the dashboard lists it.
export interface QueuedItem {
  id: string
  // What it asks for, as its bubble will show it.
  text: string
  // Who it is from when not typed by the Owner: "Schedule", "CEO", "Hand-off from Ada".
  from?: string
  // Typed by the Owner: it can be taken back into the message box to change it.
  own: boolean
}

export interface AgentSnapshot {
  settings: AgentSettings
  agent: AgentInfo
  staff: AgentInfo[]
  subagents: AgentInfo[]
  log: LogEntry[]
  // The oldest request waiting on the Owner; `permissions` lists all of them, oldest first.
  permission: PermissionRequest | null
  permissions: PermissionRequest[]
  usage: AgentUsage
  policy: AgentPolicy
  // The message being written right now (renderer only; see the 'stream' event).
  live?: { text: string; thinking: boolean }
  // The steps of the work in hand, as the teammate last reported them.
  checklist?: ChecklistItem[]
  // The requests waiting behind the one being worked on, next first.
  queue?: QueuedItem[]
}

export interface BriefingUpdate {
  agentId: string
  name: string
  accent: number
  // Absent in briefings saved before looks existed.
  look?: LookId
  skin?: number
  status: 'waiting' | 'speaking' | 'done'
  text: string
}

export interface Briefing {
  id: string
  startedAt: number
  finishedAt: number | null
  // The managers' updates, in roster order.
  updates: BriefingUpdate[]
  // The CEO's summary of them, for the Owner (absent in briefings saved before the CEO agent).
  headline?: BriefingUpdate | null
}

// Shared work board: what each agent has claimed, posted and recently touched.
export interface BoardClaim {
  agentId: string
  agentName: string
  resource: string
  scope: string
  ts: number
}

export interface BoardPost {
  agentId: string
  agentName: string
  summary: string
  files: string[]
  branch: string | null
  pr: string | null
  ts: number
}

export interface BoardTouch {
  agentId: string
  agentName: string
  path: string
  scope: string
  ts: number
}

export interface BoardConflict {
  id: string
  agentIds: [string, string]
  resource: string
  text: string
  ts: number
}

// One task the CEO handed out for a request of the Owner's, and how it stands.
export interface RequestTask {
  agentId: string
  task: string
  // working: queued or running. done: the manager reported it finished.
  // failed: it failed, or was stopped or thrown out of the queue before it finished.
  // waiting: held back until the managers in waitingOn finish their tasks.
  status: 'working' | 'done' | 'failed' | 'waiting'
  waitingOn?: string[]
}

// What the CEO delegated for one request of the Owner's, newest request first.
export interface RequestProgress {
  id: string
  // The Owner's words, shortened; empty if the app never saw them.
  title: string
  tasks: RequestTask[]
}

export interface BoardState {
  claims: BoardClaim[]
  posts: BoardPost[]
  touches: BoardTouch[]
  branches: Record<string, string>
  conflicts: BoardConflict[]
  requests?: RequestProgress[]
}

export interface CrewSnapshot {
  agents: AgentSnapshot[]
  briefing: Briefing | null
  layout: OfficeLayout
  board: BoardState
  away: AwayState
  handoffs: HandoffEvent[]
  crews: CrewList
  // The daily briefing runs by itself once a day (the Owner can turn that off).
  autoBriefing: boolean
  // Set for a crew started with New project.
  project: ProjectState | null
  hiring: HiringState
  // Which Claude program sessions run on: the installed one, or Claude Crew's own copy and why.
  claude: { installed: string | null; reason: string | null }
  // At most this many managers work at once; the rest wait for a run slot.
  slots: number
  schedules: Schedule[]
  todos: Todo[]
  // The trophies this crew has earned (ids from shared/progress), kept with the crew.
  trophies: string[]
}

// ---- Hiring on request: managers ask the CEO for a new manager, the CEO approves or declines ----

export interface HireSpec {
  name: string
  role: string
  team: TeamId
  purpose: string
}

// A manager's request, waiting for the CEO.
export interface HireRequest extends HireSpec {
  id: string
  byId: string
  by: string
  why: string
  ts: number
}

// One entry of the Hires list: a request that was approved (and its manager hired), declined,
// or whose manager was removed again. Only 'hired' ones count against the cap.
export interface HireRecord extends HireSpec {
  id: string
  // The new manager's agent id; null for a declined request.
  agentId: string | null
  by: string
  byId: string
  why: string
  // The CEO's reason for its decision.
  reason: string
  status: 'hired' | 'declined' | 'removed'
  ts: number
}

export interface HiringState {
  // "Let the crew hire": off until the Owner turns it on.
  enabled: boolean
  // The most managers hired this way at once.
  cap: number
  requests: HireRequest[]
  hires: HireRecord[]
}

export type VisitReason = 'delegate' | 'report' | 'message'

export type CrewEvent =
  | ({ agentId: string } & AgentEvent)
  | { type: 'roster'; agents: AgentSnapshot[] }
  | { type: 'briefing'; briefing: Briefing }
  | { type: 'layout'; layout: OfficeLayout }
  | { type: 'import'; activity: string }
  | { type: 'board'; board: BoardState }
  | { type: 'conflict'; conflict: BoardConflict }
  | { type: 'away'; away: AwayState }
  | { type: 'handoffs'; handoffs: HandoffEvent[] }
  | { type: 'crews'; crews: CrewList }
  | { type: 'autoBriefing'; on: boolean }
  | { type: 'project'; project: ProjectState | null }
  | { type: 'hiring'; hiring: HiringState }
  | { type: 'slots'; slots: number }
  | { type: 'schedules'; schedules: Schedule[] }
  | { type: 'todos'; todos: Todo[] }
  // One agent went to talk to another (a hand-off of work, a report back, a message): the map
  // walks the visitor over.
  | { type: 'visit'; from: string; to: string; why: VisitReason }
  // Another crew took over: everything in the snapshot replaces what was shown.
  | { type: 'switched'; snapshot: CrewSnapshot }
  // Guide points at part of the screen (a name from POINT_TARGETS; for a roster row, whose).
  | { type: 'point'; target: string; agent?: string }

export interface NewAgentInput {
  name: string
  role: string
  team: TeamId
  instructions: string
}

export type PermissionDecision = 'allow' | 'always' | 'deny'

// Usage as reported by the Agent SDK's result messages (cost is its estimate, not a bill).
export interface Usage {
  costUsd: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  turns: number
  tasks: number
}

export interface AgentUsage {
  // Local date (YYYY-MM-DD) that `today` counts.
  day: string
  today: Usage
  total: Usage
  lastTask: Usage | null
  // Earlier days, oldest first (the last 90 with any work), for the usage history.
  days?: DayUsage[]
}

export interface DayUsage {
  day: string
  costUsd: number
  tasks: number
}

// Limits per agent; null means no limit.
export interface BudgetCaps {
  taskTurns: number | null
  taskUsd: number | null
  dayUsd: number | null
}

// A standing approval: requests it matches are allowed without asking (also while away).
// tool "Edit" covers every file-editing tool. match: Bash = command prefix, Edit = path glob
// inside the agent's workdir, WebFetch = domain, others = prefix of the input; "" = any use.
export interface ApprovalRule {
  id: string
  tool: string
  match: string
}

export interface RuleSuggestion {
  tool: string
  match: string
}

// "When this agent finishes a task, give the result to `to`."
export interface HandoffRule {
  id: string
  to: string
  instruction: string
}

export interface HandoffSpec {
  to: string
  instruction: string
}

export interface AgentPolicy {
  caps: BudgetCaps
  rules: ApprovalRule[]
  // Standing hand-offs: apply to every task this agent finishes.
  handoffs: HandoffRule[]
}

export interface HandoffEvent {
  id: string
  ts: number
  from: string
  fromName: string
  to: string
  toName: string
  standing: boolean
  status: 'queued' | 'skipped'
  depth: number
  note: string
}

// One line of the "While you were away" digest.
export type AwayItem =
  | {
      kind: 'task'
      id: string
      ts: number
      agentId: string
      agentName: string
      ok: boolean
      text: string
      // What the task asked for (absent in digests saved before the CEO summarised them).
      task?: string
    }
  | { kind: 'handoff'; id: string; ts: number; agentId: string; agentName: string; text: string }
  | {
      kind: 'denied'
      id: string
      ts: number
      agentId: string
      agentName: string
      toolName: string
      summary: string
      // What the one-shot grant from Approve now must match (the summary in older digests).
      key?: string
      // The conversation it was denied in, which Approve now continues (absent in older digests).
      sessionId?: string | null
      approved: boolean
    }
  | { kind: 'budget'; id: string; ts: number; agentId: string; agentName: string; text: string }

export interface AwayDigest {
  since: number
  until: number
  items: AwayItem[]
  // The CEO's summary of the items, in plain words; undefined while it is being written.
  headline?: string | null
}

export interface AwayState {
  on: boolean
  since: number | null
  // Collected while away; becomes the digest when away mode is turned off.
  items: AwayItem[]
  digest: AwayDigest | null
}

// Something to do later, kept for the Owner and the CEO: an idea the Owner sent to the list, or a
// fix or improvement a teammate suggested. The crew's queue shows `summary`; the full entry
// (`details`) is on its manager's own list.
export interface Todo {
  // A short number, so the Owner and the CEO can say "item 12".
  id: string
  summary: string
  details: string
  // The manager whose list it is on; null until the CEO routes it.
  agentId: string | null
  // The teammate who suggested it; null when the Owner added it.
  byId: string | null
  byName: string
  // 'waiting' starts by itself once the team is free; 'doing' has gone to the CEO to hand out.
  status: 'open' | 'waiting' | 'doing' | 'done'
  createdAt: number
  doneAt: number | null
  // The CEO's request that is carrying it out, and how many handed-out tasks of it finished.
  request?: string
  finished?: number
  // How the CEO closed it (status 'done' with a label; the Owner closing it leaves these unset):
  // no longer needed, or folded into another item. `closedNote` is the CEO's reason.
  closedAs?: 'obsolete' | 'merged'
  closedNote?: string
  mergedInto?: string
}

// A request the app sends a teammate by itself, again and again (see shared/schedule.ts).
export type Repeat = 'day' | 'weekday' | 'week' | 'hours'

export interface Schedule {
  id: string
  agentId: string
  prompt: string
  repeat: Repeat
  // "HH:MM" on this computer's clock, for 'day', 'weekday' and 'week'.
  time: string
  // 0 (Sunday) to 6, for 'week'.
  day: number
  // For 'hours': every this many hours.
  hours: number
  enabled: boolean
  createdAt: number
  lastRun: number | null
}

export type ScheduleInput = Pick<
  Schedule,
  'agentId' | 'prompt' | 'repeat' | 'time' | 'day' | 'hours'
> & {
  // Set to change an existing schedule.
  id?: string
  enabled?: boolean
}

// A conversation with a teammate that Start fresh set aside: it can be read again and resumed.
export interface PastSummary {
  id: string
  // What the first task asked for.
  title: string
  startedAt: number
  endedAt: number
  tasks: number
  // Where a search matched, when it wasn't in the title.
  snippet?: string
}

// A match from searching every teammate's conversations: a past one, or the one they are in now
// (id CURRENT_CONVERSATION).
export interface ConversationHit extends PastSummary {
  agentId: string
  agentName: string
}
export const CURRENT_CONVERSATION = 'current'

// A command the Owner ran with a Run button, in a teammate's folder.
export interface CommandRun {
  id: string
  agentId: string
  command: string
  cwd: string
  startedAt: number
  // Null while it runs.
  endedAt: number | null
  exitCode: number | null
  // stdout and stderr as they came, the last 200,000 characters.
  output: string
  // Ended with Stop.
  stopped: boolean
}

// A prompt saved with /save in the composer, brought back with /name.
export interface SavedPrompt {
  name: string
  text: string
}
// The composer's own slash commands, which a saved prompt can't be named.
export const RESERVED_SLASH = ['stop', 'clear', 'review', 'save']

export interface PastConversation extends PastSummary {
  log: LogEntry[]
}

// Review & land
export interface ReviewFile {
  path: string
  status: string
  committed: boolean
}

export interface ReviewInfo {
  path: string
  branch: string
  base: string
  ahead: number
  behind: number
  files: ReviewFile[]
  diff: string
  truncated: boolean
}

// The pull request for a teammate's branch, as GitHub has it (see Review → Pull request).
export interface PrStatus {
  number: number
  url: string
  title: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  draft: boolean
  // 'MERGEABLE', 'CONFLICTING' or 'UNKNOWN' (GitHub is still working it out).
  mergeable: string
  // 'APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED', or '' when no review is required.
  reviewDecision: string
  checks: { name: string; state: 'pass' | 'fail' | 'pending'; url: string }[]
  // Review summaries, conversation comments and comments on lines of the code.
  feedback: { author: string; body: string; where?: string }[]
}

export interface CommandOutput {
  ok: boolean
  command: string
  output: string
}

// A crew worktree or branch that no agent uses any more.
export interface OrphanItem {
  id: string
  kind: 'worktree' | 'branch'
  repo: string
  path: string | null
  branch: string | null
  dirty: boolean
  note: string
}

// Guided tour (src/renderer/src/tour) and its demo project
export interface DemoAnswers {
  name: string
  bio: string
  colour: string
}

export interface DemoInfo {
  agentId: string
  dir: string
  // False when git isn't installed: the demo still works, without Review & land.
  git: boolean
}

export interface TourState {
  // The tour has been shown at least once, so it never starts by itself again.
  seen: boolean
  // Finished or skipped.
  done: boolean
  // Where the user left off, to resume from.
  step: string | null
  answers: DemoAnswers | null
  demo: DemoInfo | null
}

// 'signin': nobody is signed in. 'apikey': signed in, but billing an API key, another provider
// or a login without a Claude plan, which Claude Crew refuses to run on.
export type AccountCheck =
  | { ok: true; plan: string | null }
  | { ok: false; reason: 'signin' | 'apikey' | 'start'; detail?: string }

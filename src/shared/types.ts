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
      // The names of the files attached from the composer.
      attachments?: string[]
    }
  | { kind: 'text'; ts: number; text: string }
  | { kind: 'tool_use'; ts: number; toolUseId: string; name: string; summary: string }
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
export interface ProjectPlan {
  summary: string
  managers: { name: string; team: TeamId; role: string; purpose: string }[]
}

export interface ProjectState {
  name: string
  dir: string
  idea: string
  git: boolean
  stage: 'planning' | 'hired'
  plan: ProjectPlan | null
}

export interface NewProjectInput {
  name: string
  idea: string
  // The folder the project's own folder is made in.
  parent: string
}

// 'new' saves the current crew (it can be switched back to) and starts a crew for the project.
export type ImportMode = 'add' | 'new'

// A saved crew, for the crew picker. Only the active crew runs; the others wait on disk.
export interface CrewSummary {
  id: string
  name: string
  managers: number
  // Folder names of the repos its managers work in.
  projects: string[]
}

export interface CrewList {
  active: string
  crews: CrewSummary[]
}

export interface AgentSettings {
  name: string
  role: string
  team: TeamId
  accent: number
  look: LookId
  purpose: string
  instructions: string
  model: string | null
  access: AccessMode
  blockedTools: string[]
  personality: Personality
  repo: string | null
  staff: StaffMember[]
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export interface ModelOption {
  value: string
  label: string
  description: string
  efforts: Effort[]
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
}

export interface BriefingUpdate {
  agentId: string
  name: string
  accent: number
  // Absent in briefings saved before looks existed.
  look?: LookId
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

export interface BoardState {
  claims: BoardClaim[]
  posts: BoardPost[]
  touches: BoardTouch[]
  branches: Record<string, string>
  conflicts: BoardConflict[]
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

// ---- Files attached from the composer ----

// A file dropped, pasted or picked in the composer: an image, a PDF or a text file. The
// renderer sends it as base64 (NewAttachment); the main process checks it against the policy,
// keeps a copy in Claude Crew's own data folder (Attachment) and sends it to the manager with the
// prompt, as content blocks of the same user message.
export interface NewAttachment {
  name: string
  // Where the file lives on disk when the browser knows (a drop or a pick), for the policy
  // check; absent for a pasted image.
  path?: string
  mediaType: string
  data: string
}
export interface Attachment {
  name: string
  mediaType: string
  size: number
  file: string
}
export const ATTACHMENT_LIMITS = {
  count: 10,
  image: 5 * 1024 * 1024,
  pdf: 10 * 1024 * 1024,
  text: 200 * 1024
}
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const TEXT_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  log: 'text/plain',
  py: 'text/x-python',
  ts: 'text/plain',
  tsx: 'text/plain',
  js: 'text/plain',
  html: 'text/html',
  xml: 'text/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml'
}
// What the composer accepts, as the type it is sent with: images, PDFs and text files, by the
// browser's type or by the name when the browser gives none. Null for anything else.
export function attachmentType(name: string, mediaType: string): string | null {
  if (IMAGE_TYPES.includes(mediaType) || mediaType === 'application/pdf') return mediaType
  if (mediaType.startsWith('text/') || mediaType === 'application/json') return mediaType
  const ext = name.toLowerCase().split('.').pop() ?? ''
  return TEXT_BY_EXT[ext] ?? null
}
export const attachmentLimit = (mediaType: string): number =>
  IMAGE_TYPES.includes(mediaType)
    ? ATTACHMENT_LIMITS.image
    : mediaType === 'application/pdf'
      ? ATTACHMENT_LIMITS.pdf
      : ATTACHMENT_LIMITS.text

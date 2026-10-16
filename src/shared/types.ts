export type AgentStatus =
  'idle' | 'thinking' | 'running_tool' | 'waiting_approval' | 'done' | 'failed'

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
  queued: number
  kind: 'manager' | 'staff' | 'contractor'
}

export interface PermissionRequest {
  id: string
  toolName: string
  input: Record<string, unknown>
  canAlwaysAllow: boolean
  agentId: string
  agentName: string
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
}

export type LogEntry =
  | { kind: 'task'; ts: number; text: string; effort?: Effort }
  | { kind: 'text'; ts: number; text: string }
  | { kind: 'tool_use'; ts: number; toolUseId: string; name: string; summary: string }
  | { kind: 'tool_result'; ts: number; toolUseId: string; isError: boolean; text: string }
  | { kind: 'permission'; ts: number; toolName: string; decision: 'allow' | 'always' | 'deny' }
  | { kind: 'result'; ts: number; result: TaskResult }
  | { kind: 'error'; ts: number; text: string }
  | { kind: 'board'; ts: number; text: string }

export type AgentEvent =
  | { type: 'agent'; agent: AgentInfo }
  | { type: 'subagents'; subagents: AgentInfo[] }
  | { type: 'log'; entry: LogEntry }
  | { type: 'permission'; request: PermissionRequest | null }
  | { type: 'rate_limit'; rateLimit: RateLimit }

export type AccessMode = 'default' | 'acceptEdits' | 'auto' | 'plan'
export type Personality = 'balanced' | 'terse' | 'friendly' | 'thorough' | 'bold'

export const ACCESS_MODES: { id: AccessMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Ask the CEO', hint: 'Risky actions wait for your approval' },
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

export type ImportMode = 'add' | 'replace'

export interface AgentSettings {
  name: string
  role: string
  team: TeamId
  accent: number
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
  permission: PermissionRequest | null
}

export interface BriefingUpdate {
  agentId: string
  name: string
  accent: number
  status: 'waiting' | 'speaking' | 'done'
  text: string
}

export interface Briefing {
  id: string
  startedAt: number
  finishedAt: number | null
  updates: BriefingUpdate[]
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
}

export type CrewEvent =
  | ({ agentId: string } & AgentEvent)
  | { type: 'roster'; agents: AgentSnapshot[] }
  | { type: 'briefing'; briefing: Briefing }
  | { type: 'layout'; layout: OfficeLayout }
  | { type: 'import'; activity: string }
  | { type: 'board'; board: BoardState }
  | { type: 'conflict'; conflict: BoardConflict }

export interface NewAgentInput {
  name: string
  role: string
  team: TeamId
  instructions: string
}

export type PermissionDecision = 'allow' | 'always' | 'deny'

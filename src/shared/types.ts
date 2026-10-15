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
  | { kind: 'task'; ts: number; text: string }
  | { kind: 'text'; ts: number; text: string }
  | { kind: 'tool_use'; ts: number; toolUseId: string; name: string; summary: string }
  | { kind: 'tool_result'; ts: number; toolUseId: string; isError: boolean; text: string }
  | { kind: 'permission'; ts: number; toolName: string; decision: 'allow' | 'always' | 'deny' }
  | { kind: 'result'; ts: number; result: TaskResult }
  | { kind: 'error'; ts: number; text: string }

export type AgentEvent =
  | { type: 'agent'; agent: AgentInfo }
  | { type: 'subagents'; subagents: AgentInfo[] }
  | { type: 'log'; entry: LogEntry }
  | { type: 'permission'; request: PermissionRequest | null }
  | { type: 'rate_limit'; rateLimit: RateLimit }

export interface AgentSnapshot {
  agent: AgentInfo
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

export interface CrewSnapshot {
  agents: AgentSnapshot[]
  briefing: Briefing | null
}

export type CrewEvent =
  | ({ agentId: string } & AgentEvent)
  | { type: 'roster'; agents: AgentSnapshot[] }
  | { type: 'briefing'; briefing: Briefing }

export interface NewAgentInput {
  name: string
  role: string
  team: TeamId
  instructions: string
}

export type PermissionDecision = 'allow' | 'always' | 'deny'

import type {
  AgentEvent,
  AgentInfo,
  LogEntry,
  PermissionDecision,
  PermissionRequest
} from '../shared/types'

interface CrewApi {
  snapshot(): Promise<{
    agent: AgentInfo
    subagents: AgentInfo[]
    log: LogEntry[]
    permission: PermissionRequest | null
  }>
  run(prompt: string): Promise<void>
  stop(): Promise<void>
  reset(): Promise<void>
  respond(requestId: string, decision: PermissionDecision): Promise<void>
  pickWorkdir(): Promise<string | null>
  openPath(path: string): Promise<string>
  onEvent(cb: (event: AgentEvent) => void): () => void
}

declare global {
  interface Window {
    api: CrewApi
  }
}

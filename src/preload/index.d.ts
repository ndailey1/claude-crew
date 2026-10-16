import type {
  AgentSettings,
  CrewEvent,
  CrewSnapshot,
  Effort,
  ImportMode,
  OrgProposal,
  GitStatus,
  ModelOption,
  NewAgentInput,
  OfficeLayout,
  PermissionDecision
} from '../shared/types'

interface CrewApi {
  snapshot(): Promise<CrewSnapshot>
  run(id: string, prompt: string, effort?: Effort): Promise<number>
  startBriefing(): Promise<void>
  stop(id: string): Promise<void>
  reset(id: string): Promise<void>
  respond(id: string, requestId: string, decision: PermissionDecision): Promise<void>
  addAgent(input: NewAgentInput): Promise<string>
  updateAgent(id: string, patch: Partial<AgentSettings>): Promise<void>
  models(): Promise<ModelOption[]>
  gitStatus(id: string): Promise<GitStatus | null>
  dropWorktree(id: string): Promise<void>
  pickRepo(): Promise<string | null>
  analyzeRepo(repo: string): Promise<OrgProposal>
  cancelAnalysis(): Promise<void>
  importOrg(proposal: OrgProposal, repo: string, mode: ImportMode): Promise<void>
  setLayout(layout: OfficeLayout | null): Promise<void>
  removeAgent(id: string): Promise<void>
  pickWorkdir(id: string): Promise<string | null>
  openPath(path: string): Promise<string>
  onFocusAgent(cb: (agentId: string) => void): () => void
  onEvent(cb: (event: CrewEvent) => void): () => void
}

declare global {
  interface Window {
    api: CrewApi
  }
}

import type {
  AgentPolicy,
  AgentSettings,
  CommandOutput,
  CrewEvent,
  CrewSnapshot,
  Effort,
  ImportMode,
  OrgProposal,
  GitStatus,
  ModelOption,
  NewAgentInput,
  NewProjectInput,
  NewAttachment,
  OfficeLayout,
  PermissionDecision,
  HandoffSpec,
  OrphanItem,
  ReviewInfo,
  RuleSuggestion,
  AccountCheck,
  DemoInfo,
  TourState
} from '../shared/types'

interface CrewApi {
  snapshot(): Promise<CrewSnapshot>
  run(
    id: string,
    prompt: string,
    effort?: Effort,
    handoff?: HandoffSpec | null,
    /** A model for this task only; the agent's own setting otherwise. */
    model?: string,
    /** Files from the composer, sent with the prompt. */
    attachments?: NewAttachment[],
    /** Continue the last conversation instead of starting a fresh one. */
    followUp?: boolean
  ): Promise<number>
  /** Where a dropped or picked file lives on disk, or '' when unknown. */
  attachmentPath(file: File): string
  /** At most this many managers work at once. */
  setSlots(n: number): Promise<void>
  /** Answers a teammate's multiple-choice question (question text → chosen label(s)). */
  answer(id: string, requestId: string, answers: Record<string, string>): Promise<void>
  startBriefing(): Promise<void>
  stop(id: string): Promise<void>
  reset(id: string): Promise<void>
  respond(
    id: string,
    requestId: string,
    decision: PermissionDecision,
    rule?: RuleSuggestion | null
  ): Promise<void>
  names(): Promise<{ id: string; name: string }[]>
  setPolicy(id: string, patch: Partial<AgentPolicy>): Promise<void>
  resumeQueue(id: string): Promise<void>
  clearQueue(id: string): Promise<void>
  setAway(on: boolean): Promise<void>
  /** Whether the daily briefing runs by itself once a day. */
  setAutoBriefing(on: boolean): Promise<void>
  dismissDigest(): Promise<void>
  approveDenied(itemId: string): Promise<number>
  review(id: string): Promise<ReviewInfo>
  commit(id: string, message: string): Promise<CommandOutput>
  rebase(id: string): Promise<CommandOutput>
  openPr(id: string, title: string, body: string): Promise<CommandOutput>
  orphans(): Promise<OrphanItem[]>
  removeOrphan(orphanId: string): Promise<CommandOutput>
  addAgent(input: NewAgentInput): Promise<string>
  updateAgent(id: string, patch: Partial<AgentSettings>): Promise<void>
  models(): Promise<ModelOption[]>
  gitStatus(id: string): Promise<GitStatus | null>
  /** The files in the agent's folder (relative paths) that the composer's @ picker may name. */
  files(id: string): Promise<string[]>
  dropWorktree(id: string): Promise<void>
  pickRepo(): Promise<string | null>
  analyzeRepo(repo: string): Promise<OrgProposal>
  cancelAnalysis(): Promise<void>
  importOrg(proposal: OrgProposal, repo: string, mode: ImportMode): Promise<void>
  /** Saved crews: only the active one runs; switching needs every agent idle. */
  crews: {
    switch(id: string): Promise<void>
    rename(id: string, name: string): Promise<void>
    /** Deletes a saved crew that isn't active; its worktrees stay on disk. */
    remove(id: string): Promise<void>
  }
  /** Hiring on request: the switch and limit, and removing a hired manager. */
  hiring: {
    set(patch: { enabled?: boolean; cap?: number }): Promise<void>
    remove(hireId: string): Promise<void>
  }
  /** New project: a crew started from scratch, planned with the CEO. */
  project: {
    create(input: NewProjectInput): Promise<void>
    hire(): Promise<void>
    defaultParent(): Promise<string>
    pickParent(): Promise<string | null>
    reveal(): Promise<void>
  }
  setLayout(layout: OfficeLayout | null): Promise<void>
  removeAgent(id: string): Promise<void>
  pickWorkdir(id: string): Promise<string | null>
  openPath(path: string): Promise<string>
  /** 'darwin', 'win32' or 'linux' */
  platform: string
  /** Opens a terminal window that signs the user in to their Claude account. */
  signIn(): Promise<void>
  /** Windows only: true when Git for Windows (which Claude needs there) isn't installed. */
  needsGit(): Promise<boolean>
  /** Opens the Git for Windows download page in the browser. */
  getGit(): Promise<void>
  /** Windows/Linux: colours of the window buttons drawn over the top bar. */
  setTitleBar(color: string, symbolColor: string): Promise<void>
  tour: {
    get(): Promise<TourState>
    save(patch: Partial<TourState>): Promise<TourState>
    account(): Promise<AccountCheck>
    prepareDemo(): Promise<DemoInfo>
    site(): Promise<{ exists: boolean; path: string; modified: number }>
    openSite(): Promise<void>
    revealSite(): Promise<void>
  }
  onFocusAgent(cb: (agentId: string) => void): () => void
  onEvent(cb: (event: CrewEvent) => void): () => void
}

declare global {
  interface Window {
    api: CrewApi
  }
}

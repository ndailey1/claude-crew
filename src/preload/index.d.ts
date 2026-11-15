import type {
  AgentPolicy,
  AgentSettings,
  Capabilities,
  CommandOutput,
  CrewEvent,
  CrewSnapshot,
  Effort,
  ImportMode,
  OrgProposal,
  SetupPath,
  GitStatus,
  ModelOption,
  NewAgentInput,
  MaterialInput,
  NewProjectInput,
  OfficeLayout,
  PermissionDecision,
  HandoffSpec,
  OrphanItem,
  PastConversation,
  ConversationHit,
  CommandRun,
  PrStatus,
  SavedPrompt,
  PastSummary,
  ReviewInfo,
  RuleSuggestion,
  ScheduleInput,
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
    /** Plan first: the teammate only reads and plans until its plan is approved. */
    plan?: boolean,
    /** Continue the last conversation instead of starting a fresh one. */
    followUp?: boolean,
    /** The crew the window shows; refused if another crew took over meanwhile. */
    crewId?: string
  ): Promise<number>
  /** At most this many managers work at once. */
  setSlots(n: number): Promise<void>
  /** Sends a teammate's plan back with what should change; it presents a new one. */
  revisePlan(id: string, requestId: string, note: string): Promise<void>
  /** Answers a teammate's multiple-choice question (question text → chosen label(s)). */
  answer(id: string, requestId: string, answers: Record<string, string>): Promise<void>
  startBriefing(): Promise<void>
  stop(id: string): Promise<void>
  reset(id: string): Promise<void>
  /** Conversations Start fresh set aside, newest first; `query` searches titles and messages. */
  /** The pull request for a teammate's branch, or null when there is none. */
  prStatus(id: string): Promise<PrStatus | null>
  /** Sends the review feedback and failing checks to the teammate as a task. */
  fixPr(id: string): Promise<number>
  /** Merges the open pull request for the teammate's branch. */
  mergePr(id: string): Promise<CommandOutput>
  /** Opens a web page (a teammate's dev server, say) in the preview window. */
  preview(url: string): Promise<void>
  /** Run buttons: a suggested command run in a teammate's folder, streamed, stoppable. */
  commands: {
    run(id: string, command: string): Promise<CommandRun>
    stop(runId: string): Promise<void>
    list(): Promise<CommandRun[]>
    onUpdate(cb: (run: CommandRun) => void): () => void
  }
  /** Keeps these trophies with the crew on screen (added to what it has). */
  saveTrophies(list: string[]): Promise<void>
  /** Sums the conversation up (/compact) to free room in its context. */
  compact(id: string): Promise<number>
  /** Saves the current conversation as Markdown where the Owner picks; null if cancelled. */
  exportConversation(id: string): Promise<string | null>
  /** The CLAUDE.md in a teammate's folder (text null when there is none yet). */
  claudeMd: {
    get(id: string): Promise<{ path: string; text: string | null }>
    save(id: string, text: string): Promise<void>
  }
  /** Prompts saved with /save, for every crew. */
  prompts: {
    list(): Promise<SavedPrompt[]>
    save(text: string): Promise<SavedPrompt>
    remove(name: string): Promise<SavedPrompt[]>
  }
  history: {
    list(id: string, query?: string): Promise<PastSummary[]>
    /** Every teammate's conversations (current and past) that contain the query. */
    search(query: string): Promise<ConversationHit[]>
    get(id: string, pastId: string): Promise<PastConversation>
    /** Picks it up again; the current conversation takes its place in History. */
    resume(id: string, pastId: string): Promise<void>
    remove(id: string, pastId: string): Promise<void>
  }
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
  /** Every crew's queues held since the app restarted: carried on with, or emptied. */
  resumeHeld(): Promise<void>
  clearHeld(): Promise<void>
  /** One request in a teammate's queue. */
  queue: {
    /** Takes it out; resolves to what it asked for. */
    remove(id: string, qid: string): Promise<string>
    /** Moves it to the front. */
    first(id: string, qid: string): Promise<void>
  }
  /** Send now: a busy teammate stops what it is doing for this; its queue stays. */
  /** Send now: interrupts with this, using the model and effort picked in the composer. */
  redirect(
    id: string,
    prompt: string,
    effort?: Effort,
    model?: string,
    crewId?: string
  ): Promise<void>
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
  /** The to-do list: things to do later, for the Owner and the CEO to keep track of. */
  todos: {
    /** From a manager's Comms it goes on that manager's list; otherwise the CEO routes it. */
    add(text: string, agentId: string | null): Promise<string>
    /** 'now' sends it to the CEO at once; 'free' waits until its manager has nothing on. */
    start(id: string, when: 'now' | 'free'): Promise<void>
    set(id: string, status: 'open' | 'done'): Promise<void>
    remove(id: string): Promise<void>
  }
  /** Requests the app sends a teammate by itself, again and again. */
  schedules: {
    /** Adds one, or changes the one with `id` (which starts its wait again). */
    save(input: ScheduleInput): Promise<void>
    remove(id: string): Promise<void>
    /** Sends it now; a teammate whose queue is paused keeps it waiting. */
    run(id: string): Promise<void>
  }
  /** The connectors and skills a teammate gets from this computer's Claude setup. */
  capabilities(id: string): Promise<Capabilities>
  gitStatus(id: string): Promise<GitStatus | null>
  /** The files in the agent's folder (relative paths) that the composer's @ picker may name. */
  files(id: string): Promise<string[]>
  dropWorktree(id: string): Promise<void>
  /** Picks a folder and returns it, or null; nothing is saved. */
  pickDir(): Promise<string | null>
  pickRepo(): Promise<string | null>
  analyzeRepo(repo: string): Promise<OrgProposal>
  cancelAnalysis(): Promise<void>
  importOrg(proposal: OrgProposal, repo: string, mode: ImportMode): Promise<void>
  /** Saved crews: only the active one runs; switching needs every agent idle. */
  crews: {
    switch(id: string): Promise<void>
    rename(id: string, name: string): Promise<void>
    /** Deletes a crew that is not on screen and not working; its worktrees stay on disk. */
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
    /** Import: the folder's proposed crew goes to the CEO as a draft to set up with the Owner. */
    import(
      proposal: OrgProposal,
      repo: string,
      mode: ImportMode,
      path: SetupPath | null
    ): Promise<void>
    defaultParent(): Promise<string>
    pickParent(): Promise<string | null>
    /** A folder of notes to bring into a new project; null when cancelled. */
    pickMaterial(): Promise<string | null>
    /** The zip Claude made for "Move a chat from Claude"; null when cancelled. */
    pickHandoffZip(): Promise<string | null>
    /** How many files bringing this in reads and how many are left out for the caps. */
    previewMaterial(
      material: MaterialInput
    ): Promise<{ files: number; work: number; skipped: number }>
    reveal(): Promise<void>
  }
  setLayout(layout: OfficeLayout | null): Promise<void>
  removeAgent(id: string): Promise<void>
  pickWorkdir(id: string): Promise<string | null>
  openPath(path: string): Promise<string>
  pathForFile(file: File): string
  saveAttachment(name: string, data: Uint8Array): Promise<string>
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

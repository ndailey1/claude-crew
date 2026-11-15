import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  AgentPolicy,
  AgentSettings,
  CommandRun,
  Effort,
  HandoffSpec,
  ImportMode,
  OrgProposal,
  SetupPath,
  CrewEvent,
  NewAgentInput,
  MaterialInput,
  NewProjectInput,
  OfficeLayout,
  PermissionDecision,
  RuleSuggestion,
  ScheduleInput,
  TourState
} from '../shared/types'

const api = {
  snapshot: () => ipcRenderer.invoke('crew:snapshot'),
  run: (
    id: string,
    prompt: string,
    effort?: Effort,
    handoff?: HandoffSpec | null,
    model?: string,
    plan?: boolean,
    followUp?: boolean,
    crewId?: string
  ) =>
    ipcRenderer.invoke(
      'crew:run',
      id,
      prompt,
      effort,
      handoff ?? undefined,
      model,
      plan,
      followUp,
      crewId
    ),
  setSlots: (n: number) => ipcRenderer.invoke('crew:slots', n),
  revisePlan: (id: string, requestId: string, note: string) =>
    ipcRenderer.invoke('crew:revisePlan', id, requestId, note),
  answer: (id: string, requestId: string, answers: Record<string, string>) =>
    ipcRenderer.invoke('crew:answer', id, requestId, answers),
  stop: (id: string) => ipcRenderer.invoke('crew:stop', id),
  reset: (id: string) => ipcRenderer.invoke('crew:reset', id),
  compact: (id: string) => ipcRenderer.invoke('crew:compact', id),
  saveTrophies: (list: string[]) => ipcRenderer.invoke('crew:trophies', list),
  preview: (url: string) => ipcRenderer.invoke('preview:open', url),
  prStatus: (id: string) => ipcRenderer.invoke('crew:prStatus', id),
  fixPr: (id: string) => ipcRenderer.invoke('crew:fixPr', id),
  mergePr: (id: string) => ipcRenderer.invoke('crew:mergePr', id),
  commands: {
    run: (id: string, command: string) => ipcRenderer.invoke('commands:run', id, command),
    stop: (runId: string) => ipcRenderer.invoke('commands:stop', runId),
    list: () => ipcRenderer.invoke('commands:list'),
    onUpdate: (cb: (run: CommandRun) => void) => {
      const listener = (_: IpcRendererEvent, run: CommandRun): void => cb(run)
      ipcRenderer.on('commands:update', listener)
      return () => ipcRenderer.removeListener('commands:update', listener)
    }
  },
  exportConversation: (id: string) => ipcRenderer.invoke('crew:export', id),
  claudeMd: {
    get: (id: string) => ipcRenderer.invoke('crew:claudeMd:get', id),
    save: (id: string, text: string) => ipcRenderer.invoke('crew:claudeMd:save', id, text)
  },
  prompts: {
    list: () => ipcRenderer.invoke('prompts:list'),
    save: (text: string) => ipcRenderer.invoke('prompts:save', text),
    remove: (name: string) => ipcRenderer.invoke('prompts:remove', name)
  },
  history: {
    list: (id: string, query?: string) => ipcRenderer.invoke('history:list', id, query),
    search: (query: string) => ipcRenderer.invoke('history:search', query),
    get: (id: string, pastId: string) => ipcRenderer.invoke('history:get', id, pastId),
    resume: (id: string, pastId: string) => ipcRenderer.invoke('history:resume', id, pastId),
    remove: (id: string, pastId: string) => ipcRenderer.invoke('history:remove', id, pastId)
  },
  respond: (
    id: string,
    requestId: string,
    decision: PermissionDecision,
    rule?: RuleSuggestion | null
  ) => ipcRenderer.invoke('crew:respond', id, requestId, decision, rule ?? undefined),
  names: () => ipcRenderer.invoke('crew:names'),
  setPolicy: (id: string, patch: Partial<AgentPolicy>) =>
    ipcRenderer.invoke('crew:policy', id, patch),
  resumeQueue: (id: string) => ipcRenderer.invoke('crew:resumeQueue', id),
  clearQueue: (id: string) => ipcRenderer.invoke('crew:clearQueue', id),
  resumeHeld: () => ipcRenderer.invoke('crew:settleHeld', true),
  clearHeld: () => ipcRenderer.invoke('crew:settleHeld', false),
  queue: {
    remove: (id: string, qid: string): Promise<string> =>
      ipcRenderer.invoke('queue:remove', id, qid),
    first: (id: string, qid: string) => ipcRenderer.invoke('queue:first', id, qid)
  },
  redirect: (id: string, prompt: string, effort?: Effort, model?: string, crewId?: string) =>
    ipcRenderer.invoke('crew:redirect', id, prompt, effort, model, crewId),
  setAway: (on: boolean) => ipcRenderer.invoke('crew:away', on),
  setAutoBriefing: (on: boolean) => ipcRenderer.invoke('crew:autoBriefing', on),
  dismissDigest: () => ipcRenderer.invoke('crew:dismissDigest'),
  approveDenied: (itemId: string) => ipcRenderer.invoke('crew:approveDenied', itemId),
  review: (id: string) => ipcRenderer.invoke('crew:review', id),
  commit: (id: string, message: string) => ipcRenderer.invoke('crew:commit', id, message),
  rebase: (id: string) => ipcRenderer.invoke('crew:rebase', id),
  openPr: (id: string, title: string, body: string) =>
    ipcRenderer.invoke('crew:pr', id, title, body),
  orphans: () => ipcRenderer.invoke('crew:orphans'),
  removeOrphan: (orphanId: string) => ipcRenderer.invoke('crew:removeOrphan', orphanId),
  addAgent: (input: NewAgentInput) => ipcRenderer.invoke('crew:add', input),
  startBriefing: () => ipcRenderer.invoke('crew:briefing'),
  updateAgent: (id: string, patch: Partial<AgentSettings>) =>
    ipcRenderer.invoke('crew:update', id, patch),
  models: () => ipcRenderer.invoke('crew:models'),
  todos: {
    add: (text: string, agentId: string | null) => ipcRenderer.invoke('todo:add', text, agentId),
    start: (id: string, when: 'now' | 'free') => ipcRenderer.invoke('todo:start', id, when),
    set: (id: string, status: 'open' | 'done') => ipcRenderer.invoke('todo:set', id, status),
    remove: (id: string) => ipcRenderer.invoke('todo:remove', id)
  },
  schedules: {
    save: (input: ScheduleInput) => ipcRenderer.invoke('schedule:save', input),
    remove: (id: string) => ipcRenderer.invoke('schedule:remove', id),
    run: (id: string) => ipcRenderer.invoke('schedule:run', id)
  },
  capabilities: (id: string) => ipcRenderer.invoke('crew:capabilities', id),
  gitStatus: (id: string) => ipcRenderer.invoke('crew:git', id),
  files: (id: string) => ipcRenderer.invoke('crew:files', id),
  dropWorktree: (id: string) => ipcRenderer.invoke('crew:dropWorktree', id),
  pickRepo: () => ipcRenderer.invoke('crew:pickRepo'),
  pickDir: () => ipcRenderer.invoke('crew:pickDir'),
  analyzeRepo: (repo: string) => ipcRenderer.invoke('crew:analyze', repo),
  cancelAnalysis: () => ipcRenderer.invoke('crew:cancelAnalysis'),
  importOrg: (proposal: OrgProposal, repo: string, mode: ImportMode) =>
    ipcRenderer.invoke('crew:import', proposal, repo, mode),
  crews: {
    switch: (id: string) => ipcRenderer.invoke('crews:switch', id),
    rename: (id: string, name: string) => ipcRenderer.invoke('crews:rename', id, name),
    remove: (id: string) => ipcRenderer.invoke('crews:remove', id)
  },
  // Hiring on request: the switch and limit, and removing a hired manager.
  hiring: {
    set: (patch: { enabled?: boolean; cap?: number }) => ipcRenderer.invoke('hiring:set', patch),
    remove: (hireId: string) => ipcRenderer.invoke('hiring:remove', hireId)
  },
  // New project: start a crew from scratch and plan it with the CEO.
  project: {
    create: (input: NewProjectInput) => ipcRenderer.invoke('project:new', input),
    hire: () => ipcRenderer.invoke('project:hire'),
    // Import: the folder's proposed crew goes to the CEO as a draft to set up with the Owner.
    import: (proposal: OrgProposal, repo: string, mode: ImportMode, path: SetupPath | null) =>
      ipcRenderer.invoke('project:import', proposal, repo, mode, path),
    defaultParent: (): Promise<string> => ipcRenderer.invoke('project:defaultParent'),
    pickParent: (): Promise<string | null> => ipcRenderer.invoke('project:pickParent'),
    pickMaterial: (): Promise<string | null> => ipcRenderer.invoke('project:pickMaterial'),
    pickHandoffZip: (): Promise<string | null> => ipcRenderer.invoke('project:pickHandoffZip'),
    previewMaterial: (
      material: MaterialInput
    ): Promise<{ files: number; work: number; skipped: number }> =>
      ipcRenderer.invoke('project:previewMaterial', material),
    reveal: () => ipcRenderer.invoke('project:reveal')
  },
  setLayout: (layout: OfficeLayout | null) => ipcRenderer.invoke('crew:layout', layout),
  removeAgent: (id: string) => ipcRenderer.invoke('crew:remove', id),
  pickWorkdir: (id: string) => ipcRenderer.invoke('crew:pickWorkdir', id),
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
  // Where a dropped or picked file lives on disk; '' for one that was pasted (see saveAttachment).
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  saveAttachment: (name: string, data: Uint8Array): Promise<string> =>
    ipcRenderer.invoke('attach:save', name, data),
  platform: process.platform,
  signIn: () => ipcRenderer.invoke('claude:signIn'),
  needsGit: () => ipcRenderer.invoke('system:needsGit'),
  getGit: () => ipcRenderer.invoke('system:getGit'),
  setTitleBar: (color: string, symbolColor: string) =>
    ipcRenderer.invoke('window:titleBar', color, symbolColor),
  tour: {
    get: () => ipcRenderer.invoke('tour:get'),
    save: (patch: Partial<TourState>) => ipcRenderer.invoke('tour:save', patch),
    account: () => ipcRenderer.invoke('tour:account'),
    prepareDemo: () => ipcRenderer.invoke('tour:prepareDemo'),
    site: () => ipcRenderer.invoke('tour:site'),
    openSite: () => ipcRenderer.invoke('tour:openSite'),
    revealSite: () => ipcRenderer.invoke('tour:revealSite')
  },
  onFocusAgent: (cb: (agentId: string) => void) => {
    const listener = (_: IpcRendererEvent, agentId: string): void => cb(agentId)
    ipcRenderer.on('crew:focus', listener)
    return () => ipcRenderer.removeListener('crew:focus', listener)
  },
  onEvent: (cb: (event: CrewEvent) => void) => {
    const listener = (_: IpcRendererEvent, event: CrewEvent): void => cb(event)
    ipcRenderer.on('crew:event', listener)
    return () => ipcRenderer.removeListener('crew:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

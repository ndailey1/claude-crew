import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AgentSettings,
  Effort,
  ImportMode,
  OrgProposal,
  CrewEvent,
  NewAgentInput,
  OfficeLayout,
  PermissionDecision
} from '../shared/types'

const api = {
  snapshot: () => ipcRenderer.invoke('crew:snapshot'),
  run: (id: string, prompt: string, effort?: Effort) =>
    ipcRenderer.invoke('crew:run', id, prompt, effort),
  stop: (id: string) => ipcRenderer.invoke('crew:stop', id),
  reset: (id: string) => ipcRenderer.invoke('crew:reset', id),
  respond: (id: string, requestId: string, decision: PermissionDecision) =>
    ipcRenderer.invoke('crew:respond', id, requestId, decision),
  addAgent: (input: NewAgentInput) => ipcRenderer.invoke('crew:add', input),
  startBriefing: () => ipcRenderer.invoke('crew:briefing'),
  updateAgent: (id: string, patch: Partial<AgentSettings>) =>
    ipcRenderer.invoke('crew:update', id, patch),
  models: () => ipcRenderer.invoke('crew:models'),
  gitStatus: (id: string) => ipcRenderer.invoke('crew:git', id),
  dropWorktree: (id: string) => ipcRenderer.invoke('crew:dropWorktree', id),
  pickRepo: () => ipcRenderer.invoke('crew:pickRepo'),
  analyzeRepo: (repo: string) => ipcRenderer.invoke('crew:analyze', repo),
  cancelAnalysis: () => ipcRenderer.invoke('crew:cancelAnalysis'),
  importOrg: (proposal: OrgProposal, repo: string, mode: ImportMode) =>
    ipcRenderer.invoke('crew:import', proposal, repo, mode),
  setLayout: (layout: OfficeLayout | null) => ipcRenderer.invoke('crew:layout', layout),
  removeAgent: (id: string) => ipcRenderer.invoke('crew:remove', id),
  pickWorkdir: (id: string) => ipcRenderer.invoke('crew:pickWorkdir', id),
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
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

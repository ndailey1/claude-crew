import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AgentSettings,
  Effort,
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
  setLayout: (layout: OfficeLayout | null) => ipcRenderer.invoke('crew:layout', layout),
  removeAgent: (id: string) => ipcRenderer.invoke('crew:remove', id),
  pickWorkdir: (id: string) => ipcRenderer.invoke('crew:pickWorkdir', id),
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
  onEvent: (cb: (event: CrewEvent) => void) => {
    const listener = (_: IpcRendererEvent, event: CrewEvent): void => cb(event)
    ipcRenderer.on('crew:event', listener)
    return () => ipcRenderer.removeListener('crew:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

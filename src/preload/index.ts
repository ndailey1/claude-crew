import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AgentEvent, PermissionDecision } from '../shared/types'

const api = {
  snapshot: () => ipcRenderer.invoke('agent:snapshot'),
  run: (prompt: string) => ipcRenderer.invoke('agent:run', prompt),
  stop: () => ipcRenderer.invoke('agent:stop'),
  reset: () => ipcRenderer.invoke('agent:reset'),
  respond: (requestId: string, decision: PermissionDecision) =>
    ipcRenderer.invoke('agent:respond', requestId, decision),
  pickWorkdir: () => ipcRenderer.invoke('agent:pickWorkdir'),
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
  onEvent: (cb: (event: AgentEvent) => void) => {
    const listener = (_: IpcRendererEvent, event: AgentEvent): void => cb(event)
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

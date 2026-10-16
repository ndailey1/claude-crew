import { app, Notification, type BrowserWindow } from 'electron'
import type { AgentSnapshot, CrewEvent } from '../shared/types'

const clip = (text: string, max = 140): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// Dock badge for pending approvals, plus notifications while the window isn't focused.
export class Alerts {
  private names = new Map<string, string>()
  private pending = new Set<string>()

  constructor(
    private window: () => BrowserWindow | null,
    agents: AgentSnapshot[]
  ) {
    this.remember(agents)
  }

  handle(event: CrewEvent): void {
    if (event.type === 'roster') return this.remember(event.agents)
    if (!('agentId' in event)) return
    const id = event.agentId
    const name = this.names.get(id) ?? id
    switch (event.type) {
      case 'agent':
        this.names.set(id, event.agent.name)
        return
      case 'permission':
        if (event.request) {
          this.pending.add(id)
          const input = event.request.input
          const detail = String(input.command ?? input.file_path ?? input.url ?? '')
          this.notify(
            `${event.request.agentName} needs your approval`,
            clip(`${event.request.toolName}${detail ? `: ${detail}` : ''}`),
            id
          )
        } else this.pending.delete(id)
        this.badge()
        return
      case 'log':
        if (event.entry.kind === 'result') {
          const { ok, text } = event.entry.result
          this.notify(ok ? `${name} finished a task` : `${name}'s task failed`, clip(text), id)
        }
        return
    }
  }

  private remember(agents: AgentSnapshot[]): void {
    for (const a of agents) this.names.set(a.agent.id, a.agent.name)
    const ids = new Set(agents.map((a) => a.agent.id))
    for (const id of this.pending) if (!ids.has(id)) this.pending.delete(id)
    this.badge()
  }

  private badge(): void {
    app.setBadgeCount(this.pending.size)
  }

  private notify(title: string, body: string, agentId: string): void {
    const win = this.window()
    if (!Notification.isSupported() || (win?.isFocused() && win.isVisible())) return
    const note = new Notification({ title, body })
    note.on('click', () => {
      const target = this.window()
      if (!target) return
      if (target.isMinimized()) target.restore()
      target.show()
      target.focus()
      target.webContents.send('crew:focus', agentId)
    })
    note.show()
  }
}

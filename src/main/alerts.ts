import { app, Notification, type BrowserWindow } from 'electron'
import type { AgentSnapshot, CrewEvent } from '../shared/types'

const clip = (text: string, max = 140): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// Dock badge for pending approvals, plus notifications while the window isn't focused.
// In away mode only budget stops and errors notify.
export class Alerts {
  private names = new Map<string, string>()
  private pending = new Set<string>()
  // The request each agent last notified about, so a growing queue doesn't repeat it.
  private shown = new Map<string, string>()

  constructor(
    private window: () => BrowserWindow | null,
    agents: AgentSnapshot[],
    private away: () => boolean = () => false
  ) {
    this.remember(agents)
  }

  handle(event: CrewEvent): void {
    if (event.type === 'roster') return this.remember(event.agents)
    if (event.type === 'switched') return this.remember(event.snapshot.agents)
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
          if (this.shown.get(id) === event.request.id) return this.badge()
          this.shown.set(id, event.request.id)
          const input = event.request.input
          const question = event.request.toolName === 'AskUserQuestion'
          const first = Array.isArray(input.questions)
            ? (input.questions as { question?: unknown }[])[0]?.question
            : undefined
          const detail = question
            ? String(first ?? '')
            : String(input.command ?? input.file_path ?? input.url ?? '')
          if (!this.away())
            this.notify(
              `${event.request.agentName} ${question ? 'has a question for you' : 'needs your approval'}`,
              clip(question ? detail : `${event.request.toolName}${detail ? `: ${detail}` : ''}`),
              id
            )
        } else {
          this.pending.delete(id)
          this.shown.delete(id)
        }
        this.badge()
        return
      case 'budget_stop':
        this.notify(`${name} hit a budget limit`, clip(event.text), id)
        return
      case 'log':
        if (event.entry.kind === 'result') {
          const { ok, text } = event.entry.result
          // Budget stops already notified through 'budget_stop'.
          if (!ok && text.startsWith('Stopped: ')) return
          if (ok && this.away()) return
          this.notify(ok ? `${name} finished a task` : `${name}'s task failed`, clip(text), id)
        } else if (event.entry.kind === 'error' && event.entry.text !== 'Task stopped') {
          if (!event.entry.text.startsWith('Budget stop: '))
            this.notify(`${name} ran into an error`, clip(event.entry.text), id)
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

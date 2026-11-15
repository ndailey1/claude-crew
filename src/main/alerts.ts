import { app, Notification, type BrowserWindow } from 'electron'
import type { AgentSnapshot, CrewEvent } from '../shared/types'
import { LIMIT_REACHED } from './plan'
import { cap, describe } from '../shared/describe'
import { plainFailure } from '../shared/plain'
import { testMode } from './testMode'

const key = (crewId: string, agentId: string): string => `${crewId}/${agentId}`

const clip = (text: string, max = 140): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// Dock badge for pending approvals, plus notifications while the window isn't focused, for
// every crew (agent ids repeat across crews, e.g. each has a CEO, so they are kept per crew).
// In away mode only budget stops and errors notify.
export class Alerts {
  // Keyed by crew and agent (see key).
  private names = new Map<string, string>()
  // Each teammate's folder, so a notification names a file in it by its short name.
  private dirs = new Map<string, string>()
  private pending = new Set<string>()
  // The request each agent last notified about, so a growing queue doesn't repeat it.
  private shown = new Map<string, string>()
  // When the plan's limit was last notified: the tasks it fails right after aren't repeated.
  private limitAt = 0

  constructor(
    private window: () => BrowserWindow | null,
    private away: () => boolean = () => false,
    // Brings the window to the front (making it again if it was closed) on a crew's agent.
    private show: (crewId: string, agentId: string) => void = () => undefined,
    // The crew's name to put in a notification, or null to leave it out.
    private crewName: (crewId: string) => string | null = () => null
  ) {}

  handle(crewId: string, event: CrewEvent): void {
    if (event.type === 'roster') return this.remember(crewId, event.agents)
    if (!('agentId' in event)) return
    const agentId = event.agentId
    const id = key(crewId, agentId)
    const name = this.names.get(id) ?? agentId
    const notify = (title: string, body: string): void => {
      const crew = this.crewName(crewId)
      this.notify(crew ? `${crew} · ${title}` : title, body, () => this.show(crewId, agentId))
    }
    switch (event.type) {
      case 'agent':
        this.names.set(id, event.agent.name)
        this.dirs.set(id, event.agent.workdir)
        return
      case 'permission':
        if (event.request) {
          this.pending.add(id)
          if (this.shown.get(id) === event.request.id) return this.badge()
          this.shown.set(id, event.request.id)
          const input = event.request.input
          const question = event.request.toolName === 'AskUserQuestion'
          const plan = event.request.toolName === 'ExitPlanMode'
          const first = Array.isArray(input.questions)
            ? (input.questions as { question?: unknown }[])[0]?.question
            : undefined
          const detail = String(first ?? '')
          if (!this.away())
            notify(
              `${event.request.agentName} ${question ? 'has a question for you' : plan ? 'has a plan for you' : 'needs your approval'}`,
              clip(
                question
                  ? detail
                  : plan
                    ? String(input.plan ?? '')
                    : // In the chat's words: "Wants to run a command: build the site".
                      cap(
                        `wants to ${describe(event.request.toolName, input, this.dirs.get(id)).ask}`
                      )
              )
            )
        } else {
          this.pending.delete(id)
          this.shown.delete(id)
        }
        this.badge()
        return
      case 'budget_stop':
        if (event.text.startsWith(LIMIT_REACHED)) {
          // The plan's usage limit: one notification for the crew, not one per task.
          this.limitAt = Date.now()
          notify(LIMIT_REACHED, clip(event.text))
        } else notify(`${name} hit a budget limit`, clip(event.text))
        return
      case 'log':
        if (event.entry.kind === 'result') {
          const { ok, text } = event.entry.result
          // Budget stops already notified through 'budget_stop'.
          if (!ok && text.startsWith('Stopped: ')) return
          if (!ok && this.limitFailure(text)) return
          if (ok && this.away()) return
          notify(
            ok ? `${name} finished a task` : `${name}'s task failed`,
            clip(ok ? text : plainFailure(text, name).say)
          )
        } else if (event.entry.kind === 'error' && event.entry.text !== 'Task stopped') {
          if (event.entry.text.startsWith('Budget stop: ')) return
          if (this.limitFailure(event.entry.text)) return
          notify(`${name} ran into an error`, clip(plainFailure(event.entry.text, name).say))
        }
        return
    }
  }

  // A crew's roster: names to notify with, and nobody removed stays counted as waiting.
  remember(crewId: string, agents: AgentSnapshot[]): void {
    for (const a of agents) {
      this.names.set(key(crewId, a.agent.id), a.agent.name)
      this.dirs.set(key(crewId, a.agent.id), a.agent.workdir)
    }
    const ids = new Set(agents.map((a) => key(crewId, a.agent.id)))
    for (const id of this.pending)
      if (id.startsWith(key(crewId, '')) && !ids.has(id)) this.pending.delete(id)
    this.badge()
  }

  private badge(): void {
    // A test run posts no badge or notification: they can sound, prompt for permission or
    // activate the app.
    if (testMode) return
    app.setBadgeCount(this.pending.size)
  }

  // A task failing on the plan's limit just after the limit was notified.
  private limitFailure(text: string): boolean {
    return Date.now() - this.limitAt < 60_000 && /limit/i.test(text)
  }

  private notify(title: string, body: string, onClick: () => void): void {
    if (testMode) return
    const win = this.window()
    if (!Notification.isSupported() || (win?.isFocused() && win.isVisible())) return
    const note = new Notification({ title, body })
    note.on('click', onClick)
    note.show()
  }
}

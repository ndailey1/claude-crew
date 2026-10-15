import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { is } from '@electron-toolkit/utils'
import { AgentSession, type AgentConfig } from './agent'
import {
  TEAMS,
  type AgentSnapshot,
  type Briefing,
  type CrewEvent,
  type CrewSnapshot,
  type NewAgentInput,
  type PermissionDecision,
  type TeamId
} from '../shared/types'

type StoredAgent = Omit<AgentConfig, 'persona'> & { instructions: string }

const DEFAULT_CREW: Omit<StoredAgent, 'workdir'>[] = [
  {
    id: 'engineer',
    name: 'Engineer',
    role: 'Software engineer',
    team: 'engineering',
    accent: 0,
    instructions: 'Write, fix and refactor code. Run the tests that cover what you change.'
  },
  {
    id: 'researcher',
    name: 'Researcher',
    role: 'Researcher',
    team: 'research',
    accent: 1,
    instructions:
      'Investigate questions by reading code, docs and the web. Report findings with sources.'
  },
  {
    id: 'product',
    name: 'PM',
    role: 'Product manager',
    team: 'product',
    accent: 2,
    instructions: 'Turn goals into clear specs, plans and task breakdowns. Prioritise ruthlessly.'
  },
  {
    id: 'ops',
    name: 'Ops',
    role: 'Operations engineer',
    team: 'ops',
    accent: 3,
    instructions:
      'Handle builds, deploys, scripts and infrastructure. Be careful with anything irreversible.'
  },
  {
    id: 'designer',
    name: 'Designer',
    role: 'Designer',
    team: 'design',
    accent: 4,
    instructions: 'Own UI, copy and visual polish. Keep things consistent and accessible.'
  }
]

function persona(a: StoredAgent): string {
  const team = TEAMS.find((t) => t.id === a.team)?.name ?? a.team
  return [
    `You are "${a.name}", the ${a.role} on the ${team} team of a Claude Crew — a team of agents managed from a desktop dashboard.`,
    'The CEO (the user) is your boss and the top of the chain of command; you report to them.',
    'The CEO watches your progress live and approves risky actions from the dashboard.',
    'Work autonomously, keep messages short, and end each task with a brief summary of what changed.',
    a.instructions
  ]
    .filter(Boolean)
    .join(' ')
}

export class Crew {
  private agents: StoredAgent[]
  private sessions = new Map<string, AgentSession>()
  private file = join(app.getPath('userData'), 'crew.json')
  private briefingFile = join(app.getPath('userData'), 'briefing.json')
  private briefing: Briefing | null = null

  constructor(private emit: (event: CrewEvent) => void) {
    this.agents = this.load()
    for (const a of this.agents) this.start(a)
    try {
      if (existsSync(this.briefingFile)) {
        const stored = JSON.parse(readFileSync(this.briefingFile, 'utf8')) as Briefing
        // A briefing interrupted by quitting is shown as finished with what it had.
        this.briefing = { ...stored, finishedAt: stored.finishedAt ?? Date.now() }
      }
    } catch {
      this.briefing = null
    }
  }

  snapshot(): CrewSnapshot {
    return { agents: this.agentSnapshots(), briefing: this.briefing }
  }

  run(id: string, prompt: string): number {
    if (!prompt.trim()) throw new Error('Empty request')
    return this.session(id).enqueue(prompt.trim())
  }

  async startBriefing(): Promise<void> {
    if (this.briefing && !this.briefing.finishedAt) throw new Error('A briefing is already running')
    const briefing: Briefing = {
      id: randomUUID(),
      startedAt: Date.now(),
      finishedAt: null,
      updates: this.agents.map((a) => ({
        agentId: a.id,
        name: a.name,
        accent: a.accent,
        status: 'waiting',
        text: ''
      }))
    }
    const publish = (): void => {
      this.briefing = { ...briefing, updates: briefing.updates.map((u) => ({ ...u })) }
      this.emit({ type: 'briefing', briefing: this.briefing })
    }
    publish()
    for (const update of briefing.updates) {
      const session = this.sessions.get(update.agentId)
      update.status = 'speaking'
      publish()
      update.text = session
        ? await session.briefingUpdate()
        : 'Left the company before the briefing.'
      update.status = 'done'
      publish()
    }
    briefing.finishedAt = Date.now()
    publish()
    writeFileSync(this.briefingFile, JSON.stringify(this.briefing, null, 2))
  }

  stop(id: string): void {
    this.session(id).stop()
  }

  reset(id: string): void {
    this.session(id).resetSession()
  }

  respond(id: string, requestId: string, decision: PermissionDecision): void {
    this.session(id).respond(requestId, decision)
  }

  setWorkdir(id: string, workdir: string): void {
    this.session(id).setWorkdir(workdir)
    this.agents.find((a) => a.id === id)!.workdir = workdir
    this.save()
  }

  add(input: NewAgentInput): string {
    const name = input.name.trim().slice(0, 12)
    if (!name) throw new Error('Agent needs a name')
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'agent'
    const id = this.agents.some((a) => a.id === base) ? `${base}-${randomUUID().slice(0, 4)}` : base
    const agent: StoredAgent = {
      id,
      name,
      role: input.role.trim() || 'Generalist',
      team: input.team,
      accent: this.agents.reduce((m, a) => Math.max(m, a.accent + 1), 0),
      instructions: input.instructions.trim(),
      workdir: this.defaultWorkdir(id)
    }
    this.agents.push(agent)
    this.start(agent)
    this.save()
    this.emitRoster()
    return id
  }

  remove(id: string): void {
    const session = this.session(id)
    if (session.busy) throw new Error('Stop the agent before removing it')
    this.sessions.delete(id)
    this.agents = this.agents.filter((a) => a.id !== id)
    this.save()
    this.emitRoster()
  }

  stopAll(): void {
    for (const s of this.sessions.values()) s.stop()
  }

  private session(id: string): AgentSession {
    const s = this.sessions.get(id)
    if (!s) throw new Error(`Unknown agent: ${id}`)
    return s
  }

  private start(a: StoredAgent): void {
    const config: AgentConfig = { ...a, persona: persona(a) }
    this.sessions.set(
      a.id,
      new AgentSession(config, (event) => this.emit({ agentId: a.id, ...event }))
    )
  }

  private agentSnapshots(): AgentSnapshot[] {
    return this.agents.map((a) => this.session(a.id).snapshot())
  }

  private emitRoster(): void {
    this.emit({ type: 'roster', agents: this.agentSnapshots() })
  }

  private defaultWorkdir(id: string): string {
    return is.dev ? resolve('sandbox', id) : join(app.getPath('userData'), 'workspaces', id)
  }

  private load(): StoredAgent[] {
    if (existsSync(this.file)) {
      try {
        const stored = JSON.parse(readFileSync(this.file, 'utf8')) as StoredAgent[]
        if (Array.isArray(stored) && stored.length) return stored
      } catch {
        copyFileSync(this.file, `${this.file}.bak`)
      }
    }
    const crew = DEFAULT_CREW.map((a) => ({ ...a, workdir: this.defaultWorkdir(a.id) }))
    this.agents = crew
    this.save()
    return crew
  }

  private save(): void {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.agents, null, 2))
  }
}

export function isTeam(value: string): value is TeamId {
  return TEAMS.some((t) => t.id === value)
}

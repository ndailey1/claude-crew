import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type {
  AgentDefinition,
  PermissionResult,
  PermissionUpdate,
  SDKMessage
} from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentEvent,
  AgentInfo,
  AccessMode,
  AgentSnapshot,
  Effort,
  AgentStatus,
  ToolRef,
  LogEntry,
  PermissionDecision,
  PermissionRequest,
  StaffMember,
  TeamId
} from '../shared/types'
import type { Coordination } from './board'
import { currentBranch } from './git'

interface PendingPermission {
  request: PermissionRequest
  suggestions?: PermissionUpdate[]
  resolve: (result: PermissionResult) => void
  askerKey?: string
}

export interface AgentConfig {
  id: string
  name: string
  role: string
  persona: string
  workdir: string
  team: TeamId
  accent: number
  model: string | null
  access: AccessMode
  blockedTools: string[]
  staff: StaffMember[]
}

export type SessionSnapshot = Omit<AgentSnapshot, 'settings'>

interface Subagent {
  info: AgentInfo
  taskId?: string
  backgrounded: boolean
  finished: boolean
}

const SPAWN_TOOLS = new Set(['Task', 'Agent'])
const SUBAGENT_TEAMS: Record<string, TeamId> = { Explore: 'research', Plan: 'product' }
const SUBAGENT_NAMES: Record<string, string> = { Explore: 'Explorer', Plan: 'Planner' }
const SUB_LINGER_MS = 2500
const BRIEFING_TIMEOUT_MS = 3 * 60 * 1000
const CREW_TOOLS = 'mcp__crew'
const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'TodoWrite']

function staffAccent(key: string): number {
  return [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 997, 7)
}
const BRIEFING_PROMPT =
  'Daily briefing with the CEO. Give a 2-3 sentence standup update in plain text: what you have done, ' +
  'what is in progress, and any blockers or decisions you need from the CEO. Do not use any tools.'

function subagentName(type?: string): string {
  if (!type || type === 'general-purpose') return 'Helper'
  if (SUBAGENT_NAMES[type]) return SUBAGENT_NAMES[type]
  const last = type.split(':').pop()!.replace(/[-_]+/g, ' ').trim()
  return (last.charAt(0).toUpperCase() + last.slice(1)).slice(0, 10)
}

const TOOL_SUMMARY_KEYS = [
  'command',
  'file_path',
  'pattern',
  'url',
  'query',
  'description',
  'prompt'
]

function summarizeToolInput(input: Record<string, unknown>): string {
  for (const key of TOOL_SUMMARY_KEYS) {
    if (typeof input[key] === 'string') return input[key] as string
  }
  return JSON.stringify(input)
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((c) => (c?.type === 'text' ? c.text : `[${c?.type}]`)).join('\n')
  }
  return ''
}

export class AgentSession {
  private info: AgentInfo
  private log: LogEntry[] = []
  // Requests waiting on the CEO, oldest first; the dashboard shows the oldest.
  private pending = new Map<string, PendingPermission>()
  private abort: AbortController | null = null
  private briefingAbort: AbortController | null = null
  private subs = new Map<string, Subagent>()
  private queue: { prompt: string; effort?: Effort }[] = []

  constructor(
    private config: AgentConfig,
    private emit: (event: AgentEvent) => void,
    private coord?: Coordination
  ) {
    mkdirSync(config.workdir, { recursive: true })
    this.info = {
      id: config.id,
      name: config.name,
      role: config.role,
      workdir: config.workdir,
      model: null,
      sessionId: null,
      status: 'idle',
      running: false,
      tool: null,
      activity: 'Waiting for a task',
      team: config.team,
      parentId: null,
      accent: config.accent,
      queued: 0,
      kind: 'manager'
    }
  }

  snapshot(): SessionSnapshot {
    return {
      agent: this.info,
      staff: this.staffInfos(),
      subagents: this.subagentList(),
      log: this.log,
      permission: this.oldestPending()?.request ?? null
    }
  }

  get busy(): boolean {
    return this.abort !== null
  }

  // Takes effect from the next task; the running one keeps its options.
  applyConfig(config: AgentConfig): void {
    this.config = { ...config, workdir: this.config.workdir }
    this.update({ name: config.name, role: config.role, team: config.team, accent: config.accent })
  }

  setWorkdir(workdir: string): void {
    if (this.busy) throw new Error('Cannot change workdir while a task is running')
    this.config.workdir = workdir
    this.update({ workdir, sessionId: null })
  }

  resetSession(): void {
    if (this.busy) throw new Error('Cannot reset while a task is running')
    this.log = []
    this.queue = []
    this.subs.clear()
    this.emitSubs()
    this.update({ sessionId: null, status: 'idle', activity: 'Waiting for a task' })
  }

  async run(prompt: string, effort?: Effort): Promise<void> {
    if (this.busy) throw new Error(`${this.info.name} is already working on a task`)
    this.abort = new AbortController()
    this.update({ running: true })
    this.push({ kind: 'task', ts: Date.now(), text: prompt, effort })
    this.setStatus('thinking', 'Starting session…')

    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const coord = this.coord
      let notes: string | null = null
      if (coord) {
        const branch = await currentBranch(this.config.workdir)
        if (branch) coord.setBranch(branch)
        coord.beginTask()
        notes = coord.drainNotes()
        if (notes) this.push({ kind: 'board', ts: Date.now(), text: notes })
      }
      const q = query({
        prompt,
        options: {
          cwd: this.config.workdir,
          resume: this.info.sessionId ?? undefined,
          abortController: this.abort,
          permissionMode: this.config.access,
          model: this.config.model ?? undefined,
          effort,
          disallowedTools: this.config.blockedTools,
          agents: this.config.staff.length ? this.staffDefinitions() : undefined,
          systemPrompt: {
            type: 'preset',
            preset: 'claude_code',
            append: [this.config.persona, coord?.context(), notes && `Notes for you:\n${notes}`]
              .filter(Boolean)
              .join('\n\n')
          },
          ...(coord && {
            mcpServers: { crew: await coord.server() },
            // Crew tools are approved in canUseTool below (an allowedTools entry would shadow it).
            // Board notes (conflicts, other agents' claims) reach the model mid-task.
            hooks: {
              PostToolUse: [
                {
                  hooks: [
                    async (input) => {
                      // A subagent's tool call: leave the notes for the manager to read.
                      if (input.agent_id) return {}
                      const note = coord.drainNotes()
                      if (note) this.push({ kind: 'board', ts: Date.now(), text: note })
                      return note
                        ? {
                            hookSpecificOutput: {
                              hookEventName: 'PostToolUse' as const,
                              additionalContext: note
                            }
                          }
                        : {}
                    }
                  ]
                }
              ]
            }
          }),
          canUseTool: (toolName, input, { signal, suggestions, agentID }) =>
            toolName.startsWith(`${CREW_TOOLS}__`)
              ? Promise.resolve({ behavior: 'allow', updatedInput: input })
              : this.requestPermission(toolName, input, signal, suggestions, agentID)
        }
      })
      for await (const msg of q) this.handle(msg)
    } catch (err) {
      if (this.abort?.signal.aborted) {
        this.push({ kind: 'error', ts: Date.now(), text: 'Task stopped' })
        this.setStatus('idle', 'Stopped')
      } else {
        this.push({
          kind: 'error',
          ts: Date.now(),
          text: String(err instanceof Error ? err.message : err)
        })
        this.setStatus('failed', 'Session error')
      }
    } finally {
      this.clearPending({ behavior: 'deny', message: 'Session ended' })
      const aborted = this.abort.signal.aborted
      for (const id of this.subs.keys()) this.finishSub(id, !aborted)
      this.abort = null
      const finished =
        this.info.status === 'done'
          ? 'Task complete'
          : this.info.status === 'failed'
            ? 'Task failed'
            : this.info.activity
      if (aborted) this.queue = []
      const next = this.queue.shift()
      this.update({ running: false, activity: finished, queued: this.queue.length })
      if (next)
        setTimeout(() => {
          // Something else may have started in the gap; keep this one at the front of the queue.
          if (this.busy) {
            this.queue.unshift(next)
            this.update({ queued: this.queue.length })
          } else void this.run(next.prompt, next.effort)
        }, 0)
    }
  }

  // Runs now if idle, otherwise queues; returns the position in the queue (0 = started now).
  enqueue(prompt: string, effort?: Effort): number {
    if (!this.busy) {
      void this.run(prompt, effort)
      return 0
    }
    this.queue.push({ prompt, effort })
    this.update({ queued: this.queue.length })
    return this.queue.length
  }

  async briefingUpdate(): Promise<string> {
    const lastTask = [...this.log].reverse().find((e) => e.kind === 'task')
    const lastReply = [...this.log].reverse().find((e) => e.kind === 'text')
    const fromState = (): string => {
      const queued = this.queue.length
        ? ` ${this.queue.length} more request(s) queued after this.`
        : ''
      if (this.busy && lastTask) {
        return `Heads-down on "${lastTask.text.slice(0, 160)}". Right now: ${this.info.activity}.${queued}`
      }
      if (lastTask) {
        const reply = lastReply ? ` Latest: ${lastReply.text.split('\n')[0].slice(0, 200)}` : ''
        return `Last task was "${lastTask.text.slice(0, 160)}".${reply}`
      }
      return 'Nothing on my plate yet — ready for assignments.'
    }
    if (this.busy || !this.info.sessionId) return fromState()

    // A hung fork must not leave the briefing stuck; stop() also aborts it.
    const abort = new AbortController()
    this.briefingAbort = abort
    const timer = setTimeout(() => abort.abort(), BRIEFING_TIMEOUT_MS)
    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const q = query({
        prompt: BRIEFING_PROMPT,
        options: {
          cwd: this.config.workdir,
          resume: this.info.sessionId,
          forkSession: true,
          abortController: abort,
          model: this.config.model ?? undefined,
          maxTurns: 1,
          allowedTools: [],
          systemPrompt: { type: 'preset', preset: 'claude_code', append: this.config.persona },
          canUseTool: async () => ({ behavior: 'deny', message: 'No tools during the briefing.' })
        }
      })
      const parts: string[] = []
      for await (const msg of q) {
        if (msg.type !== 'assistant' || msg.parent_tool_use_id) continue
        for (const block of msg.message.content) if (block.type === 'text') parts.push(block.text)
      }
      return parts.join('\n').trim() || fromState()
    } catch {
      return fromState()
    } finally {
      clearTimeout(timer)
      if (this.briefingAbort === abort) this.briefingAbort = null
    }
  }

  // A line in this agent's feed from outside its own session (e.g. a crew board message).
  notice(text: string): void {
    this.push({ kind: 'board', ts: Date.now(), text })
  }

  stop(): void {
    this.clearPending({ behavior: 'deny', message: 'Stopped by user', interrupt: true })
    this.abort?.abort()
    this.briefingAbort?.abort()
  }

  respond(requestId: string, decision: PermissionDecision): void {
    const p = this.pending.get(requestId)
    if (!p) return
    this.push({ kind: 'permission', ts: Date.now(), toolName: p.request.toolName, decision })
    this.settle(
      requestId,
      decision === 'deny'
        ? {
            behavior: 'deny',
            message: 'The user denied this action from the Claude Crew dashboard.'
          }
        : {
            behavior: 'allow',
            updatedInput: p.request.input,
            updatedPermissions: decision === 'always' ? p.suggestions : undefined
          }
    )
    const tool = { name: p.request.toolName, summary: summarizeToolInput(p.request.input) }
    if (p.askerKey && this.subs.has(p.askerKey)) {
      this.updateSub(
        p.askerKey,
        decision === 'deny'
          ? { status: 'thinking', tool: null, activity: 'Action denied' }
          : { status: 'running_tool', tool, activity: `Running ${tool.name}` }
      )
    } else if (decision === 'deny') this.setStatus('thinking', 'Action denied')
    else
      this.setStatus('running_tool', `Running ${p.request.toolName}`, {
        name: p.request.toolName,
        summary: summarizeToolInput(p.request.input)
      })
  }

  private requestPermission(
    toolName: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    suggestions?: PermissionUpdate[],
    agentID?: string
  ): Promise<PermissionResult> {
    return new Promise((resolve) => {
      const found = this.subagentFor(agentID)
      const asker = found?.[1].info
      const request: PermissionRequest = {
        id: randomUUID(),
        toolName,
        input,
        canAlwaysAllow: !!suggestions?.length,
        agentId: asker?.id ?? this.info.id,
        agentName: asker?.name ?? this.info.name
      }
      const first = this.pending.size === 0
      this.pending.set(request.id, { request, suggestions, resolve, askerKey: found?.[0] })
      signal.addEventListener('abort', () =>
        this.settle(request.id, { behavior: 'deny', message: 'Aborted' })
      )
      // Later requests queue behind the one on screen and are shown as it is answered.
      if (first) this.emit({ type: 'permission', request })
      const tool = { name: toolName, summary: summarizeToolInput(input) }
      if (found) {
        this.updateSub(found[0], {
          status: 'waiting_approval',
          tool,
          activity: `Needs approval: ${toolName}`
        })
      } else this.setStatus('waiting_approval', `Needs approval: ${toolName}`, tool)
    })
  }

  private oldestPending(): PendingPermission | undefined {
    return this.pending.values().next().value
  }

  // Answers one request; if it was the one on screen, shows the next (or none).
  private settle(requestId: string, result: PermissionResult): void {
    const p = this.pending.get(requestId)
    if (!p) return
    const shown = this.oldestPending() === p
    this.pending.delete(requestId)
    p.resolve(result)
    if (shown) this.emit({ type: 'permission', request: this.oldestPending()?.request ?? null })
  }

  private clearPending(result: PermissionResult): void {
    if (!this.pending.size) return
    const all = [...this.pending.values()]
    this.pending.clear()
    for (const p of all) p.resolve(result)
    this.emit({ type: 'permission', request: null })
  }

  private handle(msg: SDKMessage): void {
    const ts = Date.now()
    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init') this.update({ model: msg.model, sessionId: msg.session_id })
        else if (msg.subtype === 'task_started' && msg.tool_use_id) {
          const sub = this.subs.get(msg.tool_use_id)
          if (sub) {
            sub.taskId = msg.task_id
            sub.backgrounded = !!msg.is_backgrounded
          }
        } else if (msg.subtype === 'task_notification') {
          const id =
            msg.tool_use_id ??
            [...this.subs.entries()].find(([, s]) => s.taskId === msg.task_id)?.[0]
          if (id) this.finishSub(id, msg.status === 'completed')
        }
        break
      case 'assistant':
        if (msg.parent_tool_use_id) {
          this.handleSubagentAssistant(msg.parent_tool_use_id, msg.message.content)
          break
        }
        for (const block of msg.message.content) {
          if (block.type === 'text' && block.text.trim()) {
            this.push({ kind: 'text', ts, text: block.text })
            this.setStatus('thinking', 'Thinking…')
          } else if (block.type === 'tool_use') {
            const input = (block.input ?? {}) as Record<string, unknown>
            const summary = summarizeToolInput(input)
            this.push({ kind: 'tool_use', ts, toolUseId: block.id, name: block.name, summary })
            this.coord?.observe(block.name, input)
            if (SPAWN_TOOLS.has(block.name)) this.spawnSub(block.id, input)
            this.setStatus('running_tool', `${block.name}: ${summary.slice(0, 80)}`, {
              name: block.name,
              summary
            })
          }
        }
        break
      case 'user': {
        if (msg.parent_tool_use_id) {
          this.updateSub(msg.parent_tool_use_id, {
            status: 'thinking',
            tool: null,
            activity: 'Thinking…'
          })
          break
        }
        const content = msg.message.content
        if (!Array.isArray(content)) break
        for (const block of content) {
          if (block.type !== 'tool_result') continue
          const sub = this.subs.get(block.tool_use_id)
          if (sub && !sub.backgrounded) this.finishSub(block.tool_use_id, !block.is_error)
          this.push({
            kind: 'tool_result',
            ts,
            toolUseId: block.tool_use_id,
            isError: !!block.is_error,
            text: toolResultText(block.content).slice(0, 4000)
          })
        }
        this.setStatus('thinking', 'Thinking…')
        break
      }
      case 'rate_limit_event': {
        const r = msg.rate_limit_info
        this.emit({
          type: 'rate_limit',
          rateLimit: {
            status: r.status,
            type: r.rateLimitType,
            utilization: r.utilization,
            resetsAt: r.resetsAt
          }
        })
        break
      }
      case 'result': {
        const ok = msg.subtype === 'success'
        this.push({
          kind: 'result',
          ts,
          result: {
            ok,
            durationMs: msg.duration_ms,
            turns: msg.num_turns,
            text: ok ? msg.result : msg.subtype.replace(/_/g, ' ')
          }
        })
        this.setStatus(ok ? 'done' : 'failed', 'Wrapping up session…')
        break
      }
    }
  }

  private subagentList(): AgentInfo[] {
    return [...this.subs.values()].map((s) => s.info)
  }

  private emitSubs(): void {
    this.emit({ type: 'subagents', subagents: this.subagentList() })
  }

  private subagentFor(agentID?: string): [string, Subagent] | undefined {
    if (!agentID) return undefined
    const live = [...this.subs.entries()].filter(([, s]) => !s.finished)
    return live.find(([, s]) => s.taskId === agentID) ?? (live.length === 1 ? live[0] : undefined)
  }

  private staffInfo(m: StaffMember): AgentInfo {
    return {
      id: `${this.config.id}:${m.key}`,
      name: m.name,
      role: m.role,
      workdir: this.config.workdir,
      model: m.model,
      sessionId: null,
      status: 'idle',
      running: false,
      tool: null,
      activity: 'At their desk',
      team: this.config.team,
      parentId: this.config.id,
      accent: staffAccent(m.key),
      queued: 0,
      kind: 'staff'
    }
  }

  private staffInfos(): AgentInfo[] {
    return this.config.staff.map((m) => this.staffInfo(m))
  }

  private staffDefinitions(): Record<string, AgentDefinition> {
    return Object.fromEntries(
      this.config.staff.map((m) => [
        m.key,
        {
          description: `${m.name}, ${m.role}. Delegate work in this area to ${m.name}.`,
          prompt: [
            `You are ${m.name}, ${m.role}, reporting to ${this.config.name}.`,
            m.instructions
          ]
            .filter(Boolean)
            .join(' '),
          model: m.model ?? undefined,
          tools: m.readOnly ? READ_ONLY_TOOLS : undefined
        }
      ])
    )
  }

  private spawnSub(toolUseId: string, input: Record<string, unknown>): void {
    const type = typeof input.subagent_type === 'string' ? input.subagent_type : undefined
    const member = this.config.staff.find((m) => m.key === type)
    const busy = (id: string): boolean =>
      [...this.subs.values()].some((s) => !s.finished && s.info.id === id)
    if (member && !busy(`${this.config.id}:${member.key}`)) {
      this.subs.set(toolUseId, {
        backgrounded: false,
        finished: false,
        info: {
          ...this.staffInfo(member),
          status: 'thinking',
          running: true,
          activity: typeof input.description === 'string' ? input.description : 'Starting…'
        }
      })
      this.emitSubs()
      return
    }
    this.subs.set(toolUseId, {
      backgrounded: false,
      finished: false,
      info: {
        id: toolUseId,
        name: subagentName(type),
        role: typeof input.description === 'string' ? input.description : 'Subagent',
        workdir: this.config.workdir,
        model: null,
        sessionId: null,
        status: 'thinking',
        running: true,
        tool: null,
        activity: 'Starting…',
        team: (type && SUBAGENT_TEAMS[type]) || this.config.team,
        parentId: this.info.id,
        accent: this.config.accent + 1 + this.subs.size,
        queued: 0,
        kind: 'contractor'
      }
    })
    this.emitSubs()
  }

  private handleSubagentAssistant(parentId: string, content: unknown[]): void {
    for (const block of content as {
      type: string
      text?: string
      name?: string
      input?: unknown
    }[]) {
      if (block.type === 'text' && block.text?.trim()) {
        this.updateSub(parentId, { status: 'thinking', tool: null, activity: 'Thinking…' })
      } else if (block.type === 'tool_use' && block.name) {
        const input = (block.input ?? {}) as Record<string, unknown>
        this.coord?.observe(block.name, input)
        const summary = summarizeToolInput(input)
        this.updateSub(parentId, {
          status: 'running_tool',
          tool: { name: block.name, summary },
          activity: `${block.name}: ${summary.slice(0, 80)}`
        })
      }
    }
  }

  private updateSub(id: string, patch: Partial<AgentInfo>): void {
    const sub = this.subs.get(id)
    if (!sub || sub.finished) return
    const awaitingApproval =
      sub.info.status === 'waiting_approval' &&
      [...this.pending.values()].some((p) => p.askerKey === id)
    if (awaitingApproval && patch.status !== 'waiting_approval') return
    sub.info = { ...sub.info, ...patch }
    this.emitSubs()
  }

  private finishSub(id: string, ok: boolean): void {
    const sub = this.subs.get(id)
    if (!sub || sub.finished) return
    sub.info = {
      ...sub.info,
      status: ok ? 'done' : 'failed',
      running: false,
      tool: null,
      activity: ok ? 'Task complete' : 'Task failed'
    }
    sub.finished = true
    this.emitSubs()
    setTimeout(() => {
      if (this.subs.get(id) !== sub) return
      this.subs.delete(id)
      this.emitSubs()
    }, SUB_LINGER_MS)
  }

  private push(entry: LogEntry): void {
    this.log.push(entry)
    this.emit({ type: 'log', entry })
  }

  private setStatus(status: AgentStatus, activity: string, tool: ToolRef | null = null): void {
    this.update({ status, activity, tool })
  }

  private update(patch: Partial<AgentInfo>): void {
    this.info = { ...this.info, ...patch }
    this.emit({ type: 'agent', agent: this.info })
  }
}

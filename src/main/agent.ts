import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type { PermissionResult, PermissionUpdate, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentEvent,
  AgentInfo,
  AgentStatus,
  ToolRef,
  LogEntry,
  PermissionDecision,
  PermissionRequest
} from '../shared/types'

interface PendingPermission {
  request: PermissionRequest
  suggestions?: PermissionUpdate[]
  resolve: (result: PermissionResult) => void
}

export interface AgentConfig {
  id: string
  name: string
  role: string
  persona: string
  workdir: string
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
  private pending: PendingPermission | null = null
  private abort: AbortController | null = null

  constructor(
    private config: AgentConfig,
    private emit: (event: AgentEvent) => void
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
      activity: 'Waiting for a task'
    }
  }

  snapshot(): { agent: AgentInfo; log: LogEntry[]; permission: PermissionRequest | null } {
    return { agent: this.info, log: this.log, permission: this.pending?.request ?? null }
  }

  get busy(): boolean {
    return this.abort !== null
  }

  setWorkdir(workdir: string): void {
    if (this.busy) throw new Error('Cannot change workdir while a task is running')
    this.config.workdir = workdir
    this.update({ workdir, sessionId: null })
  }

  resetSession(): void {
    if (this.busy) throw new Error('Cannot reset while a task is running')
    this.log = []
    this.update({ sessionId: null, status: 'idle', activity: 'Waiting for a task' })
  }

  async run(prompt: string): Promise<void> {
    if (this.busy) throw new Error(`${this.info.name} is already working on a task`)
    this.abort = new AbortController()
    this.update({ running: true })
    this.push({ kind: 'task', ts: Date.now(), text: prompt })
    this.setStatus('thinking', 'Starting session…')

    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const q = query({
        prompt,
        options: {
          cwd: this.config.workdir,
          resume: this.info.sessionId ?? undefined,
          abortController: this.abort,
          permissionMode: 'default',
          systemPrompt: { type: 'preset', preset: 'claude_code', append: this.config.persona },
          canUseTool: (toolName, input, { signal, suggestions }) =>
            this.requestPermission(toolName, input, signal, suggestions)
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
      this.abort = null
      const finished =
        this.info.status === 'done'
          ? 'Task complete'
          : this.info.status === 'failed'
            ? 'Task failed'
            : this.info.activity
      this.update({ running: false, activity: finished })
    }
  }

  stop(): void {
    this.clearPending({ behavior: 'deny', message: 'Stopped by user', interrupt: true })
    this.abort?.abort()
  }

  respond(requestId: string, decision: PermissionDecision): void {
    const p = this.pending
    if (!p || p.request.id !== requestId) return
    this.push({ kind: 'permission', ts: Date.now(), toolName: p.request.toolName, decision })
    this.clearPending(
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
    if (decision === 'deny') this.setStatus('thinking', 'Action denied')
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
    suggestions?: PermissionUpdate[]
  ): Promise<PermissionResult> {
    return new Promise((resolve) => {
      const request: PermissionRequest = {
        id: randomUUID(),
        toolName,
        input,
        canAlwaysAllow: !!suggestions?.length
      }
      this.pending = { request, suggestions, resolve }
      signal.addEventListener('abort', () =>
        this.clearPending({ behavior: 'deny', message: 'Aborted' })
      )
      this.emit({ type: 'permission', request })
      this.setStatus('waiting_approval', `Needs approval: ${toolName}`, {
        name: toolName,
        summary: summarizeToolInput(input)
      })
    })
  }

  private clearPending(result: PermissionResult): void {
    if (!this.pending) return
    const { resolve } = this.pending
    this.pending = null
    resolve(result)
    this.emit({ type: 'permission', request: null })
  }

  private handle(msg: SDKMessage): void {
    const ts = Date.now()
    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init') this.update({ model: msg.model, sessionId: msg.session_id })
        break
      case 'assistant':
        if (msg.parent_tool_use_id) break
        for (const block of msg.message.content) {
          if (block.type === 'text' && block.text.trim()) {
            this.push({ kind: 'text', ts, text: block.text })
            this.setStatus('thinking', 'Thinking…')
          } else if (block.type === 'tool_use') {
            const input = (block.input ?? {}) as Record<string, unknown>
            const summary = summarizeToolInput(input)
            this.push({ kind: 'tool_use', ts, toolUseId: block.id, name: block.name, summary })
            this.setStatus('running_tool', `${block.name}: ${summary.slice(0, 80)}`, {
              name: block.name,
              summary
            })
          }
        }
        break
      case 'user': {
        if (msg.parent_tool_use_id) break
        const content = msg.message.content
        if (!Array.isArray(content)) break
        for (const block of content) {
          if (block.type !== 'tool_result') continue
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

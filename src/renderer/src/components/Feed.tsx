import { useEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { RunnableCode } from './RunnableCode'
import { localUrls } from '../previewUrls'
import remarkGfm from 'remark-gfm'
import type { AgentSnapshot, LogEntry } from '../../../shared/types'
import { cap, describe, inputOf, type Described, type ToolIcon } from '../../../shared/describe'
import { plainFailure, type Plain } from '../../../shared/plain'
import { effortLabel } from './fmt'
import { toolName } from './status'

type ToolUse = Extract<LogEntry, { kind: 'tool_use' }>
type ToolResult = Extract<LogEntry, { kind: 'tool_result' }>

// 16×16 line icons, one per kind of step.
const ICONS: Record<ToolIcon, string> = {
  create:
    'M9 1.5H4.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5z M9 1.5V5h3.5 M8 7.5v4 M6 9.5h4',
  edit: 'M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3',
  read: 'M8 4C6.5 2.8 4.5 2.5 2 2.5v10c2.5 0 4.5.3 6 1.5 1.5-1.2 3.5-1.5 6-1.5v-10c-2.5 0-4.5.3-6 1.5z M8 4v10',
  run: 'M2 2.5h12v11H2z M4.5 6l2 2-2 2 M8 10.5h3.5',
  search: 'M11 6.75a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 0 1 8.5 0z M10 10l4 4',
  web: 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M1.5 8h13 M8 1.5c-2.2 2.4-2.2 10.6 0 13 M8 1.5c2.2 2.4 2.2 10.6 0 13',
  helper:
    'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M1.5 14c.3-2.6 2-4 4.5-4s4.2 1.4 4.5 4 M12.5 5.5v4 M10.5 7.5h4',
  list: 'M2 4l1 1 2-2 M2 9.5l1 1 2-2 M7 4.5h7 M7 10h7',
  update: 'M2 3h12v8H8l-3 3v-3H2z',
  message: 'M14.5 1.5l-13 5.5 5 2 2 5.5z M6.5 9l8-7.5',
  claim: 'M3.5 14.5v-13 M3.5 2.5H12l-2 3 2 3H3.5',
  release: 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M5 8.2l2 2 4-4.2',
  board: 'M2 2.5h12v9H2z M5 14.5l3-3 3 3',
  crew: 'M5 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M11 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M1.5 13c.3-2.4 1.6-3.5 3.5-3.5s3.2 1.1 3.5 3.5 M7.5 13c.3-2.4 1.6-3.5 3.5-3.5s3.2 1.1 3.5 3.5',
  delegate: 'M3 3.5h5v5H3z M8 6h3.5 M11.5 4l2.5 2-2.5 2 M5.5 8.5v4 M3 12.5h5',
  tool: 'M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M8 1.5v2 M8 12.5v2 M1.5 8h2 M12.5 8h2 M3.4 3.4l1.4 1.4 M11.2 11.2l1.4 1.4 M3.4 12.6l1.4-1.4 M11.2 4.8l1.4-1.4'
}

function Icon({ icon }: { icon: ToolIcon }): React.JSX.Element {
  return (
    <svg className="tool-icon" viewBox="0 0 16 16" aria-hidden>
      <path d={ICONS[icon]} />
    </svg>
  )
}

function time(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function ToolCall({
  entry,
  said,
  result,
  details
}: {
  entry: ToolUse
  said: Described
  result?: ToolResult
  details: boolean
}): React.JSX.Element {
  const state = !result ? 'pending' : result.isError ? 'error' : 'ok'
  const text =
    state === 'pending' ? cap(said.doing) : state === 'ok' ? cap(said.done) : `Tried to ${said.ask}`
  return (
    <details className={`entry tool tool-${state}`}>
      <summary>
        <Icon icon={said.icon} />
        <span className="tool-main">
          <span className="tool-text" title={text}>
            {text}
          </span>
          {details && (
            <span className="tool-raw">
              <span className="tool-name">{toolName(entry.name)}</span>
              <span className="tool-summary mono">{entry.summary}</span>
            </span>
          )}
        </span>
        <span className="tool-state">{state === 'pending' ? '…' : state === 'ok' ? '✓' : '✕'}</span>
      </summary>
      {/* The line above is the teammate's description: the command itself is one click away. */}
      {entry.name === 'Bash' && <pre className="tool-output mono">$ {entry.summary}</pre>}
      {result && <pre className="tool-output mono">{result.text || '(no output)'}</pre>}
    </details>
  )
}

interface Step {
  key: number
  entry: ToolUse
  said: Described
  result?: ToolResult
}

// Steps that are never folded into a run: what a teammate says to you or to the crew.
const OWN_LINE = new Set([
  'AskUserQuestion',
  'ExitPlanMode',
  'mcp__crew__message_agent',
  'mcp__crew__delegate',
  'mcp__crew__post_update',
  'mcp__crew__add_todo',
  'mcp__crew__remove_teammate'
])

// A run this long or longer shows as one line.
const FOLD_FROM = 3

const TALLY: Partial<Record<ToolIcon, [string, string]>> = {
  read: ['read', 'file'],
  run: ['ran', 'command'],
  edit: ['edited', 'file'],
  create: ['created', 'file'],
  search: ['made', 'search'],
  web: ['looked up', 'page'],
  helper: ['brought in', 'helper']
}

// "read 6 files, ran 5 commands, edited 4 files", in the order each kind first came up.
function tally(steps: Step[]): string {
  const counts = new Map<string, number>()
  for (const { said } of steps) {
    const kind = TALLY[said.icon] ? said.icon : 'tool'
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...counts]
    .map(([kind, n]) => {
      const [verb, noun] = TALLY[kind as ToolIcon] ?? ['took', 'other step']
      return `${verb} ${n} ${noun}${n === 1 ? '' : noun === 'search' ? 'es' : 's'}`
    })
    .join(', ')
}

// A run of steps as one line that opens: the step in hand while it runs, a tally once done.
function Steps({ steps }: { steps: Step[] }): React.JSX.Element {
  const last = steps[steps.length - 1]
  const pending = !last.result
  const text = pending
    ? `Step ${steps.length}: ${last.said.doing}`
    : `${steps.length} steps: ${tally(steps)}`
  return (
    <details className={`entry tool steps tool-${pending ? 'pending' : 'ok'}`}>
      <summary>
        <Icon icon="list" />
        <span className="tool-main">
          <span className="tool-text" title={text}>
            {text}
          </span>
        </span>
        <span className="tool-state">{pending ? '…' : '✓'}</span>
      </summary>
      <div className="steps-list">
        {steps.map((s) => (
          <ToolCall key={s.key} entry={s.entry} said={s.said} result={s.result} details={false} />
        ))}
      </div>
    </details>
  )
}

// A failure in plain words; what Claude or the computer said is one click away.
function Failure({ plain }: { plain: Plain }): React.JSX.Element {
  return (
    <div className="failure">
      <span>{plain.say}</span>
      {plain.details && (
        <details className="approval-raw">
          <summary>Show details</summary>
          <pre className="mono failure-raw">{plain.details}</pre>
        </details>
      )}
    </div>
  )
}

interface Props {
  log: LogEntry[]
  name: string
  // The agent's folder: paths inside it are shown relative to it.
  workdir: string
  // Show crew-board bookkeeping and each step's raw tool name and input.
  details: boolean
  // What to say while there is nothing to show yet.
  empty?: string
  // The message being written right now.
  live?: AgentSnapshot['live']
  // Puts something the teammate said on the to-do list (a "+ To-do" on each message).
  onTodo?: (text: string) => void
  // Whose feed it is: shell commands in replies get a Run button that runs in their folder.
  agentId?: string
}

export function Feed({
  log,
  name,
  workdir,
  details,
  empty,
  live,
  onTodo,
  agentId
}: Props): React.JSX.Element {
  const endRef = useRef<HTMLDivElement>(null)
  // Follow new entries only while the reader is at (or near) the bottom.
  const atBottom = useRef(true)
  // Scrolled up to read back: offer a way down to the newest message.
  const [up, setUp] = useState(false)
  const first = useRef(true)
  const results = useMemo(() => {
    const map = new Map<string, ToolResult>()
    for (const e of log) if (e.kind === 'tool_result') map.set(e.toolUseId, e)
    return map
  }, [log])

  useEffect(() => {
    if (!atBottom.current) return
    // Words arrive many times a second: jump to them, don't glide.
    endRef.current?.scrollIntoView({
      behavior: first.current || live ? 'auto' : 'smooth',
      block: 'end'
    })
    first.current = false
  }, [log.length, live])

  // Kept between the many re-renders of a message being streamed.
  const entries = useMemo(
    () => renderEntries(log, results, name, workdir, details, onTodo, agentId),
    [log, results, name, workdir, details, onTodo, agentId]
  )

  if (log.length === 0) {
    return (
      <div className="feed empty">
        <p>No activity yet.</p>
        <p className="hint">{empty ?? `Give ${name} a task below to get started.`}</p>
      </div>
    )
  }

  return (
    <div
      className="feed"
      onScroll={(e) => {
        const el = e.currentTarget
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        setUp(!atBottom.current)
      }}
    >
      {entries}
      {live && (
        <div className={`entry text live ${live.thinking ? 'thinking' : ''}`}>
          <div className="entry-meta">
            {name} · {live.thinking ? 'thinking…' : 'writing…'}
          </div>
          <div className="prose">
            <Markdown remarkPlugins={[remarkGfm]}>{live.text}</Markdown>
          </div>
        </div>
      )}
      {up && (
        <button
          className="feed-latest"
          onClick={(e) => {
            // A chat replaced by one too short to scroll sends no scroll event to take this away.
            const feed = e.currentTarget.parentElement
            if (feed && feed.scrollHeight <= feed.clientHeight) {
              atBottom.current = true
              setUp(false)
            }
            endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
          }}
        >
          ↓ Latest
        </button>
      )}
      <div ref={endRef} />
    </div>
  )
}

// Markdown's code-block renderer for a teammate, made once each: a new one on every redraw
// would remount the blocks.
type Blocks = {
  pre: (p: { children?: React.ReactNode }) => React.JSX.Element
  a: (p: { href?: string; children?: React.ReactNode }) => React.JSX.Element
}
const blocks = new Map<string, Blocks>()
function blocksFor(agentId = '', workdir: string): Blocks {
  const key = `${agentId}\n${workdir}`
  let made = blocks.get(key)
  if (!made) {
    const id = agentId || undefined
    made = {
      pre: function Block({ children }) {
        return (
          <RunnableCode agentId={id} workdir={workdir}>
            {children}
          </RunnableCode>
        )
      },
      // A link to a page on this computer (a dev server) also gets a Preview button.
      a: function Link({ href, children }) {
        const local = !!href && localUrls(href).length > 0
        return (
          <>
            <a href={href}>{children}</a>
            {local && (
              <button
                type="button"
                className="link preview-inline"
                onClick={() => void window.api.preview(localUrls(href!)[0])}
                title="Open it in the preview window"
              >
                Preview
              </button>
            )}
          </>
        )
      }
    }
    blocks.set(key, made)
  }
  return made
}

function renderEntries(
  log: LogEntry[],
  results: Map<string, ToolResult>,
  name: string,
  workdir: string,
  details: boolean,
  onTodo?: (text: string) => void,
  agentId?: string
): React.ReactNode {
  const components = blocksFor(agentId, workdir)
  const out: React.ReactNode[] = []
  // The run of steps being gathered: a short one stays as lines, a long one folds into one.
  let run: Step[] = []
  const flush = (): void => {
    if (run.length >= FOLD_FROM) out.push(<Steps key={`run${run[0].key}`} steps={run} />)
    else
      for (const s of run)
        out.push(
          <ToolCall key={s.key} entry={s.entry} said={s.said} result={s.result} details={false} />
        )
    run = []
  }
  log.forEach((e, i) => {
    if (e.kind === 'tool_result') return
    if (e.kind === 'tool_use') {
      const said = describe(e.name, inputOf(e.name, e.summary, e.about), workdir)
      if (said.housekeeping && !details) return
      const result = results.get(e.toolUseId)
      // With technical details every step keeps its own line; so does a step that failed.
      if (!details && !OWN_LINE.has(e.name) && !result?.isError) {
        run.push({ key: i, entry: e, said, result })
        return
      }
      flush()
      out.push(<ToolCall key={i} entry={e} said={said} result={result} details={details} />)
      return
    }
    flush()
    out.push(renderEntry(e, i))
  })
  flush()
  return out

  function renderEntry(e: LogEntry, i: number): React.ReactNode {
    switch (e.kind) {
      case 'task':
        return (
          <div key={i} className="entry task">
            <div className="entry-meta">
              {e.from ?? 'You'} · {time(e.ts)}
              {e.effort ? ` · ${effortLabel(e.effort)} effort` : ''}
              {e.plan ? ' · plan first' : ''}
            </div>
            <div className="bubble">{e.text}</div>
          </div>
        )
      case 'text':
        return (
          <div key={i} className="entry text">
            <div className="entry-meta">
              {name} · {time(e.ts)}
              {onTodo && (
                <button
                  type="button"
                  className="link entry-todo"
                  onClick={() => onTodo(e.text)}
                  title="Keep this for later on the to-do list"
                >
                  + To-do
                </button>
              )}
            </div>
            <div className="prose">
              <Markdown remarkPlugins={[remarkGfm]} components={components}>
                {e.text}
              </Markdown>
            </div>
          </div>
        )
      case 'tool_use':
      case 'tool_result':
        return null
      case 'permission':
        if (e.toolName === 'ExitPlanMode')
          return (
            <div key={i} className={`entry note decision-${e.decision}`}>
              {e.decision !== 'deny'
                ? 'You approved the plan'
                : e.by?.startsWith('asked for changes: ')
                  ? `You asked for changes to the plan: ${e.by.slice('asked for changes: '.length)}`
                  : 'You turned the plan down'}
            </div>
          )
        if (e.toolName === 'AskUserQuestion')
          return (
            <div key={i} className={`entry note decision-${e.decision}`}>
              {e.decision === 'deny'
                ? 'You skipped their question'
                : `You answered: ${(e.by ?? '').replace(/^[^:]*:\s*/, '') || 'with the suggestions'}`}
            </div>
          )
        return (
          <div key={i} className={`entry note decision-${e.decision}`}>
            {e.decision === 'deny'
              ? 'Not allowed to'
              : e.decision === 'always'
                ? 'Always allowed to'
                : 'Allowed to'}{' '}
            {describe(e.toolName, {}).ask}
            {details && <span className="mono"> ({e.toolName})</span>}
            {e.by && <span> · {e.by}</span>}
          </div>
        )
      case 'result':
        return (
          <div key={i} className={`entry result ${e.result.ok ? 'ok' : 'fail'}`}>
            {e.result.ok ? (
              <span>Task complete</span>
            ) : (
              <Failure plain={plainFailure(e.result.text, name)} />
            )}
            {details && (
              <span className="mono">
                {(e.result.durationMs / 1000).toFixed(1)}s · {e.result.turns} turn
                {e.result.turns === 1 ? '' : 's'}
              </span>
            )}
          </div>
        )
      case 'board':
        return (
          <div key={i} className="entry note">
            {e.text}
          </div>
        )
      case 'error':
        return (
          <div key={i} className="entry error">
            <Failure plain={plainFailure(e.text, name)} />
          </div>
        )
    }
  }
}

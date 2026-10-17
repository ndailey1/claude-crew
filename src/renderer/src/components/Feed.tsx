import { useEffect, useMemo, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { LogEntry } from '../../../shared/types'
import { usd } from './fmt'
import { toolName } from './status'

type ToolResult = Extract<LogEntry, { kind: 'tool_result' }>

function time(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function ToolCall({
  entry,
  result
}: {
  entry: Extract<LogEntry, { kind: 'tool_use' }>
  result?: ToolResult
}): React.JSX.Element {
  const state = !result ? 'pending' : result.isError ? 'error' : 'ok'
  return (
    <details className={`entry tool tool-${state}`}>
      <summary>
        <span className="tool-name">{toolName(entry.name)}</span>
        <span className="tool-summary mono">{entry.summary}</span>
        <span className="tool-state">{state === 'pending' ? '…' : state === 'ok' ? '✓' : '✕'}</span>
      </summary>
      {result && <pre className="tool-output mono">{result.text || '(no output)'}</pre>}
    </details>
  )
}

export function Feed({ log, name }: { log: LogEntry[]; name: string }): React.JSX.Element {
  const endRef = useRef<HTMLDivElement>(null)
  // Follow new entries only while the reader is at (or near) the bottom.
  const atBottom = useRef(true)
  const first = useRef(true)
  const results = useMemo(() => {
    const map = new Map<string, ToolResult>()
    for (const e of log) if (e.kind === 'tool_result') map.set(e.toolUseId, e)
    return map
  }, [log])

  useEffect(() => {
    if (!atBottom.current) return
    endRef.current?.scrollIntoView({ behavior: first.current ? 'auto' : 'smooth', block: 'end' })
    first.current = false
  }, [log.length])

  if (log.length === 0) {
    return (
      <div className="feed empty">
        <p>No activity yet.</p>
        <p className="hint">Give {name} a task below to get started.</p>
      </div>
    )
  }

  return (
    <div
      className="feed"
      onScroll={(e) => {
        const el = e.currentTarget
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      }}
    >
      {log.map((e, i) => {
        switch (e.kind) {
          case 'task':
            return (
              <div key={i} className="entry task">
                <div className="entry-meta">
                  {e.from ?? 'You'} · {time(e.ts)}
                  {e.effort ? ` · ${e.effort} effort` : ''}
                </div>
                <div className="bubble">{e.text}</div>
              </div>
            )
          case 'text':
            return (
              <div key={i} className="entry text">
                <div className="entry-meta">
                  {name} · {time(e.ts)}
                </div>
                <div className="prose">
                  <Markdown remarkPlugins={[remarkGfm]}>{e.text}</Markdown>
                </div>
              </div>
            )
          case 'tool_use':
            return <ToolCall key={i} entry={e} result={results.get(e.toolUseId)} />
          case 'tool_result':
            return null
          case 'permission':
            return (
              <div key={i} className={`entry note decision-${e.decision}`}>
                {e.decision === 'deny'
                  ? 'Denied'
                  : e.decision === 'always'
                    ? 'Always allowed'
                    : 'Allowed'}{' '}
                <span className="mono">{toolName(e.toolName)}</span>
                {e.by && <span> · {e.by}</span>}
              </div>
            )
          case 'result':
            return (
              <div key={i} className={`entry result ${e.result.ok ? 'ok' : 'fail'}`}>
                <span>{e.result.ok ? 'Task complete' : `Task failed: ${e.result.text}`}</span>
                <span className="mono">
                  {(e.result.durationMs / 1000).toFixed(1)}s · {e.result.turns} turns
                  {e.result.usage && ` · ${usd(e.result.usage.costUsd)}`}
                </span>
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
                {e.text}
              </div>
            )
        }
      })}
      <div ref={endRef} />
    </div>
  )
}

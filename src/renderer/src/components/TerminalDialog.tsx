import { useEffect, useRef } from 'react'
import type { LogEntry } from '../../../shared/types'
import { useRunsOf } from '../commandRuns'
import { Modal } from './Modal'
import { PreviewLinks } from './PreviewLinks'

// A teammate's terminal, read-only: every command they ran (with what it printed) and every
// command you ran from a Run button in their folder, oldest first. Nothing is typed here.

interface Line {
  key: string
  ts: number
  who: string
  command: string
  output: string
  // Null while it runs; for a teammate's command, false when it failed.
  ok: boolean | null
  stopped?: boolean
  runId?: string
}

const time = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })

export function TerminalDialog({
  agentId,
  name,
  log,
  workdir,
  onClose
}: {
  agentId: string
  name: string
  log: LogEntry[]
  workdir: string
  onClose: () => void
}): React.JSX.Element {
  const runs = useRunsOf(agentId, workdir)
  const results = new Map<string, Extract<LogEntry, { kind: 'tool_result' }>>()
  for (const e of log) if (e.kind === 'tool_result') results.set(e.toolUseId, e)
  const lines: Line[] = [
    ...log.flatMap((e): Line[] => {
      if (e.kind !== 'tool_use' || e.name !== 'Bash') return []
      const r = results.get(e.toolUseId)
      return [
        {
          key: e.toolUseId,
          ts: e.ts,
          who: name,
          command: e.summary,
          output: r?.text ?? '',
          ok: r ? !r.isError : null
        }
      ]
    }),
    ...runs.map((r) => ({
      key: r.id,
      ts: r.startedAt,
      who: 'You',
      command: r.command,
      output: r.output,
      ok: r.endedAt === null ? null : r.exitCode === 0,
      stopped: r.stopped,
      runId: r.id
    }))
  ].sort((a, b) => a.ts - b.ts)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // In a block: scrollIntoView answers with a promise, which React would take for a clean-up.
    end.current?.scrollIntoView({ block: 'end' })
  }, [lines.length])

  return (
    <Modal
      label={`${name}'s terminal`}
      onClose={onClose}
      closeOnBackdrop
      className="terminal-dialog"
    >
      <header className="panel-head">
        <span>{name} · Terminal</span>
      </header>
      <div className="terminal-body mono">
        <div className="terminal-cwd">{workdir}</div>
        {lines.length === 0 && (
          <p className="hint">
            No commands yet. When {name} runs one, or you click Run on a command they suggest, it
            shows here with its output.
          </p>
        )}
        {lines.map((l) => (
          <div key={l.key} className="terminal-entry">
            <div className="terminal-head">
              <span className="terminal-cmd">$ {l.command}</span>
              <span className="hint">
                {l.who} · {time(l.ts)}
                {l.ok === null ? ' · running' : l.stopped ? ' · stopped' : l.ok ? '' : ' · failed'}
              </span>
              {l.runId && l.ok === null && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => void window.api.commands.stop(l.runId!)}
                >
                  Stop
                </button>
              )}
            </div>
            {l.output && <pre className="terminal-output">{l.output.slice(-20_000)}</pre>}
            {l.output && <PreviewLinks text={l.output} />}
          </div>
        ))}
        <div ref={end} />
      </div>
      <footer className="panel-foot">
        <span className="hint">Read-only: run commands with the Run buttons in replies.</span>
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}

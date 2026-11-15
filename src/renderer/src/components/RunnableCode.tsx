import { Children, isValidElement, useState, type ReactNode } from 'react'
import { riskOf } from '../../../shared/risk'
import { commandOf, SHELL_LANGUAGES, useRunsOf } from '../commandRuns'
import { errorText } from './fmt'
import { PreviewLinks } from './PreviewLinks'

// A code block in a reply. A shell block gets a Run button: the command runs in the teammate's
// folder, its output appears under it (and in the Terminal view), and Stop ends it. Nothing has
// to be typed anywhere. A risky command (deleting, pushing, sudo…) asks first.
export function RunnableCode({
  agentId,
  workdir,
  plain,
  children
}: {
  agentId?: string
  // The teammate's folder, where the command runs.
  workdir: string
  // The app's own command as a plain button: the command and its output are not shown, and
  // it always asks first, in these words.
  plain?: { label: string; ask: string }
  children?: ReactNode
}): React.JSX.Element {
  const code = Children.toArray(children)[0]
  const inner = isValidElement<{ className?: string; children?: ReactNode }>(code)
    ? code.props
    : null
  const language = /language-([\w-]+)/.exec(inner?.className ?? '')?.[1] ?? ''
  const text = typeof inner?.children === 'string' ? inner.children : ''
  const runnable = !!agentId && SHELL_LANGUAGES.includes(language) && text.trim().length > 0
  const all = useRunsOf(agentId, workdir)
  const [error, setError] = useState<string | null>(null)
  if (!runnable) return <pre>{children}</pre>

  const command = commandOf(language, text)
  // The latest run of this command for this teammate (it survives the reply being redrawn).
  const run = all.filter((r) => r.command === command).pop()
  const running = !!run && run.endedAt === null
  const start = (): void => {
    setError(null)
    if (
      plain
        ? !confirm(plain.ask)
        : riskOf('Bash', { command }, '') === 'high' &&
          !confirm(
            `Run this in the teammate's folder?\n\n${command}\n\nIt may delete, publish or change things outside the folder.`
          )
    )
      return
    window.api.commands.run(agentId!, command).catch((err) => setError(errorText(err)))
  }

  return (
    <div className="code-run">
      {!plain && <pre>{children}</pre>}
      <div className="code-run-bar">
        {running ? (
          <button
            type="button"
            className="danger"
            onClick={() => void window.api.commands.stop(run.id)}
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            onClick={start}
            title={plain ? undefined : "Run this in the teammate's folder; the output shows here"}
          >
            {plain ? (run ? `${plain.label} again` : plain.label) : run ? 'Run again' : 'Run'}
          </button>
        )}
        {run && (
          <span className={`code-run-status ${running ? '' : run.exitCode === 0 ? 'ok' : 'bad'}`}>
            {running
              ? 'Running…'
              : run.stopped
                ? 'Stopped'
                : run.exitCode === 0
                  ? 'Done'
                  : run.exitCode === null
                    ? "Couldn't run"
                    : "Didn't work"}
          </span>
        )}
        {error && <span className="composer-error">{error}</span>}
        {run && <PreviewLinks text={run.output} />}
      </div>
      {run &&
        (run.output || running) &&
        (plain ? (
          <details className="approval-raw">
            <summary>Show details</summary>
            <pre className="code-run-output mono">{run.output.slice(-6000) || ' '}</pre>
          </details>
        ) : (
          <pre className="code-run-output mono">{run.output.slice(-6000) || ' '}</pre>
        ))}
    </div>
  )
}

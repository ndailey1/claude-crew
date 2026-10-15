import { useCallback, useMemo, useState } from 'react'
import { useCrew } from './useCrew'
import { AgentCard } from './components/AgentCard'
import { Feed } from './components/Feed'
import { ApprovalPanel } from './components/ApprovalPanel'
import { World } from './world/World'
import type { PermissionDecision, RateLimit } from '../../shared/types'

function UsageMeter({ rateLimit }: { rateLimit: RateLimit | null }): React.JSX.Element {
  if (!rateLimit) return <div className="usage muted">Plan usage: no data yet</div>
  const pct = rateLimit.utilization !== undefined ? Math.round(rateLimit.utilization * 100) : null
  const label = rateLimit.type?.replace(/_/g, ' ') ?? 'plan'
  const resets = rateLimit.resetsAt
    ? new Date(rateLimit.resetsAt * 1000).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit'
      })
    : null
  return (
    <div
      className={`usage usage-${rateLimit.status}`}
      title={resets ? `Resets at ${resets}` : undefined}
    >
      <span>{label} limit</span>
      {pct !== null ? (
        <>
          <span className="meter">
            <span style={{ width: `${Math.min(pct, 100)}%` }} />
          </span>
          <span className="mono">{pct}%</span>
        </>
      ) : (
        <span className="mono">{rateLimit.status.replace('_', ' ')}</span>
      )}
    </div>
  )
}

function App(): React.JSX.Element {
  const [state, resync] = useCrew()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { agent, subagents, log, permission, rateLimit } = state
  const agents = useMemo(() => (agent ? [agent, ...subagents] : []), [agent, subagents])
  const decide = useCallback(
    (d: PermissionDecision) => {
      if (permission) window.api.respond(permission.id, d)
    },
    [permission]
  )

  if (!agent) return <div className="loading">Connecting to crew…</div>

  const busy = agent.running

  const errorText = (err: unknown): string =>
    (err instanceof Error ? err.message : String(err)).replace(
      /^Error invoking remote method '[^']+': (Error: )?/,
      ''
    )

  const submit = async (): Promise<void> => {
    const prompt = draft.trim()
    if (!prompt || busy) return
    setError(null)
    try {
      await window.api.run(prompt)
      setDraft('')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const guard = (fn: () => Promise<unknown>) => async () => {
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          CLAUDE CREW
        </div>
        <UsageMeter rateLimit={rateLimit} />
      </header>

      <main className="layout">
        <aside className="sidebar">
          <World agents={agents} permission={permission} onDecide={decide} />
          <AgentCard
            agent={agent}
            busy={busy}
            onPickWorkdir={guard(() => window.api.pickWorkdir())}
            onOpenWorkdir={() => window.api.openPath(agent.workdir)}
            onReset={guard(async () => {
              await window.api.reset()
              await resync()
            })}
          />
        </aside>

        <section className="console">
          <Feed log={log} />
          {permission && <ApprovalPanel request={permission} onDecide={decide} />}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            {error && <div className="composer-error">{error}</div>}
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={
                agent.sessionId
                  ? 'Follow up with the Engineer… (⌘↵ to send)'
                  : 'Give the Engineer a task… (⌘↵ to send)'
              }
              rows={3}
              disabled={busy}
            />
            <div className="composer-actions">
              {busy ? (
                <button type="button" className="danger" onClick={() => window.api.stop()}>
                  Stop
                </button>
              ) : (
                <button type="submit" className="primary" disabled={!draft.trim()}>
                  Send task
                </button>
              )}
            </div>
          </form>
        </section>
      </main>
    </div>
  )
}

export default App

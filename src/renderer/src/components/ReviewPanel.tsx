import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CommandOutput, OrphanItem, ReviewInfo } from '../../../shared/types'
import { errorText } from './fmt'
import { useEscape } from './useEscape'

const MAX_DIFF_LINES = 4000

function diffClass(line: string): string {
  if (line.startsWith('diff --git') || line.startsWith('+++') || line.startsWith('---'))
    return 'd-file'
  if (line.startsWith('@@')) return 'd-hunk'
  if (line.startsWith('+')) return 'd-add'
  if (line.startsWith('-')) return 'd-del'
  return ''
}

function Output({
  out
}: {
  out: CommandOutput | { ok: false; command: ''; output: string }
}): React.JSX.Element {
  return (
    <div className={`review-output ${out.ok ? 'ok' : 'fail'}`}>
      {out.command && <div className="mono">$ {out.command}</div>}
      <pre className="mono">{out.output || (out.ok ? 'Done.' : 'Failed.')}</pre>
    </div>
  )
}

type Shown = CommandOutput | { ok: false; command: ''; output: string } | null

function ReviewTab({
  agentId,
  busy,
  initialMessage = ''
}: {
  agentId: string
  busy: boolean
  initialMessage?: string
}): React.JSX.Element {
  const [info, setInfo] = useState<ReviewInfo | null>(null)
  const [out, setOut] = useState<Shown>(null)
  const [message, setMessage] = useState(initialMessage)
  const [pr, setPr] = useState<{ title: string; body: string } | null>(null)
  const [working, setWorking] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setInfo(await window.api.review(agentId))
    } catch (err) {
      setOut({ ok: false, command: '', output: errorText(err) })
    }
  }, [agentId])

  useEffect(() => {
    let alive = true
    window.api
      .review(agentId)
      .then((i) => alive && setInfo(i))
      .catch((err) => alive && setOut({ ok: false, command: '', output: errorText(err) }))
    return () => {
      alive = false
    }
  }, [agentId])

  const act = async (fn: () => Promise<CommandOutput>): Promise<boolean> => {
    setWorking(true)
    setOut(null)
    try {
      const result = await fn()
      setOut(result)
      return result.ok
    } catch (err) {
      setOut({ ok: false, command: '', output: errorText(err) })
      return false
    } finally {
      setWorking(false)
      void refresh()
    }
  }

  const uncommitted = info?.files.filter((f) => !f.committed) ?? []
  const lines = info?.diff ? info.diff.split('\n') : []

  return (
    <div className="review-body">
      {info && (
        <div className="git-line">
          <span className="git-branch">⎇ {info.branch}</span>
          <span>
            ↑{info.ahead} ↓{info.behind} vs {info.base}
          </span>
          <span>{info.files.length} changed file(s)</span>
          <button className="link" onClick={() => void refresh()} title="Refresh">
            ↻
          </button>
        </div>
      )}
      {busy && (
        <p className="hint">The agent is working; commit and rebase wait until it is idle.</p>
      )}

      <div className="review-actions">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={uncommitted.length ? 'Commit message' : 'Nothing to commit'}
          disabled={!uncommitted.length}
        />
        <button
          className="primary"
          disabled={working || busy || !uncommitted.length || !message.trim()}
          onClick={() =>
            void act(() => window.api.commit(agentId, message)).then((ok) => ok && setMessage(''))
          }
        >
          Commit all
        </button>
        <button
          disabled={working || busy || !info || uncommitted.length > 0}
          title={
            uncommitted.length
              ? 'Commit or discard changes first'
              : `Replay ${info?.branch ?? 'the branch'} on top of ${info?.base ?? 'the base branch'}`
          }
          onClick={() => void act(() => window.api.rebase(agentId))}
        >
          Rebase onto {info?.base ?? 'base'}
        </button>
        <button
          disabled={working || !info}
          onClick={() => setPr(pr ? null : { title: '', body: '' })}
          title="Runs gh pr create. Never pushes for you."
        >
          Open PR…
        </button>
      </div>

      {pr && (
        <div className="review-pr">
          <input
            value={pr.title}
            onChange={(e) => setPr({ ...pr, title: e.target.value })}
            placeholder="Pull request title"
          />
          <textarea
            rows={3}
            value={pr.body}
            onChange={(e) => setPr({ ...pr, body: e.target.value })}
            placeholder="Description (optional)"
          />
          <div className="row-actions">
            <button
              className="primary"
              disabled={working || !pr.title.trim()}
              onClick={() =>
                void act(() => window.api.openPr(agentId, pr.title, pr.body)).then(
                  (ok) => ok && setPr(null)
                )
              }
            >
              Run gh pr create
            </button>
            <span className="hint">
              The branch must already be pushed; Claude Crew never pushes.
            </span>
          </div>
        </div>
      )}

      {out && <Output out={out} />}

      {info && (
        <div className="review-files">
          {info.files.length === 0 && <span className="hint">No changes against {info.base}.</span>}
          {info.files.map((f) => (
            <div key={`${f.committed}:${f.path}`} className="review-file">
              <span className={`review-status s-${f.status.replace('?', 'u')[0]}`}>{f.status}</span>
              <span className="mono">{f.path}</span>
              <span className="hint">{f.committed ? 'committed' : 'uncommitted'}</span>
            </div>
          ))}
        </div>
      )}

      {lines.length > 0 && (
        <pre className="review-diff mono">
          {lines.slice(0, MAX_DIFF_LINES).map((l, i) => (
            <div key={i} className={diffClass(l)}>
              {l || ' '}
            </div>
          ))}
          {(lines.length > MAX_DIFF_LINES || info?.truncated) && (
            <div className="hint">… diff truncated; open the worktree to see the rest.</div>
          )}
        </pre>
      )}
    </div>
  )
}

function CleanupTab(): React.JSX.Element {
  const [items, setItems] = useState<OrphanItem[] | null>(null)
  const [out, setOut] = useState<Shown>(null)
  const [working, setWorking] = useState<string | null>(null)

  const load = useCallback((): void => {
    window.api
      .orphans()
      .then(setItems)
      .catch((err) => setOut({ ok: false, command: '', output: errorText(err) }))
  }, [])

  useEffect(() => {
    let alive = true
    window.api
      .orphans()
      .then((list) => alive && setItems(list))
      .catch((err) => alive && setOut({ ok: false, command: '', output: errorText(err) }))
    return () => {
      alive = false
    }
  }, [])

  const remove = async (item: OrphanItem): Promise<void> => {
    setWorking(item.id)
    setOut(null)
    try {
      setOut(await window.api.removeOrphan(item.id))
    } catch (err) {
      setOut({ ok: false, command: '', output: errorText(err) })
    } finally {
      setWorking(null)
      load()
    }
  }

  return (
    <div className="review-body">
      <p className="hint">
        Crew worktrees and crew/* branches that no agent uses any more. Worktrees with uncommitted
        changes are never removed; branches are only deleted when fully merged.
      </p>
      {out && <Output out={out} />}
      {items === null && <p className="hint">Looking…</p>}
      {items?.length === 0 && <p className="hint">Nothing to clean up.</p>}
      {items?.map((o) => (
        <div key={o.id} className="orphan-row">
          <span className="review-status">{o.kind === 'branch' ? 'BR' : 'WT'}</span>
          <span className="orphan-what">
            <span className="mono">{o.kind === 'branch' ? o.branch : o.path}</span>
            <span className="hint">
              {o.kind === 'worktree' && o.branch ? `${o.branch} · ` : ''}
              {o.repo ? `${o.repo.split('/').pop()} · ` : ''}
              {o.note}
            </span>
          </span>
          {o.path && (
            <button className="link" onClick={() => void window.api.openPath(o.path!)}>
              Open
            </button>
          )}
          <button
            className="danger"
            disabled={o.dirty || working !== null}
            title={o.dirty ? 'Has uncommitted changes' : undefined}
            onClick={() => void remove(o)}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  )
}

export function ReviewPanel({
  agentId,
  agentName,
  hasRepo,
  busy,
  onClose,
  initialMessage
}: {
  agentId: string
  agentName: string
  hasRepo: boolean
  busy: boolean
  onClose: () => void
  // A suggested commit message (the guided tour fills one in).
  initialMessage?: string
}): React.JSX.Element {
  const [tab, setTab] = useState<'review' | 'cleanup'>(hasRepo ? 'review' : 'cleanup')
  // Escape closes it from wherever the focus is; the dialog holds the focus while open (so
  // keys typed go nowhere else) and gives it back after.
  useEscape(onClose)
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => previous?.focus?.()
  }, [])
  // A portal, so it can open from inside a form (Config) without its buttons submitting it.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        className="modal panel review-modal"
        role="dialog"
        aria-label="Review and land"
        tabIndex={-1}
        // Keys typed here never reach the map's keyboard shortcuts.
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header className="panel-head">
          <span className="tabs">
            {hasRepo && (
              <button className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>
                Review {agentName}
              </button>
            )}
            <button className={tab === 'cleanup' ? 'on' : ''} onClick={() => setTab('cleanup')}>
              Cleanup
            </button>
          </span>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </header>
        {tab === 'review' && hasRepo ? (
          <ReviewTab agentId={agentId} busy={busy} initialMessage={initialMessage} />
        ) : (
          <CleanupTab />
        )}
      </div>
    </div>,
    document.body
  )
}

// The button in Comms that opens the panel.
export function ReviewButton({
  agentId,
  agentName,
  hasRepo,
  busy
}: {
  agentId: string
  agentName: string
  hasRepo: boolean
  busy: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title={
          hasRepo
            ? 'Changed files and diff; commit, rebase, open a PR'
            : 'Clean up crew worktrees and branches no agent uses'
        }
      >
        {hasRepo ? 'Review' : 'Worktrees'}
      </button>
      {open && (
        <ReviewPanel
          agentId={agentId}
          agentName={agentName}
          hasRepo={hasRepo}
          busy={busy}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

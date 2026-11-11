import { PullRequestBox } from './PullRequestBox'
import { RunnableCode } from './RunnableCode'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CommandOutput, OrphanItem, ReviewInfo } from '../../../shared/types'
import { SHOW_IN_FOLDER, errorText } from './fmt'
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

// The file status git reports, in a word.
function statusWord(status: string): string {
  const c = status.replace('?', 'u')[0]
  return c === 'u'
    ? 'new'
    : c === 'A'
      ? 'added'
      : c === 'M'
        ? 'changed'
        : c === 'D'
          ? 'deleted'
          : c === 'R'
            ? 'renamed'
            : status
}

// Git's own header lines, left out of the plain view.
const HEADER =
  /^(index |\+\+\+|---|new file|deleted file|old mode|new mode|similarity|rename|Binary files|\\ No newline)/

// A diff as a newcomer can read it: each file under its own name, only the lines that
// changed (with a little context), and no git headers. `raw` shows the diff as git prints it.
function Diff({ lines, raw }: { lines: string[]; raw: boolean }): React.JSX.Element {
  if (raw)
    return (
      <>
        {lines.map((l, i) => (
          <div key={i} className={diffClass(l)}>
            {l || ' '}
          </div>
        ))}
      </>
    )
  const out: React.JSX.Element[] = []
  let last = ''
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const file = /^diff --git a\/(.*) b\//.exec(l)
    if (file) {
      // The headers that follow say whether the file is new, deleted or changed.
      let kind = 'changed'
      for (let j = i + 1; j < lines.length && !lines[j].startsWith('@@'); j++) {
        if (lines[j].startsWith('new file')) kind = 'new file'
        else if (lines[j].startsWith('deleted file')) kind = 'deleted'
        else if (lines[j].startsWith('Binary files')) kind = 'changed (not text)'
        else if (lines[j].startsWith('rename')) kind = 'renamed'
      }
      out.push(
        <div key={i} className="d-name">
          {file[1]} · {kind}
        </div>
      )
      last = 'name'
      continue
    }
    if (HEADER.test(l)) continue
    if (l.startsWith('@@')) {
      // A gap between two changed parts of the same file.
      if (last === 'line') out.push(<div key={i} className="d-sep" />)
      last = 'sep'
      continue
    }
    out.push(
      <div key={i} className={diffClass(l)}>
        {l || ' '}
      </div>
    )
    last = 'line'
  }
  return <>{out}</>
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

// Plain names for the git steps, with the exact git words in each button's tooltip.
function ReviewTab({
  agentId,
  agentName,
  busy,
  initialMessage = '',
  onRefresh
}: {
  agentId: string
  agentName: string
  busy: boolean
  initialMessage?: string
  // Called whenever the review is reloaded, so the dialog can re-check for cleanup work.
  onRefresh?: () => void
}): React.JSX.Element {
  const [info, setInfo] = useState<ReviewInfo | null>(null)
  const [out, setOut] = useState<Shown>(null)
  const [message, setMessage] = useState(initialMessage)
  const [pr, setPr] = useState<{ title: string; body: string } | null>(null)
  const [working, setWorking] = useState(false)
  const [raw, setRaw] = useState(false)
  // Bumped on every reload, so the pull request box looks again.
  const [version, setVersion] = useState(0)

  const refresh = useCallback(async (): Promise<void> => {
    onRefresh?.()
    setVersion((v) => v + 1)
    try {
      setInfo(await window.api.review(agentId))
    } catch (err) {
      setOut({ ok: false, command: '', output: errorText(err) })
    }
  }, [agentId, onRefresh])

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
  const base = info?.base ?? 'main'

  return (
    <div className="review-body">
      {info && (
        <div className="git-line">
          <span title={`Branch ${info.branch}`}>{agentName}&apos;s copy</span>
          <span
            title={`↑${info.ahead} ↓${info.behind} vs ${info.base}: commits not yet in ${info.base}, and commits in ${info.base} not yet here`}
          >
            {info.ahead} checkpoint{info.ahead === 1 ? '' : 's'} not yet in {info.base}
            {info.behind ? ` · ${info.behind} behind` : ''}
          </span>
          <span>
            {info.files.length} changed file{info.files.length === 1 ? '' : 's'}
          </span>
          <button className="link" onClick={() => void refresh()} title="Check again">
            ↻
          </button>
        </div>
      )}
      {info && info.files.length > 0 && (
        <p className="review-intro">
          {uncommitted.length
            ? `This is what ${agentName} changed and hasn't saved yet. Keep it? Save a checkpoint to keep this version; you can always go back to it.`
            : `Everything ${agentName} changed is saved in checkpoints. Catch up with ${base} brings in the latest ${base}; Publish for review shares the work with others.`}
        </p>
      )}
      {busy && (
        <p className="hint">
          {agentName} is working; saving a checkpoint and catching up wait until they&apos;re done.
        </p>
      )}

      <div className="review-actions">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={uncommitted.length ? 'A short note on what changed' : 'Nothing new to save'}
          disabled={!uncommitted.length}
          title="The commit message"
        />
        <button
          className="primary"
          disabled={working || busy || !uncommitted.length || !message.trim()}
          title="git commit: saves every changed file as a snapshot you can always go back to"
          onClick={() =>
            void act(() => window.api.commit(agentId, message)).then((ok) => ok && setMessage(''))
          }
        >
          Save a checkpoint
        </button>
        <button
          disabled={working || busy || !info || uncommitted.length > 0}
          title={
            uncommitted.length
              ? 'Save a checkpoint first'
              : `git rebase: replays ${info?.branch ?? 'this copy'}'s checkpoints on top of the latest ${base}`
          }
          onClick={() => void act(() => window.api.rebase(agentId))}
        >
          Catch up with {base}
        </button>
        <button
          disabled={working || !info}
          onClick={() => setPr(pr ? null : { title: '', body: '' })}
          title="gh pr create: opens a pull request for others to review. Never pushes for you."
        >
          Publish for review…
        </button>
      </div>

      {pr && (
        <div className="review-pr">
          <input
            value={pr.title}
            onChange={(e) => setPr({ ...pr, title: e.target.value })}
            placeholder="A title for the reviewers"
          />
          <textarea
            rows={3}
            value={pr.body}
            onChange={(e) => setPr({ ...pr, body: e.target.value })}
            placeholder="What to look at (optional)"
          />
          <div className="row-actions">
            <button
              className="primary"
              disabled={working || !pr.title.trim()}
              title="Runs gh pr create"
              onClick={() =>
                void act(() => window.api.openPr(agentId, pr.title, pr.body)).then(
                  (ok) => ok && setPr(null)
                )
              }
            >
              Publish
            </button>
            <span className="hint">
              The checkpoints must be uploaded to the shared copy online first (in git terms: the
              branch is pushed). Claude Crew never does that by itself; click Run below to do it.
            </span>
          </div>
          {info && (
            <RunnableCode agentId={agentId} workdir={info.path}>
              <code className="language-bash">{`git push -u origin ${info.branch}`}</code>
            </RunnableCode>
          )}
        </div>
      )}

      <PullRequestBox
        agentId={agentId}
        agentName={agentName}
        busy={busy}
        version={version}
        onOutput={setOut}
      />

      {out && <Output out={out} />}

      {info && (
        <div className="review-files">
          {info.files.length === 0 && (
            <span className="hint">No changes compared with {info.base}.</span>
          )}
          {info.files.map((f) => (
            <div key={`${f.committed}:${f.path}`} className="review-file">
              <span
                className={`review-status s-${f.status.replace('?', 'u')[0]}`}
                title={
                  f.status.startsWith('?')
                    ? 'New file'
                    : f.status.startsWith('A')
                      ? 'Added'
                      : f.status.startsWith('D')
                        ? 'Deleted'
                        : 'Changed'
                }
              >
                {statusWord(f.status)}
              </span>
              <span className="mono">{f.path}</span>
              <span className="hint">{f.committed ? 'in a checkpoint' : 'not saved yet'}</span>
            </div>
          ))}
        </div>
      )}

      {lines.length > 0 && (
        <>
          <div className="review-diff-head">
            <span className="hint">
              {raw
                ? 'The exact diff, as git prints it.'
                : 'Green lines are new; red lines were removed.'}
            </span>
            <button className="link" onClick={() => setRaw((r) => !r)}>
              {raw ? 'Show it plainly' : 'Show the exact diff'}
            </button>
          </div>
          <pre className="review-diff mono">
            <Diff lines={lines.slice(0, MAX_DIFF_LINES)} raw={raw} />
            {(lines.length > MAX_DIFF_LINES || info?.truncated) && (
              <div className="hint">… the list stops here; open the folder to see the rest.</div>
            )}
          </pre>
        </>
      )}
    </div>
  )
}

function CleanupTab({ onChange }: { onChange?: () => void }): React.JSX.Element {
  const [items, setItems] = useState<OrphanItem[] | null>(null)
  const [out, setOut] = useState<Shown>(null)
  const [working, setWorking] = useState<string | null>(null)

  const load = useCallback((): void => {
    onChange?.()
    window.api
      .orphans()
      .then(setItems)
      .catch((err) => setOut({ ok: false, command: '', output: errorText(err) }))
  }, [onChange])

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
        Working copies and crew/… branches that no teammate uses any more (in git terms: crew
        worktrees and branches). Copies with changes not saved in a checkpoint are never removed;
        branches only once everything in them is in the main copy.
      </p>
      {out && <Output out={out} />}
      {items === null && <p className="hint">Looking…</p>}
      {items?.length === 0 && <p className="hint">Nothing to clean up.</p>}
      {items?.map((o) => (
        <div key={o.id} className="orphan-row">
          <span className="review-status" title={o.kind === 'branch' ? 'Branch' : 'Working copy'}>
            {o.kind === 'branch' ? 'BR' : 'WT'}
          </span>
          <span className="orphan-what">
            <span className="mono">{o.kind === 'branch' ? o.branch : o.path}</span>
            <span className="hint">
              {o.kind === 'worktree' && o.branch ? `${o.branch} · ` : ''}
              {o.repo ? `${o.repo.split('/').pop()} · ` : ''}
              {o.note}
            </span>
          </span>
          {o.path && (
            <button
              className="link"
              onClick={() => void window.api.openPath(o.path!)}
              title={SHOW_IN_FOLDER}
            >
              Open
            </button>
          )}
          <button
            className="danger"
            disabled={o.dirty || working !== null}
            title={o.dirty ? 'Has changes that are not saved in a checkpoint' : undefined}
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
  // The Cleanup tab only shows when there is something to clean (re-checked on each refresh).
  const [cleanable, setCleanable] = useState(!hasRepo)
  const check = useCallback((): void => {
    window.api
      .orphans()
      .then((list) => setCleanable(!hasRepo || list.length > 0))
      .catch(() => undefined)
  }, [hasRepo])
  useEffect(check, [check])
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
            {cleanable && (
              <button
                className={tab === 'cleanup' ? 'on' : ''}
                onClick={() => setTab('cleanup')}
                title="Working copies and branches no teammate uses any more"
              >
                Cleanup
              </button>
            )}
          </span>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </header>
        {tab === 'review' && hasRepo ? (
          <ReviewTab
            agentId={agentId}
            agentName={agentName}
            busy={busy}
            initialMessage={initialMessage}
            onRefresh={check}
          />
        ) : (
          <CleanupTab onChange={check} />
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
  busy,
  open,
  onOpen
}: {
  agentId: string
  agentName: string
  hasRepo: boolean
  busy: boolean
  // Owned by the caller, so /review in the composer opens the same panel.
  open: boolean
  onOpen: (open: boolean) => void
}): React.JSX.Element {
  return (
    <>
      <button
        onClick={() => onOpen(true)}
        title={
          hasRepo
            ? 'See what changed; save a checkpoint, catch up with the main copy, publish for review'
            : 'Clean up working copies and branches no teammate uses'
        }
      >
        {hasRepo ? 'Review' : 'Working copies'}
      </button>
      {open && (
        <ReviewPanel
          agentId={agentId}
          agentName={agentName}
          hasRepo={hasRepo}
          busy={busy}
          onClose={() => onOpen(false)}
        />
      )}
    </>
  )
}

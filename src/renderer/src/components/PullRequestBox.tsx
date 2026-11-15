import { useCallback, useEffect, useState } from 'react'
import type { CommandOutput, PrStatus } from '../../../shared/types'
import { useDetails } from './details'
import { errorText } from './fmt'

// After "Publish for review": the pull request as GitHub has it (checks, the review, comments),
// with the two things to do next: send the feedback to the teammate, or merge it.
const REVIEW: Record<string, string> = {
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes requested',
  REVIEW_REQUIRED: 'Waiting for a review'
}

export function PullRequestBox({
  agentId,
  agentName,
  busy,
  version,
  onOutput
}: {
  agentId: string
  agentName: string
  busy: boolean
  // Bumped when the review reloads, so a just-published pull request shows up.
  version: number
  onOutput: (out: CommandOutput | { ok: false; command: ''; output: string }) => void
}): React.JSX.Element | null {
  const [pr, setPr] = useState<PrStatus | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [sent, setSent] = useState(false)
  const details = useDetails()

  // Bumped by ↻ and after a merge, to look again.
  const [tick, setTick] = useState(0)
  const load = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => {
    let alive = true
    window.api
      .prStatus(agentId)
      .then((found) => {
        if (!alive) return
        setPr(found)
        setError(null)
      })
      .catch((err) => alive && setError(errorText(err)))
    return () => {
      alive = false
    }
  }, [agentId, version, tick])

  if (error) return <p className="hint pr-error">Review request: {error}</p>
  if (!pr) return null
  const failing = pr.checks.filter((c) => c.state === 'fail').length
  const pending = pr.checks.filter((c) => c.state === 'pending').length
  const passing = pr.checks.length - failing - pending
  const open = pr.state === 'OPEN'
  const canMerge = open && !pr.draft && pr.mergeable === 'MERGEABLE'

  return (
    <section className={`pr-box pr-${pr.state.toLowerCase()}`} aria-label="Pull request">
      <div className="pr-head">
        <a href={pr.url} title="Open it on GitHub">
          #{pr.number} {pr.title}
        </a>
        <span className={`pr-state pr-state-${pr.state.toLowerCase()}`}>
          {pr.draft && open
            ? 'Draft'
            : pr.state === 'OPEN'
              ? 'Open'
              : pr.state === 'MERGED'
                ? 'Merged'
                : 'Closed'}
        </span>
        <button className="link" onClick={load} title="Check again">
          ↻
        </button>
      </div>
      <div className="pr-facts">
        <span className={failing ? 'bad' : pending ? 'warn' : pr.checks.length ? 'ok' : ''}>
          {pr.checks.length === 0
            ? 'No checks'
            : [
                failing && `${failing} failing`,
                pending && `${pending} running`,
                passing && `${passing} passing`
              ]
                .filter(Boolean)
                .join(' · ')}
        </span>
        {REVIEW[pr.reviewDecision] && (
          <span
            className={
              pr.reviewDecision === 'APPROVED'
                ? 'ok'
                : pr.reviewDecision === 'CHANGES_REQUESTED'
                  ? 'bad'
                  : ''
            }
          >
            {REVIEW[pr.reviewDecision]}
          </span>
        )}
        {open && pr.mergeable === 'CONFLICTING' && (
          <span className="bad">Clashes with the main project: Get the latest first</span>
        )}
        <span>
          {pr.feedback.length} comment{pr.feedback.length === 1 ? '' : 's'}
        </span>
      </div>
      {pr.feedback.length > 0 && (
        <ul className="pr-feedback">
          {pr.feedback.slice(0, 8).map((f, i) => (
            <li key={i}>
              <strong>{f.author}</strong>
              {f.where && <span className="mono hint"> {f.where}</span>}: {f.body.slice(0, 300)}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="row-actions">
          <button
            disabled={working || busy || sent || (!pr.feedback.length && !failing)}
            title={`Sends the comments and failing checks to ${agentName} as a task`}
            onClick={() => {
              setWorking(true)
              window.api
                .fixPr(agentId)
                .then(() => setSent(true))
                .catch((err) => setError(errorText(err)))
                .finally(() => setWorking(false))
            }}
          >
            {sent ? `Sent to ${agentName}` : `Ask ${agentName} to address it`}
          </button>
          <button
            className="primary"
            disabled={working || !canMerge}
            title={
              canMerge
                ? details
                  ? 'Merges it on GitHub (gh pr merge --merge); the branch is kept'
                  : 'Adds it to the main project on GitHub'
                : pr.draft
                  ? 'It is a draft'
                  : pr.mergeable === 'CONFLICTING'
                    ? 'It clashes with the main project: Get the latest first'
                    : 'GitHub is still checking whether it can be merged'
            }
            onClick={() => {
              if (
                (failing || pending || pr.reviewDecision === 'CHANGES_REQUESTED') &&
                !confirm(
                  `Merge #${pr.number} even though ${failing ? `${failing} check(s) fail` : pending ? `${pending} check(s) are still running` : 'changes were requested'}?`
                )
              )
                return
              if (!failing && !pending && !confirm(`Merge #${pr.number} "${pr.title}"?`)) return
              setWorking(true)
              window.api
                .mergePr(agentId)
                .then((out) => {
                  onOutput(out)
                  load()
                })
                .catch((err) => onOutput({ ok: false, command: '', output: errorText(err) }))
                .finally(() => setWorking(false))
            }}
          >
            Merge
          </button>
        </div>
      )}
    </section>
  )
}

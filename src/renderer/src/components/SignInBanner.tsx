import { useCallback, useEffect, useState } from 'react'
import type { AgentSnapshot } from '../../../shared/types'

// How Claude says it isn't signed in (the same wording the tour watches for).
const SIGNED_OUT = /not logged in|\/login|invalid api key|authenticat|oauth token/i

// A lasting notice when this computer isn't signed in to Claude, with a way to fix it from
// anywhere in the app. Checks at start, when a task fails for that reason, and whenever the
// window comes back into focus while the notice is up (after signing in in the other window).
export function SignInBanner({ crew }: { crew: AgentSnapshot[] }): React.JSX.Element | null {
  const [problem, setProblem] = useState<'signin' | 'apikey' | null>(null)
  const signedOut = problem !== null
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const check = useCallback(
    (): Promise<void> =>
      window.api.tour
        .account()
        .then((a) => setProblem(!a.ok && a.reason !== 'start' ? a.reason : null))
        .catch(() => undefined),
    []
  )

  useEffect(() => {
    void check()
  }, [check])

  // Changes whenever an agent's latest entries show a sign-in failure.
  const failures = crew
    .filter((a) =>
      a.log
        .slice(-4)
        .some(
          (e) =>
            (e.kind === 'error' && SIGNED_OUT.test(e.text)) ||
            (e.kind === 'result' && !e.result.ok && SIGNED_OUT.test(e.result.text))
        )
    )
    .map((a) => `${a.agent.id}:${a.log.length}`)
    .join(',')
  useEffect(() => {
    if (failures) void check()
  }, [failures, check])

  useEffect(() => {
    if (!signedOut) return
    const onFocus = (): void => void check()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [signedOut, check])

  if (!signedOut) return null
  return (
    <div className="setup-banner" role="alert">
      <span>
        {error ??
          (problem === 'apikey'
            ? 'Claude Crew runs on your Claude plan (Pro or Max) only, and this computer is set ' +
              'up to bill Claude another way, so your crew is paused. Click Sign in and choose ' +
              '"Claude account with subscription", then close that window and come back here.'
            : "You're not signed in to Claude, so your crew can't work yet. Click Sign in, press " +
              'Return twice in the window that opens, approve it in your browser, then close that ' +
              'window and come back here.')}
      </span>
      <span className="setup-banner-actions">
        <button
          className="primary"
          onClick={() => {
            setError(null)
            window.api
              .signIn()
              .catch((err) => setError(err instanceof Error ? err.message : String(err)))
          }}
        >
          Sign in
        </button>
        <button
          onClick={() => {
            setChecking(true)
            void check().finally(() => setChecking(false))
          }}
          disabled={checking}
        >
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </span>
    </div>
  )
}

import { readFileSync } from 'node:fs'
import type { AccountCheck } from '../shared/types'
import { checkAccount } from './tour'

// Claude Crew runs on the user's Claude plan only. The latest account check is kept here so a
// task can be refused without asking Claude again; the sign-in notice refreshes it.
export const PLAN_ONLY =
  'Claude Crew runs on your Claude plan (Pro or Max) only, and this computer is set up to bill ' +
  'Claude another way. Click Sign in at the top of the app and choose "Claude account with ' +
  'subscription".'

// How a queue held for the plan's usage limit reads (see Crew.holdForLimit); the alerts word
// their one notification by it.
export const LIMIT_REACHED = "Your plan's limit is reached"

let last: AccountCheck | null = null
let inflight: Promise<AccountCheck> | null = null

// Tests: CREW_PLAN_STUB names a JSON file holding the AccountCheck to report instead of
// asking Claude, so a plan-only block can be staged and lifted.
function stubbed(): AccountCheck | null {
  const file = process.env.CREW_PLAN_STUB
  if (!file) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as AccountCheck
  } catch {
    return null
  }
}

export function refreshPlan(): Promise<AccountCheck> {
  if (inflight) return inflight
  const check: Promise<AccountCheck> = process.env.CREW_PLAN_STUB
    ? Promise.resolve(stubbed() ?? { ok: false, reason: 'start', detail: 'unreadable stub' })
    : checkAccount()
  const started = check
    .then((result) => {
      last = result
      return result
    })
    .finally(() => {
      inflight = null
    })
  inflight = started
  return started
}

// Why no task may start right now, null when one may, and undefined until the first check
// has resolved. Only a confirmed API-key or other-provider setup blocks; a signed-out computer
// is left to the task itself, whose "not logged in" error drives the sign-in notice.
export function planBlock(): string | null | undefined {
  if (!last) return undefined
  return !last.ok && last.reason === 'apikey' ? PLAN_ONLY : null
}

// The last check found a Claude plan login (false while unknown or signed out).
export const planOk = (): boolean => last?.ok === true

// Resolves once the first check is done (starting one if none is running).
export function planReady(): Promise<void> {
  return last
    ? Promise.resolve()
    : refreshPlan().then(
        () => undefined,
        () => undefined
      )
}

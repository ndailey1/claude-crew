import type { AccountCheck } from '../shared/types'
import { checkAccount } from './tour'

// Claude Crew runs on the user's Claude plan only. The latest account check is kept here so a
// task can be refused without asking Claude again; the sign-in notice refreshes it.
export const PLAN_ONLY =
  'Claude Crew runs on your Claude plan (Pro or Max) only, and this computer is set up to bill ' +
  'Claude another way. Click Sign in at the top of the app and choose "Claude account with ' +
  'subscription".'

let last: AccountCheck | null = null
let inflight: Promise<AccountCheck> | null = null

export function refreshPlan(): Promise<AccountCheck> {
  inflight ??= checkAccount()
    .then((result) => {
      last = result
      return result
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

// Why no task may start right now, or null. Only a confirmed API-key or other-provider setup
// blocks; a signed-out computer is left to the task itself, whose "not logged in" error drives
// the sign-in notice.
export function planBlock(): string | null {
  return last && !last.ok && last.reason === 'apikey' ? PLAN_ONLY : null
}

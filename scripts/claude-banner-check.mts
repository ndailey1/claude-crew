// The "own copy of Claude" banner: hidden when the only reason is "not macOS", shown for real
// reasons, and a dismissal holds only for the reason that was dismissed. No app launch.
// Usage: npx tsx scripts/claude-banner-check.mts
import { NOT_MAC_REASON, bannerReason, showBanner } from '../src/shared/claudeBanner'
import { checkInstalled } from '../src/main/claudeBinary'

let failed = 0
const check = (name: string, ok: boolean): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
}
const a = "Claude isn't installed at /x."
const b = 'The installed Claude at /y is older than needed.'
check('not-macOS reason never shows', showBanner(NOT_MAC_REASON, null) === null)
check('not-macOS reason is not a banner reason', bannerReason(NOT_MAC_REASON) === null)
check('no reason, no banner', showBanner(null, null) === null)
check('a real reason shows', showBanner(a, null) === a)
check('a dismissed reason stays hidden', showBanner(a, a) === null)
check('a different reason shows again after a dismissal', showBanner(b, a) === b)
check('the dismissed reason is hidden again when it returns', showBanner(a, a) === null)
if (process.platform !== 'darwin')
  check(
    'checkInstalled gives the shared not-macOS reason',
    checkInstalled('/x', '1.0.0').reason === NOT_MAC_REASON
  )
process.exit(failed ? 1 : 0)

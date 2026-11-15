// The installed-Claude resolver (plan section 6): the installed, Anthropic-signed `claude` is
// used only when it is at least the SDK's claudeCodeVersion and passes codesign with Anthropic's
// team; otherwise Claude Crew uses its own copy and says why. Fake old and unsigned programs, the
// real ~/.local/bin/claude (only `--version` and codesign are run on it), and the app's banner
// on a scratch userData. No model calls.
//   npx electron-vite build && npx tsx scripts/claude-binary-check.mts
import './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { atLeast, checkInstalled, sdkClaudeVersion } from '../src/main/claudeBinary'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'gts-claude-bin-')))
let failed = 0
const check = (label: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`)
}
const fake = (name: string, version: string): string => {
  const dir = join(root, 'versions')
  mkdirSync(dir, { recursive: true })
  const bin = join(dir, name)
  writeFileSync(bin, `#!/bin/sh\necho "${version} (Claude Code)"\n`, { mode: 0o755 })
  // Linked as the installer does, so the real path is what gets checked.
  const link = join(root, `${name}-link`)
  symlinkSync(bin, link)
  return link
}

console.log('# Versions')
check('2.1.301 >= 2.1.301', atLeast('2.1.301', '2.1.301'))
check('2.1.310 >= 2.1.301', atLeast('2.1.310', '2.1.301'))
check('2.2.0 >= 2.1.301', atLeast('2.2.0', '2.1.301'))
check('2.1.258 < 2.1.301', !atLeast('2.1.258', '2.1.301'))
check('1.99.999 < 2.1.301', !atLeast('1.99.999', '2.1.301'))
const need = sdkClaudeVersion()
check("the SDK's claudeCodeVersion is read at run time", /^\d+\.\d+\.\d+$/.test(need), need)

console.log('\n# Fallbacks, with the reason')
const missing = checkInstalled(join(root, 'nope'), need)
check(
  'not installed: falls back',
  !missing.path && /isn't installed/.test(missing.reason ?? ''),
  missing.reason ?? ''
)
const old = checkInstalled(fake('old', '2.1.258'), need)
// The signature is checked before anything at the path runs, so an unsigned old program is
// refused for that; the version comparison itself is checked above.
check(
  'older and unsigned: falls back without running it',
  !old.path && /isn't signed by Anthropic/.test(old.reason ?? '') && old.version === null,
  old.reason ?? ''
)
const unsigned = checkInstalled(fake('new', '9.9.9'), need)
check(
  'new enough but not signed by Anthropic: falls back',
  !unsigned.path && /isn't signed by Anthropic \(team Q6L2SF6YDW\)/.test(unsigned.reason ?? ''),
  unsigned.reason ?? ''
)

console.log('\n# The installed Claude on this Mac')
const link = join(homedir(), '.local', 'bin', 'claude')
const real = checkInstalled(link, need)
console.log(`  ${link} -> ${real.version ?? '?'}: ${real.reason ?? 'passes'}`)
check(
  'today it falls back (older than the SDK) or passes; never a silent use',
  real.path ? real.reason === null && atLeast(real.version ?? '0', need) : !!real.reason,
  real.reason ?? `uses ${real.path}`
)
const signedOk = checkInstalled(link, real.version ?? need)
check(
  "Anthropic's signature on it passes the codesign check (as if it were new enough)",
  !!signedOk.path && signedOk.path === realpathSync(link),
  signedOk.reason ?? signedOk.path ?? ''
)

console.log('\n# The app says which Claude it runs')
for (const [label, installed, want] of [
  ['the real install', link, real.reason ?? ''],
  ['an unsigned one', fake('app-new', '9.9.9'), "isn't signed by Anthropic"]
] as const) {
  const dir = join(root, `userData-${label.replace(/\W+/g, '-')}`)
  mkdirSync(dir, { recursive: true })
  const app = await electron.launch({
    env: { ...process.env, CREW_TOUR: 'off', CREW_CLAUDE_INSTALLED: installed },
    args: [resolve('out/main/index.js'), `--user-data-dir=${dir}`]
  })
  if ((await app.evaluate(({ app }) => app.getPath('userData'))) !== dir)
    throw new Error('refusing: not the scratch userData')
  const page = await app.firstWindow()
  await page.waitForSelector('.cam-canvas')
  const snap = await page.evaluate(() => window.api.snapshot())
  const banner = await page.locator('.setup-banner', { hasText: 'own copy of Claude' }).count()
  if (want)
    check(
      `${label}: falls back, and the app shows why`,
      !!snap.claude.reason?.includes(want) && banner === 1,
      snap.claude.reason ?? ''
    )
  else check(`${label}: runs on it, no banner`, !snap.claude.reason && banner === 0)
  await app.close()
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)

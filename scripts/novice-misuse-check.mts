// What a beginner will actually do wrong, as checks. Runs on a throwaway crew (userData under
// MISUSE_TMP), window off-screen; a few tiny live Haiku tasks. Prints PASS/FAIL per scenario
// and a summary; exits 0 so a baseline run can record failures.
//   npx electron-vite build && MISUSE_TMP=<scratch> npx tsx scripts/novice-misuse-check.mts
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const root = process.env.MISUSE_TMP
if (!root) throw new Error('Set MISUSE_TMP to a scratch folder; refusing to use the real crew')
const userData = join(root, 'userData')
const shots = join(root, 'shots')
rmSync(userData, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })
const mainJs = resolve('out/main/index.js')

const results: { name: string; ok: boolean | null; detail: string }[] = []
const check = (name: string, ok: boolean, detail = ''): void => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail.slice(0, 200)}` : ''}`)
}
const skip = (name: string, why: string): void => {
  results.push({ name, ok: null, detail: why })
  console.log(`SKIP  ${name}  — ${why}`)
}

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const env = { ...(process.env as Record<string, string>), CREW_TOUR: 'off' }
  const app = await electron.launch({ args: [mainJs, `--user-data-dir=${userData}`], env })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (actual !== userData) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
  )
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.comms-agent')
  return { app, page }
}

const { app, page } = await launch()
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot> =>
  (await snap()).agents.find((a) => a.agent.id === id)!
const shot = (n: string): Promise<Buffer> => page.screenshot({ path: join(shots, `${n}.png`) })
async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 90_000
): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await page.waitForTimeout(500)
  }
  console.log(`      (timed out waiting for ${what})`)
  return null
}
const idle = async (id: string): Promise<boolean> =>
  (await waitFor(`${id} idle`, async () => {
    const a = await agentOf(id)
    return !a.agent.running && !a.permission ? true : null
  })) === true

// Everyone on Haiku, low effort: cheap and quick.
for (const id of ['ceo', 'engineer', 'ops'])
  await page.evaluate((id) => window.api.updateAgent(id, { model: 'haiku' }), id)

// ---- 1. Pressing Enter twice sends once
await page.click('.crew-row[data-agent="engineer"]')
await page.fill('.composer textarea', 'Reply with just the word: ok')
await page.keyboard.press('Enter')
await page.keyboard.press('Enter')
await page.waitForTimeout(2500)
{
  const tasks = (await agentOf('engineer')).log.filter((e) => e.kind === 'task').length
  const queued = (await agentOf('engineer')).agent.queued
  check(
    'Enter pressed twice sends the request once',
    tasks + queued === 1,
    `tasks ${tasks}, queued ${queued}`
  )
}
await idle('engineer')

// ---- 2. "hi" to the CEO is answered, not delegated
await page.click('.crew-row[data-agent="ceo"]')
await page.fill('.composer textarea', 'hi')
await page.keyboard.press('Enter')
await idle('ceo')
{
  const log = (await agentOf('ceo')).log
  const delegated = log.some((e) => e.kind === 'tool_use' && /delegate/.test(e.name))
  const replied = log.some((e) => e.kind === 'text')
  check(
    '"hi" to the CEO gets a reply and no delegation',
    replied && !delegated,
    delegated ? 'delegated' : 'ok'
  )
}

// ---- 3–6. A pending approval: popover Escape, Enter on Deny, inbox "Always allow", map menu
// On Auto (the default) the command would go through without a card.
await page.evaluate(() => window.api.updateAgent('ops', { access: 'default' }))
await page.click('.crew-row[data-agent="ops"]')
await page.fill(
  '.composer textarea',
  'Run the shell command `touch misuse-a.txt` with Bash, then run `touch misuse-b.txt` with Bash, then reply with one word: done.'
)
await page.keyboard.press('Enter')
const first = await waitFor('an approval request', async () => (await agentOf('ops')).permission)
if (!first) skip('Approval scenarios', 'Ops never asked for approval')
else {
  await shot('3-pending-request')
  // Escape on an open popover must not answer the request.
  await page.click('.inbox-chip')
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  check(
    'Escape on the open inbox does not deny the request',
    (await agentOf('ops')).permission?.id === first.id
  )
  // Enter on a focused Deny button must deny, never allow.
  await page.click('.crew-row[data-agent="ops"]')
  await page.waitForSelector('.approval button.danger')
  await page.focus('.approval button.danger')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const decided = (await agentOf('ops')).log.filter((e) => e.kind === 'permission').pop()
  const settled = (await agentOf('ops')).permission?.id !== first.id
  check(
    'Enter on a focused Deny button denies (never allows)',
    settled && decided?.kind === 'permission' && decided.decision === 'deny',
    decided?.kind === 'permission' ? `decision ${decided.decision}` : 'no decision recorded'
  )
  // A second request (the second command) for the "Always allow" and map checks.
  const second = await waitFor(
    'a second request',
    async () => {
      const p = (await agentOf('ops')).permission
      return p && p.id !== first.id ? p : null
    },
    60_000
  )
  if (!second) skip('Inbox "Always allow" leaves no hidden file', 'no second request came')
  else {
    const workdir = (await agentOf('ops')).agent.workdir
    await page.click('.inbox-chip')
    await page.waitForSelector('.inbox-item button:has-text("Always allow")')
    await page.click('.inbox-item button:has-text("Always allow")')
    await page.waitForTimeout(1500)
    const hidden = join(workdir, '.claude', 'settings.local.json')
    check(
      'Inbox "Always allow" writes no hidden settings file in the agent folder',
      !existsSync(hidden),
      hidden
    )
    const rules = (await agentOf('ops')).policy.rules.length
    check('Inbox "Always allow" saves a visible rule in Config', rules > 0, `${rules} rule(s)`)
    await page.keyboard.press('Escape')
  }
}
await idle('ops')

// ---- 7. Duplicate names
{
  let threw = ''
  try {
    const id = await page.evaluate(() =>
      window.api.addAgent({ name: 'Ops', role: 'Second ops', team: 'ops', instructions: '' })
    )
    await page.evaluate((id) => window.api.removeAgent(id), id)
  } catch (err) {
    threw = String(err)
  }
  check('A second agent named "Ops" is refused', !!threw, threw.slice(0, 80) || 'accepted')
}

// ---- 8. Managers have default caps
{
  const caps = (await agentOf('engineer')).policy.caps
  check(
    'Managers have budget caps by default',
    Object.values(caps).some((v) => v !== null),
    JSON.stringify(caps)
  )
}

// ---- 9. "5 dollars" in a Budget field
await page.click('.crew-row[data-agent="engineer"]')
await page.click('.tabs button:has-text("Config")')
{
  const head = page.locator('.config-card-head:has-text("Budget")')
  if (await head.count()) await head.click()
  const input = page
    .locator(
      '.caps-grid label:has-text("$ per task") input, .caps-grid label:has-text("per task") input'
    )
    .first()
  if (!(await input.count())) skip('"5 dollars" in a Budget field', 'no $ per task field found')
  else {
    const before = (await agentOf('engineer')).policy.caps.taskUsd
    await input.click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.type('5 dollars')
    await input.blur()
    await page.waitForTimeout(800)
    const after = (await agentOf('engineer')).policy.caps.taskUsd
    const shown = await input.inputValue()
    check(
      '"5 dollars" does not quietly become "No limit"',
      !(after === null && before !== null) && !(shown === '' && after === null),
      `before ${before}, after ${after}, field "${shown}"`
    )
  }
}

// ---- 10. Typing during a game keeps every character
await page.click('.tabs button:has-text("Comms")')
await page.evaluate(() => {
  location.hash = '#debug'
  location.reload()
})
await page.waitForSelector('.comms-agent')
await page.waitForFunction(() => '__crewWorld' in window)
await page.evaluate(() => {
  ;(window as unknown as { __crewWorld: { nextInviteAt: number } }).__crewWorld.nextInviteAt = 0
})
const play = await waitFor(
  'a game invite',
  async () => ((await page.locator('.gb-menu button:text-is("PLAY")').count()) ? true : null),
  20_000
)
if (!play) skip('Typing during a game', 'no game invite appeared')
else {
  await page.click('.gb-menu button:text-is("PLAY")')
  await page.waitForSelector('.game-canvas')
  await page.click('.crew-row[data-agent="engineer"]')
  const box = page.locator('.composer textarea')
  await box.click()
  await page.keyboard.type('was dz x')
  const value = await box.inputValue()
  const open = await page.locator('.game-canvas').count()
  check(
    'Typing in Comms during a game keeps every character and the game stays open',
    value === 'was dz x' && open === 1,
    `typed "${value}", game open ${open}`
  )
  await shot('10-game-typing')
  await box.fill('')
  await page.keyboard.press('Escape')
}

// ---- 11. The minimum window size has no horizontal overflow
await page.setViewportSize({ width: 1180, height: 680 })
await page.waitForTimeout(600)
{
  const over = await page.evaluate(() => {
    const out: string[] = []
    for (const sel of [
      '.topbar',
      '.crew-panel',
      '.cam-panel',
      '.comms-panel',
      '.composer-actions'
    ]) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (r.right > window.innerWidth + 1 || r.left < -1)
        out.push(`${sel} ${Math.round(r.left)}–${Math.round(r.right)} of ${window.innerWidth}`)
      if (el.scrollWidth > el.clientWidth + 1)
        out.push(`${sel} scrolls sideways (${el.scrollWidth} > ${el.clientWidth})`)
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1)
      out.push('page scrolls sideways')
    return out
  })
  check('1180×680 window: nothing overflows sideways', over.length === 0, over.join('; '))
  await shot('11-min-window')
}
await page.setViewportSize({ width: 1440, height: 900 })

// ---- 12. Second copy of the app with the same data folder
{
  let second: ElectronApplication | null = null
  let windows: number
  try {
    second = await electron.launch({
      args: [mainJs, `--user-data-dir=${userData}`],
      env: { ...(process.env as Record<string, string>), CREW_TOUR: 'off' },
      timeout: 15_000
    })
    windows = await second
      .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
      .catch(() => 0)
  } catch {
    windows = 0
  }
  check(
    'A second launch does not open a second copy on the same crew',
    windows === 0,
    windows < 0 ? 'unknown' : `${windows} window(s) in the second copy`
  )
  await second?.close().catch(() => undefined)
}

// ---- 13. Force quit mid-task leaves no Claude process behind
await page.click('.crew-row[data-agent="engineer"]')
await page.fill(
  '.composer textarea',
  'Count slowly from 1 to 30, one number per line, then reply done.'
)
await page.keyboard.press('Enter')
await waitFor(
  'engineer working',
  async () => ((await agentOf('engineer')).agent.running ? true : null),
  20_000
)
{
  const pid = await app.evaluate(() => process.pid)
  process.kill(pid, 'SIGKILL')
  await new Promise((r) => setTimeout(r, 3000))
  let leftover: string
  try {
    leftover = execFileSync('pgrep', ['-fl', 'claude-agent-sdk-darwin']).toString().trim()
  } catch {
    leftover = ''
  }
  check(
    'Force quit leaves no Claude process running',
    leftover === '',
    leftover.split('\n')[0] ?? ''
  )
  if (leftover)
    for (const line of leftover.split('\n')) {
      const p = Number(line.split(' ')[0])
      if (p)
        try {
          process.kill(p, 'SIGKILL')
        } catch {
          /* gone */
        }
    }
}

const failed = results.filter((r) => r.ok === false).length
const skipped = results.filter((r) => r.ok === null).length
console.log(
  `\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped · shots in ${shots}`
)
process.exit(0)

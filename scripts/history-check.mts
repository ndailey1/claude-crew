// History, without any Claude calls: Start fresh sets the conversation aside instead of
// throwing it away; History lists it, finds it by a word from any message, shows it, and
// resumes it (session id and log back, the then-current conversation set aside in its place);
// past conversations survive a restart and can be deleted.
// Runs against a throwaway userData seeded with one finished conversation.
// With LIVE=1, two tiny questions for Guide (Haiku, on your Claude plan) check that a resumed
// conversation really carries on in the same session.
// Usage: HISTORY_TMP=<scratch dir> [LIVE=1] npx tsx scripts/history-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const tmp = process.env.HISTORY_TMP
if (!tmp) throw new Error('Set HISTORY_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'history-check')
const userData = join(root, 'userData')
rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

// The default crew's Engineer, with one finished conversation (see src/main/crews.ts: files
// left in userData itself move to the crew's folder at start).
const now = Date.now()
writeFileSync(
  join(userData, 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: 'sess-first',
      model: 'claude-haiku-5-5',
      log: [
        { kind: 'task', ts: now - 60_000, text: 'Build the login page' },
        { kind: 'text', ts: now - 50_000, text: 'Added a password field with a zebra stripe.' },
        {
          kind: 'result',
          ts: now - 40_000,
          result: { ok: true, text: 'Login page done', turns: 2, durationMs: 9000 }
        }
      ],
      queue: [],
      current: null,
      paused: null,
      totals: null
    }
  })
)

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    env: { ...process.env, CREW_TOUR: 'off' },
    args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`]
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  const page = await app.firstWindow()
  await page.waitForSelector('.cam-canvas')
  page.on('dialog', (d) => void d.accept())
  await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
  return { app, page }
}
const engineer = async (page: Page): Promise<CrewSnapshot['agents'][number]> =>
  (await page.evaluate(() => window.api.snapshot())).agents.find((a) => a.agent.id === 'engineer')!
const items = (page: Page): ReturnType<Page['locator']> => page.locator('.history-item')
const comms = (page: Page, text: string): Promise<boolean> =>
  page.locator('.comms-panel .feed').getByText(text).first().isVisible()

let { app, page } = await launch()
check('the seeded conversation shows in Comms', await comms(page, 'Build the login page'))

// Start fresh: Comms empties, the conversation is in History.
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Start fresh")')
await page.waitForSelector('.comms-panel .feed.empty')
check('start fresh: Comms is empty', (await engineer(page)).log.length === 0)
check('start fresh: a new session', (await engineer(page)).agent.sessionId === null)
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("History")')
await items(page).first().waitFor()
check('history: lists the conversation', (await items(page).count()) === 1)
check(
  'history: titled by its first request',
  (await page.locator('.history-title').textContent()) === 'Build the login page'
)

// Search: by a word from a message, not only the title.
await page.fill('.history-body input', 'giraffe')
await page.waitForFunction(() => !document.querySelector('.history-item'))
check('search: no match, no rows', (await items(page).count()) === 0)
await page.fill('.history-body input', 'ZEBRA')
await items(page).first().waitFor()
check(
  'search: finds a word inside a message',
  ((await page.locator('.history-snippet').textContent()) ?? '').includes('zebra stripe')
)

// Read it, then resume it.
await items(page).first().click()
await page.waitForSelector('.modal.history .feed')
check(
  'open: shows the whole conversation',
  await page.locator('.modal.history .feed').getByText('Added a password field').isVisible()
)
await page.click('.modal.history button:has-text("Resume this conversation")')
await page.waitForSelector('.modal.history', { state: 'detached' })
check('resume: back in Comms', await comms(page, 'Build the login page'))
const resumed = await engineer(page)
check('resume: the session id is back', resumed.agent.sessionId === 'sess-first', resumed.agent)
check('resume: the log is back', resumed.log.length === 3)
check(
  'resume: nothing left in History (the current conversation was empty)',
  (await page.evaluate(() => window.api.history.list('engineer'))).length === 0
)

// A restart keeps past conversations.
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Start fresh")')
await page.waitForSelector('.comms-panel .feed.empty')
await app.close()
;({ app, page } = await launch())
const kept = await page.evaluate(() => window.api.history.list('engineer'))
check('restart: History is kept', kept.length === 1 && kept[0].tasks === 1, kept)
check(
  "restart: other teammates' History is their own",
  (await page.evaluate(() => window.api.history.list('researcher'))).length === 0
)

// Delete.
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("History")')
await items(page).first().click()
await page.click('.modal.history button:has-text("Delete")')
await page.waitForSelector('.history-body')
check('delete: gone from the list', (await items(page).count()) === 0)
check(
  'delete: gone for good',
  (await page.evaluate(() => window.api.history.list('engineer'))).length === 0
)

// ---- LIVE: a resumed conversation really carries on (two tiny questions for Guide, Haiku) ----
if (process.env.LIVE === '1') {
  const guide = async (): Promise<CrewSnapshot['agents'][number]> =>
    (await page.evaluate(() => window.api.snapshot())).agents.find((a) => a.agent.id === 'guide')!
  const ask = async (question: string): Promise<void> => {
    const results = (await guide()).log.filter((e) => e.kind === 'result').length
    await page.evaluate((q) => window.api.run('guide', q), question)
    for (let i = 0; i < 240; i++) {
      // The result is logged a moment before the task is over.
      const g = await guide()
      if (g.log.filter((e) => e.kind === 'result').length > results && !g.agent.running) return
      await page.waitForTimeout(500)
    }
    throw new Error('Guide did not answer in time')
  }
  await ask('In one short sentence, what is the Board tab for?')
  const first = (await guide()).agent.sessionId
  await page.evaluate(() => window.api.reset('guide'))
  check('live: start fresh gives Guide a new session', (await guide()).agent.sessionId === null)
  const [past] = await page.evaluate(() => window.api.history.list('guide'))
  await page.evaluate((id) => window.api.history.resume('guide', id), past.id)
  check('live: resumed with its session id', (await guide()).agent.sessionId === first)
  await ask('And in one short sentence, the Briefing tab?')
  const after = await guide()
  // A conversation Claude no longer has would have been started over under a new id.
  check('live: the follow-up continued that session', after.agent.sessionId === first, {
    first,
    now: after.agent.sessionId
  })
  check(
    'live: both requests are in one conversation',
    after.log.filter((e) => e.kind === 'task').length === 2 &&
      after.log.filter((e) => e.kind === 'result').every((e) => e.result.ok)
  )
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

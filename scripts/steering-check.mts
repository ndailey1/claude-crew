// Steering a teammate. Without any Claude calls (a queue left from last time, and a faked
// "working" state): the Up next box lists what is waiting, Do next moves a request to the
// front, Edit takes one the Owner typed back into the message box, Remove takes one out, and
// Send now shows only while they work and sends the new instruction as an interruption.
// With LIVE=1 (a few small Haiku tasks on your Claude plan, in a scratch folder): a teammate
// in the middle of a long job is interrupted with Send now, takes the new instruction up, and
// then still does the request that was waiting in its queue.
// Usage: STEERING_TMP=<scratch dir> [LIVE=1] npx tsx scripts/steering-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const tmp = process.env.STEERING_TMP
if (!tmp) throw new Error('Set STEERING_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'steering-check')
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

// The Engineer has three requests waiting from last time: two the Owner typed and one the
// Schedule sent. Files left in userData itself move to the crew's folder at start.
writeFileSync(
  join(userData, 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: null,
      log: [],
      queue: [
        { prompt: 'Rename the helper', source: 'owner' },
        { prompt: 'Check the build', source: 'owner', from: 'Schedule' },
        { prompt: 'Update the README', source: 'owner' }
      ],
      current: null,
      paused: null,
      totals: null
    }
  })
)

// A second crew, Beta, has a request waiting from last time too: the banner counts both crews.
writeFileSync(
  join(userData, 'crews.json'),
  JSON.stringify({
    active: 'main',
    crews: [
      { id: 'main', name: 'Main' },
      { id: 'beta', name: 'Beta' }
    ]
  })
)
mkdirSync(join(userData, 'crews', 'beta'), { recursive: true })
writeFileSync(
  join(userData, 'crews', 'beta', 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: null,
      log: [],
      queue: [{ prompt: 'Tidy the docs', source: 'owner' }],
      current: null,
      paused: null,
      totals: null
    }
  })
)

const launch = async (): Promise<[ElectronApplication, Page]> => {
  const app = await electron.launch({
    env: { ...process.env, CREW_TOUR: 'off' },
    args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
    // The teammates' folders (sandbox/<id> in a dev build) land in the scratch folder.
    cwd: root
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  const page = await app.firstWindow()
  await page.waitForSelector('.cam-canvas')
  return [app, page]
}
let [app, page] = await launch()
const agent = async (id: string): Promise<CrewSnapshot['agents'][number]> =>
  (await page.evaluate(() => window.api.snapshot())).agents.find((a) => a.agent.id === id)!
const queued = async (): Promise<string[]> =>
  ((await agent('engineer')).queue ?? []).map((q) => q.text)
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)

const banner = page.locator('.queue-banner')
await banner.waitFor()
check(
  'the waiting-from-last-time banner counts every crew',
  /4 tasks are waiting from last time \(1 in Beta\)/.test((await banner.textContent()) ?? ''),
  await banner.textContent()
)

await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
const list = page.locator('.queue-list')
await list.waitFor()
const rows = list.locator('li')
check(
  'Up next lists what is waiting, in order',
  JSON.stringify(await queued()) ===
    JSON.stringify(['Rename the helper', 'Check the build', 'Update the README']) &&
    ((await list.locator('summary').textContent()) ?? '').includes('3 requests waiting')
)
check(
  'a request not typed by you says who it is from',
  ((await rows.nth(1).textContent()) ?? '').startsWith('Schedule: Check the build')
)
check(
  'only your own typed requests can be edited',
  (await rows.nth(0).locator('button', { hasText: 'Edit' }).count()) === 1 &&
    (await rows.nth(1).locator('button', { hasText: 'Edit' }).count()) === 0
)
check('the first has no Do next', (await rows.nth(0).getByText('Do next').count()) === 0)

await rows.nth(2).locator('button', { hasText: 'Do next' }).click()
await page.waitForFunction(
  async () =>
    (await window.api.snapshot()).agents.find((a) => a.agent.id === 'engineer')!.queue?.[0]
      ?.text === 'Update the README'
)
check(
  'Do next moves it to the front',
  JSON.stringify(await queued()) ===
    JSON.stringify(['Update the README', 'Rename the helper', 'Check the build'])
)

await page.locator('.composer textarea').fill('Also:')
await rows.nth(1).locator('button', { hasText: 'Edit' }).click()
await page.waitForFunction(() =>
  (document.querySelector('.composer textarea') as HTMLTextAreaElement).value.includes('Rename')
)
check(
  'Edit takes it back into the message box, after what was there',
  (await page.locator('.composer textarea').inputValue()) === 'Also:\nRename the helper' &&
    JSON.stringify(await queued()) === JSON.stringify(['Update the README', 'Check the build'])
)

await rows.nth(1).locator('button', { hasText: 'Remove' }).click()
await page.waitForFunction(
  async () =>
    (await window.api.snapshot()).agents.find((a) => a.agent.id === 'engineer')!.queue?.length === 1
)
check(
  'Remove takes one out',
  JSON.stringify(await queued()) === JSON.stringify(['Update the README'])
)
await rows.nth(0).locator('button', { hasText: 'Remove' }).click()
await list.waitFor({ state: 'detached' })
const emptied = (await agent('engineer')).agent
check(
  'with nothing left the box goes and the queue is no longer on hold',
  !emptied.queued && !emptied.paused
)
check('nothing was started along the way', (await agent('engineer')).log.length === 0)

// Send now: only while they work. The call is recorded, not run.
const sendNow = page.locator('.composer button', { hasText: 'Send now' })
check('no Send now while they are idle', (await sendNow.count()) === 0)
await app.evaluate(({ ipcMain }) => {
  const calls: unknown[][] = []
  ;(globalThis as { calls?: unknown[][] }).calls = calls
  ipcMain.removeHandler('crew:redirect')
  ipcMain.handle('crew:redirect', (_, ...args) => void calls.push(args))
})
const info = (await agent('engineer')).agent
await send({
  agentId: 'engineer',
  type: 'agent',
  agent: { ...info, running: true, status: 'thinking' }
})
await sendNow.waitFor()
// With every button showing (working, so Stop and Send now too) they still fit on one row.
const tops = await page.$$eval('.composer-send > *', (els) =>
  els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))
)
check('the composer buttons sit on one row', Math.max(...tops) - Math.min(...tops) <= 2, tops)
if (process.env.SHOTS) await page.locator('.composer').screenshot({ path: process.env.SHOTS })
await page.locator('.composer textarea').fill('Stop: do the header first')
await sendNow.click()
await page.waitForFunction(
  () => (document.querySelector('.composer textarea') as HTMLTextAreaElement).value === ''
)
check(
  'Send now sends what was typed as an interruption',
  JSON.stringify(await app.evaluate(() => (globalThis as { calls?: unknown[][] }).calls)) ===
    JSON.stringify([
      [
        'engineer',
        'Stop: do the header first',
        null,
        null,
        (await page.evaluate(() => window.api.snapshot())).crews.active
      ]
    ])
)
await send({ agentId: 'engineer', type: 'agent', agent: info })

// A send that names a crew other than the one on screen (sent just before a switch) is refused.
// (Were it not, the worst is one tiny Haiku reply.)
const refused = await page.evaluate(() =>
  window.api.run('engineer', 'Reply with: ok', 'low', null, 'haiku', false, false, 'beta').then(
    () => 'sent',
    (e) => String(e)
  )
)
check(
  'a send meant for another crew is refused',
  /crew on screen just changed/.test(refused) && !(await agent('engineer')).agent.running,
  refused
)

// Main's queue is empty now; Beta's request still shows, and Clear empties it from here.
// (The crew list reaches the window a moment after a change.)
await banner
  .filter({ hasText: '1 task is waiting' })
  .waitFor({ timeout: 5000 })
  .catch(() => {})
check(
  "the banner still shows the other crew's request",
  /1 task is waiting from last time \(1 in Beta\)/.test((await banner.textContent()) ?? ''),
  await banner.textContent()
)
page.once('dialog', (d) => void d.accept())
await banner.locator('button', { hasText: 'Clear' }).click()
await banner.waitFor({ state: 'detached' })
const beta = (await page.evaluate(() => window.api.snapshot())).crews.crews.find(
  (c) => c.id === 'beta'
)
check('Clear empties the other crew too', beta?.held === 0, beta)

// ---- LIVE: interrupt a long job; the queue behind it still runs ----
if (process.env.LIVE === '1') {
  // A fresh start: the app above had its Send now call swapped for a recorder.
  await app.close()
  ;[app, page] = await launch()
  await page.evaluate(() =>
    window.api.updateAgent('researcher', { model: 'haiku', access: 'default' })
  )
  const researcher = (): Promise<CrewSnapshot['agents'][number]> => agent('researcher')
  const dir = (await researcher()).agent.workdir
  const files = (): string[] => (existsSync(dir) ? readdirSync(dir) : [])
  const allow = async (): Promise<void> => {
    for (const p of (await researcher()).permissions)
      await page.evaluate(([id]) => window.api.respond('researcher', id, 'allow'), [p.id])
  }
  await page.evaluate(() =>
    window.api.run(
      'researcher',
      'Using your file tool, one file per call and never a shell loop, create the files ' +
        'n01.txt to n30.txt in your folder, each containing its own number.',
      'low'
    )
  )
  await page.evaluate(() =>
    window.api.run(
      'researcher',
      'Create a file called after.txt containing the word queued.',
      'low'
    )
  )
  check(
    'live: the second request waits in the queue',
    ((await researcher()).queue ?? []).length === 1
  )
  for (let i = 0; i < 240 && files().filter((f) => /^n\d+\.txt$/.test(f)).length < 2; i++) {
    await allow()
    await page.waitForTimeout(500)
  }
  const before = files().filter((f) => /^n\d+\.txt$/.test(f)).length
  check('live: the long job is under way', before >= 2 && before < 30, before)
  await page.evaluate(() =>
    window.api.redirect(
      'researcher',
      'Stop making the numbered files; leave the ones you made. Instead create redirected.txt containing the word now.'
    )
  )
  for (let i = 0; i < 600; i++) {
    await allow()
    const r = await researcher()
    const done = r.log.filter((e) => e.kind === 'result').length
    if (done >= 2 && !r.agent.running && !r.agent.queued) break
    await page.waitForTimeout(500)
  }
  const log = (await researcher()).log
  check(
    'live: the job was interrupted, not finished',
    log.some((e) => e.kind === 'error' && e.text.startsWith('Interrupted')) &&
      files().filter((f) => /^n\d+\.txt$/.test(f)).length < 30,
    files().length
  )
  const tasks = log.flatMap((e) => (e.kind === 'task' ? [e.text] : []))
  check(
    'live: the new instruction ran next, shown as you typed it',
    tasks[1]?.startsWith('Stop making the numbered files'),
    tasks
  )
  check('live: it was followed', files().includes('redirected.txt'), files())
  check(
    'live: the request that was waiting still ran, after it',
    tasks[2]?.includes('after.txt') && files().includes('after.txt'),
    tasks
  )
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

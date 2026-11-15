// The checklist. Without any Claude calls (steps are faked in the dashboard): a Steps box is
// pinned in Comms with what is done, what is being done and how far along it is; the crew list
// shows the same count; it goes once everything is done and the teammate has stopped.
// With LIVE=1 (one small task on your Claude plan, in a scratch folder): a manager given a
// three-step job keeps the checklist itself, through to every step done.
// Usage: CHECKLIST_TMP=<scratch dir> [LIVE=1] npx tsx scripts/checklist-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ChecklistItem, CrewSnapshot } from '../src/shared/types'

const tmp = process.env.CHECKLIST_TMP
if (!tmp) throw new Error('Set CHECKLIST_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'checklist-check')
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
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const engineer = async (): Promise<CrewSnapshot['agents'][number]> =>
  (await page.evaluate(() => window.api.snapshot())).agents.find((a) => a.agent.id === 'engineer')!
const steps = (...status: ChecklistItem['status'][]): ChecklistItem[] =>
  ['Read the page', 'Add the footer', 'Run the tests'].map((text, i) => ({
    text,
    status: status[i]
  }))
const box = page.locator('.checklist')
const chip = page.locator('.crew-row[data-agent="engineer"] .crew-steps')

await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
check('no Steps box before there are steps', (await box.count()) === 0)
const info = (await engineer()).agent
const running = { ...info, running: true, status: 'thinking' }
await send({ agentId: 'engineer', type: 'agent', agent: running })
await send({
  agentId: 'engineer',
  type: 'checklist',
  items: steps('completed', 'in_progress', 'pending')
})
await box.waitFor()
check(
  'the box says how far along it is',
  ((await box.locator('summary').textContent()) ?? '').includes('Steps · 1 of 3 done')
)
check(
  'every step is listed with its state',
  JSON.stringify(await box.locator('li').evaluateAll((els) => els.map((el) => el.className))) ===
    JSON.stringify(['step-completed', 'step-in_progress', 'step-pending'])
)
const bar = await box.locator('.meter > span').evaluate((el) => (el as HTMLElement).style.width)
check('the bar is a third full', bar.startsWith('33.3'), bar)
check('the crew list shows the count', (await chip.textContent()) === '1/3')
await box.locator('summary').click()
check('the box folds away', !(await box.locator('ol').isVisible()))
await box.locator('summary').click()

await send({
  agentId: 'engineer',
  type: 'checklist',
  items: steps('completed', 'completed', 'completed')
})
await page.waitForFunction(() =>
  document.querySelector('.checklist summary')?.textContent?.includes('3 of 3')
)
check('all done but still working: the box stays', (await chip.textContent()) === '3/3')
await send({ agentId: 'engineer', type: 'agent', agent: { ...info, running: false } })
await box.waitFor({ state: 'detached' })
check('all done and stopped: the box goes', (await chip.count()) === 0)

// ---- LIVE: a manager keeps the checklist itself ----
if (process.env.LIVE === '1') {
  await page.evaluate(() =>
    window.api.run(
      'engineer',
      'A three-step job, to be done one step at a time: 1) create colours.txt in your folder ' +
        'containing the word red, 2) create animals.txt containing the word cat, 3) tell me ' +
        'both words. Keep the Owner posted with your checklist tool as the crew notes say.',
      'low',
      null,
      'sonnet'
    )
  )
  const seen: ChecklistItem[][] = []
  for (let i = 0; i < 480; i++) {
    const e = await engineer()
    const now = e.checklist ?? []
    if (now.length && JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now)
    for (const p of e.permissions)
      await page.evaluate(([id]) => window.api.respond('engineer', id, 'allow'), [p.id])
    if (e.log.some((x) => x.kind === 'result') && !e.agent.running) break
    await page.waitForTimeout(500)
  }
  const last = seen.at(-1) ?? []
  check('live: the manager made a checklist', seen.length > 0 && last.length >= 3, seen)
  check(
    'live: it moved along as the work went',
    seen.some((s) => s.some((i) => i.status !== 'completed')) && seen.length >= 2,
    seen.map((s) => s.map((i) => i.status[0]).join(''))
  )
  check(
    'live: it ended with every step done',
    last.length > 0 && last.every((i) => i.status === 'completed'),
    last
  )
  check(
    'live: the task finished',
    (await engineer()).log.some((e) => e.kind === 'result' && e.result.ok)
  )
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

// Plan first. Without any Claude calls (the plan request is faked in the dashboard and the
// app's calls are recorded instead of run): the Plan ready card opens the whole plan in a
// dialog that offers Approve plan, Ask for changes and Turn it down (never Always allow); the
// approvals list and the map offer to read it; Alt+Y leaves a plan alone; and the composer's tick box sends the
// request as plan first.
// With LIVE=1 (one small task on your Claude plan, in a scratch folder): a teammate asked to
// make a file plans first and changes nothing, takes a requested change into a second plan,
// and only makes the file once that plan is approved.
// Usage: PLAN_TMP=<scratch dir> [LIVE=1] npx tsx scripts/plan-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot, PermissionRequest } from '../src/shared/types'

const tmp = process.env.PLAN_TMP
if (!tmp) throw new Error('Set PLAN_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'plan-check')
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

const launch = async (): Promise<Awaited<ReturnType<typeof electron.launch>>> => {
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
  return app
}

// ---- 1. The dashboard, with a faked plan ----
let app = await launch()
let page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')
// The app's calls are recorded, not run.
await app.evaluate(({ ipcMain }) => {
  const calls: unknown[][] = []
  ;(globalThis as { calls?: unknown[][] }).calls = calls
  for (const channel of ['crew:respond', 'crew:revisePlan', 'crew:run']) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_, ...args) => {
      calls.push([channel, ...args])
      return 0
    })
  }
})
const calls = (): Promise<unknown[][]> =>
  app.evaluate(() => (globalThis as { calls?: unknown[][] }).calls ?? [])
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const request: PermissionRequest = {
  id: 'plan-1',
  toolName: 'ExitPlanMode',
  input: { plan: '## Add a footer\n\n1. Edit `index.html`\n2. Run the tests' },
  canAlwaysAllow: false,
  agentId: 'engineer',
  agentName: 'Engineer'
}
await send({ agentId: 'engineer', type: 'permission', request, requests: [request] })

await page.waitForSelector('.inbox-chip.active')
check(
  'the top bar says someone has a plan',
  ((await page.locator('.inbox-chip').textContent()) ?? '').includes('Engineer has a plan')
)
await page.locator('.seg button', { hasText: 'Map' }).click()
await page.waitForSelector('.gb-menu')
check(
  'the map offers SEE PLAN and APPROVE, not YES and NO',
  JSON.stringify(await page.locator('.gb-menu button').allTextContents()) ===
    JSON.stringify(['SEE PLAN', 'APPROVE']),
  await page.locator('.gb-menu button').allTextContents()
)
await page.keyboard.press('Alt+KeyY')
await page.waitForTimeout(200)
check('Alt+Y leaves a plan alone', (await calls()).length === 0, await calls())
await page.locator('.gb-menu button', { hasText: 'SEE PLAN' }).click()
const card = page.locator('.plan-card')
await card.waitFor()
check(
  'SEE PLAN opens the plan in Comms',
  (await page.locator('.comms-name').innerText()).toLowerCase() === 'engineer'
)
check(
  'the card offers to read, approve or turn down',
  JSON.stringify(await card.locator('.approval-actions button').allTextContents()) ===
    JSON.stringify(['Read the plan', 'Approve plan', 'Turn it down'])
)
await card.locator('button', { hasText: 'Read the plan' }).click()
const plan = page.locator('.plan-modal')
await plan.waitFor()
check(
  'the dialog shows the whole plan, formatted',
  (await plan.locator('.plan-text h2').textContent()) === 'Add a footer' &&
    (await plan.locator('.plan-text li').count()) === 2
)
const ask = plan.locator('button', { hasText: 'Ask for changes' })
check('changes need saying what should change', await ask.isDisabled())
await plan.locator('textarea').fill('Put the footer in its own file')
await ask.click()
await plan.waitFor({ state: 'detached' })
check(
  'Ask for changes sends the note and closes the plan',
  JSON.stringify((await calls()).at(-1)) ===
    JSON.stringify(['crew:revisePlan', 'engineer', 'plan-1', 'Put the footer in its own file']),
  (await calls()).at(-1)
)
await card.locator('button', { hasText: 'Read the plan' }).click()
await plan.locator('button', { hasText: 'Approve plan' }).click()
await plan.waitFor({ state: 'detached' })
check(
  'Approve plan allows it',
  JSON.stringify(((await calls()).at(-1) ?? []).slice(0, 4)) ===
    JSON.stringify(['crew:respond', 'engineer', 'plan-1', 'allow']),
  (await calls()).at(-1)
)
await page.locator('.inbox-chip').click()
check(
  'the approvals list offers to read the plan',
  JSON.stringify(await page.locator('.inbox-actions button').allTextContents()) ===
    JSON.stringify(['Read the plan', 'Approve'])
)
await page.keyboard.press('Escape')
await send({ agentId: 'engineer', type: 'permission', request: null, requests: [] })

// The composer's tick box.
const box = page.locator('.plan-first input')
await page.locator('.composer textarea').fill('Add a footer to the page')
await box.check()
await page.keyboard.press('Enter')
await page.waitForFunction(
  () => (document.querySelector('.composer textarea') as HTMLTextAreaElement).value === ''
)
const ran = (await calls()).at(-1) ?? []
check(
  'a ticked request is sent as plan first',
  ran[0] === 'crew:run' && ran[1] === 'engineer' && ran[6] === true,
  ran
)
check('the tick clears after sending', !(await box.isChecked()))
await page.locator('.composer textarea').fill('And a header')
await page.keyboard.press('Enter')
await page.waitForTimeout(300)
check(
  'an unticked request is not',
  ((await calls()).at(-1) ?? [])[6] === false,
  (await calls()).at(-1)
)
await page.locator('.crew-row', { hasText: 'CEO' }).first().click()
check('the CEO has no Plan first', (await page.locator('.plan-first').count()) === 0)
await app.close()

// ---- 2. LIVE: plan, change, approve, and only then the file ----
if (process.env.LIVE === '1') {
  app = await launch()
  page = await app.firstWindow()
  await page.waitForSelector('.cam-canvas')
  const engineer = async (): Promise<CrewSnapshot['agents'][number]> =>
    (await page.evaluate(() => window.api.snapshot())).agents.find(
      (a) => a.agent.id === 'engineer'
    )!
  const dir = (await engineer()).agent.workdir
  const files = (): string[] => (existsSync(dir) ? readdirSync(dir) : [])
  // The next plan waiting that isn't one already seen; anything else it asks for is allowed.
  const nextPlan = async (seen: string[]): Promise<PermissionRequest | null> => {
    for (let i = 0; i < 480; i++) {
      const e = await engineer()
      for (const p of e.permissions) {
        if (p.toolName === 'ExitPlanMode' && !seen.includes(p.id)) return p
        if (p.toolName !== 'ExitPlanMode')
          await page.evaluate(([id]) => window.api.respond('engineer', id, 'allow'), [p.id])
      }
      if (e.log.some((x) => x.kind === 'result') && !e.agent.running) return null
      await page.waitForTimeout(500)
    }
    return null
  }
  await page.evaluate(() =>
    window.api.run(
      'engineer',
      'Create a file called first.txt in your folder containing the single word hi. Keep the plan to a few short lines.',
      'low',
      null,
      'sonnet',
      true
    )
  )
  const first = await nextPlan([])
  check('live: a plan arrives', !!first && String(first.input.plan ?? '').length > 0, first)
  check('live: nothing was made before approval', !files().includes('first.txt'), files())
  if (first) {
    await page.evaluate(
      ([id]) =>
        window.api.revisePlan(
          'engineer',
          id,
          'Call the file second.txt instead of first.txt. Everything else is fine.'
        ),
      [first.id]
    )
    const second = await nextPlan([first.id])
    check(
      'live: the changed plan comes back',
      !!second && String(second.input.plan ?? '').includes('second.txt'),
      second?.input.plan
    )
    check('live: still nothing made', !files().some((f) => f.endsWith('.txt')), files())
    if (second) {
      await page.evaluate(([id]) => window.api.respond('engineer', id, 'allow'), [second.id])
      await nextPlan([first.id, second.id])
      check('live: after approval the file is made', files().includes('second.txt'), files())
      check('live: and not the one from the first plan', !files().includes('first.txt'), files())
      const log = (await engineer()).log
      check(
        'live: the task finished',
        log.some((e) => e.kind === 'result' && e.result.ok),
        log.map((e) => e.kind)
      )
      check(
        'live: the request is marked plan first',
        log.some((e) => e.kind === 'task' && e.plan)
      )
    }
  }
  await app.close()
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

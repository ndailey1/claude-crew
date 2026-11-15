// UI review screenshots at 2x: 1440x900, 1728x1117 and 2560x1440 in Midnight and Daylight,
// plus the approvals inbox, Settings, the menus and dialogs. Approvals and feed entries are faked in the
// renderer only. Runs against a throwaway userData and sends no tasks.
// Run after `npx electron-vite build`: tsx scripts/ui-shots.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const wanted = process.env.USERDATA ?? join(tmpdir(), 'crew-ui-check', 'userData')
mkdirSync(wanted, { recursive: true })
// Real path, so a symlinked temp dir (/var -> /private/var on macOS) still matches below.
const userData = realpathSync(wanted)
const tag = process.env.TAG ?? 'x'
const sizes = (process.env.SIZES ?? '1440x900,1728x1117,2560x1440').split(',')
const themes = (process.env.THEMES ?? 'midnight,daylight').split(',')
const fake = process.env.FAKE !== '0'
mkdirSync(shots, { recursive: true })

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    `--user-data-dir=${userData}`,
    '--force-device-scale-factor=2'
  ]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[console.${m.type()}]`, m.text())
})
await page.waitForSelector('.cam-canvas')
const cdp = await page.context().newCDPSession(page)
const resize = async (w: number, h: number): Promise<void> => {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: 2,
    mobile: false
  })
}

const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)

const fakeApprovals = async (): Promise<void> => {
  const snap = await page.evaluate(() => window.api.snapshot())
  const reqs = [
    {
      tool: 'Bash',
      input: { command: 'npm test -- --watch=false', description: 'Run the test suite' }
    },
    { tool: 'Edit', input: { file_path: '/repo/src/app.ts', old_string: 'a', new_string: 'b' } }
  ]
  for (let i = 0; i < Math.min(2, snap.agents.length); i++) {
    const a = snap.agents[i + 1] ?? snap.agents[i]
    const r = reqs[i]
    await send({
      agentId: a.agent.id,
      type: 'agent',
      agent: { ...a.agent, status: 'waiting_approval', activity: `Waiting to use ${r.tool}` }
    })
    await send({
      agentId: a.agent.id,
      type: 'permission',
      request: {
        id: `fake-${i}`,
        toolName: r.tool,
        input: r.input,
        canAlwaysAllow: i === 0,
        agentId: a.agent.id,
        agentName: a.agent.name
      }
    })
  }
}

const crispness = (): Promise<unknown> =>
  page.evaluate(() => {
    const c = document.querySelector('.cam-canvas') as HTMLCanvasElement
    const r = c.getBoundingClientRect()
    return {
      backing: [c.width, c.height],
      screen: [r.width * devicePixelRatio, r.height * devicePixelRatio],
      zoom: getComputedStyle(document.querySelector('.app')!).zoom,
      dpr: devicePixelRatio,
      inner: innerWidth
    }
  })

for (const theme of themes) {
  await page.evaluate((theme) => {
    localStorage.setItem('crew.view', 'map')
    localStorage.setItem('crew.theme', theme)
    location.reload()
  }, theme)
  await page.waitForSelector('.cam-canvas')
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number)
    await resize(w, h)
    await page.waitForTimeout(1500)
    const name = (s: string): string => `${shots}/${tag}-${theme}-${size}-${s}.png`
    console.log(theme, size, JSON.stringify(await crispness()))
    await page.locator('.tabs button', { hasText: 'Chat' }).click()
    await page.screenshot({ path: name('1-map-comms') })
    // The app opens on the CEO, whose Profile has no Access card: show a manager's.
    await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
    await page.locator('.tabs button', { hasText: 'Profile' }).click()
    const head = page
      .locator('.config-card-head, .config-section-head')
      .filter({ hasText: 'Access' })
    await head.click()
    await page.screenshot({ path: name('2-config') })
    await head.click()
    await page.locator('.tabs button', { hasText: 'Chat' }).click()
    const inbox = page.locator('.inbox-chip')
    if (await inbox.count()) {
      await inbox.click()
      await page.waitForTimeout(300)
      await page.screenshot({ path: name('3-inbox-empty') })
      await page.keyboard.press('Escape')
    }
  }
}
const fakeFeed = async (): Promise<void> => {
  const snap = await page.evaluate(() => window.api.snapshot())
  const id = snap.agents[0].agent.id
  const t = Date.now()
  const entries = [
    { kind: 'task', ts: t, text: 'Add a health check endpoint and a test for it.' },
    {
      kind: 'text',
      ts: t + 1,
      text: "I'll look at how the server is set up first, then add `/health` with a test."
    },
    { kind: 'tool_use', ts: t + 2, toolUseId: 'u1', name: 'Read', summary: 'src/server.ts' },
    {
      kind: 'tool_result',
      ts: t + 3,
      toolUseId: 'u1',
      isError: false,
      text: 'export const app = …'
    },
    { kind: 'tool_use', ts: t + 4, toolUseId: 'u2', name: 'Bash', summary: 'npm test -- health' },
    { kind: 'tool_result', ts: t + 5, toolUseId: 'u2', isError: true, text: '1 failing' },
    { kind: 'permission', ts: t + 6, toolName: 'Edit', decision: 'allow' },
    {
      kind: 'text',
      ts: t + 7,
      text: 'Done. **GET /health** returns `{ ok: true }`, and `health.test.ts` covers it. All 14 tests pass.'
    },
    { kind: 'result', ts: t + 8, result: { ok: true, durationMs: 41200, turns: 6, text: '' } }
  ]
  for (const entry of entries) await send({ agentId: id, type: 'log', entry })
  await send({
    agentId: id,
    type: 'rate_limit',
    rateLimit: { status: 'allowed', type: 'five_hour', utilization: 0.34 }
  })
}

if (fake) {
  await fakeFeed()
  const size0 = sizes[0].split('x').map(Number)
  await resize(size0[0], size0[1])
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${shots}/${tag}-${themes.at(-1)}-${sizes[0]}-6-feed.png` })
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${shots}/${tag}-${themes.at(-1)}-${sizes[0]}-7-settings.png` })
  await page.keyboard.press('Escape')
  // The ? menu, a teammate's ⋯ menu and the crew menu.
  for (const [button, name] of [
    ['.help-button', '7b-help'],
    ['.comms-more', '7c-more'],
    ['.crew-switch', '7d-crews']
  ]) {
    await page.locator(button).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${shots}/${tag}-${themes.at(-1)}-${sizes[0]}-${name}.png` })
    await page.keyboard.press('Escape')
  }
  await page.locator('button', { hasText: '+ Agent' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${shots}/${tag}-${themes.at(-1)}-${sizes[0]}-8-add.png` })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  console.log(
    'focus after shift-tab wrap:',
    await page.evaluate(
      () => document.activeElement?.textContent || document.activeElement?.tagName
    )
  )
  await page.keyboard.press('Escape')
  console.log(
    'add dialog open after Escape:',
    await page.locator('[role=dialog][aria-modal=true]').count()
  )
  await page.locator('button', { hasText: 'Import' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${shots}/${tag}-${themes.at(-1)}-${sizes[0]}-9-import.png` })
  await page.keyboard.press('Escape')
  console.log(
    'import dialog open after Escape:',
    await page.locator('[role=dialog][aria-modal=true]').count()
  )
  await fakeApprovals()
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number)
    await resize(w, h)
    await page.waitForTimeout(800)
    const name = (s: string): string => `${shots}/${tag}-${themes.at(-1)}-${size}-${s}.png`
    await page.screenshot({ path: name('4-approvals') })
    const inbox = page.locator('.inbox-chip, .approvals-chip').first()
    if (await inbox.count()) {
      await inbox.click()
      await page.waitForTimeout(300)
      await page.screenshot({ path: name('5-inbox') })
      await page.keyboard.press('Escape')
    }
  }
}
await app.close()

// Chat view: the switch in the top bar puts the conversation in the middle of the window and
// the office beside it, the choice is remembered, and Office view comes back as it was. Takes
// screenshots of both views (a faked conversation and approval, in the renderer only).
// Throwaway userData under CHATVIEW_TMP; sends no tasks.
//   npx electron-vite build && CHATVIEW_TMP=/some/scratch npx tsx scripts/chatview-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = process.env.CHATVIEW_TMP
if (!root) throw new Error('Set CHATVIEW_TMP to a scratch folder; refusing to use the real crew')
const wanted = join(root, 'userData')
rmSync(wanted, { recursive: true, force: true })
mkdirSync(wanted, { recursive: true })
const userData = realpathSync(wanted)
const shots = process.env.SHOTS ?? join(root, 'shots')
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
await page.waitForSelector('.cam-canvas')
const cdp = await page.context().newCDPSession(page)
const resize = async (w: number, h: number): Promise<void> => {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: 2,
    mobile: false
  })
  await page.waitForTimeout(1200)
}

let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const shot = (name: string): Promise<Buffer> =>
  page.screenshot({ path: join(shots, `${name}.png`) })

// Where the three columns are, in screen px.
const columns = (): Promise<{
  chat: { x: number; w: number }
  office: { x: number; w: number }
  crew: { x: number; w: number }
  feed: number
  on: boolean
  label: string
}> =>
  page.evaluate(() => {
    // (No named helper in here: tsx wraps those in a call the page does not have.)
    const boxes = ['.side', '.cam-panel', '.crew-panel'].map((sel) => {
      const r = document.querySelector(sel)!.getBoundingClientRect()
      return { x: Math.round(r.left), w: Math.round(r.width) }
    })
    const feed = document.querySelector('.feed')
    const fs = feed ? getComputedStyle(feed) : null
    return {
      chat: boxes[0],
      office: boxes[1],
      crew: boxes[2],
      // The width left for the conversation's words.
      feed: feed
        ? Math.round(
            feed.getBoundingClientRect().width -
              parseFloat(fs!.paddingLeft) -
              parseFloat(fs!.paddingRight)
          )
        : 0,
      on: document.querySelector('.layout')!.classList.contains('chat-view'),
      label: document.querySelector('.view-switch')!.textContent ?? ''
    }
  })

const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)

// A short conversation with the CEO, in the renderer only (a reload forgets it).
const fakeFeed = async (): Promise<void> => {
  const snap = await page.evaluate(() => window.api.snapshot())
  const ceo = snap.agents[0].agent.id
  const t = Date.now()
  for (const entry of [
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
    { kind: 'tool_result', ts: t + 5, toolUseId: 'u2', isError: false, text: '14 passing' },
    {
      kind: 'text',
      ts: t + 6,
      text: 'Done. **GET /health** returns `{ ok: true }`, and `health.test.ts` covers it. All 14 tests pass.\n\nWhat changed:\n\n- `src/server.ts` has the new route.\n- `test/health.test.ts` checks the answer and the status code.\n\nNothing else was touched. If you want, the Engineer can add the same check for the database next.'
    },
    { kind: 'result', ts: t + 7, result: { ok: true, durationMs: 41200, turns: 6, text: '' } }
  ])
    await send({ agentId: ceo, type: 'log', entry })
}

await page.evaluate(() => {
  localStorage.setItem('crew.theme', 'midnight')
  location.reload()
})
await page.waitForSelector('.cam-canvas')
await fakeFeed()
await resize(1440, 900)

// ---- Office view is where the app starts ----
const before = await columns()
check('starts in Office view', !before.on && before.label === 'Chat view', before.label)
check(
  'Office view: crew, office, then the conversation',
  before.crew.x < before.office.x && before.office.x < before.chat.x
)
await shot('1-office-view-1440')

// ---- The switch ----
await page.click('.view-switch')
await page.waitForTimeout(1200)
const chat = await columns()
check('the switch turns Chat view on', chat.on && chat.label === 'Office view', chat.label)
check(
  'Chat view: crew, the conversation, then the office',
  chat.crew.x < chat.chat.x && chat.chat.x < chat.office.x,
  JSON.stringify(chat)
)
check('the conversation is the widest column', chat.chat.w > chat.office.w, `${chat.chat.w}`)
check('the office keeps the 420px the map needs', chat.office.w >= 420, `${chat.office.w}`)
check('the words stay in a page-wide column', chat.feed > 0 && chat.feed <= 780, `${chat.feed}`)
check(
  'the map is still drawn',
  await page.evaluate(() => {
    const c = document.querySelector('.cam-canvas') as HTMLCanvasElement
    return c.getBoundingClientRect().width > 300 && c.width > 0
  })
)
check('no splitter in Chat view', (await page.locator('.splitter').count()) === 0)
await shot('2-chat-view-1440')

// The other tabs, in the middle too.
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.locator('.tabs button', { hasText: 'Profile' }).click()
await page.waitForTimeout(400)
await shot('3-chat-view-profile')
await page.locator('.tabs button', { hasText: 'Board' }).click()
await page.waitForTimeout(400)
await shot('4-chat-view-board')
await page.locator('.tabs button', { hasText: 'Chat' }).click()

// A request waiting for an OK, from the Engineer.
const eng = (await page.evaluate(() => window.api.snapshot())).agents.find(
  (a) => a.agent.name === 'Engineer'
)!
await send({
  agentId: eng.agent.id,
  type: 'agent',
  agent: { ...eng.agent, status: 'waiting_approval', activity: 'Waiting to use Bash' }
})
await send({
  agentId: eng.agent.id,
  type: 'permission',
  request: {
    id: 'fake-0',
    toolName: 'Bash',
    input: { command: 'npm test -- --watch=false', description: 'Run the test suite' },
    canAlwaysAllow: true,
    agentId: eng.agent.id,
    agentName: eng.agent.name
  }
})
await page.waitForTimeout(600)
await shot('5-chat-view-approval')
check('the approval card shows in the middle', (await page.locator('.approval').count()) > 0)

// ---- Remembered ----
await page.reload()
await page.waitForSelector('.cam-canvas')
await fakeFeed()
await page.waitForTimeout(800)
check('Chat view is remembered after a reload', (await columns()).on)

// ---- Sizes ----
await page.locator('.crew-row', { hasText: 'CEO' }).first().click()
await resize(1180, 680)
const small = await columns()
check(
  'smallest window: the office keeps 420px and the conversation 480px',
  small.office.w >= 420 && small.chat.w >= 480,
  `office ${small.office.w}, chat ${small.chat.w}`
)
check(
  'smallest window: nothing runs off the right edge',
  small.office.x + small.office.w <= 1180,
  `${small.office.x + small.office.w}`
)
await shot('6-chat-view-smallest-1180x680')
await resize(1728, 1117)
await shot('7-chat-view-1728')
await page.evaluate(() => {
  localStorage.setItem('crew.theme', 'daylight')
  location.reload()
})
await page.waitForSelector('.cam-canvas')
await fakeFeed()
await resize(1440, 900)
await shot('8-chat-view-daylight-1440')

// ---- And back ----
await page.click('.view-switch')
await page.waitForTimeout(1200)
const after = await columns()
check('the switch brings Office view back', !after.on && after.label === 'Chat view')
check(
  'Office view has the same columns as before',
  after.office.x === before.office.x && after.chat.w === before.chat.w,
  `${JSON.stringify(after.chat)} vs ${JSON.stringify(before.chat)}`
)
check('the splitter is back', (await page.locator('.splitter').count()) === 1)

await app.close()
console.log(failed ? `${failed} check(s) failed` : 'All checks passed')
process.exit(failed ? 1 : 0)

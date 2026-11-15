// Keys on the map, without any Claude calls: the arrows and W A S D walk the Owner; Enter and
// Space talk to whoever is in front of you; an arrow reaches a map menu from anywhere and brings
// the keys to the map; otherwise a map menu answers keys only when the focus is on
// the page or the map, never a focused button elsewhere (Enter on "Deny" denies, it never also
// says YES), a popover or the away box (Escape closes it, it never also says NO), Build mode, or
// the composer while a game is on (Escape still leaves the game; X and the rest stay typed); the
// request's line stays in the text box while its YES/NO is up; Escape in the tour asks first and
// is the field's while typing. The pending request is faked through
// the main process (no agent runs), and every decision the app sends is recorded there.
// Throwaway userData, window off-screen.
//   npx electron-vite build && USER_DATA=<scratch> npx tsx scripts/keys-check.mts
import './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
rmSync(userData, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (actual !== userData) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1500)

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
type Pos = { x: number; y: number }
type Char = { x: number; y: number; invite: string | null; inviteUntil: number; info: unknown }
type DebugWorld = {
  owner: Record<string, unknown> & Pos
  chars: Map<string, Char>
  wake: () => void
  callbacks: { onInvite: (info: unknown, game: string | null) => void }
}
const owner = (): Promise<Pos> =>
  page.evaluate(() => {
    const w = (window as unknown as { __crewWorld: { owner: { x: number; y: number } } })
      .__crewWorld
    return { x: w.owner.x, y: w.owner.y }
  })
const hold = async (key: string, ms: number): Promise<void> => {
  await page.keyboard.down(key)
  await page.waitForTimeout(ms)
  await page.keyboard.up(key)
  await page.waitForTimeout(400)
}
const at = (p: Pos): string => `${p.x},${p.y}`
const focused = (): Promise<string> =>
  page.evaluate(() => {
    const el = document.activeElement
    return el === document.body ? 'body' : `${el?.tagName.toLowerCase()}.${el?.className}`
  })
const blur = (): Promise<void> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
const focus = (selector: string): Promise<void> =>
  page.evaluate((s) => (document.querySelector(s) as HTMLElement).focus(), selector)
const has = (selector: string): Promise<boolean> => page.$(selector).then((el) => !!el)
const text = (selector: string): Promise<string> =>
  page.evaluate((s) => document.querySelector(s)?.textContent ?? '', selector)
const menuOpen = (): Promise<boolean> => has('.cam-screen .gb-menu')
const selectedIndex = (): Promise<number> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.cam-screen .gb-menu button')].findIndex((b) =>
      b.classList.contains('selected')
    )
  )
const activeTab = (): Promise<string> => text('.tabs button.on')

// ---- Walking: from the footer button, so a button outside the map had the focus ----
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(600)
check('Walking moves the focus to the map screen', (await focused()) === 'div.cam-screen')
const p0 = await owner()
await hold('ArrowLeft', 500)
const p1 = await owner()
check('Left arrow walks left', p1.x < p0.x, `${at(p0)} -> ${at(p1)}`)
await hold('ArrowDown', 500)
const p2 = await owner()
check('Down arrow walks down', p2.y > p1.y, `${at(p1)} -> ${at(p2)}`)
await hold('d', 300)
const p3 = await owner()
check('D walks right too', p3.x > p2.x, `${at(p2)} -> ${at(p3)}`)
await hold('ArrowUp', 300)
const p4 = await owner()
check('Up arrow walks up', p4.y < p3.y, `${at(p3)} -> ${at(p4)}`)

// Stand just south of the CEO at its desk, facing it.
const faceCeo = (): Promise<void> =>
  page.evaluate(() => {
    const w = (
      window as unknown as {
        __crewWorld: {
          owner: Record<string, unknown>
          chars: Map<string, { x: number; y: number }>
          wake: () => void
        }
      }
    ).__crewWorld
    const ceo = w.chars.get('ceo')!
    Object.assign(w.owner, {
      x: ceo.x,
      y: ceo.y + 1,
      nx: ceo.x,
      ny: ceo.y + 1,
      progress: 0,
      dir: 'up',
      path: []
    })
    w.wake()
  })

// ---- Talking: the menu's keys follow the focus ----
await faceCeo()
await page.waitForTimeout(400)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
check('Enter talks to the CEO in front of you', await menuOpen())
await page.keyboard.press('x')
await page.waitForTimeout(400)
check('X closes the menu', !(await menuOpen()))
await page.keyboard.press(' ')
await page.waitForTimeout(400)
check('Space talks too', await menuOpen())
const opened = await owner()

// A tab button gets the focus, as a click on it would: a lone Enter is its own.
await focus('.tabs button:nth-child(2)')
check('A tab button outside the map has the focus', (await focused()).startsWith('button.'))
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
check(
  'Enter presses the focused tab button, not the menu',
  (await activeTab()) === 'Config' && !(await has('.gb-request')) && (await menuOpen()),
  `tab ${await activeTab()}, request form=${await has('.gb-request')}`
)
// An arrow reaches the menu from anywhere and brings the keys to the map, so Enter picks next.
await focus('.tabs button:nth-child(2)')
const i0 = await selectedIndex()
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const i1 = await selectedIndex()
check('An arrow moves the menu cursor while a button elsewhere had the focus', i0 === 0 && i1 === 1)
check('That arrow brought the keys to the map', (await focused()) === 'div.cam-screen')
check('Arrows did not walk while the menu was open', at(opened) === at(await owner()))
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(150)
// Focus back on the page itself: the menu's keys work.
await blur()
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const j1 = await selectedIndex()
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const j2 = await selectedIndex()
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(150)
const j3 = await selectedIndex()
check('Arrows move the menu cursor with the focus on the page', j1 === 1 && j2 === 2 && j3 === 1)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
check('Enter picks "Ask for..." with the focus on the page', await has('.gb-request'))
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check('Escape leaves the request form', !(await has('.gb-request')))
await page.click('.tabs button:text-is("Comms")')

// ---- A game: the composer keeps its keys, Escape leaves, and there is a mouse way out ----
// Talk to the CEO, "Play a game", first game.
const startGame = async (): Promise<void> => {
  await blur()
  await faceCeo()
  await page.waitForTimeout(400)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
}
await startGame()
check('A game opens from the talk menu', await has('.game-overlay'))
check('The game takes the focus', (await focused()) === 'div.game-overlay')
await page.click('.composer textarea')
await page.keyboard.type('was dz x')
await page.waitForTimeout(300)
const draft = await page.inputValue('.composer textarea')
check('Typing in the composer during a game keeps every character', draft === 'was dz x', draft)
check('The game stays open while typing', await has('.game-overlay'))
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
check(
  'Escape in the composer leaves the game and keeps the text',
  !(await has('.game-overlay')) && (await page.inputValue('.composer textarea')) === 'was dz x',
  await page.inputValue('.composer textarea')
)
await page.fill('.composer textarea', '')
await startGame()
check('A second game opens', await has('.game-overlay'))
await page.click('.game-overlay .game-quit')
await page.waitForTimeout(400)
check('"Esc to leave" quits the game with the mouse', !(await has('.game-overlay')))
await page.keyboard.press('p')
await page.waitForTimeout(400)
check('P leaves play mode', (await text('.seg button.on')) === 'Map')

// A conversation ends with the walk: a menu left open by going to another view is not there
// on the way back. And P works with Caps Lock on.
await page.click('.seg button:text-is("Walk the office")')
await faceCeo()
await page.waitForTimeout(400)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
const talking = await menuOpen()
await page.click('.seg button:text-is("Follow")')
await page.waitForTimeout(300)
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(400)
check('A talk menu left by another view is gone on the way back', talking && !(await menuOpen()))
await page.keyboard.press('P')
await page.waitForTimeout(400)
check('A capital P leaves play mode too', (await text('.seg button.on')) === 'Map')

// ---- A pending request, faked: Deny buttons deny, popovers close, only the map says YES ----
type Decision = { channel: string; id: string; requestId: string; decision: unknown }
const snap = (await page.evaluate(() => window.api.snapshot())) as CrewSnapshot
const asker = snap.agents.find((a) => a.agent.id !== 'ceo' && a.agent.kind === 'manager')!.agent
const fake = {
  id: 'fake-write',
  toolName: 'Write',
  input: { file_path: join(asker.workdir, 'notes', 'todo.md'), content: '- call the bank\n' },
  canAlwaysAllow: true,
  agentId: asker.id,
  agentName: asker.name
}
await app.evaluate(
  ({ BrowserWindow, ipcMain }, { agentId, request }) => {
    const g = globalThis as unknown as { __decisions: unknown[] }
    g.__decisions = []
    for (const channel of ['crew:respond', 'crew:answer']) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (_e, id: string, requestId: string, decision: unknown) => {
        g.__decisions.push({ channel, id, requestId, decision })
      })
    }
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
      type: 'permission',
      agentId,
      request,
      requests: [request]
    })
  },
  { agentId: asker.id, request: fake }
)
const decisions = (): Promise<Decision[]> =>
  app.evaluate(() => (globalThis as unknown as { __decisions: Decision[] }).__decisions)
const allowed = (ds: Decision[]): number => ds.filter((d) => d.decision === 'allow').length
const denied = (ds: Decision[]): number => ds.filter((d) => d.decision === 'deny').length
await page.waitForTimeout(2500)
check(
  'The request shows YES/NO on the map',
  (await menuOpen()) && (await text('.cam-screen .gb-menu')) === 'YESNO'
)
const line = await text('.cam-panel .gb-textbox')
check(
  "The request's line is in the text box",
  new RegExp(`^${asker.name.toUpperCase()} wants to create .*todo\\.md! Allow it\\?`).test(line),
  line
)
// A conflict notice would take the box over; the request's line holds while its menu is up.
await app.evaluate(({ BrowserWindow }, agentId) => {
  BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
    type: 'board',
    board: {
      claims: [],
      posts: [],
      touches: [],
      branches: {},
      conflicts: [
        {
          id: 'fake-conflict',
          agentIds: [agentId, 'ceo'],
          resource: 'src/app.css',
          text: 'Two teammates changed src/app.css',
          ts: Date.now()
        }
      ]
    }
  })
}, asker.id)
await page.waitForTimeout(2500)
const held = await text('.cam-panel .gb-textbox')
check("The request's line stays while a conflict notice comes in", held === line, held)

// Enter on the inbox's Deny button: denies once, never allows.
await page.click('.inbox-chip')
await page.waitForSelector('.inbox-pop button.danger')
await focus('.inbox-pop button.danger')
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
let ds = await decisions()
check(
  "Enter on the inbox's Deny button denies once and never allows",
  ds.length === 1 && denied(ds) === 1 && allowed(ds) === 0 && ds[0].requestId === fake.id,
  JSON.stringify(ds)
)
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
ds = await decisions()
check(
  'Escape in the open popover closes it and decides nothing',
  !(await has('.inbox-pop')) && ds.length === 1,
  JSON.stringify(ds)
)
// Escape with the focus on a popover's own button.
await page.click('button[aria-label="Settings"]')
await page.waitForSelector('.settings-pop')
await focus('button[aria-label="Settings"]')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
ds = await decisions()
check(
  "Escape on the popover's button closes it and decides nothing",
  !(await has('.settings-pop')) && ds.length === 1,
  JSON.stringify(ds)
)
// A "While you were away" box over the app: Escape closes it from wherever the focus is, and
// the request under it is untouched.
await app.evaluate(({ BrowserWindow, ipcMain }) => {
  const g = globalThis as unknown as { __dismissed: number }
  g.__dismissed = 0
  ipcMain.removeHandler('crew:dismissDigest')
  ipcMain.handle('crew:dismissDigest', () => {
    g.__dismissed++
  })
  const now = Date.now()
  BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
    type: 'away',
    away: {
      on: false,
      since: null,
      items: [],
      digest: { since: now - 600_000, until: now, items: [], headline: null }
    }
  })
})
await page.waitForSelector('.digest-modal')
// It takes the keyboard from the Away switch, so Enter closes it instead of going away again.
check(
  'The away box takes the keyboard',
  await page.evaluate(() => !!document.activeElement?.closest('.digest-modal')),
  await focused()
)
await blur()
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
const dismissed = await app.evaluate(
  () => (globalThis as unknown as { __dismissed: number }).__dismissed
)
ds = await decisions()
check(
  'Escape closes the away box from the page and decides nothing',
  dismissed === 1 && ds.length === 1,
  `dismissed ${dismissed}, ${JSON.stringify(ds)}`
)
await app.evaluate(({ BrowserWindow }) => {
  BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
    type: 'away',
    away: { on: false, since: null, items: [], digest: null }
  })
})
await page.waitForTimeout(300)
check('The away box is gone', !(await has('.digest-modal')))
// Enter on the Deny button in Comms.
await page.click(`.crew-row[data-agent="${asker.id}"]`)
await page.waitForSelector('.approval button.danger')
await focus('.approval button.danger')
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
ds = await decisions()
check(
  'Enter on the Deny button in Comms denies, never allows',
  ds.length === 2 && denied(ds) === 2 && allowed(ds) === 0,
  JSON.stringify(ds)
)
// Enter on a tab button switches the tab and decides nothing.
await focus('.tabs button:nth-child(2)')
await page.keyboard.press('Enter')
await page.waitForTimeout(300)
ds = await decisions()
check(
  'Enter on a tab button switches the tab and decides nothing',
  (await activeTab()) === 'Config' && ds.length === 2,
  `tab ${await activeTab()}, ${JSON.stringify(ds)}`
)
await page.click('.tabs button:text-is("Comms")')
// Build mode: no map menu, and Enter decides nothing.
await page.click('.seg button:text-is("Build")')
await page.waitForTimeout(400)
check('No YES/NO over Build mode', !(await menuOpen()))
await blur()
await page.keyboard.press('Enter')
await page.waitForTimeout(300)
ds = await decisions()
check('Enter in Build mode decides nothing', ds.length === 2, JSON.stringify(ds))
await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(400)
// The map's own menu answers with the focus on the page.
await blur()
check('Back on the map, YES/NO is up again', await menuOpen())
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const k1 = await selectedIndex()
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(150)
const k2 = await selectedIndex()
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
ds = await decisions()
check(
  'YES from the map with the focus on the page allows the request',
  k1 === 1 &&
    k2 === 0 &&
    ds.length === 3 &&
    ds[2].decision === 'allow' &&
    ds[2].id === asker.id &&
    ds[2].requestId === fake.id,
  `${k1} ${k2} ${JSON.stringify(ds)}`
)
await app.evaluate(({ BrowserWindow }, agentId) => {
  BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
    type: 'permission',
    agentId,
    request: null,
    requests: []
  })
}, asker.id)
await page.waitForTimeout(300)
check('The answered request leaves the map', !(await menuOpen()))

// ---- A game invite from someone since removed from the crew ----
await page.evaluate(() => {
  const w = (window as unknown as { __crewWorld: DebugWorld }).__crewWorld
  const c = w.chars.get('ops')!
  c.invite = 'pong'
  c.inviteUntil = performance.now() + 60_000
  w.callbacks.onInvite(c.info, 'pong')
})
await page.waitForTimeout(300)
check('A game invite shows PLAY/LATER', (await text('.cam-screen .gb-menu')) === 'PLAYLATER')
await page.evaluate(() => window.api.removeAgent('ops'))
await page.waitForTimeout(800)
check('The invite goes with the teammate who left', !(await menuOpen()))

// ---- The tour: Escape asks first, and is the field's while typing ----
const tourStep = (): Promise<string | null> =>
  page.evaluate(
    () => (document.querySelector('.tour-layer') as HTMLElement | null)?.dataset.step ?? null
  )
const tourTyped = (): Promise<unknown> =>
  page.waitForFunction(
    () => {
      const l = document.querySelector('.tour-layer') as HTMLElement | null
      return !!l && (l.dataset.ready === 'yes' || !!l.querySelector('.tour-box .gb-more'))
    },
    undefined,
    { timeout: 20_000 }
  )
// Reads every page of a step (Z); stops on the last one.
const readStep = async (id: string): Promise<void> => {
  await page.waitForSelector(`.tour-layer[data-step="${id}"]`, { timeout: 30_000 })
  for (let i = 0; i < 12; i++) {
    await tourTyped()
    if ((await tourStep()) !== id) return
    const ready = await page.evaluate(
      () => (document.querySelector('.tour-layer') as HTMLElement).dataset.ready === 'yes'
    )
    if (ready) return
    await page.keyboard.press('z')
  }
}
const choose = (label: string): Promise<void> => page.click(`.tour-menu button:text-is("${label}")`)
const leavePrompt = (): Promise<boolean> => has('.tour-menu button:text-is("Leave the tour")')

await page.click('button[aria-label="Settings"]')
await page.click('.settings-pop button:text-is("Take the tour")')
await readStep('welcome')
await page.keyboard.press('Escape')
await page.waitForSelector('.tour-menu button:text-is("Leave the tour")', { timeout: 5000 })
check('Escape asks before leaving the tour', (await tourStep()) === 'welcome')
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
check(
  'A second Escape stays on the tour',
  (await tourStep()) === 'welcome' && !(await leavePrompt()),
  `step ${await tourStep()}, prompt=${await leavePrompt()}`
)
await readStep('welcome')
await choose('Show me around')
await readStep('map')
await page.keyboard.press('z')
await readStep('camera')
await page.keyboard.press('z')
await readStep('roster')
await page.click('.crew-row[data-agent="designer"]')
await readStep('comms')
await page.keyboard.press('z')
await readStep('ceo-comms')
await page.keyboard.press('z')
await readStep('effort')
await page.keyboard.press('z')
await readStep('demo-intro')
await choose("Let's build it!")
await readStep('demo-form')
await page.fill('.tour-form input >> nth=0', 'Sam')
await page.keyboard.press('Escape')
await page.waitForTimeout(500)
check(
  'Escape while typing in the form keeps the tour',
  (await tourStep()) === 'demo-form' &&
    !(await leavePrompt()) &&
    (await page.inputValue('.tour-form input >> nth=0')) === 'Sam',
  `step ${await tourStep()}, prompt=${await leavePrompt()}`
)
await blur()
await page.keyboard.press('Escape')
await page.waitForSelector('.tour-menu button:text-is("Leave the tour")', { timeout: 5000 })
check('Escape off the field asks to leave', (await tourStep()) === 'demo-form')
await page.keyboard.press('Enter')
await page.waitForSelector('.tour-layer', { state: 'detached' })
const tour = JSON.parse(readFileSync(join(userData, 'tour.json'), 'utf8'))
check(
  'Enter on the prompt leaves the tour and remembers the step',
  tour.done === true && tour.step === 'demo-form',
  JSON.stringify(tour)
)

// The top bar drags the window on a Mac, and a real click on a control inside a drag area moves
// the window instead (Playwright's clicks don't show this), so every control there opts out.
const dragging = await page.evaluate(() =>
  [...document.querySelectorAll('.topbar button, .topbar a, .topbar input, .topbar select')]
    .filter((el) => (el as HTMLElement).offsetParent !== null)
    .filter((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region') !== 'no-drag')
    .map((el) => el.textContent?.trim() || el.getAttribute('aria-label') || el.tagName)
)
check(
  'every top bar control takes real clicks (not a window drag area)',
  !dragging.length,
  dragging.join(', ')
)

await page.screenshot({ path: resolve(userData, '..', 'keys.png') })
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)

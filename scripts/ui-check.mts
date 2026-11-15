// Behaviour checks for the UI pass: roster clicks, Config saves, approvals inbox order,
// Comms approval panel, the composer's @ picker and slash commands, reduced motion. Runs against
// a throwaway userData and sends no tasks.
// Run after `npx electron-vite build`: tsx scripts/ui-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const wanted = process.env.USERDATA ?? join(tmpdir(), 'crew-ui-check', 'userData')
// Fresh each run: a colour saved by the last run would make the same click a no-op below.
rmSync(wanted, { recursive: true, force: true })
mkdirSync(wanted, { recursive: true })
// Real path, so a symlinked temp dir (/var -> /private/var on macOS) still matches below.
const userData = realpathSync(wanted)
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
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
const camHead = (): Promise<string> => page.locator('.cam-panel .panel-head').innerText()
const row = (name: string): ReturnType<typeof page.locator> =>
  page.locator('.crew-row:not(.sub)', { hasText: name }).first()

// Roster: a click selects without moving the camera; a double-click follows.
await page.locator('.seg button', { hasText: 'Map' }).click()
await row('Researcher').click()
await page.waitForTimeout(300)
check(
  'click selects only',
  !(await camHead()).toLowerCase().includes('following') &&
    (await page.locator('.comms-name').innerText()).toLowerCase() === 'researcher',
  await camHead()
)
await row('PM').dblclick()
await page.waitForTimeout(300)
check(
  'double-click follows',
  (await camHead()).toLowerCase().includes('following'),
  await camHead()
)
await page.locator('.seg button', { hasText: 'Map' }).click()

// The map's footer is just its buttons: the hints live in their tooltips and the ? menu.
const foot = page.locator('.cam-panel .panel-foot')
check(
  'no permanent hint under the map',
  (await foot.locator('.hint').count()) === 0 && !/zoom/i.test(await foot.innerText()),
  await foot.innerText()
)
const tips = await foot.locator('.seg button').evaluateAll((all) => all.map((b) => b.title))
check(
  'each map button says what it does on hover',
  tips.length === 4 &&
    tips.every(Boolean) &&
    /zoom.*drag.*click/i.test(tips[0]) &&
    tips[2].includes('(P)'),
  tips.join(' | ')
)
await page.click('.help-button')
const keys = await page.locator('.shortcut-list').innerText()
check(
  'the ? menu lists zoom and drag',
  /Scroll\s+Zoom the map\s+Drag\s+Move around the map/.test(keys),
  keys
)
await page.keyboard.press('Escape')
await page.keyboard.press('p')
await page.waitForTimeout(200)
check(
  'walking still says how to talk to someone',
  (await foot.locator('.hint').innerText()).includes('press Enter'),
  await foot.innerText()
)
await page.keyboard.press('p')
await page.locator('.seg button', { hasText: 'Map' }).click()

// The Terminal view opens and closes again (closing it once took the whole window with it).
await row('Engineer').click()
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Terminal")')
await page.waitForSelector('.terminal-dialog')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check(
  'closing the Terminal view leaves the app on screen',
  (await page.locator('.terminal-dialog').count()) === 0 &&
    (await page.locator('.cam-canvas').count()) === 1
)

// On the Campus, asking for a view of the office brings the office back; and a free camera
// (the map scrolled or dragged) does not outlive the trip.
{
  // The Campus switch is in the crew menu.
  const campus = {
    click: async (): Promise<void> => {
      await page.click('.crew-switch')
      await page.click('.crews-campus')
    }
  }
  await campus.click()
  await page.waitForSelector('.campus')
  await row('PM').dblclick()
  await page.waitForTimeout(300)
  check(
    'following a teammate from the Campus shows the office',
    (await page.locator('.campus').count()) === 0 &&
      (await camHead()).toLowerCase().includes('following')
  )
  await campus.click()
  await page.waitForSelector('.campus')
  await page.click('.owner-row')
  await page.waitForTimeout(300)
  check(
    'walking the office from the Campus shows the office',
    (await page.locator('.campus').count()) === 0 &&
      (await camHead()).toLowerCase().includes('walking')
  )
  await page.locator('.seg button', { hasText: 'Map' }).click()
  const box = (await page.locator('.cam-canvas').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -200)
  await page.waitForTimeout(300)
  const free = (await camHead()).toLowerCase().includes('free camera')
  await campus.click()
  await page.waitForSelector('.campus')
  await campus.click()
  await page.waitForSelector('.cam-canvas')
  await page.waitForTimeout(300)
  check(
    'back from the Campus the map is whole again, not a lost free camera',
    free && !(await camHead()).toLowerCase().includes('free camera'),
    await camHead()
  )
}

// The CREW bar collapses to a strip of faces: no names, the map gets the width, whoever needs
// you still shows a "!", a face still selects, and the choice survives a reload.
{
  const panelW = (sel: string): Promise<number> =>
    page.locator(sel).evaluate((el) => el.getBoundingClientRect().width)
  const wide = await panelW('.crew-panel')
  const map0 = await panelW('.cam-panel')
  await page.click('.crew-narrow')
  await page.waitForTimeout(300)
  check(
    'collapsing the crew bar leaves a narrow strip without names',
    (await panelW('.crew-panel')) < 80 && !(await page.locator('.crew-name').first().isVisible()),
    String(await panelW('.crew-panel'))
  )
  check('and the map gets the width', (await panelW('.cam-panel')) > map0 + 100)
  const researcher = (await page.evaluate(() => window.api.snapshot())).agents.find(
    (a) => a.agent.id === 'researcher'
  )!.agent
  await send({
    agentId: 'researcher',
    type: 'agent',
    agent: { ...researcher, status: 'waiting_approval' }
  })
  check(
    'someone who needs you shows a "!" in the strip',
    await page
      .locator('.crew-row[data-agent="researcher"] .crew-alert')
      .waitFor({ timeout: 3000 })
      .then(
        () => true,
        () => false
      )
  )
  await send({ agentId: 'researcher', type: 'agent', agent: researcher })
  await page.click('.crew-row[data-agent="engineer"]')
  await page.waitForTimeout(300)
  check(
    'a face in the strip still selects them',
    (await page.locator('.comms-name').innerText()).toLowerCase() === 'engineer'
  )
  await page.reload()
  await page.waitForSelector('.cam-canvas')
  check('the strip survives a reload', (await page.locator('.crew-panel.narrow').count()) === 1)
  await page.click('.crew-narrow')
  await page.waitForTimeout(300)
  check(
    'expanding brings the full bar back',
    Math.abs((await panelW('.crew-panel')) - wide) <= 2 &&
      (await page.locator('.crew-name').first().isVisible())
  )
}

// Config saves by itself: a typed name is stored a moment after typing stops (normalized by
// the main process) with a "Saved" tick on its card, and a draft on its way survives switching
// agents.
await row('Engineer').click()
await page.locator('.tabs button', { hasText: 'Config' }).click()
await page.locator('.config-card-head', { hasText: 'Identity' }).click()
const nameInput = page.locator('.config-body label', { hasText: 'Name' }).locator('input')
await nameInput.fill(' Engi ')
const tick = page.locator('.config-card[data-section="Identity & look"] .config-status.saved')
await tick.waitFor({ timeout: 5000 })
check('saved tick shows', await tick.isVisible())
check(
  'saved name normalized',
  (await nameInput.inputValue()) === 'Engi',
  await nameInput.inputValue()
)
await page.waitForTimeout(300)
check(
  'no unsaved dot once saved',
  !(await page.locator('.tabs button', { hasText: 'Config' }).innerText()).includes('●')
)
await nameInput.fill('Engie')
await row('Researcher').click()
await page.waitForTimeout(200)
await page.locator('.tabs button', { hasText: 'Comms' }).click()
await row('Engineer').click()
await page.locator('.tabs button', { hasText: 'Config' }).click()
await page.locator('.config-card-head', { hasText: 'Identity' }).click()
await page.waitForTimeout(1500)
check(
  'draft saved after switching away',
  (await nameInput.inputValue()) === 'Engie',
  await nameInput.inputValue()
)
await nameInput.fill('Engineer')
await page.waitForTimeout(1500)
await page.locator('.tabs button', { hasText: 'Comms' }).click()

// Inbox: oldest request first, whatever the roster order.
const snap = await page.evaluate(() => window.api.snapshot())
const [a, b] = [snap.agents[1], snap.agents[3]]
for (const [agent, i] of [
  [b, 0],
  [a, 1]
] as const) {
  await send({
    agentId: agent.agent.id,
    type: 'permission',
    request: {
      id: `order-${i}`,
      toolName: 'Bash',
      input: { command: `echo ${i}` },
      canAlwaysAllow: false,
      agentId: agent.agent.id,
      agentName: agent.agent.name
    }
  })
  await page.waitForTimeout(100)
}
await page.locator('.inbox-chip').click()
const names = await page.locator('.inbox-item .inbox-who button').allInnerTexts()
check(
  'inbox oldest first',
  names[0] === b.agent.name && names[1] === a.agent.name,
  names.join(', ')
)
await page.keyboard.press('Escape')
check('inbox closes on Escape', (await page.locator('.inbox-pop').count()) === 0)
await row('CEO').click()
await page.locator('.inbox-chip').click()
await page.locator('.inbox-item .inbox-who button').first().click()
await page.waitForTimeout(200)
check(
  'a name in the inbox opens their Comms and the inbox steps aside',
  (await page.locator('.inbox-pop').count()) === 0 &&
    (await page.locator('.comms-name').innerText()).toLowerCase() === b.agent.name.toLowerCase(),
  await page.locator('.comms-name').innerText()
)

// Briefing renders as a divided list.
await send({
  type: 'briefing',
  briefing: {
    id: 'b1',
    startedAt: Date.now(),
    finishedAt: null,
    updates: snap.agents.slice(0, 3).map((s, i) => ({
      agentId: s.agent.id,
      name: s.agent.name,
      accent: s.agent.accent,
      status: i === 0 ? 'done' : i === 1 ? 'speaking' : 'waiting',
      text: i === 0 ? 'Shipped the health check. **Next:** rate limits. Need: nothing.' : ''
    }))
  }
})
await page.locator('.tabs button', { hasText: 'Briefing' }).click()
await page.waitForTimeout(300)
await page.screenshot({ path: `${shots}/check-briefing.png` })
await page.locator('.tabs button', { hasText: 'Board' }).click()
await page.screenshot({ path: `${shots}/check-board.png` })

// The selected agent's own request still shows in Comms.
await page.locator('.tabs button', { hasText: 'Comms' }).click()
await row(b.agent.name).click()
await page.waitForTimeout(300)
check('approval panel in comms', await page.locator('.comms-panel .approval').isVisible())
await page.screenshot({ path: `${shots}/check-comms-approval.png` })

// Composer: @ lists the folder's files (never a secret) and Enter inserts the relative path;
// "/" at the start offers the slash commands, and /clear empties the box and its files.
const workdir = b.agent.workdir
mkdirSync(join(workdir, 'notes'), { recursive: true })
writeFileSync(join(workdir, 'notes', 'hello.md'), '# hi\n')
writeFileSync(join(workdir, '.env'), 'SECRET=1\n')
const box = page.locator('.composer textarea')
const menu = (): Promise<string[]> => page.locator('.composer-menu li').allInnerTexts()
await box.fill('look at @hel')
await page.waitForTimeout(400)
check(
  '@ lists the folder files',
  (await menu()).some((t) => t.includes('notes/hello.md'))
)
await page.screenshot({ path: `${shots}/check-composer-menu.png` })
await box.fill('look at @.env')
await page.waitForTimeout(100)
check('…but never a secret', (await menu()).length === 0, (await menu()).join(', '))
await box.fill('look at @hel')
await page.waitForTimeout(100)
await page.keyboard.press('Enter')
check(
  'Enter inserts the relative path',
  (await box.inputValue()) === 'look at @notes/hello.md ',
  await box.inputValue()
)
rmSync(join(workdir, 'notes'), { recursive: true, force: true })
rmSync(join(workdir, '.env'), { force: true })
await page
  .locator('.composer input[type=file]')
  .setInputFiles([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') }])
await box.fill('/cl')
await page.waitForTimeout(100)
check(
  '/ offers /clear',
  (await menu()).some((t) => t.startsWith('/clear')),
  (await menu()).join(', ')
)
await page.keyboard.press('Enter')
await page.waitForTimeout(100)
check(
  '/clear empties the box and its files',
  (await box.inputValue()) === '' && (await page.locator('.attachment').count()) === 0
)

// Reduced motion stops every animation, including the approvals pulse.
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
})
const anim = await page.evaluate(
  () => getComputedStyle(document.querySelector('.inbox-chip .approvals-count')!).animationName
)
check('reduced motion', anim === 'none', anim)

// The right panel's edge drags wider, the map gives way, the width survives a reload, and a
// double-click puts it back.
const commsW = async (): Promise<number> =>
  (await page.locator('.comms-panel').boundingBox())!.width
const mapW = async (): Promise<number> => (await page.locator('.cam-panel').boundingBox())!.width
const [comms0, map0] = [await commsW(), await mapW()]
const grip = (await page.locator('.splitter').boundingBox())!
const gx = grip.x + grip.width / 2
const gy = grip.y + grip.height / 2
await page.mouse.move(gx, gy)
await page.mouse.down()
await page.mouse.move(gx - 75, gy, { steps: 5 })
await page.mouse.move(gx - 150, gy, { steps: 5 })
await page.mouse.up()
await page.waitForTimeout(200)
const [comms1, map1] = [await commsW(), await mapW()]
check(
  'dragging the edge 150px left widens Comms by 150px',
  Math.abs(comms1 - comms0 - 150) <= 3,
  `${comms0} -> ${comms1}`
)
check('…and the map gives the room', Math.abs(map0 - map1 - 150) <= 3, `${map0} -> ${map1}`)
await page.mouse.move(gx - 150, gy)
await page.mouse.down()
await page.mouse.move(0, gy, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(200)
check('the map keeps at least 420px', (await mapW()) >= 419, String(await mapW()))
await page.locator('.splitter').focus()
const beforeKey = await commsW()
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(100)
check(
  'the arrow keys on the edge resize it (and stay off the map)',
  Math.abs(beforeKey - (await commsW()) - 24) <= 2 &&
    !(await page.evaluate(() => !!document.activeElement?.closest('.cam-screen'))),
  `${beforeKey} -> ${await commsW()}`
)
const kept = await commsW()
await page.reload()
await page.waitForSelector('.comms-panel')
await page.waitForTimeout(300)
check(
  'the width survives a reload',
  Math.abs((await commsW()) - kept) <= 2,
  `${kept} -> ${await commsW()}`
)
await page.locator('.splitter').dblclick()
await page.waitForTimeout(200)
check(
  'a double-click puts it back',
  Math.abs((await commsW()) - comms0) <= 2,
  String(await commsW())
)

await app.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)

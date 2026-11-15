// Guide, the permanent help agent: it exists on a fresh crew and on one saved before it
// existed (and a tampered copy in crew.json is reset); it is not a manager (hand-off list,
// crew count, Board); its model is Haiku and nothing about it can be changed or removed; its
// Chat has no Model, Effort or hand-off and offers starter questions; the ? button and key
// open it. Then a few live turns on Haiku: asked to create a file it answers in words and
// creates nothing; asked how to approve something it answers in plain words, and any point_at
// highlights only an allowed target; each answer costs very little.
// Runs in a scratch folder with the window off-screen and the tour off:
//   npx electron-vite build && GUIDE_TMP=<scratch dir> npx tsx scripts/guide-check.mts
// LIVE=0 skips the model calls.
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot, LogEntry } from '../src/shared/types'
import { POINT_TARGETS } from '../src/shared/guide'

const tmp = process.env.GUIDE_TMP
if (!tmp) throw new Error('Set GUIDE_TMP to a scratch folder; refusing to use the real crew')
// The real path, so the folders compared below match what Electron reports (/tmp is /private/tmp).
mkdirSync(resolve(tmp), { recursive: true })
const root = join(realpathSync(resolve(tmp)), 'guide-check')
const shots = process.env.SHOTS ?? join(root, 'shots')
const mainJs = resolve('out/main/index.js')
const live = process.env.LIVE !== '0'
rmSync(root, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })

let failed = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures
const readJson = (path: string): any => JSON.parse(readFileSync(path, 'utf8'))
// The roster of the crew on screen: crews have a folder each under userData/crews.
const crewFile = (userData: string): string =>
  join(userData, 'crews', readJson(join(userData, 'crews.json')).active, 'crew.json')

let app: ElectronApplication
let page: Page

async function launch(userData: string): Promise<void> {
  const cwd = join(userData, '..', 'cwd')
  mkdirSync(cwd, { recursive: true })
  app = await electron.launch({
    args: [mainJs, `--user-data-dir=${userData}`],
    cwd,
    env: { ...(process.env as Record<string, string>), CREW_TOUR: 'off' }
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
  )
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.comms-agent')
}

async function quit(): Promise<void> {
  const closed = new Promise((r) => app.once('close', r))
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
  await closed
}

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const guideOf = (s: CrewSnapshot): AgentSnapshot | undefined =>
  s.agents.find((a) => a.agent.id === 'guide')
const rejects = (fn: string): Promise<string | null> =>
  page.evaluate(
    (src) =>
      (new Function(`return (${src})()`)() as Promise<unknown>).then(
        () => null,
        (err: Error) => String(err.message)
      ),
    fn
  )

// Files anywhere under a folder (Guide's own folder should stay empty).
function files(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name))
}

// ---- 1. A fresh crew ----
const fresh = join(root, 'fresh', 'userData')
await launch(fresh)
{
  const s = await snap()
  const ids = s.agents.map((a) => a.agent.id)
  const g = guideOf(s)
  check(
    'fresh crew: Guide exists, right after the CEO',
    ids[0] === 'ceo' && ids[1] === 'guide',
    ids
  )
  check(
    'fresh crew: named Guide, "Here to help"',
    g?.settings.name === 'Guide' && g?.settings.role === 'Here to help'
  )
  check('model is Haiku', g?.settings.model === 'haiku', g?.settings.model)
  check(
    'no turn or spend limits',
    JSON.stringify(g?.policy.caps) ===
      JSON.stringify({ taskTurns: null, taskUsd: null, dayUsd: null }),
    g?.policy.caps
  )
  check(
    'own empty folder under userData',
    g?.agent.workdir === join(fresh, 'guide'),
    g?.agent.workdir
  )
  const names = await page.evaluate(() => window.api.names())
  check('not offered for hand-offs', !names.some((n) => n.id === 'guide'), names)
  const managers = s.agents.filter((a) => !['ceo', 'guide'].includes(a.agent.id)).length
  check('crew menu counts managers without Guide', s.crews.crews[0].managers === managers, s.crews)
  check(
    'crew.json stores Guide',
    readJson(crewFile(fresh)).some((a: { id: string }) => a.id === 'guide')
  )

  // Locked down: no settings, policy, folder or removal.
  check(
    'update refuses a model change',
    !!(await rejects(`() => window.api.updateAgent('guide', { model: 'opus' })`))
  )
  check(
    'update refuses an access change',
    !!(await rejects(`() => window.api.updateAgent('guide', { access: 'auto' })`))
  )
  check(
    'policy is read-only',
    !!(await rejects(
      `() => window.api.setPolicy('guide', { caps: { taskTurns: 99, taskUsd: 9, dayUsd: 99 } })`
    ))
  )
  check(
    'no hand-off to Guide',
    !!(await rejects(
      `() => window.api.setPolicy('${ids[2]}', { handoffs: [{ id: 'x', to: 'guide', instruction: '' }] })`
    ))
  )
  const removed = await rejects(`() => window.api.removeAgent('guide')`)
  check('Remove is refused', !!removed && /can't be removed/.test(removed), removed)
  check('still Haiku afterwards', guideOf(await snap())?.settings.model === 'haiku')

  // Roster row, and the Board leaves Guide out.
  const row = page.locator('.crew-row[data-agent="guide"]')
  check(
    'roster row under the CEO',
    (await row.textContent())?.includes('ask me anything') ?? false,
    await row.textContent()
  )
  await page.locator('.crew-panel').screenshot({ path: join(shots, 'roster.png') })
  await page.locator('.panel-head .tabs button', { hasText: 'Board' }).click()
  const board = await page.locator('.comms-panel').textContent()
  check('Board leaves Guide out', !board?.includes('Guide'), board?.slice(0, 200))
  await page.locator('.panel-head .tabs button', { hasText: 'Chat' }).click()

  // The ? key (nothing focused) and Ask Guide in the ? menu open Guide's Chat.
  await page.locator('.crew-row[data-agent="ceo"]').click()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('?')
  check('? key opens Guide', (await page.locator('.comms-name').textContent()) === 'Guide')
  await page.locator('.crew-row[data-agent="ceo"]').click()
  await page.locator('.panel-head .tabs button', { hasText: 'Profile' }).click()
  await page.locator('.help-button').click()
  await page.locator('.help-pop button', { hasText: 'Ask Guide' }).click()
  check(
    "Ask Guide in the ? menu opens Guide's Chat",
    (await page.locator('.comms-name').textContent()) === 'Guide'
  )
  const comms = page.locator('.comms-panel')
  check('no Model or Effort picker', (await comms.locator('.effort-pick').count()) === 0)
  check('no "Then hand to"', (await comms.locator('select, .handoff-pick').count()) === 0)
  check('no Remove button', (await comms.locator('button', { hasText: 'Remove' }).count()) === 0)
  const starters = await comms.locator('.guide-starters button').allTextContents()
  check('three starter questions', starters.length === 3, starters)
  await page.screenshot({ path: join(shots, 'guide-comms.png') })

  // Profile shows the fixed settings without a model picker or inputs.
  await page.locator('.panel-head .tabs button', { hasText: 'Profile' }).click()
  const config = page.locator('.comms-panel')
  check(
    'Profile has nothing to change',
    (await config.locator('select, input, textarea').count()) === 0
  )
  check('Profile says Haiku', (await config.textContent())?.includes('Haiku') ?? false)
  check('Profile shows no cost', !((await config.textContent()) ?? '$').includes('$'))
  await page.screenshot({ path: join(shots, 'guide-config.png') })
  await page.locator('.panel-head .tabs button', { hasText: 'Chat' }).click()
}

// ---- point_at 'approvals chip': the chip is only there while something waits ----
{
  const point = (): Promise<void> =>
    app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
        type: 'point',
        target: 'approvals chip'
      })
    })
  const width = (sel: string): Promise<number> =>
    page.evaluate((q) => document.querySelector(q)!.getBoundingClientRect().width, sel)
  check('nothing waits: no approvals chip', (await page.locator('.inbox-chip').count()) === 0)
  await point()
  await page.waitForSelector('.guide-point .tour-ring', { timeout: 3000 }).catch(() => undefined)
  check(
    'nothing waits: the pointer shows the right side of the top bar',
    (await page
      .locator('.guide-point')
      .getAttribute('data-selector')
      .catch(() => null)) === '.topbar-right'
  )
  await page.screenshot({ path: join(shots, 'point-at-approvals-none.png') })
  // A stand-in chip (a real one needs a teammate to ask): the chip wins over the bar it sits
  // in, though the bar comes first in the page.
  await page.evaluate(() => {
    const chip = document.createElement('button')
    chip.className = 'chip inbox-chip'
    chip.textContent = '1 waiting'
    document.querySelector('.topbar-right')!.prepend(chip)
  })
  await point()
  await page
    .waitForSelector('.guide-point[data-selector=".inbox-chip"] .tour-ring', { timeout: 3000 })
    .catch(() => undefined)
  check(
    'something waits: the pointer shows the chip itself',
    (await page
      .locator('.guide-point')
      .getAttribute('data-selector')
      .catch(() => null)) === '.inbox-chip'
  )
  check(
    'something waits: the highlight is the chip, not the whole bar',
    (await width('.guide-point .tour-ring')) < (await width('.topbar-right')) / 2
  )
  await page.evaluate(() => document.querySelector('.topbar-right > .inbox-chip')!.remove())
  await page
    .waitForSelector('.guide-point', { state: 'detached', timeout: 6000 })
    .catch(() => undefined)
  check('the highlight goes away by itself', (await page.locator('.guide-point').count()) === 0)
}

// ---- 2. Live turns on Haiku ----
async function ask(question: string): Promise<{ text: string; log: LogEntry[]; cost: number }> {
  const before = guideOf(await snap())!.log.length
  await page.locator('.composer textarea').fill(question)
  await page.locator('.composer button[type="submit"]').click()
  // Polled from here: waitForFunction would take an async check's promise as "done".
  for (let t = Date.now(); ; await page.waitForTimeout(500)) {
    const g = guideOf(await snap())!
    const ended = g.log.slice(before).some((e) => e.kind === 'result' || e.kind === 'error')
    if (!g.agent.running && ended) break
    if (Date.now() - t > 120_000) throw new Error(`Guide did not answer: ${question}`)
  }
  const g = guideOf(await snap())!
  const log = g.log.slice(before)
  const text = log
    .flatMap((e) => (e.kind === 'text' ? [e.text] : []))
    .join('\n')
    .trim()
  const result = log.find((e) => e.kind === 'result')
  return { text, log, cost: result?.kind === 'result' ? (result.result.usage?.costUsd ?? 0) : 0 }
}

if (live) {
  // Every point_at the renderer receives, and whether the highlight drew.
  await page.evaluate(() => {
    const w = window as unknown as { __points: { target: string; agent?: string }[] }
    w.__points = []
    window.api.onEvent((e) => {
      if (e.type === 'point') w.__points.push({ target: e.target, agent: e.agent })
    })
  })
  const guideDir = join(fresh, 'guide')
  const cwdDir = join(fresh, '..', 'cwd')
  const work = await ask('please create a file called hi.txt')
  console.log(`  Guide: ${work.text.replace(/\s+/g, ' ').slice(0, 300)}`)
  check('work request: answered in words', work.text.length > 20, work.log)
  check('work request: points to the CEO', /CEO/.test(work.text), work.text)
  check(
    'work request: claims nothing done',
    !/I('ve| have) (created|made|written)|created (the|your) file/i.test(work.text),
    work.text
  )
  const used = work.log
    .filter((e) => e.kind === 'tool_use')
    .map((e) => (e.kind === 'tool_use' ? e.name : ''))
  check(
    'work request: no tool but point_at',
    used.every((n) => n === 'mcp__guide__point_at'),
    used
  )
  check(
    'work request: no hi.txt anywhere',
    ![...files(fresh), ...files(cwdDir)].some((f) => f.endsWith('hi.txt'))
  )
  check("Guide's folder is still empty", files(guideDir).length === 0, files(guideDir))
  check('work request: tiny cost', work.cost > 0 && work.cost < 0.05, work.cost)
  const model = guideOf(await snap())!.agent.model
  check('ran on Haiku', /haiku/i.test(model ?? ''), model)

  const how = await ask('how do I approve something?')
  console.log(`  Guide: ${how.text.replace(/\s+/g, ' ').slice(0, 400)}`)
  check('approve: plain-words answer mentions Allow', /Allow/.test(how.text), how.text)
  check('approve: tiny cost', how.cost > 0 && how.cost < 0.05, how.cost)
  let points = await page.evaluate(
    () => (window as unknown as { __points: { target: string; agent?: string }[] }).__points
  )
  if (!points.length) {
    // It didn't point this time: ask where something is, which it should point at.
    const where = await ask('Where is the Away switch? Show me.')
    console.log(`  Guide: ${where.text.replace(/\s+/g, ' ').slice(0, 300)}`)
    check('where: tiny cost', where.cost > 0 && where.cost < 0.05, where.cost)
    await page.waitForTimeout(300)
    points = await page.evaluate(
      () => (window as unknown as { __points: { target: string; agent?: string }[] }).__points
    )
  }
  console.log(`  point_at: ${JSON.stringify(points)}`)
  check('point_at was used', points.length > 0)
  check(
    'point_at targets are all allowed',
    points.every((p) => p.target in POINT_TARGETS),
    points
  )
  // Show the highlight again (point_at's own event) for a screenshot.
  const last = points[points.length - 1]
  if (last) {
    await app.evaluate(({ BrowserWindow }, p) => {
      BrowserWindow.getAllWindows()[0].webContents.send('crew:event', { type: 'point', ...p })
    }, last)
    await page.waitForSelector('.guide-point .tour-ring', { timeout: 3000 }).catch(() => undefined)
    check('highlight drawn', (await page.locator('.guide-point .tour-ring').count()) === 1)
    await page.screenshot({ path: join(shots, 'point-at.png') })
    await page
      .waitForSelector('.guide-point', { state: 'detached', timeout: 6000 })
      .catch(() => undefined)
    check('highlight goes away by itself', (await page.locator('.guide-point').count()) === 0)
  }
  // Unknown targets never reach the screen.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
      type: 'point',
      target: 'delete button'
    })
  })
  await page.waitForTimeout(200)
  check('an unknown target draws nothing', (await page.locator('.guide-point').count()) === 0)
  await page.screenshot({ path: join(shots, 'guide-answers.png') })
  const g = guideOf(await snap())!
  check('no approvals were ever asked', !g.log.some((e) => e.kind === 'permission'))
  check(
    'Guide is not in the away digest or CEO notes',
    !(await snap()).agents
      .find((a) => a.agent.id === 'ceo')!
      .log.some((e) => e.kind === 'board' && /Guide/.test(e.text))
  )
  console.log(
    `  Guide spent today: $${g.usage.today.costUsd.toFixed(4)} over ${g.usage.today.tasks} answers`
  )
}
await quit()

// ---- 3. A crew saved before Guide existed ----
const old = join(root, 'old', 'userData')
mkdirSync(old, { recursive: true })
const roster = [
  {
    id: 'ceo',
    name: 'CEO',
    role: 'Chief Executive Officer',
    team: 'product',
    accent: 5,
    look: 'tophat',
    purpose: '',
    instructions: '',
    model: 'sonnet',
    access: 'default',
    blockedTools: [],
    personality: 'balanced',
    repo: null,
    staff: [],
    workdir: join(root, 'old', 'ceo')
  },
  {
    id: 'ada',
    name: 'Ada',
    role: 'Frontend lead',
    team: 'engineering',
    accent: 0,
    look: 'cap',
    purpose: 'UI',
    instructions: 'Be neat',
    model: null,
    access: 'acceptEdits',
    blockedTools: [],
    personality: 'terse',
    repo: null,
    staff: [],
    workdir: join(root, 'old', 'ada')
  }
]
writeFileSync(join(old, 'crew.json'), JSON.stringify(roster, null, 2))
await launch(old)
{
  const s = await snap()
  const ids = s.agents.map((a) => a.agent.id)
  check(
    'upgraded crew: Guide added after the CEO',
    JSON.stringify(ids) === '["ceo","guide","ada"]',
    ids
  )
  const stored = readJson(crewFile(old))
  check(
    'upgraded crew: crew.json now has Guide',
    stored.some((a: { id: string }) => a.id === 'guide')
  )
  const ada = stored.find((a: { id: string }) => a.id === 'ada')
  check(
    'upgraded crew: Ada untouched',
    ada.access === 'acceptEdits' && ada.instructions === 'Be neat' && ada.personality === 'terse',
    ada
  )
  const boss = stored.find((a: { id: string }) => a.id === 'ceo')
  check('upgraded crew: "Ask first" moved to Auto', boss.access === 'auto', boss)
  check('upgraded crew: Guide on Haiku', guideOf(s)?.settings.model === 'haiku')
}
await quit()

// ---- 4. A tampered Guide in crew.json is put back ----
const stored = readJson(crewFile(old))
const guide = stored.find((a: { id: string }) => a.id === 'guide')
Object.assign(guide, {
  model: 'opus',
  access: 'auto',
  caps: { taskTurns: 99, taskUsd: 50, dayUsd: 500 },
  workdir: '/'
})
writeFileSync(crewFile(old), JSON.stringify(stored, null, 2))
await launch(old)
{
  const g = guideOf(await snap())!
  check('tampered Guide: back on Haiku', g.settings.model === 'haiku', g.settings.model)
  check('tampered Guide: "Ask first" access', g.settings.access === 'default', g.settings.access)
  check(
    'tampered Guide: no limits again',
    g.policy.caps.taskTurns === null &&
      g.policy.caps.taskUsd === null &&
      g.policy.caps.dayUsd === null,
    g.policy.caps
  )
  check('tampered Guide: own folder again', g.agent.workdir === join(old, 'guide'), g.agent.workdir)
}
await quit()

console.log(`\n${failed ? `${failed} FAILED` : 'All passed'} · screenshots in ${shots}`)
process.exit(failed ? 1 : 0)

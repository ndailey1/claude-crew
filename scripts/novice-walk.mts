// A first-time user's day, after the tour: ask the CEO for a job that needs a question and an
// approval, try Away mode, a briefing, a second crew from a throwaway repo, remove a teammate,
// quit and come back. Screenshots and the visible text of every beat go to WALK_TMP so a person
// can judge each screen as a beginner would. Live tasks run on the user's plan (default models).
//   npx electron-vite build && WALK_TMP=<scratch> npx tsx scripts/novice-walk.mts
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const root = process.env.WALK_TMP
if (!root) throw new Error('Set WALK_TMP to a scratch folder; refusing to use the real crew')
const userData = join(root, 'userData')
const shots = join(root, 'shots')
const repo = join(root, 'tiny-site')
// WALK_FROM=briefing or WALK_FROM=remove resumes a stopped run on its saved crew (earlier steps
// are skipped).
const from = process.env.WALK_FROM ?? 'start'
if (from === 'start') rmSync(userData, { recursive: true, force: true })
rmSync(repo, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })
const mainJs = resolve('out/main/index.js')
const texts: Record<string, string> = {}
const notes: string[] = []
const note = (s: string): void => {
  notes.push(s)
  console.log(s)
}

let app: ElectronApplication
let page: Page
async function launch(): Promise<void> {
  const env = { ...(process.env as Record<string, string>), CREW_TOUR: 'off' }
  app = await electron.launch({ args: [mainJs, `--user-data-dir=${userData}`], env })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
  )
  page = await app.firstWindow()
  page.on('dialog', (d) => {
    note(`      [dialog] ${d.message().slice(0, 160)}`)
    void d.accept()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.comms-agent')
}
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot> =>
  (await snap()).agents.find((a) => a.agent.id === id)!
let n = 0
async function beat(name: string): Promise<void> {
  n += 1
  const tag = `${String(n).padStart(2, '0')}-${name}`
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(shots, `${tag}.png`) })
  texts[tag] = await page.evaluate(() =>
    ['.topbar', '.crew-panel', '.cam-panel .panel-head', '.cam-panel .gb-textbox', '.comms-panel']
      .map((s) => `## ${s}\n${(document.querySelector(s) as HTMLElement | null)?.innerText ?? ''}`)
      .join('\n\n')
  )
  note(`beat ${tag}`)
}
async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 180_000
): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await page.waitForTimeout(700)
  }
  note(`      (timed out waiting for ${what})`)
  return null
}
const idle = (id: string, ms = 240_000): Promise<true | null> =>
  waitFor(
    `${id} idle`,
    async () => {
      const a = await agentOf(id)
      return !a.agent.running && !a.permission ? true : null
    },
    ms
  )
const send = async (text: string): Promise<void> => {
  await page.fill('.composer textarea', text)
  await page.keyboard.press('Enter')
}

await launch()
// A digest left from an earlier run comes back on launch; clear it before anything else.
async function clearDigest(): Promise<void> {
  if (!(await page.locator('.modal-backdrop').count())) return
  await page.evaluate(() => window.api.dismissDigest()).catch(() => undefined)
  await page
    .waitForSelector('.modal-backdrop', { state: 'detached', timeout: 10_000 })
    .catch(() => undefined)
  if (await page.locator('.modal-backdrop').count()) {
    note('      a box is still open on launch; pressing Escape and clicking outside it')
    await page.keyboard.press('Escape')
    await page.mouse.click(5, 450)
  }
}
if (from !== 'start') await beat('relaunch-with-digest')
await clearDigest()
if (from === 'start') {
  await beat('first-screen')

  // 1. A real job through the CEO: needs a question (which style?) and an approval (writing a file).
  // On Auto (the default) the file would be written without a card.
  await page.evaluate(() => window.api.updateAgent('engineer', { access: 'default' }))
  await page.click('.crew-row[data-agent="ceo"]')
  await beat('ceo-comms-empty')
  await send(
    'Please have the Engineer write a short poem about our office into a file called poem.txt. Before they start, they should ask me whether I want a haiku or a limerick.'
  )
  await beat('ceo-asked')
  // The CEO may ask the Owner first (clickable choices): answer, then wait for the Engineer.
  const ceoQuestion = await waitFor(
    'the CEO to ask or delegate',
    async () => {
      const c = await agentOf('ceo')
      if (c.permission?.toolName === 'AskUserQuestion') return c.permission
      const e = await agentOf('engineer')
      return e.agent.running || e.agent.queued ? ({ id: '' } as typeof c.permission) : null
    },
    120_000
  )
  if (ceoQuestion?.id) {
    await beat('ceo-question')
    const option = page.locator('.question-option').first()
    if (await option.count()) await option.click()
    else await page.evaluate((id) => window.api.respond('ceo', id, 'allow'), ceoQuestion.id)
  }
  await waitFor(
    'CEO to hand the job out',
    async () =>
      (await agentOf('engineer')).agent.running || (await agentOf('engineer')).agent.queued
        ? true
        : null,
    120_000
  )
  await beat('ceo-delegating')
  const pending = await waitFor(
    'a question or approval from the Engineer',
    async () => (await agentOf('engineer')).permission,
    240_000
  )
  if (pending) {
    await page.click('.inbox-chip')
    await beat(`inbox-${pending.toolName === 'AskUserQuestion' ? 'question' : 'approval'}`)
    await page.keyboard.press('Escape')
    await page.click('.crew-row[data-agent="engineer"]')
    await beat(`engineer-${pending.toolName === 'AskUserQuestion' ? 'question' : 'approval'}-card`)
    if (pending.toolName === 'AskUserQuestion') {
      const option = page.locator('.question-option').first()
      if (await option.count()) await option.click()
      else await page.evaluate((id) => window.api.respond('engineer', id, 'allow'), pending.id)
      const approval = await waitFor(
        'the approval to write the file',
        async () => {
          const p = (await agentOf('engineer')).permission
          return p && p.toolName !== 'AskUserQuestion' ? p : null
        },
        180_000
      )
      if (approval) {
        await beat('engineer-approval-card')
        await page.click('.approval button:has-text("Allow")')
      }
    } else {
      await page.click('.approval button:has-text("Allow")')
    }
  }
  await idle('engineer')
  await page.click('.crew-row[data-agent="ceo"]')
  await waitFor(
    'the CEO to report back',
    async () => {
      const log = (await agentOf('ceo')).log
      return log.filter((e) => e.kind === 'result').length >= 2 ? true : null
    },
    240_000
  )
  await idle('ceo')
  await beat('ceo-reported')
  await page.click('.crew-row[data-agent="engineer"]')
  await beat('engineer-feed-done')

  // 2. Away mode: a job while away is held, then the digest explains.
  await page.click('.away-chip, .away-toggle, [class*="away"] button, [class*="away"] input')
  await page.waitForTimeout(500)
  await beat('away-on')
  await page.click('.crew-row[data-agent="ceo"]')
  await send("Have Ops create a file called notes.txt containing today's date.")
  await waitFor(
    'Ops to be denied or finish while away',
    async () => {
      const a = await agentOf('ops')
      const denied = a.log.some((e) => e.kind === 'permission' && e.decision === 'deny')
      return denied || (!a.agent.running && a.log.some((e) => e.kind === 'result')) ? true : null
    },
    240_000
  )
  await idle('ops')
  await idle('ceo')
  await beat('away-while-away')
  await page.evaluate(() => window.api.setAway(false))
  await page.waitForTimeout(800)
  await beat('away-digest')
  const approveNow = page.locator('button:has-text("Approve now")').first()
  if (await approveNow.count()) {
    await approveNow.click()
    await idle('ops')
    await beat('away-approved-now')
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  if (await page.locator('.modal-backdrop').count()) {
    note(
      '      note: Escape did not close the "While you were away" box (focus was in the composer)'
    )
    await clearDigest()
  }
} // from === 'start'

if (from !== 'remove') {
  // 3. Briefing.
  await clearDigest()
  await page.click('.tabs button:has-text("Briefing")')
  await beat('briefing-empty')
  await page.click('button:has-text("Start briefing")')
  await waitFor(
    'briefing to finish',
    async () => {
      const b = (await snap()).briefing
      return b && b.finishedAt ? true : null
    },
    300_000
  )
  await beat('briefing-done')

  // 4. A second crew from a throwaway repo (a tiny site), then switch back.
  mkdirSync(repo, { recursive: true })
  writeFileSync(join(repo, 'README.md'), '# Tiny site\n\nA one-page site for the bake sale.\n')
  writeFileSync(
    join(repo, 'index.html'),
    '<!doctype html><title>Bake sale</title><h1>Bake sale</h1>\n'
  )
  writeFileSync(join(repo, 'style.css'), 'body { font-family: sans-serif }\n')
  for (const args of [
    ['init', '-q'],
    ['add', '-A'],
    ['-c', 'user.name=Walk', '-c', 'user.email=walk@example.com', 'commit', '-qm', 'Start']
  ])
    execFileSync('git', ['-C', repo, ...args])
  const firstCrew = (await snap()).crews.active
  await page.click('.crew-panel button:has-text("Import")')
  await beat('import-dialog')
  await page.keyboard.press('Escape')
  const proposal = await page
    .evaluate((r) => window.api.analyzeRepo(r), repo)
    .catch((err) => {
      note(`      analyzeRepo failed: ${String(err).slice(0, 160)}`)
      return null
    })
  if (proposal) {
    await page.evaluate(({ proposal, r }) => window.api.importOrg(proposal, r, 'new'), {
      proposal,
      r: repo
    })
    await page.waitForTimeout(1500)
    await beat('second-crew')
    await page
      .click('.crew-pick, .crew-menu, .brand + button, [aria-label*="crew" i]')
      .catch(() => undefined)
    await beat('crew-menu')
    await page.keyboard.press('Escape')
    await page.evaluate((id) => window.api.crews.switch(id), firstCrew)
    await page.waitForSelector('.crew-row[data-agent="designer"]', { timeout: 120_000 })
    await page.waitForTimeout(1200)
    await page.click('.tabs button:has-text("Comms")')
    await beat('switched-back')
  }
} // from !== 'remove'

// 5. Remove a teammate.
await page.click('.crew-row[data-agent="designer"]')
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Remove")')
await page.waitForTimeout(800)
await beat('after-remove')

// 6. Quit with work queued, come back.
await page.click('.crew-row[data-agent="ceo"]')
await send('Have the Researcher list three fun team-building ideas in ideas.txt.')
await waitFor(
  'Researcher to start',
  async () => ((await agentOf('researcher')).agent.running ? true : null),
  120_000
)
await beat('quit-mid-task')
const closed = new Promise((r) => app.once('close', r))
await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
await closed
await launch()
await beat('relaunched')
await page.click('.crew-row[data-agent="researcher"]')
await beat('relaunched-researcher')
await page.evaluate(() => window.api.resumeQueue('researcher')).catch(() => undefined)
await idle('researcher')
await beat('relaunched-resumed')

writeFileSync(join(root, 'texts.json'), JSON.stringify(texts, null, 2))
writeFileSync(join(root, 'notes.txt'), notes.join('\n'))
const spend = (await snap()).agents
  .map((a) => `${a.agent.name} $${a.usage.today.costUsd.toFixed(3)}`)
  .join(', ')
note(`spend (SDK estimate): ${spend}`)
await app.close()
console.log(`done · ${n} beats · shots in ${shots}`)

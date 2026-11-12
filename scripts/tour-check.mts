// Walks the whole guided tour on a throwaway crew and screenshots every beat at 1440×900 and
// 2560×1440 (one live run, the viewport switches for the second shot).
//   MODE=live  runs the demo for real on your Claude plan, all on Sonnet: the Owner's request to
//              the CEO, the CEO's hand-over to the Web Designer, its one tiny task, approval,
//              website, the CEO's report, Review & land commit.
//   MODE=fail  signs Claude out (empty CLAUDE_CONFIG_DIR): the sign-in check fails, then a bad
//              API key makes the CEO's turn itself fail; then Back, skip (Escape), resume from
//              Settings, finish with "Remove", and a restart that must not start the tour again.
//   MODE=replay  no model calls: copies a finished live run, takes its commit back and resumes
//              the tour at the website, to redo Review & land and the rest.
//   MODE=misuse  no model calls: what a beginner does wrong (quitting mid-tour, a small window,
//              the message box on the Ask the CEO step, Escape and Close on Review & land), on a
//              demo set up without Claude.
// userData, the demo folder (CREW_DEMO_DIR) and agent folders all live under TOUR_TMP, and
// "Open my website" is stubbed so no browser opens.
//   npx electron-vite build && TOUR_TMP=/some/scratch MODE=live npx tsx scripts/tour-check.mts
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot, TourState } from '../src/shared/types'

const root = process.env.TOUR_TMP
if (!root) throw new Error('Set TOUR_TMP to a scratch folder; refusing to use the real crew')
const mode =
  process.env.MODE === 'fail' || process.env.MODE === 'replay' || process.env.MODE === 'misuse'
    ? process.env.MODE
    : 'live'
const userData = join(root, `userData-${mode}`)
const demoBase = join(root, `demo-${mode}`)
const siteDir = join(demoBase, 'my-first-site')
const cwd = join(root, `cwd-${mode}`)
const shots = process.env.SHOTS ?? join(root, `shots-${mode}`)
const noAuth = join(root, 'no-auth-config')
const mainJs = resolve('out/main/index.js')
const SIZES: [number, number][] = [
  [1440, 900],
  [2560, 1440]
]
const NAME = 'Sam Rivera'
const BIO = 'Baker, hiker and part-time cat whisperer.'

for (const dir of [userData, demoBase, cwd, shots, noAuth])
  rmSync(dir, { recursive: true, force: true })
for (const dir of [cwd, shots, noAuth]) mkdirSync(dir, { recursive: true })

// Replay starts from a copy of the live run, with paths pointed at the copy.
if (mode === 'replay') {
  const from = (name: string): string => join(root, `${name}-live`)
  if (!existsSync(join(from('demo'), 'my-first-site', 'index.html')))
    throw new Error('Run MODE=live first; replay copies its crew and website')
  cpSync(from('userData'), userData, { recursive: true })
  cpSync(from('demo'), demoBase, { recursive: true })
  // Every crew's files (under crews/<id>/ since there can be several), and tour.json.
  const files = readdirSync(userData, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.json') && !f.includes('Cache')
  )
  for (const file of files) {
    const path = join(userData, file)
    const text = readFileSync(path, 'utf8')
      .split(from('demo'))
      .join(demoBase)
      .split(from('cwd'))
      .join(cwd)
    writeFileSync(path, text)
  }
  const tour = JSON.parse(readFileSync(join(userData, 'tour.json'), 'utf8'))
  writeFileSync(
    join(userData, 'tour.json'),
    JSON.stringify({ ...tour, done: true, step: 'demo-commit' })
  )
  // Take the website's commit back, so there is something to review and commit again.
  execFileSync('git', ['-C', siteDir, 'reset', '-q', '--soft', 'HEAD~1'])
}

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const problems: string[] = []

let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  const env: Record<string, string> = { ...(process.env as Record<string, string>) }
  env.CREW_DEMO_DIR = demoBase
  if (mode === 'fail') {
    env.CLAUDE_CONFIG_DIR = noAuth
    delete env.ANTHROPIC_API_KEY
  }
  app = await electron.launch({ args: [mainJs, `--user-data-dir=${userData}`], cwd, env })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (actual !== userData) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  // Off-screen, so the real mouse can't interfere; and no browser or Finder from a test.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
  )
  const stubbed = await app.evaluate(({ shell }) => {
    const g = globalThis as unknown as { __opened: string[] }
    g.__opened = []
    shell.openPath = async (p: string) => {
      g.__opened.push(p)
      return ''
    }
    shell.showItemInFolder = (p: string) => {
      g.__opened.push(p)
    }
    return String(shell.openPath).includes('__opened')
  })
  if (!stubbed) {
    await app.close()
    throw new Error('Could not stub shell.openPath; refusing to open a real browser')
  }
  page = await app.firstWindow()
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] })
  await page.waitForSelector('.comms-agent')
}

async function quit(): Promise<void> {
  const closed = new Promise((r) => app.once('close', r))
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
  await closed
}

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const tourFile = (): TourState => JSON.parse(readFileSync(join(userData, 'tour.json'), 'utf8'))
const current = (): Promise<string | null> =>
  page.evaluate(
    () => (document.querySelector('.tour-layer') as HTMLElement | null)?.dataset.step ?? null
  )

async function waitStep(id: string, timeout = 30_000): Promise<void> {
  await page.waitForSelector(`.tour-layer[data-step="${id}"]`, { timeout })
}

// The current page is fully typed: either more pages follow (▼) or this is the last one.
async function typed(timeout = 20_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const l = document.querySelector('.tour-layer') as HTMLElement | null
      return !!l && (l.dataset.ready === 'yes' || !!l.querySelector('.tour-box .gb-more'))
    },
    undefined,
    { timeout }
  )
}

// Text never runs out of the box, and the tour's pieces stay inside the window.
async function layoutCheck(label: string): Promise<void> {
  const issues = await page.evaluate(() => {
    const out: string[] = []
    for (const p of document.querySelectorAll('.tour-box p'))
      if (p.scrollWidth > p.clientWidth + 1) out.push(`text overflows: "${p.textContent}"`)
    const w = window.innerWidth
    const h = window.innerHeight
    for (const sel of ['.tour-box', '.tour-bar-inner', '.tour-menu', '.tour-form', '.tour-ring']) {
      const el = document.querySelector(sel)
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (r.left < -8 || r.top < -8 || r.right > w + 8 || r.bottom > h + 8)
        out.push(`${sel} outside the window: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
    }
    const box = document.querySelector('.tour-box')?.getBoundingClientRect()
    for (const sel of ['.tour-menu', '.tour-form']) {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      if (box && r && r.bottom > box.top + 1) out.push(`${sel} overlaps the text box`)
    }
    return out
  })
  for (const i of issues) problems.push(`${label}: ${i}`)
}

let shotNo = 0
// Screenshots at both sizes; the tour re-measures and re-types after each resize.
async function shoot(name: string): Promise<void> {
  shotNo++
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    await typed().catch(() => undefined)
    await page.waitForTimeout(150)
    await layoutCheck(`${name} @${width}`)
    await page.screenshot({
      path: join(shots, `${String(shotNo).padStart(2, '0')}-${name}-${width}x${height}.png`)
    })
  }
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] })
  await page.waitForTimeout(300)
  await typed().catch(() => undefined)
}

// Everything the CEO said in the last step read, page by page.
let said = ''

// Reads every page of a step (Z), checking each page's layout; stops on the last page.
async function read(id: string, timeout = 30_000): Promise<void> {
  await waitStep(id, timeout)
  said = ''
  for (let i = 0; i < 12; i++) {
    await typed()
    if ((await current()) !== id) return
    said += ` ${(await page.textContent('.tour-box')) ?? ''}`
    await layoutCheck(`${id} page ${i + 1}`)
    const ready = await page.evaluate(
      () => (document.querySelector('.tour-layer') as HTMLElement).dataset.ready === 'yes'
    )
    if (ready) return
    await page.keyboard.press('z')
  }
}

// Read, screenshot, then move on with Z. Every one of these steps points at something: a ring
// that is missing means its selector no longer matches the screen.
async function beat(id: string): Promise<void> {
  await read(id)
  if (!(await page.$('.tour-ring'))) problems.push(`${id}: nothing is highlighted`)
  await shoot(id)
  await page.keyboard.press('z')
}

const choose = (label: string): Promise<void> => page.click(`.tour-menu button:text-is("${label}")`)

async function demoForm(): Promise<void> {
  await waitStep('demo-form')
  await page.fill('.tour-form input >> nth=0', NAME)
  await page.fill('.tour-form input >> nth=1', BIO)
  await page.click('.tour-swatches button[aria-label="teal"]')
  await read('demo-form')
  await shoot('demo-form')
  await page.click('.tour-go')
}

async function basics(): Promise<void> {
  await read('welcome')
  await shoot('welcome')
  await choose('Show me around')
  await beat('map')
  await read('camera')
  if (mode === 'fail') {
    // Back returns to the map, and on again.
    await page.click('.tour-bar-inner button:text-is("Back")')
    await read('map')
    check('Back returns to the previous step', (await current()) === 'map')
    await page.keyboard.press('z')
    await read('camera')
  }
  await shoot('camera')
  await page.keyboard.press('z')
  await read('roster')
  await shoot('roster')
  await page.click('.crew-row[data-agent="designer"]')
  await read('comms')
  if (mode === 'fail') {
    // Back to the roster asks for someone not already selected, instead of skipping ahead.
    await page.click('.tour-bar-inner button:text-is("Back")')
    await read('roster')
    await page.waitForTimeout(800)
    check('Back to the roster waits for a new click', (await current()) === 'roster')
    await page.click('.crew-row[data-agent="engineer"]')
    await read('comms')
  }
  await shoot('comms')
  await page.keyboard.press('z')
  await read('ceo-comms')
  check('CEO step shows the CEO in Comms', (await page.textContent('.comms-name')) === 'CEO')
  await shoot('ceo-comms')
  await page.keyboard.press('z')
  await beat('effort')
  await read('demo-intro')
  await shoot('demo-intro')
  await choose("Let's build it!")
}

const rest = [
  'approvals',
  'config',
  'config-access',
  'config-rules',
  'briefing',
  'board',
  'away',
  'plan-meter',
  'import',
  // "Want more?": Z picks the first answer, Show me the rest.
  'extras',
  'composer',
  'plan-first',
  'queue',
  'comms-tools',
  'config-more',
  'todo',
  'board-tools',
  'crews',
  'shortcuts',
  'trophies',
  'office-life',
  'settings'
]

async function live(): Promise<void> {
  await launch()
  await waitStep('welcome')
  check('Tour starts by itself on a fresh crew', true)
  await basics()
  await demoForm()
  await read('demo-hired', 90_000)
  const s = await snap()
  const demo = s.agents.find((a) => a.agent.name === 'Web Designer')
  check('Web Designer hired', !!demo, demo?.agent.workdir)
  check('Works in the demo folder', demo?.agent.workdir === siteDir, demo?.agent.workdir)
  check(
    'Demo settings: Sonnet, ask first, small budget',
    demo?.settings.model === 'sonnet' &&
      demo?.settings.access === 'default' &&
      demo?.policy.caps.taskUsd === 0.5
  )
  check('Demo folder is a git repo', existsSync(join(siteDir, '.git')))
  await shoot('demo-hired')
  await page.keyboard.press('z')

  await read('demo-send')
  check('Request step shows the CEO in Comms', (await page.textContent('.comms-name')) === 'CEO')
  const draft = await page.inputValue('.composer textarea')
  check(
    'Request to the CEO is pre-filled from the answers',
    draft.includes(NAME) && draft.includes('teal') && draft.includes('Web Designer'),
    draft
  )
  await shoot('demo-send')
  await page.click('.composer button[type="submit"]')

  await read('demo-delegating', 30_000)
  await shoot('demo-delegating')
  await waitStep('demo-working', 120_000)
  const ceoLog = (await snap()).agents.find((a) => a.agent.id === 'ceo')?.log ?? []
  check(
    'The CEO delegated with the crew tool',
    ceoLog.some((e) => e.kind === 'tool_use' && e.name === 'mcp__crew__delegate')
  )
  const handed = (await snap()).agents.find((a) => a.agent.id === demo?.agent.id)?.log ?? []
  const job = handed.find((e) => e.kind === 'task')
  check(
    'Web Designer got the task from the CEO',
    job?.kind === 'task' && job.delegated === true && job.from === 'CEO' && job.text.includes(NAME),
    job?.kind === 'task' ? `${job.from}: ${job.text.slice(0, 120)}` : 'no task'
  )
  await typed()
  await shoot('demo-working')
  // A quick Web Designer may already be asking for approval.
  if ((await current()) === 'demo-working') await read('demo-working', 30_000)
  await read('demo-approve', 180_000)
  const asked = (await snap()).agents.find((a) => a.agent.id === demo?.agent.id)?.permission
  check('The demo asks for approval', !!asked, `${asked?.toolName} ${asked?.input.file_path}`)
  const framing = (await page.textContent('.approval .ceo-note')) ?? ''
  check(
    "The approval carries the CEO's framing",
    /job I gave them/.test(framing) && /create index\.html/.test(framing),
    framing
  )
  check('The map keeps its own YES/NO out of the tour', !(await page.$('.cam-screen .gb-menu')))
  await shoot('demo-approve')
  // Allow is on screen and clickable as it is (page.click would scroll it into view itself).
  const allowShown = await page.evaluate(() => {
    const b = document.querySelector('.approval button.primary')
    const r = b?.getBoundingClientRect()
    const hit = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return !!hit && !!b?.contains(hit)
  })
  check('Allow is on screen without scrolling', allowShown)
  await page.click('.approval button.primary')
  check('Approved from the Comms panel', true)

  // Usually a few seconds; screenshot it if it's still there.
  const after = await Promise.race([
    waitStep('demo-finishing', 20_000).then(() => 'finishing'),
    waitStep('demo-result', 20_000).then(() => 'result')
  ]).catch(() => 'none')
  if (after === 'finishing' && (await current()) === 'demo-finishing') {
    await typed()
    await shoot('demo-finishing')
  }
  await read('demo-result', 180_000)
  const step = await current()
  check('Demo reached the result', step === 'demo-result', String(step))
  const html = existsSync(join(siteDir, 'index.html'))
    ? readFileSync(join(siteDir, 'index.html'), 'utf8')
    : ''
  check('index.html has the name', html.includes(NAME), `${html.length} bytes`)
  // The CEO is woken with the result and reports to the Owner in its own chat.
  const reported = await page
    .waitForFunction(
      async () => {
        const s = await window.api.snapshot()
        const ceo = s.agents.find((a) => a.agent.id === 'ceo')
        if (!ceo) return false
        const wake = ceo.log.findIndex((e) => e.kind === 'task' && /reported back/.test(e.text))
        return wake >= 0 && !ceo.agent.running && ceo.log.slice(wake).some((e) => e.kind === 'text')
      },
      undefined,
      { timeout: 90_000, polling: 1000 }
    )
    .then(() => true)
    .catch(() => false)
  const ceoAfter = (await snap()).agents.find((a) => a.agent.id === 'ceo')
  const report = [...(ceoAfter?.log ?? [])].reverse().find((e) => e.kind === 'text')
  check(
    'The CEO woke up and reported the result',
    reported && !!report,
    report?.kind === 'text' ? report.text.slice(0, 160) : 'no report'
  )
  check(
    "The CEO's note names the finished delegation",
    // Woken CEO: the note rides in its prompt and the feed shows "X reported back"; if the wake
    // failed, the note is a board line instead.
    (ceoAfter?.log ?? []).some(
      (e) =>
        'text' in e &&
        typeof e.text === 'string' &&
        /reported back|finished the task you delegated/.test(e.text)
    )
  )
  const spend = (await snap()).agents.map(
    (a) => `${a.agent.name} $${a.usage.today.costUsd.toFixed(3)}`
  )
  console.log(`  spend (SDK estimate): ${spend.join(', ')}`)
  await page.waitForTimeout(400)
  await shoot('demo-result')
  await choose('Open my website')
  await read('demo-opened')
  const opened = await app.evaluate(
    () => (globalThis as unknown as { __opened: string[] }).__opened
  )
  check(
    'Open my website opens index.html only',
    opened.length === 1 && opened[0] === join(siteDir, 'index.html'),
    opened.join()
  )
  await shoot('demo-opened')
  await page.keyboard.press('z')

  await read('demo-review')
  await page.waitForSelector('.review-diff')
  await shoot('demo-review')
  await page.keyboard.press('z')
  await read('demo-commit')
  const message = await page.inputValue('.review-actions input')
  check('Commit message is suggested', message === `Add ${NAME}'s first website`, message)
  await shoot('demo-commit')
  await page.click('.review-actions button:text-is("Save a checkpoint")')
  await read('demo-committed', 30_000)
  const subject = execFileSync('git', ['-C', siteDir, 'log', '-1', '--format=%s']).toString().trim()
  check('Committed in the demo folder', subject === message, subject)
  await shoot('demo-committed')
  await page.keyboard.press('z')

  for (const id of rest) await beat(id)
  await read('wrapup')
  await shoot('wrapup')
  await choose('Keep Web Designer')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  const t = tourFile()
  check('Finished tour is saved', t.done && t.step === null, JSON.stringify(t))
  check(
    'Web Designer kept',
    (await snap()).agents.some((a) => a.agent.name === 'Web Designer')
  )

  await page.click('button[aria-label="Settings"]')
  await page.waitForSelector('.settings-pop button:text-is("Take the tour")')
  check('Settings offers the tour', true)
  await shoot('settings')
  await quit()
}

async function fail(): Promise<void> {
  await launch()
  await waitStep('welcome')
  await basics()
  await demoForm()
  await read('demo-failed', 60_000)
  check('Signed out: the CEO explains', /not signed in/i.test(said), said)
  await shoot('fail-signed-out')

  // Back on the real login (API keys never reach Claude, so a bad key can't stand in for a
  // failure any more); a model Claude doesn't have makes the CEO's own turn fail, free of
  // charge, before anything is delegated.
  await app.evaluate(() => {
    delete process.env.CLAUDE_CONFIG_DIR
  })
  await page.evaluate(() =>
    (
      window as unknown as { api: { updateAgent: (id: string, patch: unknown) => Promise<void> } }
    ).api.updateAgent('ceo', { model: 'claude-no-such-model' })
  )
  await choose('Try again')
  await read('demo-send', 60_000)
  await page.click('.composer button[type="submit"]')
  await read('demo-delegating')
  await read('demo-failed', 120_000)
  check("Task failure: the CEO explains its own turn's failure", /try again/i.test(said), said)
  const log = (await snap()).agents.find((a) => a.agent.id === 'ceo')?.log ?? []
  const result = log.find((e) => e.kind === 'result')
  check(
    "The CEO's failed turn is shown as failed",
    result?.kind === 'result' && !result.result.ok,
    result?.kind === 'result' ? result.result.text : 'no result'
  )
  check(
    'Web Designer got no task',
    !((await snap()).agents.find((a) => a.agent.name === 'Web Designer')?.log ?? []).some(
      (e) => e.kind === 'task'
    )
  )
  check(
    'Task failure: Try again and Skip offered',
    !!(await page.$('.tour-menu button:text-is("Try again")'))
  )
  await shoot('fail-task')
  await choose('Skip the demo')

  await read('approvals')
  await page.keyboard.press('z')
  await read('config')
  // Escape asks first; Enter on the prompt's first choice leaves.
  await page.keyboard.press('Escape')
  await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
  check('Escape asks before leaving', (await current()) === 'config')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  let t = tourFile()
  check('Leaving remembers the step', t.done && t.step === 'config', JSON.stringify(t))

  await page.click('button[aria-label="Settings"]')
  await page.click('.settings-pop button:text-is("Resume where I left off")')
  await read('config')
  check('Resumes where it left off', (await current()) === 'config')
  await page.keyboard.press('z')
  for (const id of rest.slice(rest.indexOf('config') + 1)) await beat(id)
  await read('wrapup')
  await shoot('wrapup')
  await choose('Remove Web Designer')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  await page.waitForTimeout(500)
  check(
    'Remove takes the Web Designer off the crew',
    !(await snap()).agents.some((a) => a.agent.name === 'Web Designer')
  )
  t = tourFile()
  check('Finished after resuming', t.done && t.step === null)
  await quit()

  await launch()
  await page.waitForTimeout(2500)
  check('No tour on the next start', !(await page.$('.tour-layer')))
  await quit()
}

async function replay(): Promise<void> {
  await launch()
  await page.waitForTimeout(1500)
  check('A finished-once tour does not start by itself', !(await page.$('.tour-layer')))
  await page.click('button[aria-label="Settings"]')
  await page.click('.settings-pop button:text-is("Resume where I left off")')
  // A demo step resumes at the nearest safe point: the website, since it exists.
  await read('demo-result')
  check('Resuming a demo step lands on the website', (await current()) === 'demo-result')
  await shoot('demo-result')
  await choose('Show the folder')
  await page.waitForTimeout(300)
  const shown = await app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)
  check(
    'Show the folder reveals index.html',
    shown[0] === join(siteDir, 'index.html'),
    shown.join()
  )
  await choose('Next')
  await read('demo-review')
  await page.waitForSelector('.review-diff')
  const ring = await page.evaluate(() => {
    const r = document.querySelector('.tour-ring')!.getBoundingClientRect()
    const m = document.querySelector('.review-modal')!.getBoundingClientRect()
    return { ring: r.bottom, modal: m.bottom }
  })
  check('Ring stays inside the dialog', ring.ring <= ring.modal + 8, JSON.stringify(ring))
  await shoot('demo-review')
  await page.keyboard.press('z')
  await read('demo-commit')
  await shoot('demo-commit')
  await page.click('.review-actions button:text-is("Save a checkpoint")')
  await read('demo-committed', 30_000)
  const subject = execFileSync('git', ['-C', siteDir, 'log', '-1', '--format=%s']).toString().trim()
  check('Committed again', subject === `Add ${NAME}'s first website`, subject)
  await shoot('demo-committed')
  await page.keyboard.press('z')
  for (const id of rest) await beat(id)
  await read('wrapup')
  await shoot('wrapup')
  await choose('Keep Web Designer')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  await quit()
}

// The tour's Settings entry: pick up the saved step.
async function resumeTour(): Promise<void> {
  await page.click('button[aria-label="Settings"]')
  await page.click('.settings-pop button:text-is("Resume where I left off")')
}

async function misuse(): Promise<void> {
  await launch()
  await read('welcome')
  await choose('Show me around')
  await beat('map')
  await read('camera')
  // Quitting (or a crash, or a reload) mid-tour: the tour comes back where it was.
  await quit()
  await launch()
  const back = await waitStep('camera', 5000)
    .then(() => true)
    .catch(() => false)
  check('An unfinished tour comes back after a restart', back, String(await current()))
  if (!back) {
    await resumeTour()
    await waitStep('camera')
  }
  await read('camera')
  await page.keyboard.press('z')
  await read('roster')
  await page.click('.crew-row[data-agent="designer"]')
  for (const id of ['comms', 'ceo-comms', 'effort']) await beat(id)
  await read('demo-intro')
  await choose('Skip the demo')
  await beat('approvals')

  // The smallest window: what a step talks about is scrolled into view.
  await page.setViewportSize({ width: 1180, height: 680 })
  const shown = async (labels: string[]): Promise<string[]> =>
    page.evaluate((labels) => {
      const out: string[] = []
      for (const label of labels) {
        const el = document.querySelector(`.config-card[data-section^="${label}"]`)
        const box = document.querySelector('.config-scroll')?.getBoundingClientRect()
        const r = el?.getBoundingClientRect()
        if (!r || !box || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(label)
      }
      return out
    }, labels)
  await read('config')
  await page.keyboard.press('z')
  await read('config-access')
  await page.waitForTimeout(400)
  let hidden = await shown(['Access', 'Budget'])
  check('Small window: Access and Budget are in view', !hidden.length, hidden.join())
  await page.keyboard.press('z')
  await read('config-rules')
  await page.waitForTimeout(400)
  hidden = await shown(['Approval rules', 'Hand-offs'])
  check('Small window: Approval rules and Hand-offs are in view', !hidden.length, hidden.join())
  await shoot('misuse-small-config-rules')
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] })

  // "Finish here" goes straight to the wrap-up and takes the rest off the count; Back and
  // "Show me the rest" walk it after all.
  const count = (): Promise<string> =>
    page.evaluate(() => document.querySelector('.tour-progress')?.textContent ?? '')
  await page.keyboard.press('z')
  for (const id of rest.slice(rest.indexOf('briefing'), rest.indexOf('extras'))) await beat(id)
  await read('extras')
  await choose('Finish here')
  await read('wrapup')
  const [at, of] = (await count()).split('· ')[1].split('/')
  check('Finish here: the wrap-up is the last step counted', at === of, await count())
  await page.click('.tour-bar-inner button:text-is("Back")')
  for (const id of rest.slice(rest.indexOf('extras'))) await beat(id)
  await read('wrapup')
  check('The rest ends at the wrap-up', (await current()) === 'wrapup')
  const extras = rest.length - rest.indexOf('extras') - 1
  check(
    'The whole tour is counted again',
    (await count()).endsWith(`/${Number(of) + extras}`),
    await count()
  )

  // Leaving on purpose: the tour stays closed after a restart.
  await page.keyboard.press('Escape')
  await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  await quit()
  await launch()
  await page.waitForTimeout(2500)
  check('A tour left on purpose stays closed after a restart', !(await page.$('.tour-layer')))

  // A demo set up without Claude: the Web Designer and its folder, and the user's answers.
  const demo = await page.evaluate(() => window.api.tour.prepareDemo())
  await page.evaluate(
    (answers) => window.api.tour.save({ done: true, step: 'demo-send', answers }),
    { name: NAME, bio: BIO, colour: 'teal' }
  )
  await quit()
  await launch()
  // Leaving puts the CEO's Effort back to Default (the demo set it to Low).
  await resumeTour()
  await read('demo-send')
  await page.click('.tour-bar-inner button:text-is("Skip tour")')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
  await page.waitForTimeout(300)
  const effort = await page.inputValue('.composer label:has-text("Effort") select')
  check("After the tour the CEO's Effort is Default", effort === '', effort)
  // Only Send can be pressed: Add to to-do would take the request away and leave Send greyed out.
  await resumeTour()
  await read('demo-send')
  const todo = await page.locator('.composer button:text-is("Add to to-do")').boundingBox()
  if (todo) await page.mouse.click(todo.x + todo.width / 2, todo.y + todo.height / 2)
  await page.waitForTimeout(400)
  const draft = await page.inputValue('.composer textarea')
  check('Ask the CEO: the request stays in the box', draft.includes(NAME), draft.slice(0, 60))
  const todos = (await snap()).todos.length
  check('Ask the CEO: nothing went on the to-do list', todos === 0, `${todos} item(s)`)

  // Review & land on a website written by hand.
  writeFileSync(join(demo.dir, 'index.html'), `<h1>${NAME}</h1>\n`)
  await page.evaluate(() => window.api.tour.save({ done: true, step: 'demo-result' }))
  await quit()
  await launch()
  await resumeTour()
  await read('demo-result')
  await choose('Next')
  await read('demo-review')
  await page.waitForSelector('.review-diff')
  // Escape asks to leave, and only that: the step stays, and a second Escape says no.
  await page.keyboard.press('Escape')
  await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
  check('Escape on Review asks without moving on', (await current()) === 'demo-review')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('A second Escape on Review stays', (await current()) === 'demo-review')
  await read('demo-review')
  await page.keyboard.press('z')
  await read('demo-commit')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
  check('Escape on the checkpoint step does not skip it', (await current()) === 'demo-commit')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  const after = await current()
  check('Escape never says Saved when nothing was saved', after === 'demo-commit', String(after))
  const status = execFileSync('git', ['-C', siteDir, 'status', '--porcelain']).toString()
  check('The website is still not committed', status.includes('index.html'), status.trim())

  // With the Web Designer on the crew, the rest of the tour is shown on them.
  await page.click('.review-actions button:text-is("Save a checkpoint")')
  await read('demo-committed', 30_000)
  await page.keyboard.press('z')
  for (const id of rest) await beat(id)
  await read('wrapup')
  check(
    'After the demo the whole tour reaches the wrap-up',
    !!(await page.$('.tour-menu button:text-is("Keep Web Designer")'))
  )
  await quit()
}

try {
  if (mode === 'live') await live()
  else if (mode === 'replay') await replay()
  else if (mode === 'misuse') await misuse()
  else await fail()
} catch (err) {
  failures++
  console.log('FAIL  crashed —', err instanceof Error ? err.message : err)
  await page?.screenshot({ path: join(shots, 'crash.png') }).catch(() => undefined)
  await app?.close().catch(() => undefined)
}
for (const p of problems) console.log(`LAYOUT  ${p}`)
check(
  'Layout: text fits and nothing leaves the window',
  problems.length === 0,
  `${problems.length} issue(s)`
)
console.log(`\n${failures ? `${failures} failure(s)` : 'All checks passed'} · shots in ${shots}`)
process.exit(failures ? 1 : 0)

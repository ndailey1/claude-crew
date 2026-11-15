// New project, live on your Claude plan: the top bar's New project opens the dialog; Start planning
// makes the project folder (README, git) and a new crew of just the CEO and Guide (the old crew
// is saved). By default the dialog leaves the choice to the CEO, which asks first and is told
// Planning session: rounds of clickable questions (the first choice is picked each time),
// then a plan and team, with each manager's settings, as a card. SETUP=describe picks I'll
// describe it myself in the dialog: the CEO asks for a description, which the check sends,
// and sets the crew up from it without questions. Hire this team adds managers with those
// settings who work in the project folder, saves PLAN.md (and the CEO's notes as CLAUDE.md),
// and the CEO hands out first steps; switching back restores the old crew. Work is stopped once
// delegated, to keep it cheap. Throwaway userData and projects folder (CREW_PROJECTS_DIR),
// window off-screen.
//   npx electron-vite build && PROJECT_TMP=<scratch> [SETUP=describe] npx tsx scripts/project-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const describe = process.env.SETUP === 'describe'
const tmp = process.env.PROJECT_TMP
if (!tmp) throw new Error('Set PROJECT_TMP to a scratch folder; refusing to use the real crew')
const userData = join(tmp, 'userData')
const projects = join(tmp, 'projects')
const shots = join(tmp, 'shots')
rmSync(tmp, { recursive: true, force: true })
for (const d of [userData, projects, shots]) mkdirSync(d, { recursive: true })
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off', CREW_PROJECTS_DIR: projects },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow, shell }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
  // "Open folder" must not open Finder during the check.
  shell.openPath = async () => ''
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot | undefined> =>
  (await snap()).agents.find((a) => a.agent.id === id)
async function waitFor<T>(what: string, probe: () => Promise<T>, ms = 180_000): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await probe()
    if (v) return v
    await page.waitForTimeout(1000)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}

const before = await snap()
const oldCrew = before.crews.active
const oldNames = before.agents.map((a) => a.agent.name).sort()

// ---- The dialog ----
await page.click('button.new-project-button:has-text("New project")')
await page.waitForSelector('[role="dialog"][aria-label="New project"]')
await page.waitForFunction(
  () =>
    document.querySelector('.new-project-where:not(.bring-in-row) .mono')?.textContent?.trim() !==
    '…'
)
check(
  'New opens the New project dialog with the projects folder filled in',
  (await page.textContent('.new-project-where:not(.bring-in-row) .mono'))?.trim() === projects,
  (await page.textContent('.new-project-where:not(.bring-in-row) .mono')) ?? ''
)
const start = page.locator('button:text-is("Start planning")')
check('Start planning waits for a name and an idea', await start.isDisabled())
await page.fill('.new-project input', 'Lemonade Stand')
await page.fill(
  '.new-project textarea',
  "A one-page website for my kids' lemonade stand: the price, our hours on Saturday, and a cheerful picture made of emoji. Keep it tiny."
)
if (describe) await page.click('.setup-choice label:has-text("describe it myself")')
await page.screenshot({ path: join(shots, '1-dialog.png') })
await start.click()
await page.waitForSelector('[role="dialog"][aria-label="New project"]', {
  state: 'detached',
  timeout: 30_000
})

const after = await snap()
const dir = after.project?.dir ?? ''
check(
  'a new crew took over and the old one is saved',
  after.crews.active !== oldCrew && after.crews.crews.length === 2
)
check(
  'the new crew is just the CEO and Guide',
  after.agents
    .map((a) => a.agent.id)
    .sort()
    .join(',') === 'ceo,guide',
  after.agents.map((a) => a.agent.id).join(',')
)
check('the project folder was made with its README', existsSync(join(dir, 'README.md')), dir)
const gitOk = (() => {
  try {
    return (
      execFileSync('git', ['-C', dir, 'log', '--oneline'], { encoding: 'utf8' }).trim().length > 0
    )
  } catch {
    return false
  }
})()
check('the folder is a git repository with a first commit', gitOk)
check('the project is in planning', after.project?.stage === 'planning' && !after.project.plan)

// ---- Setting up: the CEO's questions (or the Owner's description), then the plan card ----
let answered = 0
let rounds = 0
let offered = ''
const description =
  'Two pages: the stand itself (price 50 cents, open Saturdays 10 to 2) and a thank-you page. ' +
  'Bright and silly, for kids. Done when it works on a phone. Spend as little as possible: one ' +
  'builder on Haiku is plenty, with a tester who only reads.'
if (describe) {
  const asked = await waitFor(
    'the CEO to ask for a description',
    async () => {
      const ceo = await agentOf('ceo')
      if (ceo?.permissions.some((p) => p.toolName === 'AskUserQuestion')) return 'question'
      return ceo && !ceo.agent.running && ceo.log.some((e) => e.kind === 'text') ? 'text' : null
    },
    120_000
  )
  check('the CEO asks for a description, not questions', asked === 'text', String(asked))
  await page.evaluate((text) => window.api.run('ceo', text), description)
}
const plan = await waitFor(
  'the CEO to propose a plan',
  async () => {
    const ceo = await agentOf('ceo')
    const q = ceo?.permissions.find((p) => p.toolName === 'AskUserQuestion')
    if (q) {
      const questions = q.input.questions as { question: string; options: { label: string }[] }[]
      // The first choice, but the path asked about is the Planning session, and stopping early
      // only once three rounds were answered.
      const pick = (x: (typeof questions)[number]): string =>
        (
          x.options.find((o) => /planning session/i.test(o.label)) ??
          x.options.find((o) => rounds >= 3 || !/enough/i.test(o.label)) ??
          x.options[0]
        ).label
      const answers = Object.fromEntries(questions.map((x) => [x.question, pick(x)]))
      if (!rounds) offered = questions[0].options.map((o) => o.label).join(' / ')
      console.log(
        `  (answering ${questions.length} question(s): ${Object.values(answers).join(' / ')})`
      )
      answered += questions.length
      rounds++
      await page.evaluate(({ id, answers }) => window.api.answer('ceo', id, answers), {
        id: q.id,
        answers
      })
    }
    return (await snap()).project?.plan ?? null
  },
  600_000
)
if (describe) check('no questions after the description', answered === 0, `${answered}`)
else {
  check(
    'the CEO first offers a planning session or a description',
    /planning/i.test(offered) && /describe/i.test(offered),
    offered
  )
  check(
    'the planning session asks several rounds of questions',
    rounds >= 3 && answered >= 6,
    `${rounds} round(s), ${answered} question(s)`
  )
}
check(
  'the CEO proposed a plan and one to five managers',
  !!plan && plan.summary.length > 20 && plan.managers.length >= 1 && plan.managers.length <= 5,
  plan ? `${plan.managers.map((m) => `${m.name} (${m.role})`).join(', ')}` : ''
)
check(
  "the plan carries the CEO's settings for each manager",
  !!plan && plan.managers.every((m) => m.instructions.length > 0) && plan.notes.length > 0,
  plan
    ? plan.managers
        .map(
          (m) =>
            `${m.name}: ${m.personality}, ${m.model ?? 'usual'}, staff ${m.staff.length}, caps ${JSON.stringify(m.caps)}`
        )
        .join('; ')
    : ''
)
if (describe)
  check(
    'it follows the description (Haiku, a read-only tester)',
    !!plan?.managers.some((m) => m.model === 'haiku') &&
      !!plan?.managers.some((m) => m.staff.some((s) => s.readOnly))
  )
// Let the CEO finish its turn (it tells the Owner to look at the card).
await waitFor(
  'the CEO to finish its turn',
  async () => !(await agentOf('ceo'))?.agent.running,
  120_000
)
await page.click('.crew-row:has-text("CEO")').catch(() => undefined)
await page.waitForSelector('.project-card', { timeout: 10_000 }).catch(() => undefined)
check('the plan shows as a card above the CEO chat', await page.isVisible('.project-card'))
await page.screenshot({ path: join(shots, '2-plan-card.png') })
check('nobody was hired before the Owner said so', (await snap()).agents.length === 2)

// ---- Hire ----
await page.click('.project-card button.primary')
const hired = await waitFor(
  'the team to be hired',
  async () => ((await snap()).project?.stage === 'hired' ? await snap() : null),
  30_000
)
const managers = hired?.agents.filter((a) => !['ceo', 'guide'].includes(a.agent.id)) ?? []
check(
  'Hire adds the proposed managers',
  managers.length === (plan?.managers.length ?? -1),
  managers.map((m) => m.agent.name).join(', ')
)
check(
  'every manager has their own worktree of the project',
  managers.length > 0 &&
    managers.every(
      (m) =>
        m.agent.workdir !== dir &&
        existsSync(m.agent.workdir) &&
        samePath(m.settings.repo ?? '', dir)
    )
)
check(
  'each manager got the settings on the card',
  !!plan &&
    plan.managers.every((m) => {
      const a = managers.find((x) => x.agent.name === m.name)?.settings
      return (
        !!a &&
        a.instructions.includes(m.instructions) &&
        a.personality === m.personality &&
        a.model === m.model &&
        a.staff.map((s) => s.name).join() === m.staff.map((s) => s.name).join()
      )
    })
)
check('PLAN.md is saved in the project', existsSync(join(dir, 'PLAN.md')))
check(
  "the CEO's project notes are its CLAUDE.md",
  readFileSync(join(dir, 'CLAUDE.md'), 'utf8').trim() === plan?.notes.trim()
)
const planCommitted = (() => {
  try {
    return execFileSync('git', ['-C', dir, 'log', '--oneline'], { encoding: 'utf8' }).includes(
      'plan'
    )
  } catch {
    return false
  }
})()
check('and committed', planCommitted)
check('the card is gone after hiring', !(await page.isVisible('.project-card')))
const delegated = await waitFor(
  'the CEO to hand out first steps',
  async () => {
    const s = await snap()
    return s.agents.some(
      (a) =>
        !['ceo', 'guide'].includes(a.agent.id) &&
        (a.agent.running || a.agent.queued > 0 || a.log.some((e) => e.kind === 'task'))
    )
  },
  180_000
)
check('the CEO hands out the first steps', !!delegated)
await page.waitForTimeout(3000)
await page.screenshot({ path: join(shots, '3-hired.png') })

// Stop everyone to keep the check cheap (Stop keeps a queue on hold, so clear it first, and
// repeat until all are idle), then switch back.
await waitFor(
  'everyone to stop',
  async () => {
    const s = await snap()
    for (const a of s.agents)
      if (a.agent.running || a.agent.queued) {
        await page.evaluate((id) => window.api.clearQueue(id), a.agent.id)
        await page.evaluate((id) => window.api.stop(id), a.agent.id)
      }
    await page.waitForTimeout(1500)
    return (await snap()).agents.every((a) => !a.agent.running && !a.agent.queued)
  },
  120_000
)
await page.evaluate((id) => window.api.crews.switch(id), oldCrew)
const back = await snap()
check(
  'switching back restores the old crew',
  back.crews.active === oldCrew &&
    back.agents
      .map((a) => a.agent.name)
      .sort()
      .join() === oldNames.join() &&
    back.project === null
)
check(
  'no project folder outside the scratch area',
  readdirSync(projects).length === 1,
  readdirSync(projects).join(',')
)
console.log(
  `  plan: ${readFileSync(join(dir, 'PLAN.md'), 'utf8').split('\n').slice(0, 12).join(' | ')}`
)

await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)

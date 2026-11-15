// Import, live on your Claude plan: Claude reads a clone of this repo and drafts a crew, which the
// dialog hands to the CEO of a new crew. By default the dialog picks Planning session: the CEO
// asks rounds of clickable questions (the first choice is picked each time). SETUP=describe
// picks I'll describe it myself: the CEO asks for a description, which the check sends. Either
// way the CEO proposes the crew, with each manager's settings and the repo paths they own, as
// a card; Hire this team gives each manager a worktree with those settings, leaves the repo's
// own files alone, and the CEO hands out nothing until told. Throwaway userData (SCRIPT_TMP),
// the clone in sandbox/import-test, screenshots in SHOTS.
//   npx electron-vite build && [SETUP=describe] npx tsx scripts/import-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const describe = process.env.SETUP === 'describe'
const shots = process.env.SHOTS ?? resolve('sandbox/shots')
mkdirSync(shots, { recursive: true })
const repo = resolve('sandbox/import-test')
rmSync(repo, { recursive: true, force: true })
execFileSync('git', ['clone', '-q', '--local', resolve('.'), repo])
const head = (): string => execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim()
const startHead = head()

// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/import-check')
rmSync(scratch, { recursive: true, force: true })
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${scratch}`
  ]
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow, dialog }, path) => {
  BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)
  dialog.showOpenDialog = (async () => ({
    canceled: false,
    filePaths: [path]
  })) as typeof dialog.showOpenDialog
}, repo)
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
async function waitFor<T>(what: string, probe: () => Promise<T>, ms: number): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await probe()
    if (v) return v
    await page.waitForTimeout(1000)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}
const oldCrew = (await snap()).crews.active

// ---- The dialog: read the folder, then hand the draft to the CEO ----
await page.click('.head-actions button:has-text("Import")')
await page.click('.import-modal button:has-text("Choose folder")')
await page.click('.import-modal button:has-text("Read the folder")')
const drafted = await waitFor(
  'the folder to be read',
  async () =>
    (await page.locator('.import-modal .project-card-team li').count()) ||
    (await page.locator('.import-modal .import-error').count()) === 1,
  360_000
)
check(
  'the folder is read and its draft crew listed',
  typeof drafted === 'number',
  (await page
    .locator('.import-modal .project-card-team')
    .innerText()
    .catch(() => '')) ||
    (await page
      .locator('.import-modal .import-error')
      .innerText()
      .catch(() => ''))
)
check(
  'the dialog offers both ways to set up',
  (await page.locator('.setup-choice label').count()) === 3
)
await page.click(
  `.setup-choice label:has-text("${describe ? 'describe it myself' : 'Planning session'}")`
)
await page.check('.import-mode label:has-text("Start a new crew") input')
await page.screenshot({ path: `${shots}/i1-draft.png` })
await page.click('.import-modal button:has-text("Hand it to your CEO")')
await page.waitForSelector('.import-modal', { state: 'detached', timeout: 30_000 })

const after = await snap()
check(
  'a new crew of just the CEO and Guide takes it over',
  after.crews.active !== oldCrew &&
    after.agents
      .map((a) => a.agent.id)
      .sort()
      .join() === 'ceo,guide'
)
check(
  'the project is the imported repo, being set up',
  after.project?.imported === true &&
    after.project.stage === 'planning' &&
    after.project.dir === repo,
  JSON.stringify(after.project)
)

// ---- Setting up with the CEO ----
let answered = 0
let rounds = 0
if (describe) {
  const asked = await waitFor(
    'the CEO to ask for a description',
    async () => {
      const ceo = await agentOf('ceo')
      if (ceo?.permissions.some((p) => p.toolName === 'AskUserQuestion')) return 'question'
      return ceo && !ceo.agent.running && ceo.log.some((e) => e.kind === 'text') ? 'text' : null
    },
    180_000
  )
  check('the CEO asks for a description, not questions', asked === 'text', String(asked))
  await page.evaluate(
    (text) => window.api.run('ceo', text),
    'Two managers at most: one for the app code, one for the checks in scripts/. Both on ' +
      'Sonnet, terse, with a read-only reviewer under the app manager.'
  )
}
const plan = await waitFor(
  'the CEO to propose the crew',
  async () => {
    const ceo = await agentOf('ceo')
    const q = ceo?.permissions.find((p) => p.toolName === 'AskUserQuestion')
    if (q) {
      const questions = q.input.questions as { question: string; options: { label: string }[] }[]
      const pick = (x: (typeof questions)[number]): string =>
        (x.options.find((o) => rounds >= 3 || !/enough/i.test(o.label)) ?? x.options[0]).label
      const answers = Object.fromEntries(questions.map((x) => [x.question, pick(x)]))
      console.log(`  (answering: ${Object.values(answers).join(' / ')})`)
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
else
  check(
    'the planning session asks several rounds of questions',
    rounds >= 3,
    `${rounds} round(s), ${answered} question(s)`
  )
check(
  'the CEO proposes managers who own parts of the repo, with their settings',
  !!plan &&
    plan.managers.length > 0 &&
    plan.managers.some((m) => m.scope.length > 0) &&
    plan.managers.every((m) => m.instructions.length > 0),
  plan
    ? plan.managers
        .map(
          (m) =>
            `${m.name} [${m.scope.join(' ')}] ${m.personality}, ${m.model ?? 'usual'}, staff ${m.staff.length}`
        )
        .join('; ')
    : ''
)
if (describe)
  check(
    'it follows the description (two at most, a read-only reviewer)',
    !!plan &&
      plan.managers.length <= 2 &&
      plan.managers.some((m) => m.staff.some((s) => s.readOnly))
  )
await waitFor(
  'the CEO to finish its turn',
  async () => !(await agentOf('ceo'))?.agent.running,
  120_000
)
await page.waitForSelector('.project-card', { timeout: 10_000 }).catch(() => undefined)
check('the crew shows as a card above the CEO chat', await page.isVisible('.project-card'))
check('nobody was hired before the Owner said so', (await snap()).agents.length === 2)
await page.screenshot({ path: `${shots}/i2-card.png` })

// ---- Hire ----
await page.click('.project-card button.primary')
const hired = await waitFor(
  'the crew to be hired',
  async () => ((await snap()).project?.stage === 'hired' ? await snap() : null),
  120_000
)
const managers = hired?.agents.filter((a) => !['ceo', 'guide'].includes(a.agent.id)) ?? []
const worktrees = execFileSync('git', ['-C', repo, 'worktree', 'list']).toString()
check(
  'every manager has a worktree of the repo with the settings on the card',
  !!plan &&
    managers.length === plan.managers.length &&
    plan.managers.every((m) => {
      const a = managers.find((x) => x.agent.name === m.name)
      return (
        !!a &&
        worktrees.includes(a.agent.workdir) &&
        a.settings.instructions.includes(m.instructions) &&
        a.settings.personality === m.personality &&
        a.settings.model === m.model &&
        a.settings.staff.length === m.staff.length
      )
    }),
  managers.map((m) => m.agent.name).join(', ')
)
check(
  "the repo's own files are left alone",
  head() === startHead &&
    !execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim()
)
await waitFor(
  'the CEO to finish its turn',
  async () => !(await agentOf('ceo'))?.agent.running,
  120_000
)
check(
  'the CEO hands out nothing until the Owner says so',
  (await snap()).agents.every(
    (a) => ['ceo', 'guide'].includes(a.agent.id) || (!a.agent.running && !a.agent.queued)
  )
)
await page.screenshot({ path: `${shots}/i3-hired.png` })

for (const a of (await snap()).agents)
  await page.evaluate((id) => window.api.dropWorktree(id), a.agent.id).catch(() => undefined)
await app.close()
rmSync(repo, { recursive: true, force: true })
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)

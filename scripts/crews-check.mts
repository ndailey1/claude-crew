// Several crews, end to end and without any Claude calls (repo analysis is stubbed with a fixed
// proposal): an old single-crew userData moves into its crew's own folder (and gets its CEO
// agent, with the rest of its roster untouched); importing project A and then project B as new
// crews keeps each crew's roster, staff, settings, sessions, layout and board, each in its own
// folder; switching back finds them as they were, after a restart too; ids stay unique across
// crews; removing a crew keeps its worktrees (and clean-up finds them); a switch cut short by a
// crash in a version that ran one crew at a time is finished on the next start.
// With LIVE=1, one tiny question for Guide (Haiku, on your Claude plan) checks that a crew keeps
// working while another is on screen, and that its work shows only in its own crew.
// Runs in a scratch folder (userData, two throwaway git repos, agent folders) with the window
// moved off-screen. Usage: CREWS_TMP=<scratch dir> [LIVE=1] npx tsx scripts/crews-check.mts
// (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot, OrgProposal, OrphanItem } from '../src/shared/types'

const tmp = process.env.CREWS_TMP
if (!tmp) throw new Error('Set CREWS_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'crews-check')
const userData = join(root, 'userData')
const shots = process.env.SHOTS ?? join(root, 'shots')
const mainJs = resolve('out/main/index.js')
rmSync(root, { recursive: true, force: true })
for (const dir of [userData, shots]) mkdirSync(dir, { recursive: true })

let failed = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures
const readJson = (path: string): any => JSON.parse(readFileSync(path, 'utf8'))
const writeJson = (path: string, value: unknown): void =>
  writeFileSync(path, JSON.stringify(value, null, 2))
const CREW_FILES = [
  'crew.json',
  'layout.json',
  'sessions.json',
  'board.json',
  'briefing.json',
  'runtime.json'
]
// A crew's own file (see src/main/crews.ts).
const crewFile = (id: string, name: string): string => join(userData, 'crews', id, name)
const looseFiles = (): string[] => CREW_FILES.filter((f) => existsSync(join(userData, f)))

// ---- Two throwaway repos ----
function makeRepo(name: string): string {
  const dir = join(root, name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  writeFileSync(join(dir, 'README.md'), `# ${name}\n`)
  writeFileSync(join(dir, 'src', 'index.ts'), 'export {}\n')
  const git = (...args: string[]): void => void execFileSync('git', ['-C', dir, ...args])
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'crews-check@example.com')
  git('config', 'user.name', 'Crews Check')
  git('add', '-A')
  git('commit', '-q', '-m', 'First commit')
  return dir
}
const alpha = makeRepo('alpha')
const beta = makeRepo('beta')
const worktrees = (repo: string): string =>
  execFileSync('git', ['-C', repo, 'worktree', 'list']).toString()

const manager = (
  name: string,
  role: string,
  team: string,
  staff: OrgProposal['managers'][number]['staff'] = []
): OrgProposal['managers'][number] => ({
  name,
  role,
  team: team as OrgProposal['managers'][number]['team'],
  purpose: `${role} work`,
  scope: ['src'],
  instructions: '',
  staff
})
const proposals: Record<string, OrgProposal> = {
  alpha: {
    project: 'Alpha App',
    summary: 'A tiny app.',
    managers: [
      manager('Ada', 'Frontend lead', 'engineering', [
        { name: 'Pixel', role: 'CSS helper', instructions: 'Style things', readOnly: false }
      ]),
      manager('Bo', 'Docs writer', 'product')
    ]
  },
  beta: {
    project: 'Beta Service',
    summary: 'A tiny service.',
    // Another "Ada": ids must stay unique across crews.
    managers: [
      manager('Ada', 'Backend lead', 'engineering', [
        { name: 'Dee', role: 'Tester', instructions: 'Run the tests', readOnly: true }
      ]),
      manager('Cy', 'Ops', 'ops')
    ]
  }
}

// ---- An old single-crew userData (no crews.json) with some history ----
const now = Date.now()
const oldAgent = (id: string, name: string, team: string, accent: number): object => ({
  id,
  name,
  role: `${name} role`,
  team,
  accent,
  look: accent === 0 ? 'headphones' : 'glasses',
  instructions: `Old ${name} instructions`,
  purpose: `Old ${name} purpose`,
  model: null,
  access: 'default',
  blockedTools: [],
  personality: 'balanced',
  repo: null,
  staff: [],
  workdir: join(root, 'workspaces', id)
})
const oldCrew = [
  oldAgent('engineer', 'Eng', 'engineering', 0),
  oldAgent('researcher', 'Res', 'research', 1)
]
const storedSession = (sessionId: string, task: string, queued: string): object => ({
  sessionId,
  model: 'claude-haiku-5-5',
  log: [
    { kind: 'task', ts: now - 60_000, text: task },
    {
      kind: 'result',
      ts: now - 30_000,
      result: { ok: true, text: `Done: ${task}`, turns: 3, costUsd: 0.01, durationMs: 9000 }
    }
  ],
  queue: [{ prompt: queued, source: 'ceo' }],
  current: null,
  paused: 'Queue paused',
  totals: null
})
const post = (agentId: string, agentName: string, summary: string): object => ({
  agentId,
  agentName,
  summary,
  files: [],
  branch: null,
  pr: null,
  ts: now
})
writeJson(join(userData, 'crew.json'), oldCrew)
writeJson(join(userData, 'sessions.json'), {
  engineer: storedSession('sess-old', 'Old task from before', 'Old queued task')
})
writeJson(join(userData, 'board.json'), {
  claims: [],
  posts: [post('engineer', 'Eng', 'Old post')],
  touches: [],
  branches: {},
  conflicts: []
})
writeJson(join(userData, 'briefing.json'), {
  id: 'brief-old',
  startedAt: now - 5000,
  finishedAt: now - 1000,
  updates: []
})
writeJson(join(userData, 'runtime.json'), {
  away: { on: false, since: null, items: [], digest: null },
  handoffs: [],
  repos: [],
  // Already moved to Auto by default (see load in crew.ts): the seeded roster stays as written.
  rev: 1
})
const seededFiles = readdirSync(userData).sort()

// ---- App helpers ----
async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [mainJs, `--user-data-dir=${userData}`], cwd: root })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setPosition(-6000, -6000)
    win.webContents.setBackgroundThrottling(false)
  })
  // No Claude calls: the repo picker and the analysis return fixed answers.
  await app.evaluate(({ dialog, ipcMain }, proposals) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [(globalThis as { nextRepo?: string }).nextRepo ?? '']
    })) as typeof dialog.showOpenDialog
    ipcMain.removeHandler('crew:analyze')
    ipcMain.handle('crew:analyze', async (_, repo: string) => proposals[repo.split('/').pop()!])
  }, proposals)
  await page.waitForSelector('.crew-switch')
  const tour = await page
    .waitForSelector('.tour-layer', { timeout: 3000 })
    .then(() => true)
    .catch(() => false)
  if (tour) {
    // Escape asks first; Enter on the prompt leaves.
    await page.keyboard.press('Escape')
    await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.tour-layer', { state: 'detached' })
  }
  return { app, page }
}

const snap = (page: Page): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const shot = (page: Page, name: string): Promise<unknown> =>
  page.screenshot({ path: join(shots, `${name}.png`) })
const pickerName = async (page: Page): Promise<string> =>
  (await page.locator('.crew-switch-name').textContent()) ?? ''
// The managers and staff, without the Owner's, the CEO's and Guide's rows.
const rosterNames = (page: Page): Promise<string[]> =>
  page
    .locator('.crew-row:not(.ceo-row):not(.owner-row):not([data-agent="guide"]) .crew-name')
    .allTextContents()
// A stored roster without the CEO and Guide the app adds to every crew.
const withoutCeo = (roster: { id: string }[]): unknown[] =>
  roster.filter((a) => a.id !== 'ceo' && a.id !== 'guide')

async function importRepo(app: ElectronApplication, page: Page, repo: string): Promise<void> {
  await app.evaluate((_, repo) => {
    ;(globalThis as { nextRepo?: string }).nextRepo = repo
  }, repo)
  await page.click('.head-actions button:has-text("Import")')
  await page.click('.import-modal button:has-text("Choose folder")')
  await page.click('.import-modal button:has-text("Read the folder")')
  await page.waitForSelector('.import-modal .project-card-team li')
  await shot(page, `import-${repo.split('/').pop()}`)
  await page.click('.import-modal button:has-text("Close")')
  // Hired straight from the draft: handing it to the CEO would call Claude.
  await page.evaluate(
    async (repo) => window.api.importOrg(await window.api.analyzeRepo(repo), repo, 'new'),
    repo
  )
}

// Opens the crew menu and runs a row's button.
async function crewAction(page: Page, crew: string, button: string): Promise<void> {
  if (!(await page.locator('.crews-pop').count())) await page.click('.crew-switch')
  await page
    .locator('.crews-item', { has: page.locator('.crews-name', { hasText: crew }) })
    .locator(`button:has-text("${button}")`)
    .click()
}

async function switchUi(page: Page, crew: string): Promise<void> {
  await crewAction(page, crew, 'Switch')
  await page.waitForFunction((name) => {
    const el = document.querySelector('.crew-switch-name')
    return el?.textContent === name && !document.querySelector('.crews-pop')
  }, crew)
}

const agentOf = (s: CrewSnapshot, name: string): CrewSnapshot['agents'][number] | undefined =>
  s.agents.find((a) => a.agent.name === name)

// The old crew as seeded: roster, session (resume id, log, paused queue), board and briefing.
async function checkOld(page: Page, label: string): Promise<void> {
  const s = await snap(page)
  const eng = agentOf(s, 'Eng')
  check(
    `${label}: old roster`,
    same(await rosterNames(page), ['Eng', 'Res']),
    await rosterNames(page)
  )
  check(`${label}: old settings`, eng?.settings.purpose === 'Old Eng purpose', eng?.settings)
  check(`${label}: old session id kept (resume)`, eng?.agent.sessionId === 'sess-old')
  check(
    `${label}: old log and paused queue`,
    eng?.log[0]?.kind === 'task' && eng.agent.queued === 1 && !!eng.agent.paused,
    eng?.agent
  )
  check(
    `${label}: old board`,
    s.board.posts.some((p) => p.summary === 'Old post')
  )
  check(`${label}: old briefing`, s.briefing?.id === 'brief-old')
}

let alphaLayout: unknown = null
async function checkAlpha(page: Page, label: string): Promise<void> {
  const s = await snap(page)
  const ada = agentOf(s, 'Ada')
  const bo = agentOf(s, 'Bo')
  check(`${label}: Alpha roster`, same(await rosterNames(page), ['Ada', 'Pixel', 'Bo']))
  check(`${label}: Alpha ids`, ada?.agent.id === 'ada' && bo?.agent.id === 'bo')
  check(
    `${label}: Ada's staff`,
    same(
      ada?.settings.staff.map((m) => m.name),
      ['Pixel']
    ),
    ada?.settings.staff
  )
  check(
    `${label}: Ada's settings`,
    ada?.settings.purpose === 'Own the UI and the docs site' &&
      ada.settings.personality === 'terse' &&
      ada.settings.model === 'haiku' &&
      ada.settings.repo === alphaRoot,
    ada?.settings
  )
  check(
    `${label}: Bo's rule`,
    bo?.policy.rules.some((r) => r.tool === 'Bash' && r.match === 'npm test'),
    bo?.policy
  )
  check(`${label}: Ada's session id kept (resume)`, ada?.agent.sessionId === 'sess-ada', ada?.agent)
  check(
    `${label}: Ada's log and paused queue`,
    ada?.log.some((e) => e.kind === 'task' && e.text === 'Build the login page') &&
      ada.agent.queued === 1 &&
      !!ada.agent.paused,
    ada?.agent
  )
  check(
    `${label}: Alpha layout`,
    !s.layout.auto && same(s.layout, alphaLayout) && s.layout.rooms[0].name === 'War Room'
  )
  check(
    `${label}: Alpha board`,
    s.board.posts.some((p) => p.summary === 'Login page done')
  )
  await page.click('.crew-row[data-agent="ada"]')
  await page.click('.tabs button:has-text("Comms")')
  check(
    `${label}: Ada's chat shows the old task`,
    await page
      .getByText('Build the login page')
      .first()
      .isVisible()
      .catch(() => false)
  )
}

// ---- 1. Upgrade in place ----
let { app, page } = await launch()
const index1 = readJson(join(userData, 'crews.json'))
const oldId: string = index1.active
check(
  'upgrade: crews.json lists the existing crew',
  index1.crews.length === 1 && index1.crews[0].id === oldId,
  index1
)
check('upgrade: named "My crew"', index1.crews[0].name === 'My crew')
check('upgrade: picker shows it', (await pickerName(page)) === 'My crew')
const upgraded = readJson(crewFile(oldId, 'crew.json'))
check('upgrade: roster file keeps the old agents', same(withoutCeo(upgraded), oldCrew), upgraded)
check(
  'upgrade: a CEO agent is added first',
  upgraded[0]?.id === 'ceo' && upgraded[0]?.model === 'sonnet' && upgraded.length === 4,
  upgraded[0]
)
check('upgrade: Guide is added after the CEO', upgraded[1]?.id === 'guide', upgraded[1])
check(
  "upgrade: legacy queued task counts as the Owner's",
  agentOf(await snap(page), 'Eng')?.agent.queued === 1
)
check('upgrade: no crew files left in userData itself', !looseFiles().length, looseFiles())
check(
  "upgrade: the files moved to the crew's own folder",
  seededFiles.every((f) => existsSync(crewFile(oldId, f))),
  readdirSync(join(userData, 'crews', oldId))
)
await checkOld(page, 'upgrade')
await page.click('.crew-switch')
await shot(page, 'picker-one-crew')
await page.keyboard.press('Escape')

// ---- 2. Import project A as a new crew ----
await importRepo(app, page, alpha)
const alphaRoot = agentOf(await snap(page), 'Ada')?.settings.repo
const index2 = readJson(join(userData, 'crews.json'))
const alphaId: string = index2.active
check('new crew A: active', alphaId !== oldId && index2.crews.length === 2, index2)
check('new crew A: named after the project', (await pickerName(page)) === 'Alpha App')
check(
  'new crew A: roster',
  same(await rosterNames(page), ['Ada', 'Pixel', 'Bo']),
  await rosterNames(page)
)
check(
  'new crew A: old crew kept in its folder',
  same(withoutCeo(readJson(crewFile(oldId, 'crew.json'))), oldCrew) &&
    readJson(crewFile(oldId, 'sessions.json')).engineer.sessionId === 'sess-old'
)
check(
  'new crew A: has its own CEO',
  agentOf(await snap(page), 'CEO')?.agent.id === 'ceo' &&
    (await page.locator('.crew-row.ceo-row').count()) === 1
)
check(
  'new crew A: worktrees',
  /crew\/ada\]/.test(worktrees(alpha)) && /crew\/bo\]/.test(worktrees(alpha)),
  worktrees(alpha)
)
// Settings, a rule and a hand-edited layout for A.
await page.evaluate(async () => {
  await window.api.updateAgent('ada', {
    purpose: 'Own the UI and the docs site',
    personality: 'terse',
    model: 'haiku'
  })
  await window.api.setPolicy('bo', { rules: [{ id: '', tool: 'Bash', match: 'npm test' }] })
  const { layout } = await window.api.snapshot()
  await window.api.setLayout({
    ...layout,
    rooms: layout.rooms.map((r, i) => (i === 0 ? { ...r, name: 'War Room' } : r))
  })
})
alphaLayout = (await snap(page)).layout
await app.close()

// Some history for A, as if Ada had worked (sessions and board are written by the app).
const sessions = readJson(crewFile(alphaId, 'sessions.json'))
sessions.ada = storedSession('sess-ada', 'Build the login page', 'Then add a logout button')
writeJson(crewFile(alphaId, 'sessions.json'), sessions)
const board = existsSync(crewFile(alphaId, 'board.json'))
  ? readJson(crewFile(alphaId, 'board.json'))
  : { claims: [], posts: [], touches: [], branches: {}, conflicts: [] }
board.posts = [post('ada', 'Ada', 'Login page done'), ...board.posts]
writeJson(crewFile(alphaId, 'board.json'), board)

// ---- 3. Restart, import project B as a new crew, switch back to A ----
;({ app, page } = await launch())
check('restart: A still active', (await pickerName(page)) === 'Alpha App')
await checkAlpha(page, 'restart')
// A's CEO gets notes and a command of its own, for B's CEO not to have (below).
const alphaCeoDir = agentOf(await snap(page), 'CEO')!.agent.workdir
await page.evaluate(async () => {
  await window.api.claudeMd.save('ceo', 'Alpha CEO notes')
  await window.api.commands.run('ceo', 'echo alpha-only')
})
await importRepo(app, page, beta)
const index3 = readJson(join(userData, 'crews.json'))
const betaId: string = index3.active
check(
  'new crew B: active',
  index3.crews.length === 3 && (await pickerName(page)) === 'Beta Service'
)
check('new crew B: roster', same(await rosterNames(page), ['Ada', 'Dee', 'Cy']))
const betaSnap = await snap(page)
check(
  "new crew B: its CEO has a folder of its own, without A's notes",
  agentOf(betaSnap, 'CEO')!.agent.workdir !== alphaCeoDir &&
    (await page.evaluate(() => window.api.claudeMd.get('ceo'))).text === null,
  agentOf(betaSnap, 'CEO')!.agent.workdir
)
const ceoDirs = [oldId, alphaId, betaId].map(
  (id) => readJson(crewFile(id, 'crew.json')).find((a: { id: string }) => a.id === 'ceo').workdir
)
check("every crew's CEO has a folder of its own", new Set(ceoDirs).size === 3, ceoDirs)
await page.click('.crew-row.ceo-row')
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Terminal")')
check(
  "new crew B: its CEO's Terminal has none of A's commands",
  !((await page.locator('.terminal-dialog').textContent()) ?? '').includes('alpha-only'),
  await page.locator('.terminal-dialog').textContent()
)
await page.keyboard.press('Escape')
check(
  'new crew B: ids unique across crews',
  same(
    betaSnap.agents.map((a) => a.agent.id),
    ['ceo', 'guide', 'ada-2', 'cy']
  ),
  betaSnap.agents.map((a) => a.agent.id)
)
check(
  'new crew B: fresh board and session',
  !betaSnap.board.posts.length && !agentOf(betaSnap, 'Ada')?.agent.sessionId
)
const orphanPaths = async (): Promise<string[]> =>
  (await page.evaluate(() => window.api.orphans())).map((o: OrphanItem) => o.path)
check("B active: A's worktrees are not orphans", !(await orphanPaths()).length, await orphanPaths())
await page.click('.crew-switch')
await shot(page, 'picker-three-crews')
await switchUi(page, 'Alpha App')
await checkAlpha(page, 'switched back')
check(
  'switched back: every crew keeps its own folder',
  [oldId, alphaId, betaId].every((id) => existsSync(crewFile(id, 'crew.json'))) &&
    !looseFiles().length,
  looseFiles()
)
await shot(page, 'switched-back-to-alpha')

// ---- 4. Rename and remove B ----
await crewAction(page, 'Beta Service', 'Rename')
await page.fill('.crews-rename input', 'Beta (old)')
await page.keyboard.press('Enter')
await page.waitForSelector('.crews-name:has-text("Beta (old)")')
check(
  'rename: saved',
  readJson(join(userData, 'crews.json')).crews.some(
    (c: { name: string }) => c.name === 'Beta (old)'
  )
)
const betaTrees = worktrees(beta)
page.once('dialog', (d) => void d.accept())
await crewAction(page, 'Beta (old)', 'Remove')
await page.waitForFunction(() => document.querySelectorAll('.crews-item').length === 2)
check(
  'remove: gone from the list',
  !readJson(join(userData, 'crews.json')).crews.some((c: { id: string }) => c.id === betaId)
)
check('remove: its files are deleted', !existsSync(join(userData, 'crews', betaId)))
check(
  'remove: its worktrees stay',
  worktrees(beta) === betaTrees && /crew\/ada-2\]/.test(betaTrees),
  betaTrees
)
const orphans = await orphanPaths()
check(
  "remove: clean-up finds its worktrees, not A's",
  same(orphans.map((p) => p.split('/').pop()).sort(), ['ada-2', 'cy']),
  orphans
)
await page.keyboard.press('Escape')

// ---- 5. Switch to the old crew, restart, switch to A ----
await switchUi(page, 'My crew')
await checkOld(page, 'old crew')
await app.close()
;({ app, page } = await launch())
check('restart 2: old crew active', (await pickerName(page)) === 'My crew')
await checkOld(page, 'restart 2')
await page.evaluate((id) => window.api.crews.switch(id), alphaId)
await page.waitForFunction(
  () => document.querySelector('.crew-switch-name')?.textContent === 'Alpha App'
)
await checkAlpha(page, 'restart 2 → A')
await app.close()

// ---- 6. A switch cut short by a crash, in a version that ran one crew at a time ----
// That version saved A's files to its folder, marked the index and was putting the old crew's
// files into userData itself when it died: only the old roster made it there.
writeJson(join(userData, 'crews.json'), {
  ...readJson(join(userData, 'crews.json')),
  switching: oldId
})
copyFileSync(crewFile(oldId, 'crew.json'), join(userData, 'crew.json'))
;({ app, page } = await launch())
check(
  'crash: switch finished',
  readJson(join(userData, 'crews.json')).active === oldId &&
    !readJson(join(userData, 'crews.json')).switching
)
check('crash: the partial copy is dropped', !looseFiles().length, looseFiles())
check('crash: picker', (await pickerName(page)) === 'My crew')
await checkOld(page, 'crash')
await page.evaluate((id) => window.api.crews.switch(id), alphaId)
await page.waitForFunction(
  () => document.querySelector('.crew-switch-name')?.textContent === 'Alpha App'
)
await checkAlpha(page, 'crash → A')

// ---- 7. LIVE: a crew keeps working while another is on screen ----
if (process.env.LIVE === '1') {
  const question = 'In one sentence, what is the Board tab for?'
  const guideLog = async (): Promise<CrewSnapshot['agents'][number]['log']> =>
    (await snap(page)).agents.find((a) => a.agent.id === 'guide')!.log
  const before = (await guideLog()).length
  await page.evaluate((q) => window.api.run('guide', q), question)
  // Switching no longer waits for anybody to be idle.
  await page.evaluate((id) => window.api.crews.switch(id), oldId)
  await page.waitForFunction(
    () => document.querySelector('.crew-switch-name')?.textContent === 'My crew'
  )
  const alphaLive = async (): Promise<{ working: number; approvals: number }> => {
    const c = (await snap(page)).crews.crews.find((x) => x.name === 'Alpha App')!
    return { working: c.working, approvals: c.approvals }
  }
  check('live: Alpha works in the background', (await alphaLive()).working === 1, await alphaLive())
  await page.click('.crew-switch')
  await page.waitForSelector('.crews-item:has-text("Alpha App") .crews-live:has-text("working")')
  await shot(page, 'picker-alpha-working')
  await page.keyboard.press('Escape')
  for (let i = 0; i < 120 && (await alphaLive()).working; i++) await page.waitForTimeout(500)
  check('live: Alpha finished in the background', (await alphaLive()).working === 0)
  check(
    "live: the old crew's Guide saw none of it",
    !(await guideLog()).some((e) => e.kind === 'task' && e.text === question)
  )
  await page.click('.crew-row[data-agent="guide"]')
  check(
    "live: nothing of Alpha's in the old crew's Comms",
    !(await page
      .getByText(question)
      .first()
      .isVisible()
      .catch(() => false))
  )
  await page.evaluate((id) => window.api.crews.switch(id), alphaId)
  await page.waitForFunction(
    () => document.querySelector('.crew-switch-name')?.textContent === 'Alpha App'
  )
  const after = (await guideLog()).slice(before)
  check(
    "live: Alpha's Guide answered",
    after.some((e) => e.kind === 'task' && e.text === question) &&
      after.some((e) => e.kind === 'result' && e.result.ok),
    after.map((e) => e.kind)
  )
}
await app.close()

// ---- 8. Upgrade from a version that ran one crew at a time ----
// It kept the crew on screen in userData itself and the others in crews/<id>/.
for (const f of CREW_FILES)
  if (existsSync(crewFile(oldId, f))) renameSync(crewFile(oldId, f), join(userData, f))
rmSync(join(userData, 'crews', oldId), { recursive: true })
writeJson(join(userData, 'crews.json'), {
  ...readJson(join(userData, 'crews.json')),
  active: oldId
})
;({ app, page } = await launch())
check('one-crew upgrade: no crew files left in userData itself', !looseFiles().length, looseFiles())
check(
  "one-crew upgrade: moved to the crew's own folder",
  existsSync(crewFile(oldId, 'crew.json')) && existsSync(crewFile(alphaId, 'crew.json'))
)
check(
  'one-crew upgrade: both crews listed',
  same(
    (await snap(page)).crews.crews.map((c) => c.name),
    ['My crew', 'Alpha App']
  ),
  (await snap(page)).crews
)
await checkOld(page, 'one-crew upgrade')
await page.evaluate((id) => window.api.crews.switch(id), alphaId)
await page.waitForFunction(
  () => document.querySelector('.crew-switch-name')?.textContent === 'Alpha App'
)
await checkAlpha(page, 'one-crew upgrade → A')

// ---- 9. Campus: every crew as a building ----
await page.click('.crew-switch')
await page.click('.crews-campus')
await page.waitForSelector('.campus-lot')
check('campus: a lot per crew and an empty one', (await page.locator('.campus-lot').count()) === 3)
check(
  'campus: the crew on screen is marked',
  (await page.locator('.campus-lot.here .campus-name').textContent()) === 'Alpha App'
)
check('campus: takes the place of the office', (await page.locator('.cam-canvas').count()) === 0)
await page.waitForTimeout(300)
await shot(page, 'campus')
await page.click('.campus-lot:has-text("My crew")')
await page.waitForFunction(
  () =>
    document.querySelector('.crew-switch-name')?.textContent === 'My crew' &&
    !document.querySelector('.campus-lot') &&
    !!document.querySelector('.cam-canvas')
)
check('campus: clicking a building goes into that crew', true)
await page.click('.crew-switch')
await page.click('.crews-campus')
await page.click('.campus-lot:has-text("New project")')
check(
  'campus: the empty lot starts a new project',
  await page
    .locator('.modal')
    .waitFor({ timeout: 3000 })
    .then(() => true)
    .catch(() => false)
)
await app.close()

// ---- A CEO saved with the folder every crew's CEO used to share moves to its own, and takes
// a copy of the notes that were there (the shared folder is left as it is) ----
{
  const active = readJson(join(userData, 'crews.json')).active
  const roster = readJson(crewFile(active, 'crew.json'))
  const shared = join(realpathSync(root), 'sandbox', 'ceo')
  roster.find((a: { id: string }) => a.id === 'ceo').workdir = shared
  writeJson(crewFile(active, 'crew.json'), roster)
  mkdirSync(shared, { recursive: true })
  writeFileSync(join(shared, 'CLAUDE.md'), 'Notes from the shared folder')
  ;({ app, page } = await launch())
  const dir = agentOf(await snap(page), 'CEO')!.agent.workdir
  check('a CEO saved with the shared folder gets its own', dir !== shared, dir)
  check(
    'with a copy of the notes that were there, which stay where they were',
    dir !== shared &&
      existsSync(join(dir, 'CLAUDE.md')) &&
      readFileSync(join(dir, 'CLAUDE.md'), 'utf8') === 'Notes from the shared folder' &&
      existsSync(join(shared, 'CLAUDE.md'))
  )
  await app.close()
}

// ---- A teammate's folder that can't be reached (an unplugged drive) doesn't stop the app ----
{
  const active = readJson(join(userData, 'crews.json')).active
  const roster = readJson(crewFile(active, 'crew.json'))
  roster.find((a: { id: string }) => a.id !== 'ceo' && a.id !== 'guide').workdir = '/dev/null/gone'
  writeJson(crewFile(active, 'crew.json'), roster)
  const again = await electron.launch({ args: [mainJs, `--user-data-dir=${userData}`], cwd: root })
  check(
    "the app opens when a teammate's folder can't be reached",
    await again.firstWindow({ timeout: 15_000 }).then(
      () => true,
      () => false
    )
  )
  await again.close()
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
console.log(`Screenshots: ${shots}`)
process.exit(failed ? 1 : 0)

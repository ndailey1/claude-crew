// The to-do list. Without any Claude calls: Add to to-do under a message box and + To-do on
// something a teammate said put items on the list (on that manager's own list, or for the CEO
// to route from the CEO's Comms); the Board shows the crew's queue with one line per item and
// a manager's To-do shows theirs in full; When free keeps an item waiting while its manager
// has work on; Done, Reopen and Remove work; the list is saved; a removed teammate's items
// stay for the CEO to route.
// With LIVE=1 (a few small tasks on your Claude plan, in a scratch folder): a long entry is
// summed up by its own first words; a teammate adds a suggestion with its own tool; and Start
// now goes through the CEO to the item's manager and is marked done when the work is back.
// Usage: TODO_TMP=<scratch dir> [LIVE=1] npx tsx scripts/todo-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PAUSED_STOP, type CrewSnapshot, type Todo } from '../src/shared/types'

const tmp = process.env.TODO_TMP
if (!tmp) throw new Error('Set TODO_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'todo-check')
const userData = join(root, 'userData')
rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

// The Engineer has a task waiting from last time (so it isn't free; it was stopped, so it stays
// held after the restart), and the list already has an item a teammate suggested. Files left
// in userData itself move to the crew's folder at start (see src/main/crews.ts).
writeFileSync(
  join(userData, 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: null,
      log: [],
      queue: [{ prompt: 'Left from last time', source: 'delegated', request: 'left-over' }],
      current: null,
      paused: PAUSED_STOP,
      totals: null
    }
  })
)
const seeded: Todo = {
  id: '7',
  summary: 'Cache the search results',
  details: 'Searching re-reads every file each time.\nKeep the last result in src/search.ts.',
  agentId: 'researcher',
  byId: 'researcher',
  byName: 'Researcher',
  status: 'open',
  createdAt: Date.now() - 60_000,
  doneAt: null
}
// And one item is under way: the task waiting in the Engineer's queue is the CEO's hand-over of it.
const underWay: Todo = {
  ...seeded,
  id: '6',
  summary: 'Speed up the build',
  agentId: 'engineer',
  byId: null,
  byName: '',
  status: 'doing',
  request: 'left-over',
  finished: 0
}
writeFileSync(join(userData, 'runtime.json'), JSON.stringify({ todos: [underWay, seeded] }))
// Without LIVE the account check is stubbed to "not on a Claude plan", so anything that would
// reach Claude (the CEO being told about a cancelled task) waits in its queue instead.
const stub = join(root, 'plan.json')
writeFileSync(stub, JSON.stringify({ ok: false, reason: 'apikey', detail: 'an API key (test)' }))

const app = await electron.launch({
  env: {
    ...process.env,
    CREW_TOUR: 'off',
    ...(process.env.LIVE === '1' ? {} : { CREW_PLAN_STUB: stub })
  },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  // The teammates' folders (sandbox/<id> in a dev build) land in the scratch folder.
  cwd: root
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const todo = async (find: (t: Todo) => boolean): Promise<Todo | undefined> =>
  (await snap()).todos.find(find)
const stored = (): Todo[] => {
  const active = JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active
  return JSON.parse(readFileSync(join(userData, 'crews', active, 'runtime.json'), 'utf8')).todos
}
const select = (name: string): Promise<void> =>
  page.locator('.crew-row:not(.sub)', { hasText: name }).first().click()
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const addButton = page.locator('.composer button', { hasText: 'Add to to-do' })

// ---- Adding ----
await select('Engineer')
await page.locator('.composer textarea').fill('Add a dark mode toggle')
await addButton.click()
await page.locator('.todo-added').waitFor()
const first = await todo((t) => t.summary === 'Add a dark mode toggle')
check(
  "typed in a manager's Comms: on that manager's list, from you",
  first?.agentId === 'engineer' && first.byId === null && first.status === 'open',
  first
)
check('numbered after the items already there', first?.id === '8', first?.id)
check(
  'Comms says so and the box is cleared',
  ((await page.locator('.todo-added').textContent()) ?? '').includes('item 8') &&
    (await page.locator('.composer textarea').inputValue()) === ''
)
check(
  'nothing was sent to the teammate',
  (await snap()).agents.find((a) => a.agent.id === 'engineer')!.log.length === 0
)

await select('CEO')
await page.locator('.composer textarea').fill('Write a changelog')
await addButton.click()
await page.waitForFunction(async () =>
  (await window.api.snapshot()).todos.some((t) => t.summary === 'Write a changelog')
)
check(
  "typed in the CEO's Comms: nobody's yet, for the CEO to route",
  (await todo((t) => t.summary === 'Write a changelog'))?.agentId === null
)

await select('Researcher')
await send({
  agentId: 'researcher',
  type: 'log',
  entry: { kind: 'text', ts: Date.now(), text: 'The import script could skip unchanged files.' }
})
const said = page.locator('.comms-panel .entry.text').last()
await said.hover()
await said.locator('.entry-todo').click()
await page.waitForFunction(async () =>
  (await window.api.snapshot()).todos.some((t) => t.summary.startsWith('The import'))
)
check(
  '+ To-do on something a teammate said',
  (await todo((t) => t.summary.startsWith('The import')))?.agentId === 'researcher'
)
await select('Guide')
check('Guide has no Add to to-do', (await addButton.count()) === 0)

// ---- The crew's queue on the Board, and a manager's own list ----
await page.locator('.tabs button', { hasText: 'Board' }).click()
const board = page.locator('.board-todo')
check('the Board lists every item', (await board.locator('.todo').count()) === 5)
const suggested = board.locator('.todo[data-todo="7"]')
check(
  'an item says whose it is and who suggested it',
  ((await suggested.locator('.todo-meta').textContent()) ?? '').includes(
    'Item 7 · for Researcher · suggested by Researcher'
  ),
  await suggested.locator('.todo-meta').textContent()
)
check(
  'an unrouted one says the CEO will route it',
  (
    (await board
      .locator('.todo', { hasText: 'Write a changelog' })
      .locator('.todo-meta')
      .textContent()) ?? ''
  ).includes('the CEO will route it · from you')
)
check('the queue shows one line per item', (await board.locator('.todo-details').count()) === 0)
await suggested.locator('.todo-summary').click()
check(
  'a click shows the details',
  ((await suggested.locator('.todo-details').textContent()) ?? '').includes('src/search.ts')
)
await select('Researcher')
await page.locator('.tabs button', { hasText: 'Comms' }).click()
await page.click('.comms-more')
const mine = page.locator('.comms-menu button', { hasText: 'To-do' })
check("a manager's To-do entry counts their items", (await mine.textContent()) === 'To-do (2)')
await mine.click()
const dialog = page.locator('.modal.history')
await dialog.waitFor()
check(
  'their own list has only theirs, in full',
  (await dialog.locator('.todo').count()) === 2 &&
    ((await dialog.locator('.todo-details').first().textContent()) ?? '').length > 0
)
await page.keyboard.press('Escape')

// ---- When free, done, reopen, remove ----
await page.locator('.tabs button', { hasText: 'Board' }).click()
const dark = board.locator('.todo', { hasText: 'Add a dark mode toggle' })
await dark.locator('button', { hasText: 'When free' }).click()
await board.locator('.todo-waiting').waitFor()
check(
  'When free waits while its manager has work on',
  (await todo((t) => t.id === '8'))?.status === 'waiting' &&
    ((await dark.locator('.todo-meta').textContent()) ?? '').includes(
      'Starts when the team is free'
    )
)
const changelog = board.locator('.todo', { hasText: 'Write a changelog' })
await changelog.locator('button', { hasText: 'When free' }).click()
await page.waitForFunction(
  async () =>
    (await window.api.snapshot()).todos.find((t) => t.summary === 'Write a changelog')?.status ===
    'waiting'
)
check('an unrouted item waits for the whole crew', true)
await page.waitForTimeout(2500)
check(
  'waiting items stay waiting while nobody is free',
  (await snap()).todos.filter((t) => t.status === 'waiting').length === 2 &&
    (await snap()).agents.find((a) => a.agent.id === 'ceo')!.log.length === 0
)
await dark.locator('button', { hasText: "Don't start it" }).click()
await page.waitForFunction(
  async () => (await window.api.snapshot()).todos.find((t) => t.id === '8')?.status === 'open'
)
check("Don't start it puts it back", true)
await changelog.locator('button', { hasText: "Don't start it" }).click()

await dark.locator('button', { hasText: 'Done' }).click()
await board.locator('.todo-finished summary').waitFor()
check(
  'Done folds it away',
  (await board.locator('.todo-finished summary').textContent()) === 'Done (1)' &&
    stored().find((t) => t.id === '8')?.status === 'done'
)
await board.locator('.todo-finished summary').click()
await board.locator('.todo-finished .todo button', { hasText: 'Reopen' }).click()
await page.waitForFunction(
  async () => (await window.api.snapshot()).todos.find((t) => t.id === '8')?.status === 'open'
)
await board.locator('.todo-finished').waitFor({ state: 'detached' })
check(
  'Reopen brings it back',
  (await dark.locator('button', { hasText: 'When free' }).count()) === 1
)
await dark.locator('button', { hasText: 'Remove' }).click()
await page.waitForFunction(async () => (await window.api.snapshot()).todos.length === 4)
check('Remove takes it off the list', !stored().some((t) => t.id === '8'))

await page.evaluate(() => window.api.todos.add('Redraw the icons', 'designer'))
await page.evaluate(() => window.api.removeAgent('designer'))
check(
  "a removed teammate's item stays, for the CEO to route",
  (await todo((t) => t.summary === 'Redraw the icons'))?.agentId === null
)

// The handed-out task is taken out of the Engineer's queue before it starts: its item is open
// again, not under way for ever. (Left alone with LIVE, where the CEO would really be told.)
if (process.env.LIVE !== '1') {
  const left = (await snap()).agents.find((a) => a.agent.id === 'engineer')!.queue![0]
  await page.evaluate((qid) => window.api.queue.remove('engineer', qid), left.id)
  check(
    'an item whose handed-out task is taken out of the queue is open again',
    (await todo((t) => t.id === '6'))?.status === 'open',
    await todo((t) => t.id === '6')
  )
  // The CEO was woken to be told so; the wake-up now waits in its queue (held by the stub),
  // and an item sent to it with Start now waits behind it.
  const ceoQueue = async (): Promise<number> =>
    (await snap()).agents.find((a) => a.agent.id === 'ceo')!.agent.queued
  for (let i = 0; i < 50 && (await ceoQueue()) < 1; i++) await page.waitForTimeout(100)
  await page.evaluate(() => window.api.todos.start('7', 'now'))
  const queued = await ceoQueue()
  // Clear queue on the CEO: what it was to be told is kept for its next turn instead of lost,
  // and the item it had not started on is open again.
  await page.evaluate(() => window.api.clearQueue('ceo'))
  const active = JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active
  const boardFile = join(userData, 'crews', active, 'board.json')
  const notes: string[] = existsSync(boardFile)
    ? (JSON.parse(readFileSync(boardFile, 'utf8')).notes?.ceo ?? [])
    : []
  check(
    "a message waiting in the CEO's queue is kept for its next turn when the queue is cleared",
    queued === 2 && notes.some((n) => n.includes('cancelled before starting')),
    { queued, notes }
  )
  check(
    "an item waiting in the CEO's queue is open again when the queue is cleared",
    (await todo((t) => t.id === '7'))?.status === 'open',
    await todo((t) => t.id === '7')
  )
}

// ---- LIVE ----
if (process.env.LIVE === '1') {
  const researcher = async (): Promise<CrewSnapshot['agents'][number]> =>
    (await snap()).agents.find((a) => a.agent.id === 'researcher')!
  const allow = async (): Promise<void> => {
    for (const a of (await snap()).agents)
      for (const p of a.permissions)
        await page.evaluate(([id, req]) => window.api.respond(id, req, 'allow'), [a.agent.id, p.id])
  }

  // A long entry: its first words are its summary, and stay it (nobody is asked for one).
  const long =
    'When someone opens the reports page with more than a thousand rows it takes several ' +
    'seconds to draw and the browser freezes while it does, so the table needs to load its ' +
    'rows in pages and show a small spinner while the next page is on its way.'
  const longId = await page.evaluate((text) => window.api.todos.add(text, null), long)
  const summary = (await todo((t) => t.id === longId))?.summary ?? ''
  check(
    'live: a long entry keeps its first words as its summary',
    summary.length > 0 && summary.length <= 90 && long.startsWith(summary.replace(/…$/, '')),
    summary
  )

  // A teammate adds a suggestion with its own tool.
  await page.evaluate(() =>
    window.api.run(
      'researcher',
      'Do not change anything. Put one item on the to-do list with your add_todo tool: the ' +
        'summary "Tidy the notes folder", with a sentence of details. Then reply with one word: done.',
      'low',
      null,
      'sonnet'
    )
  )
  for (let i = 0; i < 360; i++) {
    await allow()
    const r = await researcher()
    if (r.log.some((e) => e.kind === 'result') && !r.agent.running) break
    await page.waitForTimeout(500)
  }
  const tidy = await todo((t) => /tidy the notes/i.test(t.summary))
  check(
    "live: a teammate's suggestion lands on its own list",
    tidy?.agentId === 'researcher' && tidy.byId === 'researcher' && tidy.details.length > 0,
    tidy
  )

  // Start now: through the CEO to the item's manager, and done when the work is back.
  const jobId = await page.evaluate(() =>
    window.api.todos.add(
      'Create a file called todo-live.txt in your folder containing the word done.',
      'researcher'
    )
  )
  await page.evaluate((id) => window.api.todos.start(id, 'now'), jobId)
  check(
    'live: started items are under way',
    (await todo((t) => t.id === jobId))?.status === 'doing'
  )
  for (let i = 0; i < 600; i++) {
    await allow()
    if ((await todo((t) => t.id === jobId))?.status !== 'doing') break
    await page.waitForTimeout(500)
  }
  const ceoLog = (await snap()).agents.find((a) => a.agent.id === 'ceo')!.log
  const file = join((await researcher()).agent.workdir, 'todo-live.txt')
  check(
    'live: it went to the CEO as a to-do request',
    ceoLog.some((e) => e.kind === 'task' && e.from === 'To-do')
  )
  check(
    'live: the CEO handed it to its manager',
    (await researcher()).log.some((e) => e.kind === 'task' && e.delegated)
  )
  check('live: the work was done', existsSync(file), file)
  check(
    'live: the long entry still has its first words as its summary',
    (await todo((t) => t.id === longId))?.summary === summary
  )
  check(
    'live: the item is marked done by itself',
    (await todo((t) => t.id === jobId))?.status === 'done',
    await todo((t) => t.id === jobId)
  )
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

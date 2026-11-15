// Direct messages on the board (Board.message), without the app: a message to a busy CEO is
// queued and keeps the sender's request, a woken manager can answer the CEO but nobody else,
// and a dropped note is logged instead of vanishing.
// Usage: npx tsx scripts/dm-ledger-check.mts
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Board, type BoardAgent, type WakeTask } from '../src/main/board'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`
  )
}

const agents: BoardAgent[] = [
  { id: 'ceo', name: 'CEO', workdir: '/tmp', repo: null, ceo: true },
  { id: 'ada', name: 'Ada', workdir: '/tmp', repo: null, ceo: false },
  { id: 'bob', name: 'Bob', workdir: '/tmp', repo: null, ceo: false }
]
const busy = new Set<string>()
const woken: { id: string; task: WakeTask; queue?: boolean }[] = []
const logs: string[] = []
const board = new Board(
  join(mkdtempSync(join(tmpdir(), 'crew-dm-')), 'board.json'),
  () => agents,
  () => {},
  {
    log: (_id: string, text: string) => logs.push(text),
    wake: (id: string, task: WakeTask, queue?: boolean) => {
      if (!queue && busy.has(id)) return false
      woken.push({ id, task, queue })
      return true
    }
  } as never
)
const send = (from: number, to: string, text: string): string =>
  (board as unknown as { message(f: BoardAgent, n: string, b: string): string }).message(
    agents[from],
    to,
    text
  )
const last = (): { id: string; task: WakeTask; queue?: boolean } => woken[woken.length - 1]

// A manager's message to a busy CEO is queued, not left as a note, and keeps its request.
board.forAgent('ada').beginTask(false, 'req-1')
busy.add('ceo')
const reply = send(1, 'CEO', 'I am blocked: need a decision')
check('a busy CEO still gets a task', woken.length, 1)
check('it is queued', last().queue, true)
check('it carries the sender request', last().task.request, 'req-1')
check('the message is in the prompt', last().task.prompt.includes('need a decision'), true)
check('no duplicate note for a woken CEO', board.forAgent('ceo').drainNotes(), null)
check('the sender is told when it is read', reply.includes('after their current task'), true)

// No request: the CEO's wake-up gets none here (the crew gives it a fresh one).
board.forAgent('bob').beginTask(false)
send(2, 'CEO', 'done early')
check('no request when the sender has none', last().task.request, undefined)

// A manager woken by a message may answer the CEO ...
board.forAgent('ada').beginTask(true, 'req-1')
send(1, 'CEO', 'answer')
check('a woken manager can wake the CEO', woken.length, 3)
// ... but not another manager.
const before = woken.length
send(1, 'Bob', 'hello')
check('a woken manager cannot wake a manager', woken.length, before)
check(
  'that message waits as a note',
  board.forAgent('bob').drainNotes(),
  '[Crew board] DM from Ada: hello'
)

// The CEO's wake-up cannot start another task, so the chain ends.
board.forAgent('ceo').beginTask(true, 'req-1')
send(0, 'Bob', 'ok')
check('a woken CEO cannot wake a manager', woken.length, before)

// A message for a manager still wakes an idle one, and the request goes along.
board.forAgent('ceo').beginTask(false, 'req-2')
send(0, 'Ada', 'next step')
check('an idle manager is woken', last().id, 'ada')
check('with the CEO request', last().task.request, 'req-2')

// Notes beyond the limit are logged.
logs.length = 0
for (let i = 0; i < 21; i++) {
  if (i % 3 === 0) board.forAgent('ceo').beginTask(false) // a fresh task: the per-task budget resets
  send(0, 'Bob', `n${i}`)
}
const dropped = logs.filter((l) => l.startsWith('Note limit reached'))
check('a dropped note is logged', dropped.length >= 1, true)
check('the log names the lost note', /oldest unread note: DM from CEO:/.test(dropped[0]), true)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)

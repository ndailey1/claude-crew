// Nothing raw on screen: a recorded task's steps, statuses, failures and overlaps go through
// the same functions the app shows them with, and none may name a tool, a branch or a full
// path. Without the app.
// Usage: npx tsx scripts/plain-check.mts
import { activityOf, cap, describe, inputOf } from '../src/shared/describe'
import { plainFailure, plainMessage } from '../src/shared/plain'
import { overlapText } from '../src/renderer/src/components/details'
import type { AgentInfo } from '../src/shared/types'

const wd = '/Users/x/Claude Crew Projects/site/ada'
let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}

// What must never come out with technical details off.
const RAW: [string, RegExp][] = [
  ['a tool name', /\b(Bash|MultiEdit|NotebookEdit|NotebookRead|WebFetch|TodoWrite|KillShell)\b/],
  ['an mcp__ name', /mcp__/],
  ['a crew/ branch', /crew\//],
  ['a full path', /\/(Users|home|private|var|tmp)\//],
  ['a session word', /\bsession\b/i],
  ['an exit code', /exit(ed)? (with|code)/i]
]
const plain = (name: string, text: string): void => {
  const hit = RAW.find(([, re]) => re.test(text))
  check(name, !hit, hit ? `${hit[0]} in: ${text}` : text)
}

// ---- A recorded task: every step, as the chat, the roster, the map and an approval say it.
const steps: [string, Record<string, unknown>][] = [
  ['Read', { file_path: `${wd}/src/App.tsx` }],
  ['Edit', { file_path: `${wd}/src/App.tsx`, old_string: 'a', new_string: 'b' }],
  ['Write', { file_path: `${wd}/index.html`, content: '<h1>hi</h1>' }],
  [
    'Bash',
    {
      command: 'echo hi > hello.txt && git add hello.txt && git commit -q -m "add hello"',
      description: 'Create hello.txt and save a checkpoint'
    }
  ],
  ['Bash', { command: `cd ${wd} && npm run build` }],
  ['Bash', { command: 'CI=1 /opt/homebrew/bin/npm test' }],
  ['Grep', { pattern: 'TODO' }],
  ['WebFetch', { url: 'https://www.example.com/docs' }],
  ['WebSearch', { query: 'css grid' }],
  ['Task', { description: 'Check the links' }],
  ['TodoWrite', { todos: [] }],
  ['NotebookRead', { notebook_path: `${wd}/a.ipynb` }],
  ['mcp__github__create_issue', { title: 'Bug' }],
  ['mcp__crew__message_agent', { name: 'Ops', text: 'Ready for you' }],
  ['mcp__crew__delegate', { manager: 'Ada', task: 'Build the page' }],
  ['mcp__crew__add_todo', { summary: 'Tidy the footer' }]
]
for (const [tool, input] of steps) {
  const d = describe(tool, input, wd)
  plain(`${tool}: done`, cap(d.done))
  plain(`${tool}: doing`, cap(d.doing))
  plain(`${tool}: ask`, `Ada wants to ${d.ask}`)
}

const bash = describe('Bash', steps[3][1], wd)
check(
  "a command reads as the teammate's description",
  bash.done === 'ran a command: create hello.txt and save a checkpoint',
  bash.done
)
check(
  'a command without one names its program only',
  describe('Bash', steps[5][1], wd).done === 'ran a command (npm)',
  describe('Bash', steps[5][1], wd).done
)
check(
  'a leading cd is not the program',
  describe('Bash', steps[4][1], wd).done === 'ran a command (npm)',
  describe('Bash', steps[4][1], wd).done
)
check(
  'a connector tool reads as words',
  describe('mcp__github__create_issue', {}).done === 'used Github: create issue',
  describe('mcp__github__create_issue', {}).done
)
check(
  'the chat log keeps the description beside the command',
  describe('Bash', inputOf('Bash', 'npm run build', 'Build the site')).doing ===
    'running a command: build the site'
)

// ---- The roster line.
const agent = (over: Partial<AgentInfo>): AgentInfo =>
  ({ name: 'Ada', workdir: wd, status: 'idle', activity: '', tool: null, ...over }) as AgentInfo
plain(
  'roster: working',
  activityOf(
    agent({
      status: 'running_tool',
      activity: 'Bash: git status',
      tool: { name: 'Bash', summary: 'git status', about: 'Check what changed' }
    })
  )
)
plain(
  'roster: waiting for approval',
  activityOf(
    agent({
      status: 'waiting_approval',
      activity: 'Needs approval: Bash',
      tool: { name: 'Bash', summary: 'rm -rf dist' }
    })
  )
)

// ---- Failures: a sentence and a next step; what Claude said is kept, never dropped.
const failures: [string, RegExp][] = [
  ['error during execution', /stopped unexpectedly/],
  ['Claude Code process exited with code 1', /stopped unexpectedly/],
  ['error max turns', /ran out of steps/],
  ['Invalid API key · Please run /login', /signed in/],
  ['fetch failed: ECONNRESET', /connection/],
  ['API Error: 429 rate limit exceeded', /limit/],
  ["spawn ENOENT: no such file or directory '/Users/x/gone'", /folder is missing/],
  ['zxqv unexpected thing', /something went wrong/]
]
for (const [raw, want] of failures) {
  const p = plainFailure(raw, 'Ada')
  check(`failure "${raw.slice(0, 30)}" has its sentence`, want.test(p.say), p.say)
  plain(`failure "${raw.slice(0, 30)}" is plain`, p.say)
  check(`failure "${raw.slice(0, 30)}" keeps the original`, p.details === raw)
}
for (const own of ['Task stopped', 'Interrupted: you sent a new instruction']) {
  const p = plainFailure(own, 'Ada')
  check(`"${own}" is shown as written`, p.say === own && p.details === undefined)
}

// ---- The app's own refusals that speak git.
const refusals = [
  'That folder is not inside a git repository',
  'That worktree has uncommitted changes; commit or discard them first',
  'Commit or discard the uncommitted changes before rebasing',
  'Write a commit message first',
  'Nothing to commit',
  'This repository has no commits yet',
  'Stop the agent first',
  'Unknown agent: a1b2c3'
]
for (const raw of refusals) {
  const p = plainMessage(raw)
  check(
    `refusal "${raw.slice(0, 34)}" is reworded`,
    p.details === raw && !/git|worktree|commit|rebas|agent|repositor/i.test(p.say),
    p.say
  )
}
check(
  'a message that is plain already is left alone',
  plainMessage('Pick a time of day').say === 'Pick a time of day'
)

// ---- Two teammates on the same thing.
const names = (id: string): string => ({ a: 'Ops', b: 'Ada' })[id] ?? 'a teammate'
const overlap = (resource: string): string =>
  overlapText(
    {
      id: 'c',
      ts: 0,
      agentIds: ['a', 'b'],
      resource,
      text: `Ops claimed ${resource} on branch crew/ops, but Ada edited it on branch crew/ada`
    },
    names
  )
plain('overlap on a file', overlap(`${wd}/notes.md`))
plain('overlap on a branch', overlap('branch:crew/ops'))
check(
  'overlap names both and the file',
  overlap('src/notes.md') === 'Ops and Ada are both changing notes.md. Both have been told.',
  overlap('src/notes.md')
)

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)

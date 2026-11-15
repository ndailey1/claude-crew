// Screenshots of the screens reworded for newcomers, at 1440×900 (2x): plan chip, away chip,
// restart banner, Comms with costs and a queued request, approval card with its folded
// command, question with a typed answer, Config cards (saved tick, limits check, Advanced),
// Review on a throwaway code folder, Import and + Agent dialogs, the crew picker, the Board.
// Approvals, usage and log entries are faked in the renderer only; away mode is switched on
// and off for real and a teammate is hired and removed (no model calls).
// Build mode's "leave without saving" and "auto-arrange" confirms are checked, not shown.
// Run after `npx electron-vite build`:
//   USERDATA=<scratch> SHOTS=<dir> npx tsx scripts/novice-shots.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/novice-shots')
const wanted = process.env.USERDATA
if (!wanted) throw new Error('Set USERDATA to a scratch folder; refusing to use the real crew')
mkdirSync(wanted, { recursive: true })
mkdirSync(shots, { recursive: true })
const userData = realpathSync(wanted)

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    `--user-data-dir=${userData}`,
    '--force-device-scale-factor=2'
  ]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
)
const page = await app.firstWindow()
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text())
})
await page.waitForSelector('.cam-canvas')
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: 1440,
  height: 900,
  deviceScaleFactor: 2,
  mobile: false
})
await page.waitForTimeout(400)

let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
const dialogs: string[] = []
page.on('dialog', (d) => {
  dialogs.push(d.message())
  void d.dismiss()
})
let n = 0
const shot = async (name: string): Promise<void> => {
  n++
  await page.waitForTimeout(250)
  const data = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(
    join(shots, `${String(n).padStart(2, '0')}-${name}.png`),
    Buffer.from(data.data, 'base64')
  )
  console.log(`shot ${name}`)
}
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const select = (name: string): Promise<void> =>
  page.click(`.crew-list .crew-row:not(.sub):has(.crew-name:text-is("${name}"))`)
const tab = (name: string): Promise<void> => page.click(`.tabs button:has-text("${name}")`)

const snap = await page.evaluate(() => window.api.snapshot())
const eng = snap.agents.find((a) => a.agent.id === 'engineer')!
const ops = snap.agents.find((a) => a.agent.id === 'ops')!
const des = snap.agents.find((a) => a.agent.id === 'designer')!

// ---- Top bar: plan chip, away chip ----
await send({
  type: 'rate_limit',
  rateLimit: {
    status: 'allowed',
    type: 'five_hour',
    utilization: 0.34,
    resetsAt: Math.floor(Date.now() / 1000) + 2 * 3600
  }
})
await page.evaluate(() => window.api.setAway(true))
await page.waitForSelector('.away-chip.on')
// A few things happen while away (renderer only), so the chip has something to count.
const awayNow = (await page.evaluate(() => window.api.snapshot())).away
const at = Date.now()
await send({
  type: 'away',
  away: {
    ...awayNow,
    items: [
      {
        kind: 'denied',
        id: 'd1',
        ts: at,
        agentId: ops.agent.id,
        agentName: ops.agent.name,
        toolName: 'Write',
        summary: `${ops.agent.workdir}/notes.txt`,
        approved: false
      },
      {
        kind: 'task',
        id: 't1',
        ts: at,
        agentId: eng.agent.id,
        agentName: eng.agent.name,
        ok: true,
        text: 'Added the health check.'
      },
      {
        kind: 'task',
        id: 't2',
        ts: at,
        agentId: des.agent.id,
        agentName: des.agent.name,
        ok: true,
        text: 'Drafted the landing page.'
      }
    ]
  }
})
await page.waitForTimeout(200)
await shot('topbar-plan-and-away')
check(
  'plan chip says used and resets in its tooltip',
  /% used · resets/.test((await page.locator('.chip.usage').getAttribute('title')) ?? '')
)
check(
  'away chip says since, things happened, needs you',
  /since .* · 3 things happened · 1 needs you/.test(await page.locator('.away-chip').innerText()),
  await page.locator('.away-chip').innerText()
)
await send({ type: 'away', away: awayNow })
await page.evaluate(() => window.api.setAway(false))
await page.waitForSelector('.digest-modal')
await shot('away-digest-empty')
await page.click('.digest-modal button:has-text("Got it")')

// ---- The CEO's first-visit explanation goes once there is a conversation ----
await select('CEO')
check(
  'CEO hint shows before the first message',
  (await page.locator('.comms-meta .hint').count()) === 1
)
await send({
  agentId: 'ceo',
  type: 'log',
  entry: { kind: 'task', ts: Date.now(), text: 'Have Engineer add a health check.' }
})
await page.waitForTimeout(100)
check(
  'CEO hint gone after the first message',
  (await page.locator('.comms-meta .hint').count()) === 0
)
await shot('comms-ceo-after-first-message')

// ---- Restart banner ----
await send({
  agentId: eng.agent.id,
  type: 'agent',
  agent: {
    ...eng.agent,
    paused: 'Paused after the app restarted',
    queued: 2,
    activity: 'Queue paused'
  }
})
await send({
  agentId: ops.agent.id,
  type: 'agent',
  agent: {
    ...ops.agent,
    paused: 'Paused after the app restarted',
    queued: 1,
    activity: 'Queue paused'
  }
})
// The banner counts from the crew list (every crew): 3 here, and 1 in another crew.
const crews = (await page.evaluate(() => window.api.snapshot())).crews
const here = crews.crews.find((c) => c.id === crews.active)!
await send({
  type: 'crews',
  crews: {
    ...crews,
    crews: [
      { ...here, held: 3 },
      { ...here, id: 'other', name: 'Billing', held: 1 }
    ]
  }
})
await page.waitForSelector('.queue-banner')
await select('Engineer')
await shot('restart-banner')
check(
  'banner counts every waiting task, in every crew',
  /4 tasks are waiting from last time \(1 in Billing\)/.test(
    await page.locator('.queue-banner').innerText()
  )
)
await send({ agentId: eng.agent.id, type: 'agent', agent: eng.agent })
await send({ agentId: ops.agent.id, type: 'agent', agent: ops.agent })
await send({ type: 'crews', crews })

// ---- Comms: costs, a result line, a queued request ----
const usage = {
  costUsd: 0.1234,
  inputTokens: 12000,
  outputTokens: 2400,
  cacheReadTokens: 30000,
  cacheWriteTokens: 1000,
  turns: 9,
  tasks: 3
}
const day = new Date()
const dayKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
await send({
  agentId: eng.agent.id,
  type: 'usage',
  usage: {
    day: dayKey,
    today: usage,
    total: usage,
    lastTask: { ...usage, costUsd: 0.0412, turns: 4, tasks: 1 }
  }
})
const ts = Date.now()
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: { kind: 'task', ts: ts - 60000, text: 'Add a health check to the API' }
})
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: {
    kind: 'tool_use',
    ts: ts - 50000,
    toolUseId: 't1',
    name: 'Write',
    summary: `${eng.agent.workdir}/health.ts`
  }
})
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: { kind: 'tool_result', ts: ts - 49000, toolUseId: 't1', isError: false, text: 'ok' }
})
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: {
    kind: 'text',
    ts: ts - 40000,
    text: 'Added `health.ts` with a `/health` route that returns 200.'
  }
})
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: {
    kind: 'result',
    ts: ts - 39000,
    result: {
      ok: true,
      durationMs: 21000,
      turns: 4,
      text: 'done',
      usage: { ...usage, costUsd: 0.0412 }
    }
  }
})
await send({
  agentId: eng.agent.id,
  type: 'log',
  entry: { kind: 'task', ts: ts - 5000, text: 'Now add a test for it' }
})
await send({
  agentId: eng.agent.id,
  type: 'agent',
  agent: { ...eng.agent, status: 'thinking', running: true, queued: 1, activity: 'Thinking' }
})
await send({
  agentId: eng.agent.id,
  type: 'queue',
  items: [{ id: 'q1', text: 'Then update the README', own: true }]
})
await select('Engineer')
await page.waitForSelector('.queue-list')
await shot('comms-costs-and-queued')
check(
  'the chat counts tasks and shows no cost',
  /task/.test(await page.locator('.usage-line').innerText()) &&
    !/\$/.test(await page.locator('.comms-panel').innerText())
)
check(
  'result line has no turns by default',
  !/turns/.test(await page.locator('.entry.result').innerText())
)
// Settings, Chat: the switch for the technical side of the chat.
const showDetails = async (on: boolean): Promise<void> => {
  await page.click('button[aria-label="Settings"]')
  await page
    .locator('.settings label', { hasText: 'Show technical details' })
    .locator('input')
    .setChecked(on)
  await page.keyboard.press('Escape')
}
await showDetails(true)
await shot('comms-details')
check(
  'details show tokens and turns',
  /tokens/.test(await page.locator('.usage-line').innerText()) &&
    /turn/.test(await page.locator('.entry.result').innerText())
)
await showDetails(false)
await send({ agentId: eng.agent.id, type: 'agent', agent: eng.agent })

// ---- Approval card: plain line, folded command; the inbox ----
await send({
  agentId: ops.agent.id,
  type: 'agent',
  agent: {
    ...ops.agent,
    status: 'waiting_approval',
    running: true,
    activity: 'Waiting to run a command'
  }
})
await send({
  agentId: ops.agent.id,
  type: 'permission',
  request: {
    id: 'fake-bash',
    toolName: 'Bash',
    input: { command: 'npm test -- --watch=false', description: 'Run the test suite' },
    canAlwaysAllow: true,
    agentId: ops.agent.id,
    agentName: ops.agent.name,
    suggestedRule: { tool: 'Bash', match: 'npm test' }
  }
})
await send({
  agentId: des.agent.id,
  type: 'agent',
  agent: {
    ...des.agent,
    status: 'waiting_approval',
    running: true,
    activity: 'Waiting to create a file'
  }
})
await send({
  agentId: des.agent.id,
  type: 'permission',
  request: {
    id: 'fake-write',
    toolName: 'Write',
    input: {
      file_path: `${des.agent.workdir}/index.html`,
      content: '<!doctype html>\n<html>\n<body><h1>Hi</h1></body>\n</html>\n'
    },
    canAlwaysAllow: true,
    agentId: des.agent.id,
    agentName: des.agent.name
  }
})
await select('Ops')
await page.waitForSelector('.comms-panel .approval')
await shot('approval-command-folded')
check('raw command folded by default', !(await page.locator('.approval-raw[open]').count()))
await page.click('.approval-raw > summary')
await shot('approval-command-open')
await page.click('.approval button:has-text("Always allow…")')
await page.waitForSelector('.rule-offer input')
await shot('approval-rule-offer')
await page.click('.rule-offer button:has-text("Cancel")')
await page.click('.inbox-chip')
await page.waitForSelector('.inbox-pop')
await shot('approvals-inbox')
await page.keyboard.press('Escape')

// ---- A question with a typed answer ----
await send({
  agentId: des.agent.id,
  type: 'permission',
  request: {
    id: 'fake-q',
    toolName: 'AskUserQuestion',
    input: {
      questions: [
        {
          question: 'Which colour should the heading be?',
          header: 'Colour',
          options: [
            { label: 'Teal', description: 'Calm and modern' },
            { label: 'Orange', description: 'Warm and bold' }
          ],
          multiSelect: false
        }
      ]
    },
    canAlwaysAllow: false,
    agentId: des.agent.id,
    agentName: des.agent.name
  }
})
await select('Designer')
await page.waitForSelector('.question-other')
await page.fill(
  '.question-other',
  'A deep green, like a forest, with the name in white on top of it so it stands out well on a phone and a laptop. Keep everything else simple, please, and use a friendly rounded font if you can find one that loads fast. Thanks a lot for asking first!'
)
await shot('question-typed-answer')
check(
  'typed answer shows a length hint',
  /\/300 characters/.test(await page.locator('.question-block').innerText())
)
for (const a of [ops, des]) {
  await send({ agentId: a.agent.id, type: 'permission', request: null, requests: [] })
  await send({ agentId: a.agent.id, type: 'agent', agent: a.agent })
}

// ---- Config: saved tick, rules, Advanced ----
await select('Engineer')
await tab('Config')
await page.click('.config-card-head:has-text("Identity")')
const nameInput = page.locator('.config-body label', { hasText: 'Name' }).locator('input')
await nameInput.fill('Engi')
await page.waitForSelector('.config-status.saved')
await shot('config-saved-tick')
await nameInput.fill('Engineer')
await page.waitForTimeout(1200)
await page.click('.config-card-head:has-text("Identity")')
await page.click('.config-card-head:has-text("Approval rules")')
await page.click('.config-card-head:has-text("Access")')
await shot('config-access-rules')
await page.click('.config-card-head:has-text("Access")')
await page.click('.config-card-head:has-text("Approval rules")')
check(
  'Advanced is put away without technical details',
  !(await page.locator('.config-card-head:has-text("Advanced")').count()) &&
    (await page.locator('.config-more').count()) === 1
)
await showDetails(true)
await page.click('.config-card-head:has-text("Advanced")')
await page.locator('.config-card-head:has-text("Advanced")').scrollIntoViewIfNeeded()
await shot('config-advanced')
await showDetails(false)
await select('CEO')
await page.waitForTimeout(300)
check(
  'the CEO has no Advanced card',
  !(await page.locator('.config-card-head:has-text("Advanced")').count())
)
await page.click('.config-card-head:has-text("Model")')
await shot('config-ceo-model')
await tab('Comms')

// ---- Review: a teammate connected to a throwaway code folder ----
const { execFileSync } = await import('node:child_process')
const { writeFileSync } = await import('node:fs')
const repo = join(userData, '..', 'repo')
mkdirSync(repo, { recursive: true })
const git = (...args: string[]): string =>
  execFileSync('git', ['-C', repo, ...args])
    .toString()
    .trim()
writeFileSync(join(repo, 'README.md'), '# Throwaway\n\nline one\n')
git('init', '-q', '-b', 'main')
git('config', 'user.name', 'Crew Check')
git('config', 'user.email', 'check@example.invalid')
git('add', '.')
git('commit', '-qm', 'init')
const lander = await page.evaluate(() =>
  window.api.addAgent({ name: 'Lander', role: 'Release', team: 'engineering', instructions: '' })
)
await page.evaluate(({ id, repo }) => window.api.updateAgent(id, { repo }), { id: lander, repo })
const wt = (await page.evaluate(() => window.api.snapshot())).agents.find(
  (a) => a.agent.id === lander
)!.agent.workdir
writeFileSync(join(wt, 'README.md'), '# Throwaway\n\nline one\nline two from Lander\n')
writeFileSync(join(wt, 'hello.txt'), 'hello\n')
await select('Lander')
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Check changes")')
await page.waitForSelector('.review-diff')
await shot('review-plain')
check('review has a plain intro', /Keep it\?/.test(await page.locator('.review-intro').innerText()))
check(
  'plain diff hides git headers',
  !(await page.locator('.review-diff').innerText()).includes('diff --git')
)
check(
  'file statuses are words',
  /new|changed/.test(await page.locator('.review-file .review-status').first().innerText())
)
await page.click('.review-diff-head button:has-text("Show the raw version")')
check(
  'raw diff on request',
  (await page.locator('.review-diff').innerText()).includes('diff --git')
)
await shot('review-raw')
check(
  'no Cleanup tab without orphans',
  !(await page.locator('.review-modal .tabs button:has-text("Cleanup")').count())
)
await page.keyboard.press('Escape')
await page.evaluate((id) => window.api.removeAgent(id), lander)

// ---- Dialogs and popovers ----
await page.click('.head-actions button:has-text("Import")')
await page.waitForSelector('.import-modal')
await shot('import-pick')
await page.click('.import-modal button:has-text("Close")')
await page.click('.head-actions button:has-text("+ Agent")')
await page.waitForSelector('.modal-form')
await shot('add-agent')
await page.click('.modal-form button:has-text("Cancel")')
await page.click('.crew-switch')
await page.waitForSelector('.crews-pop')
await shot('crew-picker')
await page.keyboard.press('Escape')
await tab('Board')
await shot('board-empty')
await tab('Comms')

// ---- Build mode: leaving with unsaved changes asks; auto-arrange over changes asks ----
await page.click('.seg button:text-is("Build")')
await page.waitForSelector('.build-panel')
await page.fill('.build-room input', 'x').catch(() => undefined)
const roomInput = page.locator('.build-room input')
if (!(await roomInput.count())) {
  // Select a room by clicking the middle of the map first.
  const box = (await page.locator('.cam-canvas').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}
if (await roomInput.count()) {
  await roomInput.fill('Renamed room')
  const before = dialogs.length
  await page.click('.seg button:text-is("Map")')
  await page.waitForTimeout(300)
  check(
    'leaving Build mode with changes asks',
    dialogs.length === before + 1 && /Leave Build mode/.test(dialogs[before] ?? ''),
    dialogs[before]
  )
  check('still in Build mode after dismissing', !!(await page.locator('.build-panel').count()))
  await page.click('.build-actions button:has-text("Auto-arrange")')
  await page.waitForTimeout(300)
  check(
    'auto-arrange over changes asks',
    /hand-made layout/.test(dialogs.at(-1) ?? ''),
    dialogs.at(-1)
  )
  await page.click('.build-actions button:has-text("Discard")')
  await page.click('.seg button:text-is("Map")')
} else console.log('  (no room could be selected in Build mode; confirm checks skipped)')

await app.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed', `· shots in ${shots}`)
process.exit(failed ? 1 : 0)

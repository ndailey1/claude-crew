// Screenshots of the CEO as an AI teammate, on a throwaway crew: the roster, the CEO's Comms,
// one delegation that needs an approval (the Owner asks the CEO, Ops does it, asks for the
// Owner's OK with the CEO's framing, the CEO reports back), the briefing headline, the
// "while you were away" headline, and the Owner walking the office. A handful of tiny Haiku
// calls on your plan. Window off-screen, userData asserted.
//   npx electron-vite build && SHOTS=<dir> USER_DATA=<scratch> npx tsx scripts/ceo-shots.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const shots = process.env.SHOTS ?? resolve('sandbox/ceo-shots')
const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
rmSync(userData, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })
mkdirSync(userData, { recursive: true })
const SIZES: [number, number][] = [
  [1440, 900],
  [2560, 1440]
]

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
const page = await app.firstWindow()
await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] })
await page.waitForSelector('.comms-agent')

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot | undefined> =>
  (await snap()).agents.find((a) => a.agent.id === id)
let n = 0
async function shoot(name: string, both = true): Promise<void> {
  n++
  for (const [w, h] of both ? SIZES : [SIZES[0]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(500)
    await page.screenshot({
      path: join(shots, `${String(n).padStart(2, '0')}-${name}-${w}x${h}.png`)
    })
  }
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] })
  await page.waitForTimeout(300)
}
async function until(what: string, fn: () => Promise<boolean>, ms = 180_000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await page.waitForTimeout(500)
  }
  console.log(`  (timed out waiting for ${what})`)
  return false
}
const select = (id: string): Promise<void> => page.click(`.crew-row[data-agent="${id}"]`)
const log = (s: AgentSnapshot | undefined): void => {
  for (const e of s?.log ?? []) {
    if (e.kind === 'task') console.log(`  TASK [${e.from ?? 'You'}]: ${e.text.slice(0, 160)}`)
    else if (e.kind === 'tool_use') console.log(`  tool ${e.name}: ${e.summary.slice(0, 120)}`)
    else if (e.kind === 'board') console.log(`  NOTE: ${e.text.slice(0, 200)}`)
    else if (e.kind === 'text') console.log(`  says: ${e.text.slice(0, 300)}`)
    else if (e.kind === 'permission') console.log(`  perm ${e.decision} ${e.by ?? ''}`)
    else if (e.kind === 'result')
      console.log(
        `  RESULT ok=${e.result.ok} $${e.result.usage?.costUsd.toFixed(4)} ${e.result.turns} turns`
      )
    else if (e.kind === 'error') console.log(`  ERR ${e.text}`)
  }
}

// Everyone on Haiku; the Owner's desk and the roster as the app opens.
for (const id of ['engineer', 'researcher', 'product', 'ops', 'designer'])
  await page.evaluate(({ id }) => window.api.updateAgent(id, { model: 'haiku' }), { id })
await page.waitForTimeout(1500)
await shoot('roster-and-ceo-comms')

// ---- One delegation with an approval ----
// On Auto (the default) the file would be written without a card.
await page.evaluate(() => window.api.updateAgent('ops', { access: 'default' }))
await select('ceo')
await page.fill(
  '.composer textarea',
  'Have Ops create a file called hello.txt in their folder containing just the word hi, then tell me when it is done.'
)
await page.waitForTimeout(300)
await shoot('owner-asks-ceo', false)
await page.click('.composer button[type="submit"]')
await until('the CEO to delegate', async () =>
  ((await agentOf('ceo'))?.log ?? []).some(
    (e) => e.kind === 'tool_use' && e.name === 'mcp__crew__delegate'
  )
)
await page.waitForTimeout(800)
await shoot('ceo-delegating')
await until('Ops to ask for approval', async () => !!(await agentOf('ops'))?.permission)
await page.waitForTimeout(1200)
await shoot('ops-working-map', false)
await select('ops')
await page.waitForTimeout(600)
await shoot('approval-with-ceo-framing')
await page.click('.inbox-chip')
await page.waitForTimeout(500)
await shoot('approvals-inbox', false)
await page.keyboard.press('Escape')
const ops = await agentOf('ops')
await page.evaluate(({ id, req }) => window.api.respond(id, req, 'allow'), {
  id: 'ops',
  req: ops!.permission!.id
})
await until(
  'the CEO to report back',
  async () => {
    const s = await snap()
    const ceo = s.agents.find((a) => a.agent.id === 'ceo')!
    const o = s.agents.find((a) => a.agent.id === 'ops')!
    for (const p of o.permissions)
      await page.evaluate(({ id, req }) => window.api.respond(id, req, 'allow'), {
        id: 'ops',
        req: p.id
      })
    const wake = ceo.log.findIndex((e) => e.kind === 'task' && /reported back/.test(e.text))
    return wake >= 0 && !ceo.agent.running && ceo.log.slice(wake).some((e) => e.kind === 'text')
  },
  240_000
)
await select('ceo')
await page.waitForTimeout(800)
await shoot('ceo-reports-back')
console.log('== CEO')
log(await agentOf('ceo'))
console.log('== Ops')
log(await agentOf('ops'))

// ---- Briefing: the managers report, the CEO sums up ----
await page.click('.tabs button:has-text("Briefing")')
await page.click('.briefing-head button.primary')
await until('the briefing to finish', async () => !!(await snap()).briefing?.finishedAt, 300_000)
await page.waitForTimeout(500)
await shoot('briefing-headline')
console.log('briefing headline:', (await snap()).briefing?.headline?.text)

// ---- Away: a direct request to Engineer while away, then the CEO's digest headline ----
await page.click('.away-chip')
await until('away mode', async () => (await snap()).away.on)
await page.evaluate(() =>
  window.api.run('engineer', 'Reply with one short friendly sentence saying hello. Use no tools.')
)
await until('Engineer to finish', async () => {
  const e = await agentOf('engineer')
  return !!e && !e.agent.running && e.log.some((x) => x.kind === 'result')
})
await page.click('.away-chip')
await page.waitForSelector('.digest-modal')
await until(
  'the digest headline',
  async () => typeof (await snap()).away.digest?.headline === 'string',
  120_000
)
await page.waitForTimeout(400)
await shoot('away-digest-headline')
console.log('digest headline:', (await snap()).away.digest?.headline)
await page.click('.digest-modal button:has-text("Got it")')

// ---- The Owner walks the office ----
await page.click('.tabs button:has-text("Comms")')
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(800)
for (const key of ['a', 'a', 's', 's', 's', 'a']) {
  await page.keyboard.down(key)
  await page.waitForTimeout(260)
  await page.keyboard.up(key)
  await page.waitForTimeout(120)
}
await page.waitForTimeout(600)
await shoot('owner-walking')
// Talk to the CEO from the floor: walk back up to it.
await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(1500)
await shoot('map-after', false)

const totals = (await snap()).agents.map(
  (a) => `${a.agent.name} $${a.usage.today.costUsd.toFixed(3)}`
)
console.log(`Spend today (SDK estimate): ${totals.join(', ')}`)
await app.close()
console.log(`shots in ${shots}`)

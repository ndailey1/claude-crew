// One agent messages another over the crew board; the idle target is woken and sees the DM.
// Runs against a throwaway userData so the real crew is untouched. Uses tiny Haiku tasks.
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const root = process.env.DM_TMP ?? join(tmpdir(), 'crew-dm-check')
const userData = join(root, 'userData')
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.waitForSelector('.comms-agent')

const ids = ['engineer', 'ops']
const names = await page.evaluate(async (ids) => {
  for (const id of ids) await window.api.updateAgent(id, { model: 'haiku' })
  const snap = await window.api.snapshot()
  return ids.map((id) => snap.agents.find((a) => a.agent.id === id)!.agent.name)
}, ids)
await page.evaluate(
  ({ id, to }) =>
    window.api.run(
      id,
      `Tiny messaging test. Call message_agent once to send ${to} the text "ping: what is 2+2?". ` +
        'Do nothing else and reply in one short sentence.'
    ),
  { id: ids[0], to: names[1] }
)

// Wait for the sender to finish and the woken target (and anything it starts) to go idle.
const deadline = Date.now() + 180_000
let sawTarget = false
while (Date.now() < deadline) {
  const snap = await page.evaluate(() => window.api.snapshot())
  const mine = snap.agents.filter((a) => ids.includes(a.agent.id))
  for (const a of mine)
    if (a.permission)
      await page.evaluate((a) => window.api.respond(a.agent.id, a.permission!.id, 'deny'), a)
  sawTarget ||= mine[1].log.some((e) => e.kind === 'task')
  if (sawTarget && mine.every((a) => !a.agent.running && !a.agent.queued)) break
  await page.waitForTimeout(500)
}

const snap = await page.evaluate(() => window.api.snapshot())
for (const a of snap.agents.filter((a) => ids.includes(a.agent.id))) {
  console.log(`\n== ${a.agent.name} (${a.agent.status})`)
  for (const e of a.log) {
    if (e.kind === 'task') console.log(`  TASK: ${e.text.slice(0, 160)}`)
    else if (e.kind === 'tool_use') console.log(`  tool ${e.name}: ${e.summary.slice(0, 100)}`)
    else if (e.kind === 'tool_result' && e.toolUseId)
      console.log(`  result: ${e.text.slice(0, 160)}`)
    else if (e.kind === 'board') console.log(`  FEED NOTE: ${e.text}`)
    else if (e.kind === 'text') console.log(`  says: ${e.text.slice(0, 200)}`)
    else if (e.kind === 'error') console.log(`  error: ${e.text}`)
  }
}
await app.close()

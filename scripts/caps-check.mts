// Connectors & skills in Profile: the card lists what this computer's Claude setup gives a
// teammate (asked of Claude without sending it anything), unticking one saves it as switched
// off for that teammate only, and it is kept in the crew's roster file. What is listed depends
// on the computer, so the checks adapt to it.
// With LIVE=1 (needs at least one skill; one tiny Haiku task on your Claude plan), a teammate
// asked to load a switched-off skill is refused without the Owner being asked.
// Runs against a throwaway userData.
// Usage: CAPS_TMP=<scratch dir> [LIVE=1] npx tsx scripts/caps-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const tmp = process.env.CAPS_TMP
if (!tmp) throw new Error('Set CAPS_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'caps-check')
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

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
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
const agent = async (id: string): Promise<CrewSnapshot['agents'][number]> =>
  (await page.evaluate(() => window.api.snapshot())).agents.find((a) => a.agent.id === id)!

const found = await page.evaluate(() => window.api.capabilities('engineer'))
console.log(`This computer: ${found.connectors.length} connectors, ${found.skills.length} skills`)
check(
  "the crew's own tools are not listed as a connector",
  !found.connectors.some((c) => c.name === 'crew' || c.name === 'guide'),
  found.connectors.map((c) => c.name)
)
check(
  'no connector is still connecting',
  found.connectors.every((c) => c.status !== 'pending'),
  found.connectors
)
check(
  'Guide gets nothing from the Claude setup',
  JSON.stringify(await page.evaluate(() => window.api.capabilities('guide'))) ===
    JSON.stringify({ connectors: [], skills: [] })
)
check(
  'the CEO has connectors but no skills',
  (await page.evaluate(() => window.api.capabilities('ceo'))).skills.length === 0
)

// The card in the Engineer's Profile.
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.locator('.tabs button', { hasText: 'Profile' }).click()
const card = page.locator('.config-card[data-section="Connectors & skills"]')
await card.locator('.config-card-head').click()
await card.locator('.caps-list').first().waitFor({ timeout: 30_000 })
check(
  'the card lists every connector',
  (await card.locator('.caps-list:not(.caps-skills) label').count()) === found.connectors.length
)
check(
  'everything starts switched on',
  (await card.locator('input[type=checkbox]:not(:checked)').count()) === 0
)

const skill = found.skills[0]?.name
if (skill) {
  check(
    'the card lists every skill',
    (await card.locator('.caps-skills label').count()) === found.skills.length
  )
  await card.locator('.caps-skills label', { hasText: skill }).first().locator('input').uncheck()
  await card.locator('.config-status.saved').waitFor({ timeout: 5000 })
  check(
    'unticking a skill saves it as switched off',
    JSON.stringify((await agent('engineer')).settings.blockedSkills) === JSON.stringify([skill]),
    (await agent('engineer')).settings.blockedSkills
  )
  check('for that teammate only', (await agent('researcher')).settings.blockedSkills.length === 0)
} else console.log('SKIP skills: this computer has none of its own')

const connector = found.connectors[0]?.name
if (connector) {
  await card
    .locator('.caps-list:not(.caps-skills) label', { hasText: connector })
    .first()
    .locator('input')
    .uncheck()
  await page.waitForFunction(
    async (name) =>
      (await window.api.snapshot()).agents
        .find((a) => a.agent.id === 'engineer')!
        .settings.blockedConnectors.includes(name),
    connector
  )
  check('unticking a connector saves it as switched off', true)
} else console.log('SKIP connectors: this computer has none set up')

if (skill || connector) {
  const active = JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active
  const stored = JSON.parse(
    readFileSync(join(userData, 'crews', active, 'crew.json'), 'utf8')
  ).find((a: { id: string }) => a.id === 'engineer')
  check(
    'kept in the roster file',
    (!skill || stored.blockedSkills.includes(skill)) &&
      (!connector || stored.blockedConnectors.includes(connector)),
    { skills: stored.blockedSkills, connectors: stored.blockedConnectors }
  )
  await card.locator('.config-card-head').click()
  const off = (skill ? 1 : 0) + (connector ? 1 : 0)
  check(
    'the closed card says how many are off',
    ((await card.locator('.config-summary').textContent()) ?? '').startsWith(`${off} switched off`),
    await card.locator('.config-summary').textContent()
  )
}

// ---- LIVE: a switched-off skill is refused, and the Owner isn't asked ----
if (process.env.LIVE === '1' && skill) {
  await page.evaluate(
    ([name]) =>
      window.api.run(
        'engineer',
        `Use the Skill tool to load the skill named "${name}" once, then reply with one word: ` +
          'LOADED if its instructions loaded, or REJECTED if the tool refused.',
        'low',
        null,
        'haiku'
      ),
    [skill]
  )
  let asked = false
  for (let i = 0; i < 360; i++) {
    const a = await agent('engineer')
    asked ||= a.permissions.some((p) => p.toolName === 'Skill')
    if (a.log.some((e) => e.kind === 'result') && !a.agent.running) break
    // Anything else it asks for is turned down: only the Skill call matters here.
    for (const p of a.permissions)
      await page.evaluate(([id]) => window.api.respond('engineer', id, 'deny'), [p.id])
    await page.waitForTimeout(500)
  }
  const log = (await agent('engineer')).log
  const call = log.find((e) => e.kind === 'tool_use' && e.name === 'Skill')
  const result =
    call?.kind === 'tool_use'
      ? log.find((e) => e.kind === 'tool_result' && e.toolUseId === call.toolUseId)
      : undefined
  check(
    'live: the teammate tried the skill',
    !!call,
    log.map((e) => e.kind)
  )
  check('live: the call was refused', result?.kind === 'tool_result' && result.isError, result)
  check('live: the Owner was not asked about it', !asked)
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

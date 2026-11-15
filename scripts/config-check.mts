import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/config-check')
const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${scratch}`],
  env: { ...process.env, CREW_TOUR: 'off' }
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')

await page.click('.crew-row:has-text("Researcher")')
await page.click('.tabs button:has-text("Profile")')
for (const title of ['Purpose', 'Personality', 'Model', 'Access'])
  await page.click(`.config-card-head:has-text("${title}")`)

await page.waitForFunction(
  () => document.querySelectorAll('.config-card select option').length > 1,
  null,
  {
    timeout: 60_000
  }
)
const options = await page.locator('.config-card:has-text("Model") select option').allInnerTexts()
console.log('[c1] models offered:', options.join(' | '))

const haiku = await page.evaluate(() => {
  const opts = [...document.querySelectorAll<HTMLOptionElement>('.config-card select option')]
  return opts.find((o) => /haiku/i.test(o.textContent ?? '') || /haiku/i.test(o.value))?.value ?? ''
})
await page.fill('.config-card:has-text("Purpose") textarea', 'Find answers fast and cite sources')
await page.click('.choice-grid button:has-text("Terse")')
if (haiku) await page.selectOption('.config-card:has-text("Model") select', haiku)
await page.check('.check-list label:has-text("Running commands") input')
await page.screenshot({ path: `${shots}/11-config-edit.png` })
// Every card saves by itself: clicks at once, typed text a moment after typing stops.
await page.waitForSelector('.config-card:has-text("Access") .config-status.saved')
await page.waitForTimeout(1500)
console.log('[c2] saved by itself')

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
const active = JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active
const stored = JSON.parse(readFileSync(join(userData, 'crews', active, 'crew.json'), 'utf8')).find(
  (a: { id: string }) => a.id === 'researcher'
)
console.log('[c3] persisted:', {
  purpose: stored.purpose,
  personality: stored.personality,
  model: stored.model,
  blockedTools: stored.blockedTools
})

await page.click('.tabs button:has-text("Chat")')
await page.fill('.composer textarea', 'Reply with exactly one word: ok')
await page.click('button:has-text("Send task")')
await page.locator('.crew-row:has-text("Researcher") .crew-status:has-text("Done")').waitFor({
  timeout: 120_000
})
console.log('[c4] task meta:', await page.locator('.entry.task .entry-meta').last().innerText())

// Per-request effort on the Engineer (default model).
await page.click('.crew-row:has-text("Engineer")')
const effortPick = '.effort-pick:has-text("Effort") select'
await page.waitForSelector(effortPick)
console.log(
  '[c5] effort options:',
  (await page.locator(`${effortPick} option`).allInnerTexts()).join(' | ')
)
await page.selectOption(effortPick, 'low')
// Kept cheap: Haiku for this one request too, picked in the composer.
if (haiku) await page.selectOption('.effort-pick:has-text("Model") select', haiku)
await page.fill('.composer textarea', 'Reply with exactly one word: low')
await page.click('button:has-text("Send task")')
await page.locator('.crew-row:has-text("Engineer") .crew-status:has-text("Done")').waitFor({
  timeout: 120_000
})
console.log('[c5] task meta:', await page.locator('.entry.task .entry-meta').last().innerText())
console.log('[c5] reply:', (await page.locator('.entry.text .prose').allInnerTexts()).at(-1))

// Restore defaults so other tests aren't affected.
await page.click('.tabs button:has-text("Profile")')
await page.evaluate(() =>
  window.api.updateAgent('researcher', {
    purpose: '',
    personality: 'balanced',
    model: null,
    blockedTools: []
  })
)
await app.close()

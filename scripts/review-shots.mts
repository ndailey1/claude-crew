import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/review-shots')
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
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')
await page.evaluate(() => {
  localStorage.setItem('crew.view', 'map')
  localStorage.setItem('crew.theme', 'midnight')
  location.reload()
})
await page.waitForSelector('.cam-canvas')
await page.waitForTimeout(3000)
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${shots}/r-${name}.png` })

await shot('1-map')
await page.click('.crew-row:has-text("Engineer")')
await page.fill('.composer textarea', 'Say hello in one short sentence.')
await page.click('button:has-text("Send task")')
await page
  .locator('.crew-row:has-text("Engineer") .crew-status:has-text("Done")')
  .waitFor({ timeout: 90_000 })
await page.waitForTimeout(1500)
await shot('2-comms-follow')
await page.click('.tabs button:has-text("Profile")')
await page.click('.config-card-head:has-text("Staff")')
await shot('3-config')
await page.click('.tabs button:has-text("Briefing")')
await shot('4-briefing')
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(1200)
await shot('5-play')
await page.click('.seg button:text-is("Build")')
await page.waitForTimeout(1200)
await shot('6-build')
await page.click('.seg button:text-is("Map")')
await page.click('button:has-text("+ Add agent")')
await shot('7-add-agent')
await app.close()

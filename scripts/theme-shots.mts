import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/theme-shots')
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
for (const theme of ['Midnight', 'Forest', 'Synthwave', 'Daylight']) {
  await page.click(`.theme-dot[title="${theme}"]`)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${shots}/theme-${theme.toLowerCase()}.png` })
}
await page.click('.theme-dot[title="Midnight"]')
await app.close()

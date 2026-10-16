import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const app = await electron.launch({
  args: [resolve('out/main/index.js')],
  env: { ...process.env, CREW_TOUR: 'off' }
})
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

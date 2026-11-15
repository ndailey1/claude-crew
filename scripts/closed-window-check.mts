// A show or hide reported for a window that is already gone must not throw (Electron's own
// listener otherwise raises "Object has been destroyed" as an error dialog). No Claude calls.
// Usage: CLOSED_TMP=<scratch dir> npx tsx scripts/closed-window-check.mts (after a build)
import './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const scratch = process.env.CLOSED_TMP
if (!scratch) throw new Error('Set CLOSED_TMP to a scratch folder; refusing to use the real crew')
const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${resolve(scratch)}`],
  env: { ...process.env, CREW_TOUR: 'off' }
})
const page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')
const thrown = await app.evaluate(async ({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  const closed = new Promise((done) => win.once('closed', done))
  win.destroy()
  await closed
  try {
    for (const event of ['show', 'hide', 'minimize', 'maximize', 'restore']) win.emit(event)
    return null
  } catch (err) {
    return String(err)
  }
})
await app.close()
console.log(
  `${thrown ? 'FAIL' : 'PASS'}  a late show or hide on a closed window is ignored`,
  thrown ?? ''
)
if (thrown) process.exit(1)
console.log('All passed')

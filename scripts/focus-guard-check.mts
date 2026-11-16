// Keeps test runs from stealing the Owner's keyboard. Does not launch the app: it reads the
// sources and fails when a script that launches the app does not import ./test-env.mts first, or
// when the main process shows or focuses a window outside a testMode branch, posts a
// notification or badge, or opens a dialog or a file, folder or web page (shell) in test mode,
// or the test window or the Preview window starts on-screen or takes mouse events, or a window
// ignores mouse events outside test mode.
//   npx tsx scripts/focus-guard-check.mts
import { readdirSync, readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (dir: string, f: string): string => readFileSync(new URL(`${dir}/${f}`, root), 'utf8')
const bad: string[] = []

for (const f of readdirSync(new URL('scripts', root)).filter((n) => n.endsWith('.mts'))) {
  if (f === 'test-env.mts' || f === 'focus-guard-check.mts') continue
  const src = read('scripts', f)
  const code = src.split('\n').filter((l) => !l.trimStart().startsWith('//'))
  if (code.some((l) => /bringToFront\(/.test(l))) bad.push(`scripts/${f}: calls bringToFront()`)
  if (!/_electron|electron\.launch|\.launch\(/.test(code.join('\n'))) continue
  const first = code.find((l) => /^\s*import\b/.test(l))
  if (!first || !/test-env/.test(first))
    bad.push(`scripts/${f}: launches the app but test-env.mts is not its first import`)
}

for (const f of readdirSync(new URL('src/main', root)).filter((n) => n.endsWith('.ts'))) {
  const lines = read('src/main', f).split('\n')
  lines.forEach((l, i) => {
    if (!/\b(?:win|mainWindow|app)\.(?:focus|show)\(\)/.test(l)) return
    if (!lines.slice(Math.max(0, i - 8), i + 1).some((x) => x.includes('testMode')))
      bad.push(`src/main/${f}:${i + 1}: show()/focus() outside a testMode branch: ${l.trim()}`)
  })
}

// Notifications, the dock badge and dialogs can sound, prompt or activate the app.
const stripped = (src: string): string[] => src.split('\n')
const alerts = stripped(read('src/main', 'alerts.ts'))
alerts.forEach((l, i) => {
  if (!/new Notification\(|\.setBadgeCount\(/.test(l)) return
  if (
    !alerts
      .slice(Math.max(0, i - 8), i + 1)
      .some((x) => /if \(testMode\)|testMode\)? return/.test(x))
  )
    bad.push(`src/main/alerts.ts:${i + 1}: notification/badge not guarded by testMode: ${l.trim()}`)
})
for (const f of readdirSync(new URL('src/main', root)).filter((n) => n.endsWith('.ts'))) {
  if (f === 'alerts.ts') continue
  stripped(read('src/main', f)).forEach((l, i) => {
    if (/new Notification\(|\.setBadgeCount\(/.test(l))
      bad.push(`src/main/${f}:${i + 1}: notification/badge outside alerts.ts: ${l.trim()}`)
  })
}
const index = read('src/main', 'index.ts')
const indexLines = index.split('\n')
for (const fn of ['showOpenDialog', 'showSaveDialog', 'showMessageBox', 'showErrorBox']) {
  const at = indexLines.findIndex((l) => l.includes(`dialog.${fn} =`))
  if (at < 0 || !indexLines.slice(Math.max(0, at - 6), at).some((l) => l.includes('if (testMode)')))
    bad.push(`src/main/index.ts: dialog.${fn} is not replaced inside an if (testMode) block`)
}
const testBlock = indexLines.findIndex((l) => l.startsWith('if (testMode) {'))
const testBlockEnd = indexLines.findIndex((l, i) => i > testBlock && l.startsWith('}'))
for (const fn of ['openPath', 'openExternal', 'showItemInFolder']) {
  const at = indexLines.findIndex((l) => l.includes(`shell.${fn} =`))
  if (testBlock < 0 || at <= testBlock || at >= testBlockEnd)
    bad.push(`src/main/index.ts: shell.${fn} is not replaced inside an if (testMode) block`)
}
if (!/testMode \? \{[^}]*x: -\d+[^}]*opacity: 0/.test(index))
  bad.push('src/main/index.ts: test-mode window is not created off-screen with opacity 0')
if (
  !/testMode \? \{[^}]*show: false[^}]*x: -\d+[^}]*y: -\d+[^}]*opacity: 0/.test(
    read('src/main', 'preview.ts')
  )
)
  bad.push('src/main/preview.ts: test-mode Preview window is not hidden, off-screen and opacity 0')
// macOS can pull an off-screen window back on-screen, so the invisible test windows must also let
// clicks through, or they would swallow the Owner's clicks. Only in test mode: the real app
// must still take clicks.
const code = (f: string): string[] =>
  read('src/main', f)
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
for (const [f, w] of [
  ['index.ts', 'mainWindow'],
  ['preview.ts', 'win']
]) {
  if (!code(f).some((l) => l.includes(`if (testMode) ${w}.setIgnoreMouseEvents(true)`)))
    bad.push(`src/main/${f}: test-mode window does not ignore mouse events`)
}
for (const f of readdirSync(new URL('src/main', root)).filter((n) => n.endsWith('.ts'))) {
  code(f).forEach((l) => {
    if (
      /setIgnoreMouseEvents\(/.test(l) &&
      !/if \(testMode\) \w+\.setIgnoreMouseEvents\(true\)/.test(l)
    )
      bad.push(`src/main/${f}: setIgnoreMouseEvents outside an if (testMode) line: ${l.trim()}`)
  })
}

if (bad.length) {
  console.error(bad.map((b) => `FAIL ${b}`).join('\n'))
  process.exit(1)
}
console.log(
  'PASS test-env first everywhere; no show()/focus() outside testMode; notifications, badge and dialogs silent in testMode; shell opens stubbed in testMode; main and Preview windows start off-screen and ignore the mouse in testMode only'
)

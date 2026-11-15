// Keeps test runs from stealing the Owner's keyboard. Does not launch the app: it reads the
// sources and fails when a script that launches the app does not import ./test-env.mts first, or
// when the main process shows or focuses a window outside a testMode branch.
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

if (bad.length) {
  console.error(bad.map((b) => `FAIL ${b}`).join('\n'))
  process.exit(1)
}
console.log(
  'PASS every launching script imports test-env first; no show()/focus() outside testMode'
)

// Which web addresses get a Preview button (src/renderer/src/previewUrls.ts), without the app.
// Usage: npx tsx scripts/preview-check.mts
import { localUrls } from '../src/renderer/src/previewUrls'
const cases: [string, string[]][] = [
  ['  ➜  Local:   http://localhost:5173/\n  ➜  Network: use --host', ['http://localhost:5173/']],
  ['Listening on http://0.0.0.0:8000.', ['http://localhost:8000']],
  ['\u001b[32mhttp://127.0.0.1:3000\u001b[39m ready', ['http://127.0.0.1:3000']],
  ['see https://example.com and http://localhost:3000/docs', ['http://localhost:3000/docs']],
  ['nothing here', []]
]
let failed = 0
for (const [text, want] of cases) {
  const got = localUrls(text)
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(text).slice(0, 50)} -> ${JSON.stringify(got)}`
  )
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)

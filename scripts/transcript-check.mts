// The Markdown that Export writes (src/shared/transcript.ts), without the app.
// Usage: npx tsx scripts/transcript-check.mts
import { transcriptMarkdown } from '../src/shared/transcript'

const md = transcriptMarkdown('Engineer', [
  { kind: 'task', ts: 0, text: 'Add a test' },
  { kind: 'text', ts: 1, text: 'On it.' },
  { kind: 'tool_use', ts: 2, toolUseId: 't', name: 'Bash', summary: 'npm test' },
  { kind: 'tool_result', ts: 3, toolUseId: 't', isError: false, text: 'LONG OUTPUT' },
  { kind: 'permission', ts: 4, toolName: 'Write', decision: 'deny', by: 'Owner away' },
  { kind: 'result', ts: 5, result: { ok: true, durationMs: 4000, turns: 2, text: 'Added.' } }
])
const want = [
  '# Engineer: conversation',
  '## You ·',
  'Add a test',
  '**Engineer:** On it.',
  '- Bash: `npm test`',
  '- Denied Write (Owner away)',
  '**Done** after 4s',
  'Added.'
]
let failed = 0
for (const w of want) {
  const ok = md.includes(w)
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  has ${JSON.stringify(w)}`)
}
const quiet = !md.includes('LONG OUTPUT')
if (!quiet) failed++
console.log(`${quiet ? 'PASS' : 'FAIL'}  leaves tool output out`)
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)

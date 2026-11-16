// Release gate: seeds a scratch repo with a reviewed history and an unreviewed one. No app launch.
// Usage: npx tsx scripts/release-gate-check.mts
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
// @ts-expect-error plain .mjs module
import { findUnreviewed, parseApproved } from './release-gate.mjs'

let failed = 0
const check = (name: string, ok: boolean): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
}
const dir = mkdtempSync(join(tmpdir(), 'release-gate-'))
const git = (...a: string[]): string => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd: dir,
    encoding: 'utf8'
  })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}
const commit = (file: string, msg: string): string => {
  writeFileSync(join(dir, file), msg + Math.random())
  git('add', '.')
  git('commit', '-m', msg)
  return git('rev-parse', 'HEAD')
}
try {
  git('init', '-q', '-b', 'main')
  commit('a.txt', 'base')
  git('tag', 'v1.0.0')
  const fix = commit('a.txt', 'fix one')
  const feat = commit('b.txt', 'feature two')
  commit('package.json', 'Release 1.0.1')
  git('checkout', '-q', '-b', 'side', fix)
  commit('c.txt', 'side work')
  git('checkout', '-q', 'main')
  git('merge', '--no-ff', '-m', 'Merge side', 'side')

  const log = `| table | row | ${feat} | Approved |\nApproved: ${fix.slice(0, 7)}\nApproved: ${feat}\n`
  check('parses only Approved: lines', parseApproved(log).length === 2)
  check('table rows are not trusted', parseApproved(`| ${fix} | Approved |`).length === 0)

  const side = git('rev-parse', 'side')
  let r = findUnreviewed(dir, log + `Approved: ${side}\n`)
  check(
    'fully reviewed history passes (release and merge commits covered)',
    r.missing.length === 0 && r.tag === 'v1.0.0'
  )

  r = findUnreviewed(dir, log)
  check(
    'unreviewed commit is listed, and only it',
    r.missing.length === 1 && r.missing[0].sha === side.slice(0, 7)
  )

  r = findUnreviewed(dir, `Approved: ${fix}\n`)
  check(
    'unreviewed history lists every missing commit',
    r.missing.map((c: { subject: string }) => c.subject).join() === 'feature two,side work'
  )

  commit('src.ts', 'Release 1.0.2')
  r = findUnreviewed(dir, log + `Approved: ${side}\n`)
  check(
    'a "Release" commit that changes code is not covered',
    r.missing.length === 1 && r.missing[0].subject === 'Release 1.0.2'
  )

  const gate = spawnSync(
    'node',
    [
      '-e',
      `import('${join(process.cwd(), 'scripts/release-gate.mjs')}').then(m=>m.requireReviewed(${JSON.stringify(dir)}))`
    ],
    {
      env: { ...process.env, REVIEW_LOG: join(dir, 'REVIEW.md') },
      encoding: 'utf8'
    }
  )
  writeFileSync(join(dir, 'REVIEW.md'), log)
  const blocked = spawnSync(
    'node',
    [
      '-e',
      `import('${join(process.cwd(), 'scripts/release-gate.mjs')}').then(m=>m.requireReviewed(${JSON.stringify(dir)}))`
    ],
    {
      env: { ...process.env, REVIEW_LOG: join(dir, 'REVIEW.md') },
      encoding: 'utf8'
    }
  )
  check(
    'requireReviewed exits 1 and names the commit',
    blocked.status === 1 && blocked.stderr.includes('Release 1.0.2')
  )
  check('missing log also blocks', gate.status === 1 && gate.stderr.includes('cannot check'))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)

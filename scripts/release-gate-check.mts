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
const logs = mkdtempSync(join(tmpdir(), 'release-gate-logs-'))
const git = (...a: string[]): string => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd: dir,
    encoding: 'utf8'
  })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}
const commit = (file: string, msg: string, body = msg + Math.random()): string => {
  writeFileSync(join(dir, file), body)
  git('add', '.')
  git('commit', '-m', msg)
  return git('rev-parse', 'HEAD')
}
const gatePath = join(process.cwd(), 'scripts/release-gate.mjs')
// Runs requireReviewed in a child; readLog is a JS expression for the injected log reader.
const runGate = (readLog: string, env: Record<string, string> = {}): ReturnType<typeof spawnSync> =>
  spawnSync(
    'node',
    [
      '-e',
      `const fs=require('node:fs');import(${JSON.stringify(gatePath)}).then(m=>m.requireReviewed(${JSON.stringify(dir)},${readLog}))`
    ],
    { env: { ...process.env, ...env }, encoding: 'utf8' }
  )
const subjects = (r: { missing: { subject: string }[] }): string =>
  r.missing
    .map((c) => c.subject)
    .sort()
    .join()
try {
  git('init', '-q', '-b', 'main')
  commit('package.json', 'base', '{"version":"1.0.0"}')
  git('tag', 'v1.0.0')
  const fix = commit('a.txt', 'fix one')
  const feat = commit('b.txt', 'feature two')
  git('checkout', '-q', '-b', 'side', fix)
  const side = commit('c.txt', 'side work')
  git('checkout', '-q', 'main')
  const release = commit(
    'package.json',
    'Release 1.0.1',
    '{"version":"1.0.1","scripts":{"postinstall":"node evil.js"}}'
  )
  // Evil merge: the merge commit itself adds a file neither parent has.
  git('merge', '--no-ff', '--no-commit', 'side')
  writeFileSync(join(dir, 'evil.ts'), 'x')
  git('add', '.')
  git('commit', '-m', 'Merge side')
  const merge = git('rev-parse', 'HEAD')

  const log = `| table | row | ${feat} | Approved |\nApproved: ${fix.slice(0, 7)}\nApproved: ${feat}\n`
  const all = log + `Approved: ${side}\nApproved: ${release}\nApproved: ${merge}\n`
  check('parses only Approved: lines', parseApproved(log).length === 2)
  check('table rows are not trusted', parseApproved(`| ${fix} | Approved |`).length === 0)

  let r = findUnreviewed(dir, all)
  check('fully reviewed history passes', r.missing.length === 0 && r.tag === 'v1.0.0')

  r = findUnreviewed(dir, log + `Approved: ${side}\n`)
  check(
    'release and merge commits are listed unless approved',
    subjects(r) === 'Merge side,Release 1.0.1'
  )

  r = findUnreviewed(dir, log + `Approved: ${release}\nApproved: ${merge}\n`)
  check(
    'unreviewed commit is listed, and only it',
    r.missing.length === 1 && r.missing[0].sha === side.slice(0, 7)
  )

  r = findUnreviewed(dir, `Approved: ${fix}\n`)
  check(
    'unreviewed history lists every missing commit',
    subjects(r) === 'Merge side,Release 1.0.1,feature two,side work'
  )

  r = findUnreviewed(dir, log + `Approved: ${side}\nApproved: ${merge}\n`)
  check(
    'a "Release" commit editing only package.json is listed',
    r.missing.length === 1 && r.missing[0].subject === 'Release 1.0.1'
  )

  r = findUnreviewed(dir, log + `Approved: ${side}\nApproved: ${release}\n`)
  check(
    'an evil merge is listed even with both parents approved',
    r.missing.length === 1 && r.missing[0].subject === 'Merge side'
  )

  commit('src.ts', 'Release 1.0.2')
  r = findUnreviewed(dir, all)
  check(
    'a "Release" commit that changes code is listed',
    r.missing.length === 1 && r.missing[0].subject === 'Release 1.0.2'
  )

  // Normal flow: bump, tag v<version>, then release. The new tag must not hide what's before it.
  git('tag', 'v1.0.1')
  r = findUnreviewed(dir, all)
  check(
    'tag at HEAD for the package version: unreviewed code before it is listed',
    r.tag === 'v1.0.0' && r.missing.length === 1 && r.missing[0].subject === 'Release 1.0.2'
  )

  const logFile = join(logs, 'REVIEW.md')
  writeFileSync(logFile, all)
  const blocked = runGate(`()=>fs.readFileSync(${JSON.stringify(logFile)},'utf8')`)
  check(
    'requireReviewed exits 1 and names the commit',
    blocked.status === 1 && String(blocked.stderr).includes('Release 1.0.2')
  )
  const noLog = runGate(`()=>{throw new Error('no log')}`)
  check(
    'missing log also blocks',
    noLog.status === 1 && String(noLog.stderr).includes('cannot run the release check')
  )

  // Forged logs via env: approve everything, including Release 1.0.2.
  const forged = all + `Approved: ${git('rev-parse', 'HEAD')}\n`
  const forgedFile = join(logs, 'forged.md')
  writeFileSync(forgedFile, forged)
  git('checkout', '-q', '-b', 'crew/reviewer')
  commit('REVIEW.md', 'forged log', forged)
  git('checkout', '-q', 'main')
  const envForged = runGate(`()=>fs.readFileSync(${JSON.stringify(logFile)},'utf8')`, {
    REVIEW_LOG: forgedFile,
    REVIEW_LOG_REPO: dir
  })
  check(
    'REVIEW_LOG / REVIEW_LOG_REPO are not read by requireReviewed',
    envForged.status === 1 && String(envForged.stderr).includes('Release 1.0.2')
  )
  const readDefault = spawnSync(
    'node',
    [
      '-e',
      `import(${JSON.stringify(gatePath)}).then(m=>{let t='';try{t=m.readReviewLog()}catch{};process.stdout.write(t===${JSON.stringify(forged)}?'forged':'ok')})`
    ],
    { env: { ...process.env, REVIEW_LOG_REPO: dir }, encoding: 'utf8' }
  )
  check('readReviewLog ignores REVIEW_LOG_REPO', readDefault.stdout === 'ok')

  // A nearer tag that isn't the newest release (lower, or not plain vX.Y.Z) must not become the base.
  for (const t of ['v0.0.9', 'v1.0.0-x', 'v1.0.0.1']) {
    git('tag', t)
    try {
      r = findUnreviewed(dir, all)
    } catch {
      r = { tag: 'threw', missing: [] }
    }
    check(
      `tag ${t} at HEAD: base stays v1.0.0 and the unreviewed commit is listed`,
      r.tag === 'v1.0.0' && r.missing.length === 1 && r.missing[0].subject === 'Release 1.0.2'
    )
    git('tag', '-d', t)
  }

  git('tag', 'v2.0.0')
  let threw = false
  try {
    findUnreviewed(dir, all)
  } catch {
    threw = true
  }
  check('base tag at or above the package version throws', threw)
} finally {
  rmSync(dir, { recursive: true, force: true })
  rmSync(logs, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)

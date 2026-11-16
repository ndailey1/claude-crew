// Release gate: every commit since the last release tag must have an "Approved: <sha>" line in
// Reviewer's log (REVIEW.md on the crew/reviewer branch of the project repo at DEFAULT_LOG_REPO).
// No exemptions: merge commits and version-bump commits need approval too. The base is the nearest
// v* tag other than v<package.json version>, so tagging the release before building changes nothing;
// a base tag at or above the package version is refused.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const DEFAULT_LOG_REPO = '/Users/nate/Claude Crew Projects/Claude Crew Enhancements'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0)
    throw new Error(`git ${args.join(' ')}: ${(r.stderr || r.error?.message || '').trim()}`)
  return r.stdout
}

// Shas (7+ hex chars) from lines that start with "Approved:".
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function parseApproved(text) {
  const shas = []
  for (const m of text.matchAll(/^Approved:[ \t]*([0-9a-f]{7,40})\b/gim))
    shas.push(m[1].toLowerCase())
  return shas
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function readReviewLog() {
  return git(DEFAULT_LOG_REPO, ['show', 'crew/reviewer:REVIEW.md'])
}

// "1.2.3" -> [1, 2, 3]; anything else throws.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v))
  if (!m) throw new Error(`not an x.y.z version: ${v}`)
  return m.slice(1).map(Number)
}

// Commits since the last release tag that are not approved. Returns { tag, missing }.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function findUnreviewed(root, logText) {
  const approved = parseApproved(logText)
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const pkg = parseVersion(version)
  const tag = git(root, [
    'describe',
    '--tags',
    '--match',
    'v*',
    '--exclude',
    `v${version}`,
    '--abbrev=0'
  ]).trim()
  const base = parseVersion(tag.slice(1))
  const cmp = base.map((n, i) => n - pkg[i]).find((d) => d !== 0) ?? 0
  if (cmp >= 0) throw new Error(`last tag ${tag} is not older than package version ${version}`)
  const missing = []
  for (const sha of git(root, ['rev-list', '--reverse', `${tag}..HEAD`])
    .split('\n')
    .filter(Boolean)) {
    if (approved.some((a) => sha.startsWith(a))) continue
    const subject = git(root, ['log', '-1', '--format=%s', sha]).trim()
    missing.push({ sha: sha.slice(0, 7), subject })
  }
  return { tag, missing }
}

// Exits 1 with the list when anything is unreviewed (or the log can't be read).
// readLog is injectable for the check script only.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function requireReviewed(root, readLog = readReviewLog) {
  let result
  try {
    result = findUnreviewed(root, readLog())
  } catch (e) {
    console.error(`release: cannot check the review log (${e.message}). Nothing was built.`)
    process.exit(1)
  }
  if (result.missing.length === 0) {
    console.log(`release: all commits since ${result.tag} are reviewed`)
    return
  }
  console.error(
    `release: ${result.missing.length} commit(s) since ${result.tag} have no "Approved:" line from Reviewer:`
  )
  for (const c of result.missing) console.error(`  ${c.sha} ${c.subject}`)
  console.error('Nothing was built. Get them reviewed first.')
  process.exit(1)
}

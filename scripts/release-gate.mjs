// Release gate: every commit since the last v* tag must have an "Approved: <sha>" line in
// Reviewer's log (REVIEW.md on the crew/reviewer branch of the project repo). Merge commits and
// version-bump release commits (only package.json, package-lock.json, CHANGELOG.md) count as covered.
// Log source: $REVIEW_LOG (a file), else REVIEW.md on crew/reviewer in $REVIEW_LOG_REPO.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const DEFAULT_LOG_REPO = '/Users/nate/Claude Crew Projects/Claude Crew Enhancements'
const RELEASE_FILES = new Set(['package.json', 'package-lock.json', 'CHANGELOG.md'])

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
export function readReviewLog(env = process.env) {
  if (env.REVIEW_LOG) return readFileSync(env.REVIEW_LOG, 'utf8')
  return git(env.REVIEW_LOG_REPO || DEFAULT_LOG_REPO, ['show', 'crew/reviewer:REVIEW.md'])
}

// Commits since the last v* tag that are neither approved nor covered. Returns { tag, missing }.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function findUnreviewed(root, logText) {
  const approved = parseApproved(logText)
  const tag = git(root, ['describe', '--tags', '--match', 'v*', '--abbrev=0']).trim()
  const missing = []
  for (const sha of git(root, ['rev-list', '--reverse', `${tag}..HEAD`])
    .split('\n')
    .filter(Boolean)) {
    if (approved.some((a) => sha.startsWith(a))) continue
    const [parents, subject] = git(root, ['log', '-1', '--format=%P%n%s', sha]).split('\n')
    if (parents.trim().split(' ').length > 1) continue
    const files = git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
      .split('\n')
      .filter(Boolean)
    if (/^Release \d/.test(subject) && files.every((f) => RELEASE_FILES.has(f))) continue
    missing.push({ sha: sha.slice(0, 7), subject })
  }
  return { tag, missing }
}

// Exits 1 with the list when anything is unreviewed (or the log can't be read).
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function requireReviewed(root) {
  let result
  try {
    result = findUnreviewed(root, readReviewLog())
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

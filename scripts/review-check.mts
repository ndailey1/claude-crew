// What Review lists for a worktree (src/main/review.ts), without the app or Claude: files whose
// names have a space or an accent (git quotes those unless asked not to) are listed by their
// real names, renames by their new name, and a new file's contents are in the diff.
// Usage: npx tsx scripts/review-check.mts
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { reviewInfo } from '../src/main/review'

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

const root = mkdtempSync(join(tmpdir(), 'crew-review-check-'))
// The project on its own branch, and a teammate's worktree of it on another (as the app sets up).
const repo = join(root, 'repo')
const tree = join(root, 'engineer')
const git = (cwd: string, ...args: string[]): string =>
  execFileSync(
    'git',
    ['-C', cwd, '-c', 'user.name=Check', '-c', 'user.email=check@example.com', ...args],
    { encoding: 'utf8' }
  )
try {
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'old name.txt'), 'kept\n')
  writeFileSync(join(repo, 'plain.txt'), 'one\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'start')
  git(repo, 'worktree', 'add', '-q', '-b', 'crew/engineer', tree)
  // Committed on the branch: a renamed file and a new one with an accent in its name.
  renameSync(join(tree, 'old name.txt'), join(tree, 'new name.txt'))
  writeFileSync(join(tree, 'café.md'), 'menu\n')
  git(tree, 'add', '-A')
  git(tree, 'commit', '-q', '-m', 'work')
  // Not committed: a new file with a space in its name, and an edit.
  writeFileSync(join(tree, 'my notes.md'), 'remember the milk\n')
  writeFileSync(join(tree, 'plain.txt'), 'two\n')

  const info = await reviewInfo(repo, tree)
  const paths = info.files.map((f) => `${f.committed ? 'c' : 'u'} ${f.status} ${f.path}`).sort()
  check(
    'files are listed by their real names',
    JSON.stringify(paths) ===
      JSON.stringify(['c A café.md', 'c R new name.txt', 'u ?? my notes.md', 'u M plain.txt']),
    paths
  )
  check(
    'an accented name reads as itself in the diff',
    info.diff.includes('diff --git a/café.md b/café.md'),
    info.diff.slice(0, 200)
  )
  check(
    'a new file with a space in its name has its contents in the diff',
    info.diff.includes('remember the milk'),
    info.diff.slice(-300)
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)

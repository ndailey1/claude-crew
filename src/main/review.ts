import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import type { CommandOutput, OrphanItem, PrStatus, ReviewFile, ReviewInfo } from '../shared/types'
import { git, run } from './git'

const MAX_DIFF = 300_000
const MAX_UNTRACKED = 20
const MAX_UNTRACKED_BYTES = 100_000

// execFile rejects on a non-zero exit; keep what the command printed either way.
interface ExecError {
  stdout?: string
  stderr?: string
  message?: string
}
const printed = (err: unknown): string => {
  const e = err as ExecError
  return [e.stdout, e.stderr].filter(Boolean).join('\n').trim() || String(e.message ?? err)
}

const baseOf = (repo: string): Promise<string> => git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')

async function command(cwd: string, file: string, args: string[]): Promise<CommandOutput> {
  const shown = [file, ...args.map((a) => (/[\s"'$`\\]/.test(a) ? JSON.stringify(a) : a))].join(' ')
  try {
    const { stdout, stderr } = await run(file, args, {
      cwd,
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' }
    })
    return { ok: true, command: shown, output: [stdout, stderr].filter(Boolean).join('\n').trim() }
  } catch (err) {
    return { ok: false, command: shown, output: printed(err) }
  }
}

// Changed files and the diff of the worktree (committed and uncommitted) against where its
// branch left the base branch.
export async function reviewInfo(repo: string, path: string): Promise<ReviewInfo> {
  const [branch, base] = await Promise.all([
    git(path, 'rev-parse', '--abbrev-ref', 'HEAD'),
    baseOf(repo)
  ])
  const fork = await git(path, 'merge-base', base, 'HEAD').catch(() => base)
  const [committed, porcelain, counts] = await Promise.all([
    // -z: names come as they are, where git would otherwise quote a space or an accent.
    git(path, 'diff', '--name-status', '-z', fork, 'HEAD'),
    // Not trimmed by git(): leading spaces in the status column matter.
    run('git', ['-C', path, 'status', '--porcelain', '-uall', '-z'], {
      maxBuffer: 4 * 1024 * 1024
    }).then((r) => r.stdout),
    git(path, 'rev-list', '--left-right', '--count', `${base}...HEAD`).catch(() => '0\t0')
  ])
  const files: ReviewFile[] = []
  // Committed: a status, then the name; a rename or copy has the old name before the new one.
  const names = committed.split('\0')
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i]
    if (/^[RC]/.test(status)) i++
    files.push({ path: names[i + 1], status: status[0], committed: true })
  }
  // Uncommitted: "XY name"; a rename is followed by the old name, which is skipped.
  const entries = porcelain.split('\0')
  for (let i = 0; i < entries.length; i++) {
    if (!entries[i]) continue
    const status = entries[i].slice(0, 2)
    files.push({ path: entries[i].slice(3), status: status.trim(), committed: false })
    if (/[RC]/.test(status)) i++
  }
  // quotePath off: an accented name reads as itself in the diff's headers too.
  let diff = await git(path, '-c', 'core.quotePath=false', 'diff', fork)
  const untracked = files.filter((f) => !f.committed && f.status === '??').slice(0, MAX_UNTRACKED)
  for (const f of untracked) {
    const abs = join(path, f.path)
    if (!existsSync(abs) || statSync(abs).size > MAX_UNTRACKED_BYTES) continue
    // Exits 1 when the files differ, which is always the case here.
    const patch = await git(
      path,
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-index',
      '--',
      '/dev/null',
      f.path
    ).catch((err: ExecError) => err.stdout ?? '')
    diff += `${diff ? '\n' : ''}${patch.trim()}`
  }
  const [behind, ahead] = counts.split(/\s+/).map(Number)
  return {
    path,
    branch,
    base,
    ahead: ahead || 0,
    behind: behind || 0,
    files,
    diff: diff.slice(0, MAX_DIFF),
    truncated: diff.length > MAX_DIFF
  }
}

export async function commitAll(path: string, message: string): Promise<CommandOutput> {
  const msg = message.trim()
  if (!msg) throw new Error('Write a commit message first')
  if (!(await git(path, 'status', '--porcelain'))) throw new Error('Nothing to commit')
  const add = await command(path, 'git', ['add', '-A'])
  if (!add.ok) return add
  return command(path, 'git', ['commit', '-m', msg])
}

// Rebases the worktree's branch onto the base; on conflicts it aborts, so nothing is left half-done.
export async function rebaseOntoBase(repo: string, path: string): Promise<CommandOutput> {
  if (await git(path, 'status', '--porcelain'))
    throw new Error('Commit or discard the uncommitted changes before rebasing')
  const base = await baseOf(repo)
  const out = await command(path, 'git', ['rebase', base])
  if (out.ok) return out
  const abort = await command(path, 'git', ['rebase', '--abort'])
  return {
    ...out,
    output: `${out.output}\n\nThe rebase hit conflicts and was aborted, so the branch is unchanged.${abort.ok ? '' : `\n${abort.output}`}`
  }
}

// Runs `gh pr create` in the worktree. Never pushes: if the branch isn't on the remote yet, gh
// says so and the CEO pushes it themselves.
export async function openPullRequest(
  repo: string,
  path: string,
  title: string,
  body: string
): Promise<CommandOutput> {
  if (!title.trim()) throw new Error('Give the pull request a title')
  const base = await baseOf(repo)
  const gh = process.env.CREW_GH || 'gh'
  const out = await command(path, gh, [
    'pr',
    'create',
    '--base',
    base,
    '--title',
    title.trim(),
    '--body',
    body.trim() || 'Opened from Claude Crew.'
  ])
  if (out.ok || !/push|remote|--head/i.test(out.output)) return out
  const branch = await git(path, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => 'HEAD')
  return {
    ...out,
    output: `${out.output}\n\nClaude Crew never pushes for you. To push the branch yourself:\ngit -C "${path}" push -u origin ${branch}`
  }
}

// The pull request for the worktree's branch, or null when there is none. Reads only.
export async function pullRequestStatus(path: string): Promise<PrStatus | null> {
  const gh = process.env.CREW_GH || 'gh'
  const view = await command(path, gh, [
    'pr',
    'view',
    '--json',
    'number,url,title,state,isDraft,mergeable,reviewDecision,statusCheckRollup,comments,reviews'
  ])
  // No pull request, no GitHub remote, or no gh on this computer: nothing to show. Only a gh
  // that needs signing in is worth saying.
  if (!view.ok) {
    if (/gh auth login|not logged in/i.test(view.output))
      throw new Error('gh needs signing in to GitHub: run gh auth login in a terminal')
    return null
  }
  type Check = {
    name?: string
    context?: string
    conclusion?: string
    status?: string
    state?: string
    detailsUrl?: string
    targetUrl?: string
  }
  type Said = { author?: { login?: string }; body?: string; state?: string }
  const pr = JSON.parse(view.output) as {
    number: number
    url: string
    title: string
    state: PrStatus['state']
    isDraft: boolean
    mergeable: string
    reviewDecision: string
    statusCheckRollup: Check[]
    comments: Said[]
    reviews: Said[]
  }
  // Each check run (or commit status) as passed, failed or still going.
  const checks = (pr.statusCheckRollup ?? []).map((c) => {
    const result = (c.conclusion || c.state || '').toUpperCase()
    const state: 'pass' | 'fail' | 'pending' = /SUCCESS|NEUTRAL|SKIPPED/.test(result)
      ? 'pass'
      : /FAIL|ERROR|CANCELLED|TIMED_OUT|ACTION_REQUIRED|STARTUP_FAILURE/.test(result)
        ? 'fail'
        : 'pending'
    return { name: c.name || c.context || 'check', state, url: c.detailsUrl || c.targetUrl || '' }
  })
  // Comments on lines of the code come from the REST API.
  const lines = await command(path, gh, [
    'api',
    `repos/{owner}/{repo}/pulls/${pr.number}/comments`,
    '--jq',
    '[.[] | {author: .user.login, body: .body, where: "\\(.path):\\(.line // .original_line // "")"}]'
  ])
  const inline = lines.ok
    ? (JSON.parse(lines.output || '[]') as { author: string; body: string; where: string }[])
    : []
  const said = (s: Said): { author: string; body: string } => ({
    author: s.author?.login ?? 'someone',
    body: (s.body ?? '').trim()
  })
  return {
    number: pr.number,
    url: pr.url,
    title: pr.title,
    state: pr.state,
    draft: pr.isDraft,
    mergeable: pr.mergeable,
    reviewDecision: pr.reviewDecision ?? '',
    checks,
    feedback: [
      ...(pr.reviews ?? []).map(said),
      ...(pr.comments ?? []).map(said),
      ...inline.map((c) => ({ author: c.author, body: c.body.trim(), where: c.where }))
    ].filter((f) => f.body)
  }
}

// Merges the branch's pull request on GitHub (a merge commit; the branch is kept).
export function mergePullRequest(path: string, number: number): Promise<CommandOutput> {
  const gh = process.env.CREW_GH || 'gh'
  return command(path, gh, ['pr', 'merge', String(number), '--merge'])
}

// ---- Orphans: crew worktrees and branches no agent uses ----

interface Listed {
  path: string
  branch: string | null
}

async function listWorktrees(repo: string): Promise<Listed[]> {
  const out = await git(repo, 'worktree', 'list', '--porcelain')
  return out
    .split('\n\n')
    .map((block) => {
      const path = /^worktree (.+)$/m.exec(block)?.[1]
      const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null
      return path ? { path, branch } : null
    })
    .filter((x): x is Listed => !!x)
}

// The repo a worktree folder belongs to, from its ".git" file ("gitdir: <repo>/.git/worktrees/x").
function repoOfFolder(dir: string): string | null {
  try {
    const line = readFileSync(join(dir, '.git'), 'utf8')
    const gitdir = /^gitdir:\s*(.+)$/m.exec(line)?.[1]?.trim()
    const m = gitdir && /^(.*)[/\\]\.git[/\\]worktrees[/\\][^/\\]+$/.exec(gitdir)
    return m ? m[1] : null
  } catch {
    return null
  }
}

function diskFolders(root: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const group of readdirSync(root, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    for (const d of readdirSync(join(root, group.name), { withFileTypes: true }))
      if (d.isDirectory()) out.push(join(root, group.name, d.name))
  }
  return out
}

// git records real paths; userData may sit behind a symlink (e.g. /tmp on macOS).
const real = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

export interface InUse {
  id: string
  repo: string | null
  workdir: string
}

export async function findOrphans(
  worktreeRoot: string,
  knownRepos: string[],
  used: InUse[]
): Promise<OrphanItem[]> {
  const root = real(worktreeRoot)
  const usedPaths = new Set(used.map((u) => real(u.workdir)))
  const under = (p: string): boolean => p.startsWith(root + sep)
  const folders = diskFolders(root).filter((p) => !usedPaths.has(p))
  const repos = new Set(knownRepos)
  for (const f of folders) {
    const r = repoOfFolder(f)
    if (r) repos.add(r)
  }
  const items: OrphanItem[] = []
  const registered = new Set<string>()
  for (const repo of repos) {
    if (!existsSync(repo)) continue
    let list: Listed[]
    try {
      list = await listWorktrees(repo)
    } catch {
      continue
    }
    for (const w of list) w.path = real(w.path)
    for (const w of list) registered.add(w.path)
    for (const w of list.filter((w) => under(w.path) && !usedPaths.has(w.path))) {
      const onDisk = existsSync(w.path)
      const dirty = onDisk && !!(await git(w.path, 'status', '--porcelain').catch(() => ''))
      items.push({
        id: `wt:${w.path}`,
        kind: 'worktree',
        repo,
        path: w.path,
        branch: w.branch,
        dirty,
        note: !onDisk
          ? 'Registered with git, but the folder is gone'
          : dirty
            ? 'Has uncommitted changes'
            : 'No agent works here any more'
      })
    }
    const checkedOut = new Set(list.map((w) => w.branch))
    const mine = new Set(used.filter((u) => u.repo === repo).map((u) => `crew/${u.id}`))
    const branches = await git(
      repo,
      'for-each-ref',
      '--format=%(refname:short)',
      'refs/heads/crew/'
    )
      .then((o) => o.split('\n').filter(Boolean))
      .catch(() => [])
    const base = await baseOf(repo).catch(() => 'HEAD')
    for (const b of branches) {
      if (mine.has(b) || checkedOut.has(b)) continue
      const ahead = Number(await git(repo, 'rev-list', '--count', `${base}..${b}`).catch(() => '0'))
      items.push({
        id: `br:${repo}\n${b}`,
        kind: 'branch',
        repo,
        path: null,
        branch: b,
        dirty: false,
        note: ahead ? `${ahead} commit(s) not on ${base}` : `Fully merged into ${base}`
      })
    }
  }
  for (const f of folders.filter((f) => !registered.has(f))) {
    items.push({
      id: `wt:${f}`,
      kind: 'worktree',
      repo: repoOfFolder(f) ?? '',
      path: f,
      branch: null,
      dirty: false,
      note: 'Folder on disk that git no longer knows about'
    })
  }
  return items
}

// Refuses anything with uncommitted changes; branches are deleted only if fully merged (git -d).
export async function removeOrphan(item: OrphanItem): Promise<CommandOutput> {
  if (item.kind === 'branch') {
    const out = await command(item.repo, 'git', ['branch', '-d', item.branch!])
    if (!out.ok && /not fully merged/.test(out.output))
      out.output += `\n\nIt has commits that aren't on the base branch, so it was kept. Delete it yourself with: git -C "${item.repo}" branch -D ${item.branch}`
    return out
  }
  const path = item.path!
  const listed =
    item.repo && existsSync(item.repo) ? await listWorktrees(item.repo).catch(() => []) : []
  if (listed.some((w) => real(w.path) === path)) {
    if (!existsSync(path)) return command(item.repo, 'git', ['worktree', 'prune'])
    if (await git(path, 'status', '--porcelain').catch(() => ''))
      throw new Error('That worktree has uncommitted changes; commit or discard them first')
    return command(item.repo, 'git', ['worktree', 'remove', path])
  }
  // Not a git worktree any more: only an empty folder (or one holding just the stale .git file)
  // is removed; anything else is left for the CEO to look at.
  const left = existsSync(path)
    ? readdirSync(path).filter((n) => n !== '.git' && n !== '.DS_Store')
    : []
  if (left.length)
    throw new Error(
      `${path} isn't a git worktree any more and still has files; check it and remove it by hand`
    )
  rmSync(path, { recursive: true, force: true })
  try {
    if (!readdirSync(dirname(path)).length) rmSync(dirname(path), { recursive: true, force: true })
  } catch {
    // parent already gone
  }
  return { ok: true, command: `remove ${path}`, output: 'Removed the empty folder.' }
}

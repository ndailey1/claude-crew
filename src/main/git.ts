import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { GitStatus } from '../shared/types'

export const run = promisify(execFile)

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', cwd, ...args], { maxBuffer: 4 * 1024 * 1024 })
  return stdout.trim()
}

export async function repoRoot(path: string): Promise<string | null> {
  try {
    return await git(path, 'rev-parse', '--show-toplevel')
  } catch {
    return null
  }
}

export async function currentBranch(path: string): Promise<string | null> {
  try {
    return await git(path, 'rev-parse', '--abbrev-ref', 'HEAD')
  } catch {
    return null
  }
}

export function branchFor(agentId: string): string {
  return `crew/${agentId}`
}

// One folder per repo (name + short hash of its path) holding a worktree per agent.
export function worktreePath(root: string, repo: string, agentId: string): string {
  const tag = createHash('sha1').update(repo).digest('hex').slice(0, 8)
  return join(root, `${basename(repo)}-${tag}`, agentId)
}

// Creates (or reuses) the agent's worktree on its own branch, starting from the repo's HEAD.
export async function ensureWorktree(repo: string, path: string, agentId: string): Promise<void> {
  if (existsSync(path) && (await repoRoot(path)) === path) return
  // Forget worktrees whose folders were deleted, or git refuses to reuse their path or branch.
  await git(repo, 'worktree', 'prune')
  const branch = branchFor(agentId)
  const exists = await git(repo, 'branch', '--list', branch)
  if (exists) await git(repo, 'worktree', 'add', path, branch)
  else {
    await git(repo, 'rev-parse', '--verify', 'HEAD').catch(() => {
      throw new Error('This repository has no commits yet')
    })
    await git(repo, 'worktree', 'add', '-b', branch, path, 'HEAD')
  }
}

// Refuses (via git) when the worktree has uncommitted changes; the branch is always kept.
export async function removeWorktree(repo: string, path: string): Promise<void> {
  await git(repo, 'worktree', 'prune')
  if (!existsSync(path)) return
  await git(repo, 'worktree', 'remove', path)
}

export async function worktreeStatus(repo: string, path: string): Promise<GitStatus> {
  const [branch, base, porcelain] = await Promise.all([
    git(path, 'rev-parse', '--abbrev-ref', 'HEAD'),
    git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'),
    git(path, 'status', '--porcelain')
  ])
  const counts = await git(path, 'rev-list', '--left-right', '--count', `${base}...HEAD`).catch(
    () => '0\t0'
  )
  const [behind, ahead] = counts.split(/\s+/).map(Number)
  return {
    branch,
    base,
    changed: porcelain ? porcelain.split('\n').length : 0,
    ahead: ahead || 0,
    behind: behind || 0
  }
}

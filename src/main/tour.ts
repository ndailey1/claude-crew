import { app, shell } from 'electron'
import { claudeBinary } from './claudeBinary'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { writeJson } from './board'
import { git, repoRoot } from './git'
import type { AccountCheck, DemoAnswers, TourState } from '../shared/types'

// The guided tour: its progress (userData/tour.json) and the demo project it builds with the
// user. The demo lives in a visible folder in the home folder, so the website is easy to find
// again; CREW_DEMO_DIR moves it (tests point it at a scratch folder).

const run = promisify(execFile)
const SITE_FOLDER = 'my-first-site'
const SITE_FILE = 'index.html'

const EMPTY: TourState = { seen: false, done: false, step: null, answers: null, demo: null }

const file = (): string => join(app.getPath('userData'), 'tour.json')

export function demoDir(): string {
  return join(process.env.CREW_DEMO_DIR || join(homedir(), 'Claude Crew Demo'), SITE_FOLDER)
}

// CREW_TOUR=off: the tour never starts by itself (scripts that test other things on a fresh
// crew); it can still be taken from Settings.
export function loadTour(): TourState {
  try {
    if (!existsSync(file())) return { ...EMPTY, seen: process.env.CREW_TOUR === 'off' }
    const stored = JSON.parse(readFileSync(file(), 'utf8')) as Partial<TourState>
    return { ...EMPTY, ...stored, seen: true }
  } catch {
    return { ...EMPTY, seen: true }
  }
}

const text = (v: unknown, max: number): string =>
  String(v ?? '')
    .trim()
    .slice(0, max)

// What the renderer may change: progress and the user's answers (the demo is set by main).
function cleanPatch(raw: Partial<TourState>): Partial<TourState> {
  const patch: Partial<TourState> = {}
  if (typeof raw?.done === 'boolean') patch.done = raw.done
  if (raw?.step === null || typeof raw?.step === 'string')
    patch.step = raw.step?.slice(0, 40) ?? null
  if (raw?.answers === null) patch.answers = null
  else if (raw?.answers && typeof raw.answers === 'object') {
    const a = raw.answers as Partial<DemoAnswers>
    patch.answers = { name: text(a.name, 40), bio: text(a.bio, 160), colour: text(a.colour, 30) }
  }
  return patch
}

export function saveTour(raw: Partial<TourState>, trusted = false): TourState {
  const patch = trusted ? raw : cleanPatch(raw)
  const next: TourState = { ...loadTour(), ...patch, seen: true }
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeJson(file(), next)
  return next
}

// Whether git can run without side effects. On a Mac without the developer tools, /usr/bin/git
// is a stub that pops up an installer, so ask xcode-select first.
export async function hasGit(): Promise<boolean> {
  try {
    if (process.platform === 'darwin') await run('xcode-select', ['-p'])
    await run('git', ['--version'])
    return true
  } catch {
    return false
  }
}

// Creates the demo folder; with git, it becomes a repository with one empty commit so
// Review & land has something to compare against. Safe to call again (a retry reuses it).
export async function prepareDemoFolder(): Promise<{ dir: string; git: boolean }> {
  const dir = demoDir()
  mkdirSync(dir, { recursive: true })
  if (!(await hasGit())) return { dir, git: false }
  try {
    if ((await repoRoot(dir)) !== dir) {
      await git(dir, 'init', '-b', 'main').catch(() => git(dir, 'init'))
    }
    // A first-time user often has no git identity yet; give this one repository its own.
    const email = await git(dir, 'config', 'user.email').catch(() => '')
    if (!email) {
      await git(dir, 'config', 'user.name', 'Claude Crew demo')
      await git(dir, 'config', 'user.email', 'demo@claude-crew.invalid')
    }
    const hasCommit = await git(dir, 'rev-parse', '--verify', 'HEAD')
      .then(() => true)
      .catch(() => false)
    if (!hasCommit) await git(dir, 'commit', '--allow-empty', '-m', 'Start my first crew project')
    return { dir, git: true }
  } catch {
    return { dir, git: false }
  }
}

export function siteStatus(): { exists: boolean; path: string; modified: number } {
  const path = join(demoDir(), SITE_FILE)
  const exists = existsSync(path)
  return { exists, path, modified: exists ? statSync(path).mtimeMs : 0 }
}

// Only ever opens the demo website (or its folder): the renderer can't pass a path.
export async function openSite(): Promise<void> {
  const { exists, path } = siteStatus()
  if (!exists) throw new Error("The website file isn't there yet")
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}

export function revealSite(): void {
  const { exists, path } = siteStatus()
  if (exists) shell.showItemInFolder(path)
  else void shell.openPath(demoDir())
}

// Asks Claude Code who is signed in. Only a Claude plan login counts (a Max login reports
// { subscriptionType: 'Claude Max', apiProvider: 'firstParty' } and no API-key source). Signed out
// looks like no email, no plan and no key; an API key or another provider is refused outright.
export async function checkAccount(): Promise<AccountCheck> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const abort = new AbortController()
  const silent = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<IteratorResult<never>>((resolve) =>
          abort.signal.addEventListener('abort', () => resolve({ done: true, value: undefined }))
        )
    })
  }
  const timer = setTimeout(() => abort.abort(), 30_000)
  try {
    const q = query({ prompt: silent, options: { abortController: abort, ...claudeBinary() } })
    const info = await q.accountInfo()
    const provider = info.apiProvider ?? 'firstParty'
    const keyed = !!info.apiKeySource && info.apiKeySource !== 'none'
    if (provider === 'firstParty' && !keyed && info.subscriptionType)
      return { ok: true, plan: info.subscriptionType }
    const signedOut =
      provider === 'firstParty' && !keyed && !info.email && (info.tokenSource ?? 'none') === 'none'
    if (signedOut) return { ok: false, reason: 'signin' }
    return {
      ok: false,
      reason: 'apikey',
      detail: keyed
        ? `an API key (${info.apiKeySource})`
        : provider !== 'firstParty'
          ? `another provider (${provider})`
          : 'a login without a Claude plan'
    }
  } catch (err) {
    return { ok: false, reason: 'start', detail: String(err instanceof Error ? err.message : err) }
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

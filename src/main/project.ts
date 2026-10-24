// New project: a crew started from scratch. The Owner names an idea, the app makes an empty
// project folder (a git repository when git is installed, so Review & land works), and the CEO
// plans it with them, then proposes a team the Owner hires (see Crew.newProject / hireTeam).
import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { cleanName } from './crews'
import { git, repoRoot } from './git'
import { hasGit } from './tour'
import { TEAMS, type ProjectPlan, type ProjectState } from '../shared/types'

// Checks set CREW_PROJECTS_DIR so test projects never land in the real Documents folder.
// Projects go in the home folder on a Mac: macOS guards Documents (and Desktop) and can refuse
// a new app's first try to make a folder there. Windows has no such guard. Checks set
// CREW_PROJECTS_DIR so test projects never land in the real folders.
export const defaultParent = (): string =>
  process.env.CREW_PROJECTS_DIR ||
  join(
    process.platform === 'darwin' ? app.getPath('home') : app.getPath('documents'),
    'Claude Crew Projects'
  )

// A folder that can't be made, in plain words.
function folderError(err: unknown, parent: string): Error {
  const code = (err as NodeJS.ErrnoException)?.code
  if (code === 'EPERM' || code === 'EACCES' || code === 'EROFS')
    return new Error(
      `Your computer didn't let Claude Crew make a folder in ${parent}. Click Change… and ` +
        'pick another place, such as a folder in your home folder.'
    )
  return err instanceof Error ? err : new Error(String(err))
}

// The project's name, made safe for a folder name on Mac and Windows.
const folderName = (name: string): string =>
  name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 60) || 'My project'

// Makes the project's folder inside `parent` (a new one: never an existing folder with files in
// it), with a README holding the idea, and with git a first commit.
export async function makeProjectFolder(
  name: string,
  idea: string,
  parent: string
): Promise<{ dir: string; git: boolean }> {
  if (!isAbsolute(parent)) throw new Error('Choose a folder for the project')
  const base = folderName(name)
  let dir = join(parent, base)
  try {
    mkdirSync(parent, { recursive: true })
    for (let i = 2; existsSync(dir) && readdirSync(dir).length; i++)
      dir = join(parent, `${base} ${i}`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'README.md'), `# ${name}\n\n${idea}\n`)
  } catch (err) {
    throw folderError(err, parent)
  }
  if (!(await hasGit())) return { dir, git: false }
  try {
    if ((await repoRoot(dir)) !== dir)
      await git(dir, 'init', '-b', 'main').catch(() => git(dir, 'init'))
    // A first-time user often has no git identity yet; give this one repository its own.
    const email = await git(dir, 'config', 'user.email').catch(() => '')
    if (!email) {
      await git(dir, 'config', 'user.name', 'Claude Crew')
      await git(dir, 'config', 'user.email', 'crew@claude-crew.invalid')
    }
    await git(dir, 'add', 'README.md')
    await git(dir, 'commit', '-m', 'Start the project')
    return { dir, git: true }
  } catch {
    return { dir, git: false }
  }
}

const clip = (s: unknown, n: number): string =>
  String(s ?? '')
    .trim()
    .slice(0, n)

// The CEO's proposal, tidied: one to five managers on known teams with unique names that
// aren't the CEO's or Guide's.
export function cleanPlan(raw: ProjectPlan, reserved: string[]): ProjectPlan {
  const seen = new Set(reserved.map((n) => n.toLowerCase()))
  const managers: ProjectPlan['managers'] = []
  for (const m of Array.isArray(raw?.managers) ? raw.managers : []) {
    const name = cleanName(String(m?.name ?? ''))
    if (!name || seen.has(name.toLowerCase()) || managers.length >= 5) continue
    seen.add(name.toLowerCase())
    managers.push({
      name,
      team: TEAMS.some((t) => t.id === m.team) ? m.team : 'engineering',
      role: clip(m.role, 60) || 'Team member',
      purpose: clip(m.purpose, 300)
    })
  }
  return { summary: clip(raw?.summary, 4000), managers }
}

// A project read back from runtime.json, or null when it isn't one.
export function storedProject(raw: unknown): ProjectState | null {
  const p = raw as Partial<ProjectState> | null
  if (!p || typeof p.name !== 'string' || typeof p.dir !== 'string') return null
  return {
    name: p.name,
    dir: p.dir,
    idea: typeof p.idea === 'string' ? p.idea : '',
    git: p.git === true,
    stage: p.stage === 'hired' ? 'hired' : 'planning',
    plan: p.plan ? cleanPlan(p.plan, []) : null
  }
}

// Saves the agreed plan as PLAN.md in the project (and commits it with git), so the team and
// the Owner can both read it later.
export async function writePlan(p: ProjectState): Promise<void> {
  if (!p.plan) return
  const team = p.plan.managers.map((m) => `- **${m.name}** (${m.role}): ${m.purpose}`).join('\n')
  writeFileSync(
    join(p.dir, 'PLAN.md'),
    `# ${p.name}: the plan\n\n${p.idea}\n\n## Plan\n\n${p.plan.summary}\n\n## Team\n\n${team}\n`
  )
  if (!p.git) return
  await git(p.dir, 'add', 'PLAN.md')
    .then(() => git(p.dir, 'commit', '-m', 'Add the project plan'))
    .catch(() => undefined)
}

export function planningPrompt(p: ProjectState): string {
  return [
    `The Owner is starting a new project from scratch called "${p.name}". Their idea: "${p.idea}". ` +
      'Its folder is ready and empty apart from a README. Nobody is on the team yet.',
    'Plan it with them before any work starts:',
    '1. Ask what you need to know with AskUserQuestion: up to four short questions in one go ' +
      '(for example who it is for, the must-haves, the look or tone, anything to avoid), each ' +
      'with two to four clear choices. Skip what the idea already answers.',
    '2. Then call propose_team with a short plan in plain words (what gets made, the main parts, ' +
      'the first steps) and one to five managers, each owning a clear part of the work. A small ' +
      'project needs one or two.',
    '3. Tell the Owner to look at the card: they can hire the team or tell you what to change. ' +
      'If they ask for changes, call propose_team again with the new version.',
    "Don't delegate anything yet: the team starts once the Owner hires it."
  ].join('\n')
}

export function hiredPrompt(p: ProjectState, names: string[]): string {
  return (
    `The Owner hired the team for "${p.name}": ${names.join(', ')}. The plan is saved as PLAN.md ` +
    'in the project folder, which they all work in. Hand out the first steps now with delegate: ' +
    'one small, concrete task per manager to start with. Then tell the Owner in two or three ' +
    'plain sentences who is starting on what.'
  )
}

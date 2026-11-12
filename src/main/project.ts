// New project: a crew started from scratch. The Owner names an idea, the app makes an empty
// project folder (a git repository when git is installed, so Review & land works), and the CEO
// plans it with them, then proposes a team the Owner hires (see Crew.newProject / hireTeam).
import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { git, repoRoot } from './git'
import { cleanProposal } from './importer'
import { hasGit } from './tour'
import {
  PERSONALITIES,
  type OrgProposal,
  type ProjectPlan,
  type ProjectState,
  type SetupPath
} from '../shared/types'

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

const MODELS = ['haiku', 'sonnet', 'opus']
const limit = (n: unknown, max: number): number | undefined =>
  typeof n === 'number' && n > 0 ? Math.min(n, max) : undefined

// The CEO's proposal, tidied: up to `max` managers on known teams with unique names that
// aren't taken in the crew (see cleanProposal), and only settings the app knows.
export function cleanPlan(raw: ProjectPlan, reserved: string[], max = 5): ProjectPlan {
  const list = (Array.isArray(raw?.managers) ? raw.managers : []).slice(0, max)
  const { managers } = cleanProposal({ managers: list }, reserved)
  return {
    summary: clip(raw?.summary, 4000),
    notes: clip(raw?.notes, 8000),
    managers: managers.map((m, i) => {
      const r = list[i]
      const taskUsd = limit(r?.caps?.taskUsd, 100)
      const dayUsd = limit(r?.caps?.dayUsd, 1000)
      return {
        ...m,
        personality: PERSONALITIES.some((p) => p.id === r?.personality)
          ? r.personality
          : 'balanced',
        model: MODELS.includes(r?.model as string) ? r.model : null,
        caps: { ...(taskUsd && { taskUsd }), ...(dayUsd && { dayUsd }) }
      }
    })
  }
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
    plan: p.plan ? cleanPlan(p.plan, [], 10) : null,
    ...(p.imported === true && { imported: true })
  }
}

// Saves the agreed plan as PLAN.md in the project, and the CEO's project notes as its CLAUDE.md
// (and commits them with git), so the team and the Owner can both read them later.
export async function writePlan(p: ProjectState): Promise<void> {
  if (!p.plan) return
  const team = p.plan.managers.map((m) => `- **${m.name}** (${m.role}): ${m.purpose}`).join('\n')
  writeFileSync(
    join(p.dir, 'PLAN.md'),
    `# ${p.name}: the plan\n\n${p.idea}\n\n## Plan\n\n${p.plan.summary}\n\n## Team\n\n${team}\n`
  )
  const files = ['PLAN.md']
  if (p.plan.notes) {
    writeFileSync(join(p.dir, 'CLAUDE.md'), `${p.plan.notes}\n`)
    files.push('CLAUDE.md')
  }
  if (!p.git) return
  await git(p.dir, 'add', ...files)
    .then(() => git(p.dir, 'commit', '-m', 'Add the project plan'))
    .catch(() => undefined)
}

const CHOOSE =
  'First ask the Owner with AskUserQuestion, as one question, how they want to set up the crew: ' +
  '"Planning session" (you ask detailed questions about the project and their end goal, then ' +
  'walk them through setting up the crew) or "I\'ll describe it myself" (they write a ' +
  'description in the message box, and you set up the crew from it). Then follow that path.'

const SESSION = [
  'Planning session: ask detailed questions with AskUserQuestion, in rounds of up to four ' +
    'questions, each with two to four clear choices (the Owner can always type their own ' +
    'answer). Build each round on the answers before, and skip what you already know.',
  '- Round 1, the project and the end goal: who it is for, what finished looks like, the ' +
    'must-haves, anything to avoid.',
  '- Round 2, the details those answers raise: priorities, what a first version covers, the ' +
    'look or tone, deadlines or other limits.',
  '- Round 3, walk them through the crew: how the work splits between managers and what each ' +
    'owns; staff for repeated work (a tester, a reviewer); the model (Haiku: quick and cheap, ' +
    'Sonnet: the everyday choice, Opus: the most capable and the most costly); a spend limit ' +
    'per task and per day; and how they should come across (personality).',
  'From round 2 on, add the choice "That\'s enough, propose the crew" to the first question: if ' +
    'the Owner picks it, stop asking and propose with what you have.'
].join('\n')

const DESCRIBE =
  "I'll describe it myself: ask the Owner, in one or two sentences, to describe the project " +
  'and their end goal in the message box below, in as much detail as they like, and end your ' +
  'turn. When they reply, set up the whole crew yourself from what they wrote (every setting ' +
  'below), asking nothing more unless something essential is missing.'

// The CEO's first task in a crew being set up, for New project (no draft) or Import (the folder
// analysis's proposal as the draft).
export function planningPrompt(
  p: ProjectState,
  path: SetupPath | null,
  draft?: OrgProposal
): string {
  const intro = draft
    ? `The Owner is importing an existing project, "${p.name}" (folder ${p.dir}). Claude read ` +
      'the folder and drafted a crew for it. Use the draft as your starting point and change ' +
      `it to fit what the Owner wants. The draft: ${JSON.stringify(draft)}`
    : `The Owner is starting a new project from scratch called "${p.name}". Their idea: ` +
      `"${p.idea}". Its folder is ready and empty apart from a README. Nobody is on the team yet.`
  return [
    intro,
    'Set up the crew with them before any work starts.',
    path === 'session'
      ? SESSION
      : path === 'describe'
        ? DESCRIBE
        : `${CHOOSE}\n${SESSION}\n${DESCRIBE}`,
    'Then call propose_team with a short plan in plain words, three to five short lines ' +
      '(what gets made, the main parts, the first steps) and ' +
      `${draft ? 'the managers' : 'one to five managers (a small project needs one or two)'}` +
      ', each owning a clear part of the work, with the settings you chose: instructions, ' +
      `personality, model, staff, spend limits${draft ? ' and the repo paths they own' : ''}. ` +
      (draft
        ? "Leave notes empty: Import doesn't change the folder, so put conventions in each " +
          "manager's instructions."
        : 'Put what everyone should know (the goal, conventions, things to avoid) in notes: ' +
          "it becomes the project's CLAUDE.md."),
    'Tell the Owner to look at the card: they can hire the team or tell you what to change. ' +
      'If they ask for changes, call propose_team again with the new version.',
    "Don't delegate anything yet: the team starts once the Owner hires it."
  ].join('\n')
}

export function hiredPrompt(p: ProjectState, names: string[]): string {
  // An existing project: nothing starts until the Owner says what to do first.
  if (p.imported)
    return (
      `The Owner hired the crew for "${p.name}": ${names.join(', ')}. Each has their own ` +
      'working copy of the folder. Tell the Owner in two or three plain sentences who does ' +
      "what, and suggest a first step for them to OK. Don't delegate until they say so."
    )
  return (
    `The Owner hired the team for "${p.name}": ${names.join(', ')}. The plan is saved as PLAN.md ` +
    'in the project folder, which they all work in. Hand out the first steps now with delegate: ' +
    'one small, concrete task per manager to start with. Then tell the Owner in two or three ' +
    'plain sentences who is starting on what.'
  )
}

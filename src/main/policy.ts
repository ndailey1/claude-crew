import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type {
  AgentPolicy,
  AgentUsage,
  ApprovalRule,
  BudgetCaps,
  HandoffRule,
  RuleSuggestion,
  Usage
} from '../shared/types'
import { globRe } from './board'

export { describeRule } from '../shared/rules'

export const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
// Tools whose rule names a folder they may read (the file or folder they look at is resolved).
const READ_TOOLS = ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']
const MAX_RULES = 50
const MAX_HANDOFF_RULES = 10

export const EMPTY_CAPS: BudgetCaps = { taskTurns: null, taskUsd: null, dayUsd: null }
export const EMPTY_POLICY: AgentPolicy = { caps: EMPTY_CAPS, rules: [], handoffs: [] }

// ---- Usage ----

export const emptyUsage = (): Usage => ({
  costUsd: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  turns: 0,
  tasks: 0
})

export function dayKey(ts = Date.now()): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const emptyAgentUsage = (): AgentUsage => ({
  day: dayKey(),
  today: emptyUsage(),
  total: emptyUsage(),
  lastTask: null
})

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    costUsd: a.costUsd + b.costUsd,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    turns: a.turns + b.turns,
    tasks: a.tasks + b.tasks
  }
}

// `today` starts over on a new local day; the day just ended goes into the history.
export function rollDay(u: AgentUsage): AgentUsage {
  const day = dayKey()
  if (u.day === day) return u
  const ended = u.today.costUsd > 0 || u.today.tasks > 0
  const days = [
    ...(u.days ?? []),
    ...(ended ? [{ day: u.day, costUsd: u.today.costUsd, tasks: u.today.tasks }] : [])
  ].slice(-90)
  return { ...u, day, today: emptyUsage(), days }
}

// ---- Caps, rules and hand-offs from the renderer ----

const positive = (v: unknown, max: number): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) throw new Error('Limits must be positive numbers')
  return Math.min(n, max)
}

export function cleanCaps(raw: Partial<BudgetCaps> | undefined): BudgetCaps {
  const c = raw ?? {}
  const turns = positive(c.taskTurns, 10_000)
  return {
    taskTurns: turns === null ? null : Math.round(turns),
    taskUsd: positive(c.taskUsd, 10_000),
    dayUsd: positive(c.dayUsd, 100_000)
  }
}

// Programs that run whatever follows them: a rule for one of these alone allows everything.
const BARE =
  /^(python(\d+(\.\d+)?)?|node|bash|sh|zsh|ruby|perl|npx|bunx|tsx|deno|bun|uv|uv run|env|sudo|xargs|nohup|time|exec|eval|source|\.)$/
// An interpreter given code or a module on the command line: "python3 -c", "bash -c ls",
// "node -e", "python3 -" and a bare "python3 -m" run whatever follows just the same.
const INLINE =
  /^(python(\d+(\.\d+)?)?|node|bash|sh|zsh|ruby|perl|deno|bun)\s+(-(c|e|p|pe)(\s|$)|--eval\b|-(\s|$)|-m$)/

// Why a rule may not be saved, or null when it may. A blank or bare-interpreter Bash rule
// allows every command.
export function ruleProblem(rule: { tool: string; match: string }): string | null {
  if (rule.tool !== 'Bash') return null
  const match = rule.match.trim().replace(/\s+/g, ' ')
  if (!match) return 'A Bash rule needs a command: an empty one would allow every command'
  if (BARE.test(match) || INLINE.test(match))
    return `"${match}" alone would allow every command it runs; name the script too`
  return null
}

export function cleanRules(raw: unknown): ApprovalRule[] {
  if (!Array.isArray(raw)) throw new Error('Rules must be a list')
  if (raw.length > MAX_RULES) throw new Error(`At most ${MAX_RULES} rules per agent`)
  return raw.map((r: Partial<ApprovalRule>) => {
    const tool = String(r?.tool ?? '').trim()
    if (!tool || tool.length > 80 || /\s/.test(tool)) throw new Error('Each rule needs a tool name')
    const rule = {
      id: typeof r.id === 'string' && r.id ? r.id : randomUUID(),
      tool,
      match: String(r.match ?? '')
        .trim()
        .slice(0, 300)
    }
    const problem = ruleProblem(rule)
    if (problem) throw new Error(problem)
    return rule
  })
}

export function cleanHandoffs(raw: unknown, valid: (id: string) => boolean): HandoffRule[] {
  if (!Array.isArray(raw)) throw new Error('Hand-offs must be a list')
  if (raw.length > MAX_HANDOFF_RULES)
    throw new Error(`At most ${MAX_HANDOFF_RULES} standing hand-offs per agent`)
  return raw.map((h: Partial<HandoffRule>) => {
    const to = String(h?.to ?? '')
    if (!valid(to)) throw new Error('Hand-off to an unknown agent')
    return {
      id: typeof h.id === 'string' && h.id ? h.id : randomUUID(),
      to,
      instruction: String(h.instruction ?? '')
        .trim()
        .slice(0, 1000)
    }
  })
}

// ---- Matching ----

const covers = (rule: ApprovalRule, toolName: string): boolean =>
  rule.tool === toolName || (rule.tool === 'Edit' && EDIT_TOOLS.includes(toolName))

// Redirects that write nowhere; any other ">" writes a file, which a prefix rule must not allow.
const HARMLESS_REDIRECT = /\d?>&\d|&?\d?>\s*\/dev\/null/g

// The command's parts, or null if it can't be judged by prefixes (substitutions, file writes).
function commandParts(command: string): string[] | null {
  if (/`|\$\(|[<>]\(/.test(command)) return null
  const plain = command.replace(HARMLESS_REDIRECT, ' ')
  if (plain.includes('>')) return null
  return plain
    .split(/&&|\|\||[;|&\n]/)
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
}

const startsWithWords = (text: string, prefix: string): boolean => {
  const p = prefix.trim().replace(/\s+/g, ' ')
  return !p || text === p || text.startsWith(`${p} `)
}

const outside = (abs: string, workdir: string): boolean => {
  const rel = relative(resolve(workdir), abs)
  return rel.startsWith('..') || isAbsolute(rel)
}

// A path-like word that takes an allowed command somewhere else: absolute, "~", a variable, or
// one that resolves outside the agent's folder, also after "=" ("--basetemp=/x",
// "--output=~/.zshrc", "--no-index /dev/null ~/.aws/credentials"). No rule covers it.
function escapesFolder(word: string, cwd: string, workdir: string): boolean {
  // "--out=/x" and a value stuck to a short flag ("-C/x", "-O/x") are each checked too.
  const pieces = word.replace(/['"]/g, '').split('=')
  for (const p of [...pieces]) if (/^-[A-Za-z]./.test(p)) pieces.push(p.slice(2))
  for (const piece of pieces) {
    if (!/^[~/.$]|\//.test(piece)) continue
    if (piece.startsWith('$')) return true
    const abs = resolve(cwd, piece.replace(/^~(?=\/|$)/, homedir()))
    if (outside(abs, workdir)) return true
  }
  return false
}

// What the shell rewrites before the command runs, which a word-by-word check can't follow: an
// escape, braces, a variable or command substitution anywhere in a word, "~user", an input
// redirect. A part that has any of these matches no rule.
const SHELL_TRICKS = /[\\{}`$~<]/

// Every part of a compound command must be covered: "npm test && rm -rf x" needs a rule for rm too.
// A "cd <dir>" is followed: one that leaves the agent's folder matches no rule, so a rule meant
// for the worktree can't run somewhere else; nor does a path argument that leaves it. A blank
// rule matches nothing (none can be saved).
function bashMatch(rules: ApprovalRule[], command: string, workdir: string): ApprovalRule | null {
  const bash = rules.filter((r) => r.tool === 'Bash' && r.match.trim())
  if (!bash.length) return null
  const parts = commandParts(command)
  if (!parts?.length) return null
  // A "cd" is only followed when nothing runs after a failed one: "cd nosuch; rm -rf ../x" would
  // run rm in the folder it never left.
  if (parts.some((p) => /^cd\b/.test(p)) && /;|\|\||\n/.test(command)) return null
  let cwd = resolve(workdir)
  let first: ApprovalRule | null = null
  for (const part of parts) {
    if (SHELL_TRICKS.test(part)) return null
    const cd = /^cd(?:\s+(.*))?$/.exec(part)
    if (cd) {
      const target = (cd[1] ?? '').replace(/['"]/g, '').trim()
      if (!target || /^[~$-]/.test(target)) return null
      cwd = resolve(cwd, target)
      if (outside(cwd, workdir)) return null
      continue
    }
    const hit = bash.find((r) => startsWithWords(part, r.match))
    if (!hit) return null
    if (part.split(' ').some((w) => escapesFolder(w, cwd, workdir))) return null
    first ??= hit
  }
  return first
}

// The folder a read tool looks at, as it really is: ".." and "~" resolved, so a rule for
// "<production>/data/" can't be taken somewhere else.
function readTarget(toolName: string, input: Record<string, unknown>, workdir: string): string {
  const raw = input.file_path ?? input.notebook_path ?? input.path
  if (typeof raw === 'string' && raw) return raw.replace(/^~(?=\/|$)/, homedir())
  // A Glob without a path searches its pattern's literal start from the agent's folder.
  if (toolName === 'Glob' && typeof input.pattern === 'string')
    return input.pattern.replace(/[*?[].*$/, '').replace(/^~(?=\/|$)/, homedir()) || workdir
  return workdir
}

function pathMatch(glob: string, file: string, workdir: string): boolean {
  const abs = resolve(workdir, file)
  const g = glob.trim().replace(/\/+$/, '')
  if (g && isAbsolute(g)) return globOrPrefix(g, abs)
  const rel = relative(workdir, abs)
  // Relative rules only ever cover files inside the workdir; a blank one covers the folder too
  // (a Grep or Glob with no path looks at the folder itself).
  if (rel.startsWith('..') || isAbsolute(rel)) return false
  if (!g || g === '**' || g === '.') return true
  if (!rel) return false
  return globOrPrefix(g.replace(/^\.\//, ''), rel)
}

const globOrPrefix = (glob: string, path: string): boolean =>
  /[*?]/.test(glob) ? globRe(glob).test(path) : path === glob || path.startsWith(`${glob}/`)

function hostMatch(domain: string, url: unknown): boolean {
  if (typeof url !== 'string') return false
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  const d = domain.trim().toLowerCase().replace(/^\*\./, '')
  return !d || host === d || host.endsWith(`.${d}`)
}

export function inputSummary(input: Record<string, unknown>): string {
  for (const key of ['command', 'file_path', 'notebook_path', 'pattern', 'url', 'query']) {
    if (typeof input[key] === 'string') return input[key] as string
  }
  return JSON.stringify(input)
}

// The first standing rule that allows this request, or null.
export function matchRule(
  rules: ApprovalRule[],
  toolName: string,
  input: Record<string, unknown>,
  workdir: string
): ApprovalRule | null {
  if (toolName === 'Bash')
    return typeof input.command === 'string' ? bashMatch(rules, input.command, workdir) : null
  for (const rule of rules) {
    if (!covers(rule, toolName)) continue
    if (EDIT_TOOLS.includes(toolName)) {
      const file = input.file_path ?? input.notebook_path
      if (typeof file === 'string' && pathMatch(rule.match, file, workdir)) return rule
    } else if (READ_TOOLS.includes(toolName)) {
      if (pathMatch(rule.match, readTarget(toolName, input, workdir), workdir)) return rule
    } else if (toolName === 'WebFetch') {
      if (hostMatch(rule.match, input.url)) return rule
    } else if (!rule.match || inputSummary(input).startsWith(rule.match)) return rule
  }
  return null
}

const INTERPRETERS = /^(python(\d+(\.\d+)?)?|node|bash|sh|zsh|ruby|perl|tsx|deno|bun)$/
const LAUNCHERS = new Set(['npx', 'bunx', 'env'])

// The words a Bash rule keeps: after leading VAR=value, through an interpreter's script or
// `-m <module>` ("python3 scripts/golden_score.py", "python3 -m pytest"), a path that is
// itself the program ("./scripts/x.sh"), or a program and its subcommand ("git status",
// "gh pr view"). Null when that would be blank or a bare interpreter.
function bashRule(command: string): string | null {
  const first = commandParts(command)?.find((p) => !/^cd(\s|$)/.test(p)) ?? ''
  const words = first.split(' ').filter(Boolean)
  const keep: string[] = []
  let i = 0
  while (/^[A-Za-z_]\w*=/.test(words[i] ?? '')) keep.push(words[i++])
  while (LAUNCHERS.has(words[i]) || (words[i] === 'uv' && words[i + 1] === 'run')) {
    if (words[i] === 'uv') keep.push(words[i++])
    keep.push(words[i++])
    while (/^[A-Za-z_]\w*=/.test(words[i] ?? '') || words[i]?.startsWith('-')) keep.push(words[i++])
  }
  const program = words[i]
  if (!program) return null
  keep.push(program)
  if (INTERPRETERS.test(program)) {
    for (let j = i + 1; j < words.length; j++) {
      const w = words[j]
      if (w === '-m') {
        if (!words[j + 1]) return null
        keep.push(w, words[j + 1])
        return keep.join(' ')
      }
      if (w === '-c' || w === '-e' || w === '-') return null
      keep.push(w)
      if (!w.startsWith('-')) return keep.join(' ')
    }
    return null
  }
  // "npm test", "git status", "gh pr view", "pytest": stop at flags, paths and arguments.
  if (!program.includes('/'))
    for (const w of words.slice(i + 1, i + 3)) {
      if (!/^[a-z][\w:-]*$/i.test(w) || /[./=]/.test(w)) break
      keep.push(w)
    }
  const match = keep.join(' ')
  return BARE.test(match) ? null : match
}

// What "Always allow" proposes to save; the Owner can edit it before saving. Null when no rule
// narrow enough exists: the card then offers Allow and Deny only.
export function suggestRule(
  toolName: string,
  input: Record<string, unknown>,
  workdir: string
): RuleSuggestion | null {
  if (toolName === 'Bash' && typeof input.command === 'string') {
    const match = bashRule(input.command)
    return match && !ruleProblem({ tool: 'Bash', match }) ? { tool: 'Bash', match } : null
  }
  if (EDIT_TOOLS.includes(toolName)) {
    const file = input.file_path ?? input.notebook_path
    if (typeof file === 'string') {
      const abs = resolve(workdir, file)
      const rel = relative(workdir, abs)
      if (rel.startsWith('..') || isAbsolute(rel))
        return { tool: 'Edit', match: `${dirname(abs)}/**` }
      const dir = dirname(rel)
      return { tool: 'Edit', match: dir === '.' ? '**' : `${dir}/**` }
    }
    return { tool: 'Edit', match: '**' }
  }
  // A read outside the folder: its folder (a file's, or the folder searched), so the rule saved
  // covers what was asked; never the whole disk or the whole home folder. Inside, any read.
  if (READ_TOOLS.includes(toolName)) {
    const target = resolve(workdir, readTarget(toolName, input, workdir))
    const rel = relative(workdir, target)
    if (!rel.startsWith('..') && !isAbsolute(rel)) return { tool: toolName, match: '' }
    const file = toolName === 'Read' || toolName === 'NotebookRead'
    const dir = file ? dirname(target) : target
    if (dir === '/' || dir === homedir()) return null
    return { tool: toolName, match: `${dir}/` }
  }
  if (toolName === 'WebFetch' && typeof input.url === 'string') {
    try {
      return { tool: 'WebFetch', match: new URL(input.url).hostname }
    } catch {
      return { tool: 'WebFetch', match: '' }
    }
  }
  return { tool: toolName, match: '' }
}

// A file attached from the composer: never one that looks like a secret (keys, credentials,
// .env files), by its name or where it lives, so a pasted one is refused too.
export { attachmentProblem } from '../shared/secrets'

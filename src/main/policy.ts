import { randomUUID } from 'node:crypto'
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

// `today` starts over on a new local day.
export function rollDay(u: AgentUsage): AgentUsage {
  const day = dayKey()
  return u.day === day ? u : { ...u, day, today: emptyUsage() }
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

export function cleanRules(raw: unknown): ApprovalRule[] {
  if (!Array.isArray(raw)) throw new Error('Rules must be a list')
  if (raw.length > MAX_RULES) throw new Error(`At most ${MAX_RULES} rules per agent`)
  return raw.map((r: Partial<ApprovalRule>) => {
    const tool = String(r?.tool ?? '').trim()
    if (!tool || tool.length > 80 || /\s/.test(tool)) throw new Error('Each rule needs a tool name')
    return {
      id: typeof r.id === 'string' && r.id ? r.id : randomUUID(),
      tool,
      match: String(r.match ?? '')
        .trim()
        .slice(0, 300)
    }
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

// Every part of a compound command must be covered: "npm test && rm -rf x" needs a rule for rm too.
// A bare "cd <dir>" changes nothing and is always fine.
function bashMatch(rules: ApprovalRule[], command: string): ApprovalRule | null {
  const bash = rules.filter((r) => r.tool === 'Bash')
  const any = bash.find((r) => !r.match.trim())
  if (any || !bash.length) return any ?? null
  const parts = commandParts(command)
  if (!parts?.length) return null
  let first: ApprovalRule | null = null
  for (const part of parts) {
    if (/^cd(\s|$)/.test(part)) continue
    const hit = bash.find((r) => startsWithWords(part, r.match))
    if (!hit) return null
    first ??= hit
  }
  return first ?? bash[0]
}

function pathMatch(glob: string, file: string, workdir: string): boolean {
  const abs = resolve(workdir, file)
  const g = glob.trim().replace(/\/+$/, '')
  if (g && isAbsolute(g)) return globOrPrefix(g, abs)
  const rel = relative(workdir, abs)
  // Relative rules only ever cover files inside the workdir.
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
  if (!g || g === '**' || g === '.') return true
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
    return typeof input.command === 'string' ? bashMatch(rules, input.command) : null
  for (const rule of rules) {
    if (!covers(rule, toolName)) continue
    if (EDIT_TOOLS.includes(toolName)) {
      const file = input.file_path ?? input.notebook_path
      if (typeof file === 'string' && pathMatch(rule.match, file, workdir)) return rule
    } else if (toolName === 'WebFetch') {
      if (hostMatch(rule.match, input.url)) return rule
    } else if (!rule.match || inputSummary(input).startsWith(rule.match)) return rule
  }
  return null
}

// What "Always allow" proposes to save; the CEO can edit it before saving.
export function suggestRule(
  toolName: string,
  input: Record<string, unknown>,
  workdir: string
): RuleSuggestion {
  if (toolName === 'Bash' && typeof input.command === 'string') {
    const first = commandParts(input.command)?.find((p) => !/^cd(\s|$)/.test(p)) ?? ''
    const words = first.split(' ')
    // "npm test", "git status", "pytest": stop at flags, paths and arguments.
    const keep = [words[0]]
    if (words[1] && /^[a-z][\w:-]*$/i.test(words[1]) && !/[./=]/.test(words[1])) keep.push(words[1])
    return { tool: 'Bash', match: keep.join(' ').trim() }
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
const SECRET =
  /(^|[/\\])(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key|p12|pfx)|credentials(\.json)?|\.netrc|\.npmrc|\.pypirc)$|[/\\]\.(ssh|aws|gnupg)[/\\]/i
export function attachmentProblem(name: string, path?: string): string | null {
  if (SECRET.test(name) || (path && SECRET.test(path))) return `${name} looks like a secret file`
  return null
}

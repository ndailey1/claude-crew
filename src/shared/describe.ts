import type { AgentInfo } from './types'

// What a tool call does, in plain words, for the feed, approvals, map and roster.
// Write with { file_path } reads "Created index.html" once done, "Creating index.html" while
// it runs, and "create index.html" after "Web Designer wants to …".

export type ToolIcon =
  | 'create'
  | 'edit'
  | 'read'
  | 'run'
  | 'search'
  | 'web'
  | 'helper'
  | 'list'
  | 'update'
  | 'message'
  | 'claim'
  | 'release'
  | 'board'
  | 'crew'
  | 'delegate'
  | 'tool'

export interface Described {
  icon: ToolIcon
  // Lower case, so they fit mid-sentence; cap() them to start a line.
  ask: string
  doing: string
  done: string
  // Crew-board bookkeeping, shown only with "Show technical details" (Settings, Chat).
  housekeeping?: boolean
}

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

export function firstLine(text: string, max = 120): string {
  const line =
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// Inside the agent's folder, relative to it; elsewhere, the whole path with ~ for home.
export function shortPath(path: string, workdir?: string): string {
  const clean = (p: string): string =>
    p
      .trim()
      .replace(/^\/private(?=\/(tmp|var)\/)/, '')
      .replace(/(.)\/+$/, '$1')
  const p = clean(path)
  if (workdir) {
    const base = clean(workdir)
    if (p === base) return 'their folder'
    if (p.startsWith(`${base}/`)) return p.slice(base.length + 1)
  }
  return p.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~').replace(/^\.\//, '')
}

// A crew-board resource: a path, "branch:x", "pr:12" or "*".
function resource(raw: string, workdir?: string): string {
  const r = raw.trim()
  if (!r) return 'some files'
  if (r === '*') return 'everything'
  const branch = /^branch:\s*(.+)$/i.exec(r)
  if (branch) return `the ${branch[1]} branch`
  const pr = /^pr[:\s#]*(\d+)$/i.exec(r)
  if (pr) return `PR #${pr[1]}`
  return r === '.' ? 'their folder' : shortPath(r, workdir)
}

// "Create the file" reads "create the file" mid-sentence; "NPM install" and "I…" stay.
const lower = (s: string): string =>
  /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s

// The program a command starts with ("git" for "cd app && git status" is not attempted: the
// first word is enough to tell a build from a search), or '' when it has no plain name.
function programOf(command: string): string {
  const word = command
    .trim()
    // "cd app && npm test" is npm's doing.
    .replace(/^cd\s+.*?(&&|;)\s*/, '')
    .split(/\s+/)
    .find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w))
  const name = word?.split('/').pop() ?? ''
  return /^[a-z][a-z0-9._-]{0,19}$/i.test(name) ? name : ''
}

function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

const said = (
  icon: ToolIcon,
  [ask, doing, done]: [string, string, string],
  what: string,
  housekeeping = false
): Described => ({
  icon,
  ask: `${ask} ${what}`,
  doing: `${doing} ${what}`,
  done: `${done} ${what}`,
  ...(housekeeping && { housekeeping })
})

export function describe(
  tool: string,
  input: Record<string, unknown>,
  workdir?: string
): Described {
  const str = (k: string): string => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const file = (key = 'file_path', none = 'a file'): string =>
    str(key) ? shortPath(str(key), workdir) : none
  switch (tool) {
    case 'AskUserQuestion': {
      const first = Array.isArray(input.questions)
        ? (input.questions as { question?: unknown }[])[0]?.question
        : undefined
      const q = typeof first === 'string' ? firstLine(first, 90) : ''
      return said(
        'message',
        ['ask you', 'asking you', 'asked you'],
        q ? `a question: ${q}` : 'a question'
      )
    }
    case 'Write':
      return said('create', ['create', 'creating', 'created'], file())
    case 'Edit':
    case 'MultiEdit':
      return said('edit', ['edit', 'editing', 'edited'], file())
    case 'NotebookEdit':
      return said('edit', ['edit', 'editing', 'edited'], file('notebook_path', 'a notebook'))
    case 'Read':
      return said('read', ['read', 'reading', 'read'], file())
    case 'Bash': {
      // The teammate's own line about the command; the command itself stays one click away.
      const about = firstLine(str('description'))
      const program = programOf(str('command'))
      return said(
        'run',
        ['run', 'running', 'ran'],
        about ? `a command: ${lower(about)}` : program ? `a command (${program})` : 'a command'
      )
    }
    case 'BashOutput':
      return said('run', ['check on', 'checking on', 'checked on'], 'a running command')
    case 'KillShell':
    case 'KillBash':
      return said('run', ['stop', 'stopping', 'stopped'], 'a running command')
    case 'Grep':
    case 'Glob':
      return said('search', ['search', 'searching', 'searched'], 'the project')
    case 'WebFetch':
      return said('web', ['look up', 'looking up', 'looked up'], host(str('url')) || 'a web page')
    case 'WebSearch': {
      const q = firstLine(str('query'), 80)
      return said('web', ['search', 'searching', 'searched'], q ? `the web for “${q}”` : 'the web')
    }
    case 'Task':
    case 'Agent': {
      const job = firstLine(str('description'), 80)
      return said(
        'helper',
        ['bring in', 'bringing in', 'brought in'],
        job ? `a helper: ${job}` : 'a helper'
      )
    }
    case 'TodoWrite':
      return said('list', ['update', 'updating', 'updated'], 'their to-do list')
    case 'ExitPlanMode':
      return said('list', ['go ahead with', 'presenting', 'presented'], 'their plan')
    case 'mcp__crew__claim':
      return said(
        'claim',
        ["say they're working on", "saying they're working on", "said they're working on"],
        resource(str('resource'), workdir),
        true
      )
    case 'mcp__crew__release':
      return said(
        'release',
        ['finish with', 'finishing with', 'finished with'],
        resource(str('resource'), workdir),
        true
      )
    case 'mcp__crew__add_todo': {
      const item = firstLine(str('summary'), 120)
      return said(
        'list',
        ['add', 'adding', 'added'],
        item ? `to the to-do list: ${item}` : 'to the to-do list'
      )
    }
    case 'mcp__crew__read_todos':
      return said('list', ['read', 'reading', 'read'], 'the to-do list', true)
    case 'mcp__crew__start_todo':
      return said('list', ['take up', 'taking up', 'took up'], `to-do item ${str('item')}`)
    case 'mcp__crew__checklist':
      return said('list', ['update', 'updating', 'updated'], 'their checklist', true)
    case 'mcp__crew__read_board':
      return said('board', ['check', 'checking', 'checked'], 'the crew board', true)
    case 'mcp__crew__post_update': {
      const update = firstLine(str('summary'), 500)
      return {
        icon: 'update',
        ask: 'post an update',
        doing: 'posting an update',
        done: update || 'posted an update'
      }
    }
    case 'mcp__crew__message_agent': {
      const to = str('name') || 'a teammate'
      const text = firstLine(str('text'), 300)
      return said('message', ['message', 'messaging', 'messaged'], text ? `${to}: ${text}` : to)
    }
    case 'mcp__crew__remove_teammate': {
      const who = str('name') || 'a teammate'
      const why = firstLine(str('reason'), 160)
      return said(
        'crew',
        ['remove', 'removing', 'removed'],
        `${who} from the crew${why ? `: ${why}` : ''}`
      )
    }
    case 'mcp__crew__list_crew':
      return said('crew', ['check', 'checking', 'checked'], "who's free on the crew")
    case 'mcp__crew__delegate': {
      const to = str('manager') || 'a manager'
      const job = firstLine(str('task'), 120)
      return said('delegate', ['hand', 'handing', 'handed'], `${to} a task${job ? `: ${job}` : ''}`)
    }
  }
  // Anything else in words: "mcp__github__create_issue" is "use Github: create issue", and
  // "NotebookRead" is "use a tool: notebook read".
  const parts = tool.split('__')
  const words = (s: string): string =>
    s
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim()
  const name =
    tool.startsWith('mcp__') && parts.length >= 3
      ? `${cap(words(parts[1]))}: ${words(parts.slice(2).join(' ')).toLowerCase()}`
      : tool
        ? `a tool: ${words(tool).toLowerCase()}`
        : 'a tool'
  return said('tool', ['use', 'using', 'used'], name)
}

// The feed keeps one string per call: the first of command, file_path, pattern, url, query,
// description or prompt that the input had, or else the whole input as JSON (see
// summarizeToolInput in main/agent.ts). This turns it back into an input describe() can read.
// `about` is the teammate's own line about a command, kept beside the summary.
const SUMMARY_KEY: Record<string, string> = {
  Bash: 'command',
  Write: 'file_path',
  Edit: 'file_path',
  MultiEdit: 'file_path',
  Read: 'file_path',
  Grep: 'pattern',
  Glob: 'pattern',
  WebFetch: 'url',
  WebSearch: 'query',
  Task: 'description',
  Agent: 'description'
}

export function inputOf(tool: string, summary: string, about?: string): Record<string, unknown> {
  if (about && tool === 'Bash') return { command: summary, description: about }
  if (summary.startsWith('{')) {
    try {
      const parsed = JSON.parse(summary)
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // Not JSON after all: a command or pattern that starts with "{".
    }
  }
  const key = SUMMARY_KEY[tool]
  return key ? { [key]: summary } : {}
}

// The roster's "what they're doing" line, in the feed's words.
export function activityOf(agent: AgentInfo): string {
  const tool = agent.tool
  if (!tool || (agent.status !== 'running_tool' && agent.status !== 'waiting_approval'))
    return agent.activity
  const d = describe(tool.name, inputOf(tool.name, tool.summary, tool.about), agent.workdir)
  return agent.status === 'waiting_approval' ? `Wants to ${d.ask}` : cap(d.doing)
}

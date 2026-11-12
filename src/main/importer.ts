import { MAX_STAFF, TEAMS, type OrgProposal, type TeamId } from '../shared/types'
import { claudeBinary } from './claudeBinary'

const READ_TOOLS = ['Read', 'Grep', 'Glob']
const MAX_MANAGERS = 10

const PROMPT = `You are designing the org chart for a company of AI agents that will build and run the software in this repository.

Explore the repository read-only (top-level layout, package manifests, apps/packages/services, infrastructure, tests, docs, README) until you understand how it is organised. Do not read every file.

Then propose an organisation:
- 3 to 8 managers. Each owns a clear area of the codebase or the business (e.g. a web app, an API service, infrastructure, data pipeline, docs/devrel, QA, product planning).
- Put each manager in one department: engineering, research, product, ops or design.
- Give each manager a short name (max 12 characters, a single word works best), a role, a one-sentence purpose, the repo paths they own (scope), and concise operating instructions specific to this codebase (conventions, commands to run tests/builds, things to be careful with).
- Give managers 0 to 4 subordinates for focused, repeatable work in their area (e.g. a test writer, a code reviewer, a docs writer). Mark subordinates read-only when they only need to read.
- Size the org to the project: a small repo needs a small crew.

Also give the project a short name and a one-sentence summary of what it is, under 20 words, written for a person rather than as a technical overview (no file paths or tech stack).`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['project', 'summary', 'managers'],
  properties: {
    project: { type: 'string' },
    summary: { type: 'string' },
    managers: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_MANAGERS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'team', 'role', 'purpose', 'scope', 'instructions', 'staff'],
        properties: {
          name: { type: 'string' },
          team: { type: 'string', enum: TEAMS.map((t) => t.id) },
          role: { type: 'string' },
          purpose: { type: 'string' },
          scope: { type: 'array', items: { type: 'string' } },
          instructions: { type: 'string' },
          staff: {
            type: 'array',
            maxItems: 4,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'role', 'instructions', 'readOnly'],
              properties: {
                name: { type: 'string' },
                role: { type: 'string' },
                instructions: { type: 'string' },
                readOnly: { type: 'boolean' }
              }
            }
          }
        }
      }
    }
  }
}

const str = (v: unknown, max = 2000): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

// Normalises a proposal from the model or the review UI into something safe to create.
// Delegation and messages find agents by name, so names are made unique, among the proposed
// managers and against `taken` (the crew they join).
export function cleanProposal(raw: unknown, taken: string[] = []): OrgProposal {
  const p = (raw ?? {}) as Record<string, unknown>
  const managers = (Array.isArray(p.managers) ? p.managers : []).slice(0, MAX_MANAGERS)
  const names = new Set<string>(taken.map((n) => n.trim().toLowerCase()))
  const unique = (name: string, fallback: string): string => {
    const base = (name || fallback).replace(/\s+/g, '').slice(0, 12) || fallback
    let candidate = base
    for (let i = 2; names.has(candidate.toLowerCase()); i++) candidate = `${base.slice(0, 10)}${i}`
    names.add(candidate.toLowerCase())
    return candidate
  }
  return {
    project: str(p.project, 80) || 'Project',
    summary: str(p.summary, 200),
    managers: managers.map((m: Record<string, unknown>, i) => {
      const team = TEAMS.some((t) => t.id === m.team) ? (m.team as TeamId) : 'engineering'
      const staffNames = new Set<string>()
      const staff = (Array.isArray(m.staff) ? m.staff : [])
        .slice(0, MAX_STAFF)
        .map((s: Record<string, unknown>, j) => {
          let name = str(s.name, 12).replace(/\s+/g, '') || `Staff${j + 1}`
          while (staffNames.has(name.toLowerCase())) name = `${name.slice(0, 10)}${j + 2}`
          staffNames.add(name.toLowerCase())
          return {
            name,
            role: str(s.role, 120) || 'Assistant',
            instructions: str(s.instructions),
            readOnly: !!s.readOnly
          }
        })
      return {
        name: unique(str(m.name, 24), `Manager${i + 1}`),
        team,
        role: str(m.role, 120) || 'Manager',
        purpose: str(m.purpose, 400),
        scope: (Array.isArray(m.scope) ? m.scope : [])
          .map((x) => str(x, 200))
          .filter(Boolean)
          .slice(0, 12),
        instructions: str(m.instructions),
        staff
      }
    })
  }
}

// Read-only exploration of a repo that returns a proposed org chart.
export async function analyzeRepo(
  repo: string,
  onActivity: (activity: string) => void,
  signal: AbortSignal
): Promise<OrgProposal> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const abort = new AbortController()
  signal.addEventListener('abort', () => abort.abort())
  const q = query({
    prompt: PROMPT,
    options: {
      ...claudeBinary(),
      cwd: repo,
      abortController: abort,
      maxTurns: 40,
      permissionMode: 'default',
      // The only gate: an allowedTools list would shadow this callback.
      canUseTool: async (tool) =>
        READ_TOOLS.includes(tool)
          ? { behavior: 'allow' }
          : { behavior: 'deny', message: 'Only read-only exploration is allowed while importing.' },
      outputFormat: { type: 'json_schema', schema: SCHEMA }
    }
  })
  onActivity('Looking around the repository…')
  for await (const msg of q) {
    if (msg.type === 'assistant' && !msg.parent_tool_use_id) {
      for (const block of msg.message.content) {
        if (block.type !== 'tool_use') continue
        const input = (block.input ?? {}) as Record<string, unknown>
        const target = str(input.file_path ?? input.pattern ?? input.path ?? '', 120)
        onActivity(`${block.name} ${target.replace(repo + '/', '')}`.trim())
      }
    }
    if (msg.type === 'result') {
      if (msg.subtype !== 'success' || !msg.structured_output)
        throw new Error(`The analysis didn't finish (${msg.subtype.replace(/_/g, ' ')})`)
      onActivity('Drafting the org chart…')
      return cleanProposal(msg.structured_output)
    }
  }
  throw new Error('The analysis ended without a result')
}

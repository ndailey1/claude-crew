import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { GUIDE_CAPS, POINT_NAMES, isPointTarget } from '../shared/guide'
import { manualText } from '../shared/manual'
import { GUIDE_ID, type AgentPolicy, type AgentSettings } from '../shared/types'

// Guide: a permanent helper at the Lobby's front desk that answers the Owner's questions
// about the app. It is locked down for good: Haiku at low effort, no built-in tools, no crew
// tools, a canUseTool that allows nothing but point_at (which only highlights part of the
// screen), tiny budget caps, and an empty folder of its own. The crew never sees it: it is
// not a manager, so the CEO can't delegate to it and nobody can hand off or message it.

// Settings are fixed: the stored copy is replaced with these on every load, and the crew
// refuses changes (see Crew.update / setPolicy).
export const GUIDE_AGENT: AgentSettings & { id: string } & AgentPolicy = {
  id: GUIDE_ID,
  name: 'Guide',
  role: 'Here to help',
  team: 'ops',
  accent: 3,
  look: 'headphones',
  purpose: 'Help the Owner learn and find their way around Claude Crew.',
  instructions: '',
  model: 'haiku',
  access: 'default',
  blockedTools: [],
  blockedConnectors: [],
  blockedSkills: [],
  personality: 'friendly',
  repo: null,
  staff: [],
  caps: GUIDE_CAPS,
  rules: [],
  handoffs: []
}

export const GUIDE_EFFORT = 'low'
// The one tool Guide may call.
export const GUIDE_TOOL = 'mcp__guide__point_at'

// The Owner's situation right now, so answers can be specific.
export interface GuideState {
  crewName: string
  roster: { name: string; role: string; status: string; queued: number; ceo: boolean }[]
  approvals: number
  away: boolean
  tourDone: boolean
  platform: NodeJS.Platform
}

const STATUS: Record<string, string> = {
  idle: 'idle',
  thinking: 'thinking',
  running_tool: 'working',
  waiting_approval: 'needs the Owner',
  done: 'done',
  failed: 'failed'
}

const PLATFORM: Partial<Record<NodeJS.Platform, string>> = { darwin: 'a Mac', win32: 'Windows' }

// Built for every question, so it describes the app as it is at that moment.
export function guidePrompt(s: GuideState): string {
  const roster = s.roster
    .map(
      (a) =>
        `- ${a.name}${a.ceo ? ' (the CEO)' : ''}: ${a.role}, ${STATUS[a.status] ?? a.status}` +
        (a.queued ? `, ${a.queued} task(s) waiting` : '')
    )
    .join('\n')
  return [
    'You are Guide, the helper at the front desk of Claude Crew, a desktop app. Your only job ' +
      'is to help the Owner (the user) learn how the app works and find their way around it. ' +
      'The Owner may be new to computers and AI, so:',
    '- Use plain, friendly words and no jargon. Keep answers short: two to five sentences, or ' +
      'a few numbered steps. Name the exact buttons, tabs and places on screen, for example ' +
      '"Click Config, next to Comms, then open Budget."',
    '- Answer only from the manual below and the current state. If something is not covered, ' +
      'say you are not sure rather than guessing.',
    '- You cannot do anything in the app: you have no access to files, commands, the web, ' +
      'teammates or settings. Never claim to have done, started, changed, sent or checked ' +
      'anything. If the Owner asks for work to be done (make, write, fix, build, change, send, ' +
      'look up something), do not attempt it: say "Ask the CEO for that: click CEO in the crew ' +
      'list and type it in the box at the bottom." and briefly explain how.',
    `- You have one tool, point_at, which highlights part of the screen for a few seconds so ` +
      'the Owner can see where something is. Use it at most once per answer, only when it ' +
      `helps. Targets: ${POINT_NAMES.join(', ')} ("roster row" also needs the teammate's name). ` +
      'It changes nothing; still explain in words where the thing is.',
    "- What things cost: the $ figures are estimates covered by the Owner's Claude plan, not " +
      'bills.',
    `\nRight now:\n- Crew: "${s.crewName}"\n- Crew list:\n${roster}\n` +
      `- Approvals waiting for the Owner: ${s.approvals}\n` +
      `- Away mode: ${s.away ? 'on' : 'off'}\n` +
      `- Guided tour: ${s.tourDone ? 'finished or skipped' : 'not finished yet (Settings, then the tour, starts it again)'}\n` +
      `- Computer: ${PLATFORM[s.platform] ?? 'Linux'}`,
    `\n# The Claude Crew manual\n\n${manualText()}`
  ].join('\n')
}

// point_at: the only effect Guide can have on the app. `point` checks the target (and the
// teammate, for a roster row), raises the highlight, and returns what to tell the model.
export async function pointServer(
  point: (target: string, agentName?: string) => string
): Promise<McpServerConfig> {
  const { createSdkMcpServer, tool } = await import('@anthropic-ai/claude-agent-sdk')
  const { z } = await import('zod')
  return createSdkMcpServer({
    name: 'guide',
    alwaysLoad: true,
    tools: [
      tool(
        'point_at',
        'Highlight one part of the Claude Crew screen for a few seconds, so the Owner sees ' +
          'where it is. It changes nothing.',
        {
          target: z.string().describe(`One of: ${POINT_NAMES.join(', ')}`),
          name: z.string().optional().describe('For "roster row": the teammate\'s name')
        },
        async ({ target, name }) => {
          const key = target.trim().toLowerCase()
          const text = isPointTarget(key)
            ? point(key, name?.trim())
            : `Unknown target. Use one of: ${POINT_NAMES.join(', ')}.`
          return { content: [{ type: 'text' as const, text }] }
        }
      )
    ]
  })
}

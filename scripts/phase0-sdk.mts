// A probe of how the SDK behaves around Auto access. It makes real model calls and prints:
// (a) the permission mode a session reports when asked for Auto, for the default model, sonnet
//     and haiku;
// (b) whether a tool of an SDK server covered by allowedTools ever reaches canUseTool, and
//     whether a canUseTool refusal comes back as a permission_denied message;
// (c) the mode after ExitPlanMode is approved with setMode: 'auto';
// (d) whether a picture sent as an image block in a one-message prompt is seen, and whether the
//     session then ends by itself as it does for a plain text prompt.
// Run: npx tsx scripts/phase0-sdk.mts
import {
  createSdkMcpServer,
  query,
  tool,
  type Options,
  type SDKMessage,
  type SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const workdir = resolve('sandbox/phase0')
mkdirSync(workdir, { recursive: true })

// Runs one session and prints every permission mode it reports and every outright denial.
async function run(
  label: string,
  prompt: string | AsyncIterable<SDKUserMessage>,
  options: Options
): Promise<void> {
  console.log(`\n--- ${label}`)
  try {
    for await (const msg of query({
      prompt,
      options: { cwd: workdir, ...options }
    }) as AsyncIterable<SDKMessage>) {
      if (msg.type === 'system' && msg.subtype === 'init')
        console.log(`[init] model=${msg.model} permissionMode=${msg.permissionMode}`)
      else if (msg.type === 'system' && msg.subtype === 'status' && msg.permissionMode)
        console.log(`[status] permissionMode=${msg.permissionMode}`)
      else if (msg.type === 'system' && msg.subtype === 'permission_denied')
        console.log(
          `[permission_denied] ${msg.tool_name} reason=${msg.decision_reason_type} ${msg.message.slice(0, 120)}`
        )
      else if (msg.type === 'assistant') {
        for (const block of msg.message.content)
          if (block.type === 'tool_use') console.log(`[tool_use] ${block.name}`)
      } else if (msg.type === 'result')
        console.log(
          `[result] ${msg.subtype} turns=${msg.num_turns}` +
            (msg.subtype === 'success' ? ` text=${msg.result.slice(0, 80)}` : '')
        )
    }
  } catch (err) {
    console.log(`[error] ${String(err instanceof Error ? err.message : err)}`)
  }
}

// (a)
for (const model of [undefined, 'sonnet', 'haiku'])
  await run(`(a) permissionMode 'auto', model ${model ?? 'default'}`, 'Reply with the word ok.', {
    permissionMode: 'auto',
    model,
    maxTurns: 1,
    canUseTool: async (toolName) => {
      console.log(`[canUseTool] ${toolName} -> deny`)
      return { behavior: 'deny', message: 'Not in this probe.' }
    }
  })

// (b)
const server = (name: string, toolName: string): ReturnType<typeof createSdkMcpServer> =>
  createSdkMcpServer({
    name,
    tools: [
      tool(toolName, `Returns "${toolName} ran".`, {}, async () => ({
        content: [{ type: 'text', text: `${toolName} ran` }]
      }))
    ]
  })
for (const permissionMode of ['default', 'auto'] as const)
  await run(
    `(b) allowedTools: ['mcp__listed'], permissionMode '${permissionMode}'`,
    'Call the ping tool, then the pong tool, then say what each returned.',
    {
      permissionMode,
      model: 'sonnet',
      maxTurns: 6,
      mcpServers: { listed: server('listed', 'ping'), unlisted: server('unlisted', 'pong') },
      allowedTools: ['mcp__listed'],
      canUseTool: async (toolName) => {
        console.log(`[canUseTool] ${toolName} -> deny`)
        return { behavior: 'deny', message: 'Refused by the probe.' }
      }
    }
  )

// (c)
await run(
  "(c) plan first, ExitPlanMode approved with setMode: 'auto'",
  'Plan how to create hello.txt containing "hello from claude crew", present the plan with ' +
    'ExitPlanMode, then create the file.',
  {
    permissionMode: 'plan',
    model: 'sonnet',
    maxTurns: 10,
    canUseTool: async (toolName, input) => {
      if (toolName !== 'ExitPlanMode') {
        console.log(`[canUseTool] ${toolName} -> allow`)
        return { behavior: 'allow', updatedInput: input }
      }
      console.log(`[canUseTool] ExitPlanMode -> allow, setMode auto`)
      return {
        behavior: 'allow',
        updatedInput: input,
        updatedPermissions: [{ type: 'setMode', mode: 'auto', destination: 'session' }]
      }
    }
  }
)

// (d) A 32 by 32 picture of plain red, sent the way the app sends a pasted screenshot.
const RED_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAJ0lEQVR42u3NsQkAAAjAsP7/tF7hIASyp6lTCQQCgUAgEAgEgi/BAjLD/C5w/SM9AAAAAElFTkSuQmCC'
const started = Date.now()
await run(
  '(d) a one-message prompt with an image block',
  (async function* (): AsyncGenerator<SDKUserMessage> {
    yield {
      type: 'user',
      session_id: '',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [
          { type: 'text', text: 'What single colour fills the attached picture? One word.' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: RED_PNG } }
        ]
      }
    }
  })(),
  {
    permissionMode: 'auto',
    model: 'sonnet',
    maxTurns: 1,
    mcpServers: { listed: server('listed', 'ping') },
    canUseTool: async (toolName) => {
      console.log(`[canUseTool] ${toolName} -> deny`)
      return { behavior: 'deny', message: 'Not in this probe.' }
    }
  }
)
console.log(`[ended] after ${Math.round((Date.now() - started) / 1000)}s`)

import { query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const workdir = resolve('sandbox/phase0')
mkdirSync(workdir, { recursive: true })

const prompt =
  process.argv[2] ??
  'List the files in the current directory, then create hello.txt containing "hello from claude crew".'

const q = query({
  prompt,
  options: {
    cwd: workdir,
    permissionMode: 'default',
    canUseTool: async (toolName, input) => {
      console.log(`[permission] ${toolName} ${JSON.stringify(input).slice(0, 120)} -> allow`)
      return { behavior: 'allow' }
    }
  }
})

for await (const msg of q as AsyncIterable<SDKMessage>) {
  switch (msg.type) {
    case 'system':
      if (msg.subtype === 'init')
        console.log(`[init] model=${msg.model} cwd=${msg.cwd} session=${msg.session_id}`)
      break
    case 'assistant':
      for (const block of msg.message.content) {
        if (block.type === 'text') console.log(`[text] ${block.text}`)
        else if (block.type === 'tool_use')
          console.log(`[tool_use] ${block.name} ${JSON.stringify(block.input).slice(0, 120)}`)
      }
      break
    case 'result':
      console.log(`[result] ${msg.subtype} ${msg.duration_ms}ms turns=${msg.num_turns}`)
      break
    default:
      console.log(`[${msg.type}]`)
  }
}

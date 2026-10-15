import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const workdir = resolve('sandbox/phase0-cli')
mkdirSync(workdir, { recursive: true })

const prompt =
  process.argv[2] ??
  'List the files in the current directory, then create hello.txt containing "hello from claude crew".'

const child = spawn(
  'claude',
  ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'],
  { cwd: workdir, stdio: ['ignore', 'pipe', 'inherit'] }
)

const rl = createInterface({ input: child.stdout })
rl.on('line', (line) => {
  if (!line.trim()) return
  const msg = JSON.parse(line)
  switch (msg.type) {
    case 'system':
      if (msg.subtype === 'init') console.log(`[init] model=${msg.model} session=${msg.session_id}`)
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
})

child.on('exit', (code) => console.log(`[exit] ${code}`))

// Every question to the Owner is multiple choice by default: the CEO, managers and their staff
// are all told to ask with AskUserQuestion (2-4 choices, Owner can type their own), read-only
// staff are allowed the tool, and the Owner's pick is routed back to whoever asked.
// Usage: npx tsx scripts/ask-choices-check.mts
import { readFileSync } from 'node:fs'
import { CEO_ASK_RULE, OWNER_QUESTION_TOOL, WORKER_ASK_RULE } from '../src/main/ask'

let failed = 0
const check = (label: string, ok: boolean): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
}

for (const [who, rule] of [
  ['CEO', CEO_ASK_RULE],
  ['worker', WORKER_ASK_RULE]
] as const) {
  check(`${who} rule names the tool`, rule.includes('AskUserQuestion'))
  check(`${who} rule asks for two to four choices`, rule.includes('two to four'))
  check(`${who} rule keeps the Owner's own answer`, rule.includes('type their own answer'))
  check(`${who} rule forbids plain-text questions`, /Never ask a question in plain text/.test(rule))
}
check('worker rule covers away / skipped questions', /away or skip/.test(WORKER_ASK_RULE))

const crew = readFileSync('src/main/crew.ts', 'utf8')
const agent = readFileSync('src/main/agent.ts', 'utf8')
const persona = crew.slice(crew.indexOf('function persona('), crew.indexOf('export class Crew'))
const ceoPart = persona.slice(0, persona.indexOf('const team ='))
const managerPart = persona.slice(persona.indexOf('const team ='))
check('CEO persona carries the CEO rule', ceoPart.includes('CEO_ASK_RULE'))
check('manager persona carries the worker rule', managerPart.includes('WORKER_ASK_RULE'))
check(
  'staff prompts carry the worker rule',
  /staffDefinitions\(\)[\s\S]*?WORKER_ASK_RULE[\s\S]*?m\.instructions/.test(agent)
)
check(
  'read-only staff may use the question tool',
  /const READ_ONLY_TOOLS = \[[^\]]*OWNER_QUESTION_TOOL[^\]]*\]/.test(agent)
)
check('the tool name is the SDK one', OWNER_QUESTION_TOOL === 'AskUserQuestion')

// Routing: any agent's question is held for the Owner and the picks go back to that agent.
check(
  'questions reach the Owner through decide() for every agent',
  /if \(toolName === 'AskUserQuestion'\) \{[\s\S]*?requestPermission\(toolName, input, signal, agentID\)/.test(
    agent
  )
)
check(
  "the Owner's picks return as the tool's answers",
  /updatedInput: \{ \.\.\.p\.request\.input, answers \}/.test(agent)
)
check(
  'the manual tells the Owner about the choices',
  readFileSync('src/shared/manual.ts', 'utf8').includes('clickable choices')
)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)

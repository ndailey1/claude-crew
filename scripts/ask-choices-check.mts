// Every question to the Owner is multiple choice by default: the CEO and managers are told to
// ask with AskUserQuestion (2-4 choices, Owner can type their own) and the Owner's pick is
// routed back to whoever asked. Staff (background subagents) never get the tool, so they hand
// back "Needs a decision:" with two to four choices and their manager asks the Owner.
// Usage: npx tsx scripts/ask-choices-check.mts
import { readFileSync } from 'node:fs'
import { CEO_ASK_RULE, STAFF_ASK_RULE, WORKER_ASK_RULE } from '../src/main/ask'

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
check(
  "manager rule asks the Owner about staff's hand-backs",
  /staff member hands back "Needs a decision:", ask the Owner with AskUserQuestion/.test(
    WORKER_ASK_RULE
  )
)
check('staff rule says they cannot ask the Owner', /cannot ask the Owner/.test(STAFF_ASK_RULE))
check(
  'staff rule hands back "Needs a decision:" with two to four choices',
  /hand back to your manager with a line starting "Needs a decision:"[\s\S]*two to four choices/.test(
    STAFF_ASK_RULE
  )
)
check('staff rule does not name the tool', !STAFF_ASK_RULE.includes('AskUserQuestion'))

const crew = readFileSync('src/main/crew.ts', 'utf8')
const agent = readFileSync('src/main/agent.ts', 'utf8')
const persona = crew.slice(crew.indexOf('function persona('), crew.indexOf('export class Crew'))
const ceoPart = persona.slice(0, persona.indexOf('const team ='))
const managerPart = persona.slice(persona.indexOf('const team ='))
check('CEO persona carries the CEO rule', ceoPart.includes('CEO_ASK_RULE'))
check('manager persona carries the worker rule', managerPart.includes('WORKER_ASK_RULE'))
check(
  'staff prompts carry the staff rule',
  /staffDefinitions\(\)[\s\S]*?STAFF_ASK_RULE[\s\S]*?m\.instructions/.test(agent)
)
check(
  'read-only staff are not given the question tool',
  /const READ_ONLY_TOOLS = \[[^\]]*\]/.test(agent) &&
    !/const READ_ONLY_TOOLS = \[[^\]]*AskUserQuestion[^\]]*\]/.test(agent)
)

// Routing: a question from the CEO or a manager is held for the Owner and the picks go back.
check(
  "the CEO's and managers' questions reach the Owner through decide()",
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

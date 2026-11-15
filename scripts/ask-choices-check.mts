// Every question to the Owner is multiple choice by default: the CEO and managers are told to
// ask with AskUserQuestion (2-4 choices, Owner can type their own) and the Owner's pick is
// routed back to whoever asked. Staff (background subagents) never get the tool, so they hand
// back "Needs a decision:" with two to four choices and their manager asks the Owner.
// Usage: npx tsx scripts/ask-choices-check.mts
import { readFileSync } from 'node:fs'
import {
  ASK_RETRY_PROMPT,
  CEO_ASK_RULE,
  STAFF_ASK_RULE,
  WORKER_ASK_RULE,
  endsWithQuestion,
  needsAskRetry
} from '../src/main/ask'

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
  'manager persona says to hand the Owner a Run button rather than start the app in test mode',
  managerPart.includes('Your own commands run in test mode (CREW_TEST=1)') &&
    managerPart.includes('them the command with a Run button instead of starting it yourself')
)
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

// Plain-text questions: the CEO's rule bans offers, and a turn that ends on one gets a single
// hidden follow-up.
check('CEO rule bans plain-text offers', /Never end a reply with an offer/.test(CEO_ASK_RULE))
const closeQ = 'Both are merged. Want me to close those too?'
check(
  'follow-up fires for "Want me to close those too?"',
  needsAskRetry(true, closeQ, false, false)
)
check(
  '...also through markdown and a closing bracket',
  needsAskRetry(true, 'Done.\n\n**Want me to close those too?**', false, false)
)
check('no follow-up when AskUserQuestion was used', !needsAskRetry(true, closeQ, true, false))
check(
  'no follow-up when the reply ends in a statement',
  !needsAskRetry(true, 'Closed both. Anything else will wait.', false, false)
)
check(
  'a question earlier in the reply is not enough',
  !needsAskRetry(true, 'Why did it fail? The cache was stale, so I cleared it.', false, false)
)
check('no second follow-up in the same turn', !needsAskRetry(true, closeQ, false, true))
check('no follow-up after a failed turn', !needsAskRetry(false, closeQ, false, false))
check('a question inside a code block is ignored', !endsWithQuestion('Fixed.\n```\nwhy?\n```'))
check(
  'follow-up tells the CEO to ask with choices or restate',
  /AskUserQuestion/.test(ASK_RETRY_PROMPT) && /statement/.test(ASK_RETRY_PROMPT)
)

const crewSrc = readFileSync('src/main/crew.ts', 'utf8')
const agentSrc = readFileSync('src/main/agent.ts', 'utf8')
check(
  'the CEO turn end sends the hidden follow-up once (hidden tasks are never retried)',
  /isCeo\(source\) &&[\s\S]*?needsAskRetry\(outcome\.ok, outcome\.text, !!outcome\.asked, !!task\.hidden\)[\s\S]*?hidden: true/.test(
    crewSrc
  )
)
check(
  'no follow-up when the Owner has already sent something next',
  /!this\.session\(CEO_ID\)\.ownerWaiting &&[\s\S]*?needsAskRetry\(/.test(crewSrc) &&
    /get ownerWaiting\(\)[\s\S]*?t\.source === 'owner'/.test(agentSrc)
)
check('follow-up says not to repeat the last reply', /do not repeat/.test(ASK_RETRY_PROMPT))
check('hidden tasks show no bubble', /!task\.shown && !task\.hidden/.test(agentSrc))
check(
  'the session reports whether AskUserQuestion was used',
  /askedTool = true/.test(agentSrc) && /asked: this\.askedTool/.test(agentSrc)
)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)

// How the crew asks the Owner a question: always with the AskUserQuestion tool, which shows
// clickable choices (the Owner can still type their own answer), never as plain text. The
// CEO and managers have the tool; the answer goes back to whoever asked. Staff run as
// background subagents and are never given it, so they hand the question to their manager.
const HOW =
  'with the AskUserQuestion tool, which shows them clickable choices: give two to four clear, ' +
  'distinct choices (put the one you recommend first and add "(Recommended)" to its label) ' +
  'and a short question; the Owner can always type their own answer instead, so never add an ' +
  '"Other" choice yourself. Never ask a question in plain text and stop.'

// The CEO: any question to the Owner, and a manager's question passed on.
export const CEO_ASK_RULE =
  'Whenever you need the Owner to choose or decide (before work starts, when a manager is ' +
  'blocked on a decision, which of several options to take), ask ' +
  HOW +
  ' Once they have picked, carry on with the work.'

// A manager: their own questions, and the ones their staff hand back.
export const WORKER_ASK_RULE =
  'When you need the Owner to decide something before you can go on (this or that, which of ' +
  'these, whether to proceed), ask ' +
  HOW +
  ' You wait for their pick, so ask only what you cannot reasonably decide yourself, and ' +
  'once they have picked, carry on. If they are away or skip the question, choose the most ' +
  'sensible option yourself and say which. When a staff member hands back "Needs a ' +
  'decision:", ask the Owner with AskUserQuestion using those choices, then give the staff ' +
  "member the Owner's pick and let them carry on."

// A member of a manager's staff: they cannot ask the Owner themselves.
export const STAFF_ASK_RULE =
  'You cannot ask the Owner questions yourself. When you need the Owner to decide something ' +
  'before you can go on, finish and hand back to your manager with a line starting "Needs a ' +
  'decision:" that gives the question and two to four choices, the one you recommend first. ' +
  'Ask only what you cannot reasonably decide yourself; otherwise choose the most sensible ' +
  'option and say which.'

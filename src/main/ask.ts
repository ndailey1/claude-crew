// How the crew asks the Owner a question: always with the AskUserQuestion tool, which shows
// clickable choices (the Owner can still type their own answer), never as plain text. The
// same tool works for the CEO, managers and staff; the answer goes back to whoever asked.
export const OWNER_QUESTION_TOOL = 'AskUserQuestion'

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

// A manager or a member of their staff.
export const WORKER_ASK_RULE =
  'When you need the Owner to decide something before you can go on (this or that, which of ' +
  'these, whether to proceed), ask ' +
  HOW +
  ' You wait for their pick, so ask only what you cannot reasonably decide yourself, and ' +
  'once they have picked, carry on. If they are away or skip the question, choose the most ' +
  'sensible option yourself and say which.'

import type { DemoAnswers, LogEntry, RateLimit } from '../../../shared/types'

// The tour's demo project: a one-page personal website every newcomer builds the same way.

export const COLOURS: { name: string; css: string }[] = [
  { name: 'tomato red', css: '#e5533d' },
  { name: 'orange', css: '#f28c28' },
  { name: 'sunny yellow', css: '#f2c230' },
  { name: 'leaf green', css: '#4caf50' },
  { name: 'teal', css: '#1aa39a' },
  { name: 'sky blue', css: '#3b9be8' },
  { name: 'purple', css: '#8e5bd8' },
  { name: 'pink', css: '#e85b9b' }
]

// The fixed task, filled in with the user's answers. The user reads it and presses Send.
export function demoTask(a: DemoAnswers): string {
  const bio = a.bio.trim()
  const end = /[.!?]$/.test(bio) ? '' : '.'
  return [
    `Make a one-page personal website for ${a.name} and save it as index.html in your folder.`,
    bio
      ? `Show "${a.name}" as a big heading, then this short bio: "${bio}${end}"`
      : `Show "${a.name}" as a big heading, then a friendly one-line welcome.`,
    `Use ${a.colour} as the main colour, and keep it simple, friendly and easy to read on a phone or a laptop.`
  ].join(' ')
}

export const commitMessage = (a: DemoAnswers | null): string =>
  a?.name ? `Add ${a.name}'s first website` : 'Add my first website'

// What the tour knows about the demo task while it runs.
export interface DemoWatch {
  started: boolean
  // Waiting for the CEO's approval.
  pending: boolean
  // Set once the task ended and the result was checked.
  outcome: 'ok' | FailReason | null
  committed: boolean
}

// How Claude says it can't find Git Bash on Windows.
export const GIT_BASH = /git-bash|git bash|bash\.exe|CLAUDE_CODE_GIT_BASH_PATH/i

export type FailReason =
  | 'signin'
  | 'git'
  | 'start'
  | 'setup'
  | 'network'
  | 'limit'
  | 'budget'
  | 'denied'
  | 'away'
  | 'stopped'
  | 'nosite'
  | 'other'

export interface Failure {
  reason: FailReason
  detail?: string
  // Went wrong before the task was sent (sign-in check, setting up the folder).
  before?: boolean
}

const firstLine = (s = ''): string =>
  s
    .split('\n')
    .find((l) => l.trim())
    ?.trim()
    .slice(0, 140) ?? ''

// What the CEO says for each way the demo can go wrong, in plain words, always with a way on.
export const FAILURES: Record<FailReason, (detail?: string) => string> = {
  signin: () =>
    "Hmm, Claude Crew can't use your Claude account: you're not signed in yet, or the " +
    'sign-in has expired.\n' +
    'Click Sign in. In the window that opens, press Return twice to keep the suggested ' +
    'choices, then approve it in your web browser.\n' +
    'Close that window, come back here and click Try again.',
  git: () =>
    'Claude needs one more free program on Windows: Git for Windows.\n' +
    'Click Download Git, install it with the default options, then close and reopen Claude ' +
    'Crew and click Try again.',
  start: (d) =>
    "Hmm, I couldn't start Claude on this computer. Check that you're online, then click " +
    `Try again.${d ? `\nThe error said: ${firstLine(d)}` : ''}`,
  setup: (d) =>
    'Something went wrong while I was setting up the demo folder. Click Try again, or skip ' +
    `the demo for now.${d ? `\nThe error said: ${firstLine(d)}` : ''}`,
  network: () =>
    'The connection to Claude dropped, so the job stopped halfway. Check that you are ' +
    'online, then click Try again.',
  limit: () =>
    'Your Claude plan has reached its usage limit for now, so the job was stopped.\n' +
    'Wait a little while, then click Try again.',
  budget: () =>
    'The Web Designer used up the small budget I gave them before finishing. Click Try ' +
    'again for a fresh start.',
  denied: () =>
    "You said no, so the file wasn't saved. That's the safety switch working!\n" +
    'Click Try again and choose Allow this time.',
  away: () =>
    'Away mode is on, so the request was turned down automatically while nobody was ' +
    'watching. Switch Away off at the top, then click Try again.',
  stopped: () => 'The job was stopped before it finished. Click Try again to start over.',
  nosite: () =>
    "The Web Designer finished, but the website file isn't there. AI teammates sometimes " +
    'misread a task; click Try again to give it another go.',
  other: (d) =>
    `Something went wrong, so the website wasn't made.${d ? ` The error said: ${firstLine(d)}.` : ''}\n` +
    'Click Try again, or skip the demo for now.'
}

// Why a finished demo task didn't produce the website. `entries` are the log entries from the
// task on; `fresh` says whether index.html was written during this task.
export function classify(
  entries: LogEntry[],
  fresh: boolean,
  rateLimit: RateLimit | null
): 'ok' | Failure {
  const result = [...entries]
    .reverse()
    .find((e): e is Extract<LogEntry, { kind: 'result' }> => e.kind === 'result')
  if (fresh && result?.result.ok !== false) return 'ok'
  const said = entries
    .map((e) =>
      e.kind === 'error' || e.kind === 'text' ? e.text : e.kind === 'result' ? e.result.text : ''
    )
    .join('\n')
  const denials = entries.filter(
    (e): e is Extract<LogEntry, { kind: 'permission' }> =>
      e.kind === 'permission' && e.decision === 'deny'
  )
  if (GIT_BASH.test(said)) return { reason: 'git' }
  if (/not logged in|\/login|invalid api key|authenticat|oauth token/i.test(said))
    return { reason: 'signin' }
  if (denials.some((d) => d.by === 'CEO away')) return { reason: 'away' }
  if (denials.length) return { reason: 'denied' }
  if (entries.some((e) => e.kind === 'error' && e.text === 'Task stopped'))
    return { reason: 'stopped' }
  if (result && !result.result.ok && /^Stopped: reached/.test(result.result.text))
    return { reason: 'budget' }
  if (rateLimit?.status === 'rejected' || /usage limit|rate limit|limit reached|quota/i.test(said))
    return { reason: 'limit' }
  if (
    /network|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket|connection|offline/i.test(said)
  )
    return { reason: 'network' }
  if (result?.result.ok) return { reason: 'nosite' }
  const error = [...entries].reverse().find((e) => e.kind === 'error')
  return {
    reason: 'other',
    detail: error?.kind === 'error' ? error.text : result ? result.result.text : undefined
  }
}

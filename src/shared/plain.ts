// Failures in plain words. What Claude Code or git said is never dropped: `details` holds it
// whenever the sentence shown is not the original, for a "Show details" fold or a tooltip.

export interface Plain {
  say: string
  details?: string
}

// What the app already says in plain words about a task that ended early: shown as written.
const OWN =
  /^(Task stopped$|Stopped|Interrupted: |Budget stop: |Your plan's limit is reached|Claude Crew runs on your Claude plan)/

// A task that failed, for the chat and the notifications: one sentence and what to do next.
// `who` is the teammate's name.
export function plainFailure(raw: string, who: string): Plain {
  const text = raw.trim()
  if (!text || OWN.test(text)) return { say: text || 'Something went wrong.' }
  const said = (say: string): Plain => ({ say, details: text })
  if (/not logged in|\/login|invalid api key|authenticat|oauth token/i.test(text))
    return said(
      `${who} couldn't start: Claude Crew isn't signed in to Claude. Sign in, then send the request again.`
    )
  if (/usage limit|rate limit|limit reached|quota|overloaded/i.test(text))
    return said(
      `${who} had to stop: Claude is at its limit for now. Wait a little while, then send the request again.`
    )
  if (
    /network|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket|connection|offline/i.test(text)
  )
    return said(
      `${who} couldn't finish this: the connection to Claude dropped. Check that you are online, then send the request again.`
    )
  if (/max turns/i.test(text))
    return said(
      `${who} ran out of steps before finishing. Send "carry on" and they will pick up where they stopped.`
    )
  if (/ENOENT|no such file or directory/i.test(text))
    return said(
      `${who} couldn't start: their folder is missing or was moved. Check it under Config, then send the request again.`
    )
  if (/error during execution|exited with code|process exited|SIGKILL|SIGTERM/i.test(text))
    return said(
      `${who} couldn't finish this: Claude stopped unexpectedly. Send the request again, or ask the CEO to.`
    )
  return said(`${who} couldn't finish this: something went wrong. Send the request again.`)
}

// The app's own refusals that speak git, in the app's words. Anything else is shown as it
// came: most of the app's messages are plain already.
const REWORDED: [RegExp, string][] = [
  [
    /not inside a git repository/i,
    "That folder isn't a project with saved versions yet. Pick the project's own folder."
  ],
  [
    /no commits yet/i,
    'Nothing has been saved in that project yet. Save a first checkpoint there, then try again.'
  ],
  [/doesn't work in a repo worktree/i, "That isn't available for a teammate's own copy."],
  [
    /worktree or branch is in use again, or already gone/i,
    'That copy is in use again, or already gone.'
  ],
  [
    /worktree has uncommitted changes/i,
    "That copy has changes that aren't saved in a checkpoint. Save a checkpoint first."
  ],
  [
    /uncommitted changes before rebasing/i,
    "There are changes that aren't saved in a checkpoint. Save a checkpoint first, then get the latest."
  ],
  [/Write a commit message first/i, 'Write a short note on what changed first.'],
  [/Nothing to commit/i, 'Nothing has changed since the last checkpoint.'],
  [
    /gh needs signing in/i,
    "Claude Crew isn't signed in to GitHub on this computer yet. Ask the CEO how to sign in."
  ],
  [/Cannot change workdir while a task is running/i, 'Wait for the task to finish, or stop it.'],
  [/Stop the agent first/i, 'Stop the teammate first.'],
  [/Agent needs a name/i, 'Give the teammate a name.'],
  [/^Unknown agent/i, 'That teammate is no longer on the crew.'],
  [/error max turns/i, "The analysis didn't finish: it ran out of steps. Try again."],
  [/no conversation to compact/i, 'There is nothing to sum up yet.'],
  [/CLAUDE\.md is limited to/i, 'The project notes are too long. Shorten them, then save.']
]

export function plainMessage(raw: string): Plain {
  const hit = REWORDED.find(([re]) => re.test(raw))
  return hit ? { say: hit[1], details: raw } : { say: raw }
}

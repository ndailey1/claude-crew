// What Guide may point at with its point_at tool: a fixed list of names, each with the part
// of the screen it highlights. Pointing only draws a highlight for a few seconds; it never
// clicks, opens or changes anything. "roster row" also needs a teammate's name.

export const POINT_TARGETS = {
  'comms tab': '.panel-head .tabs button:nth-child(1)',
  'config tab': '.panel-head .tabs button:nth-child(2)',
  'briefing tab': '.panel-head .tabs button:nth-child(3)',
  'board tab': '.panel-head .tabs button:nth-child(4)',
  'approvals chip': '.inbox-chip',
  'away toggle': '.away-chip',
  'plan meter': '.topbar-right .usage, .topbar-right .chip[title^="How much"]',
  'crew menu': '.crew-switch',
  'settings button': 'button[aria-label="Settings"]',
  'help button': '.help-button',
  'map buttons': '.cam-panel .seg',
  map: '.cam-screen',
  composer: '.composer',
  'hire buttons': '.crew-panel .head-actions',
  roster: '.crew-list',
  'roster row': '.crew-row[data-agent="{id}"]'
} as const

export type PointTarget = keyof typeof POINT_TARGETS

export const POINT_NAMES = Object.keys(POINT_TARGETS) as PointTarget[]

export const isPointTarget = (name: string): name is PointTarget =>
  Object.prototype.hasOwnProperty.call(POINT_TARGETS, name)

// Where the highlight goes while a target is not on screen. The approvals chip only shows
// while something waits, so the right side of the top bar (where it appears) is shown instead.
// Tried in this order, after the target itself: one selector list would match in document order.
export const POINT_FALLBACKS: Partial<Record<PointTarget, string>> = {
  'approvals chip': '.topbar-right'
}

// How long a highlight stays up.
export const POINT_MS = 4000

// Guide has no limits either (see EMPTY_CAPS).
export const GUIDE_CAPS = { taskTurns: null, taskUsd: null, dayUsd: null }

// Shown as clickable chips in Guide's Comms.
export const GUIDE_STARTERS = [
  'What does Approve mean?',
  'How do I give the CEO a job?',
  'What does this cost me?'
]

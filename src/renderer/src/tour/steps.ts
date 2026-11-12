import {
  CEO_ID,
  type AgentSnapshot,
  type AwayState,
  type DemoAnswers,
  type DemoInfo,
  type Effort
} from '../../../shared/types'
import { describe } from '../components/describe'
import { OWNER_ID, type View } from '../world/engine'
import { FAILURES, ownerRequest, type DemoWatch, type Failure } from './demo'

// The guided tour, as data. The CEO (an AI teammate) shows the Owner (the user) around: each
// step says what the CEO says, what to highlight, where the camera goes and, for hands-on steps,
// what the user has to do before the tour moves on.
// Each paragraph ("\n") is a page of the CEO's box: four lines of about 59 characters, so keep
// a paragraph under ~190 characters.

export type Tab = 'comms' | 'config' | 'briefing' | 'board'

// What the tour may do to the app around it.
export interface TourHost {
  select: (id: string) => void
  setTab: (tab: Tab) => void
  setView: (view: View) => void
  // Walks the CEO to a room (null = back to its desk).
  guide: (room: string | null) => void
  setDraft: (agentId: string, text: string) => void
  setEffort: (agentId: string, effort: Effort | '') => void
}

export interface TourCtx {
  crew: AgentSnapshot[]
  away: AwayState
  selectedId: string | null
  demo: DemoInfo | null
  demoAgent: AgentSnapshot | null
  answers: DemoAnswers | null
  failure: Failure | null
  // A manager who isn't the demo's, to show Comms with.
  sample: AgentSnapshot | null
  // The manager the user is asked to click in the roster step.
  pick: AgentSnapshot | null
}

// { room }: the CEO walks there and the camera follows it. { follow }: the camera follows
// that character (a teammate, or the Owner). { map }: the whole office.
export type Camera = { room: string } | { follow: string } | { map: true }

// A menu entry: a step id, or a command the tour runs (see Tour.tsx).
export interface Choice {
  label: string
  action: string
}

export type Section = 'basics' | 'demo' | 'more'

export interface Step {
  id: string
  section: Section
  title: string
  say: (c: TourCtx) => string
  // Selectors of what to highlight; the first one found gets the ring and the arrow.
  target?: (c: TourCtx) => string[]
  // What can be clicked in hands-on steps; everything else ignores clicks while the tour runs.
  clickable?: (c: TourCtx) => string[]
  camera?: (c: TourCtx) => Camera | null
  enter?: (c: TourCtx, host: TourHost) => void
  // Hands-on and waiting steps: the step to go to once something happened, or null to wait.
  waitFor?: (c: TourCtx, w: DemoWatch) => string | null
  // waitFor only moves on once the CEO has finished talking.
  afterRead?: boolean
  // Whether Z on the last page moves on (default: steps without waitFor).
  canRead?: (c: TourCtx) => boolean
  // What to do now, shown next to the CEO's name while the tour waits for it.
  hint?: (c: TourCtx) => string | null
  choices?: (c: TourCtx) => Choice[]
  // Shows the demo form (name, bio, colour).
  form?: boolean
  // Shows Review & land for the demo teammate.
  review?: boolean
  skip?: (c: TourCtx) => boolean
  // Only reached by a jump, never by moving on from the step before it.
  offPath?: boolean
  // Where moving on from this step goes, when not the next step on the path.
  next?: string
}

const upper = (s: string): string => s.toUpperCase()
const designer = (c: TourCtx): string => c.demoAgent?.agent.name ?? 'Web Designer'
const row = (id: string | undefined): string[] => (id ? [`.crew-row[data-agent="${id}"]`] : [])
// The design department: its first manager's office (auto-arranged offices have no
// separate department rooms), or a Design room in a hand-made layout.
const designRoom = (c: TourCtx): Camera => {
  const lead = c.crew.find((a) => a.agent.team === 'design' && a.agent.kind === 'manager')
  return { room: lead ? `office-${lead.agent.id}` : 'design' }
}
const demoOffice = (c: TourCtx): Camera | null =>
  c.demo ? { room: `office-${c.demo.agentId}` } : designRoom(c)
// Settings and the other right-panel tabs show this teammate (the demo's when there is one).
const configAgent = (c: TourCtx): AgentSnapshot | null => c.demoAgent ?? c.sample
// A manager to show the message box and the rest of Config with (the demo's when there is one).
const manager = (c: TourCtx): AgentSnapshot | null =>
  c.demoAgent ?? c.crew.find((a) => a.agent.kind === 'manager' && a.agent.id !== CEO_ID) ?? null
const showManager = (c: TourCtx, host: TourHost, tab: Tab): void => {
  const who = manager(c)
  if (who) host.select(who.agent.id)
  host.setTab(tab)
}
// The keys as this computer names them (spelled out: the box's pixel font has no ⌘).
const MAC = navigator.platform.startsWith('Mac')
const MOD = MAC ? 'Cmd+' : 'Ctrl+'
const ALT = MAC ? 'Option+' : 'Alt+'
// Review & land needs git; until the demo folder exists, assume it is there (so the step
// counter doesn't jump once it is).
const noGit = (c: TourCtx): boolean => !!c.demo && !c.demo.git
// Once the demo task is over: the website, or what went wrong.
const ending = (w: DemoWatch): string | null =>
  w.outcome ? (w.outcome === 'ok' ? 'demo-result' : 'demo-failed') : null
const showCeo = (host: TourHost): void => {
  host.setTab('comms')
  host.select(CEO_ID)
}
// What the Web Designer is asking to do, in the approval card's own words.
const asking = (c: TourCtx): string => {
  const p = c.demoAgent?.permission
  return p ? describe(p.toolName, p.input, c.demoAgent?.agent.workdir).ask : 'create index.html'
}

export const STEPS: Step[] = [
  // ---- The basics ----
  {
    id: 'welcome',
    section: 'basics',
    title: 'Welcome',
    say: () =>
      "Welcome to Claude Crew! I'm your CEO, the one with the crown. I run the crew for you; " +
      "you're the Owner, so you stay in charge. Click this box or press Enter to continue.\n" +
      'The crew are AI teammates, each powered by Claude. They do real work on your ' +
      'computer, like writing files. The character tagged YOU is you.\n' +
      'You tell me what you need, I hand the work out, and I report back. Shall I show you ' +
      'around?',
    target: () => ['.cam-screen'],
    camera: () => ({ room: 'ceo' }),
    choices: () => [
      { label: 'Show me around', action: '@next' },
      { label: 'Skip the tour', action: '@skip' }
    ]
  },
  {
    id: 'map',
    section: 'basics',
    title: 'The office',
    say: () =>
      'This map is our office. Each manager has a room; mine is the one labelled CEO OFFICE.\n' +
      'When teammates work, they walk to their desks. When they need your OK, they come and ' +
      'find you, wherever you are.',
    target: () => ['.cam-screen'],
    camera: () => ({ map: true })
  },
  {
    id: 'camera',
    section: 'basics',
    title: 'The camera',
    say: () =>
      'These buttons move the camera. Map shows the whole office. Follow jumps to whoever is ' +
      'busy. You can also scroll to zoom and drag to pan.\n' +
      'Walk the office lets you stroll around as yourself with the arrow keys. Build lets ' +
      'you move and resize the rooms.',
    target: () => ['.cam-panel .seg']
  },
  {
    id: 'roster',
    section: 'basics',
    title: 'The crew',
    say: (c) =>
      "This list is the crew. You're at the top, then me, then Guide, who answers questions " +
      'about the app, then the managers; some have staff who help them.\n' +
      'Under each name it says what they are up to: Idle means free, Working means busy, and ' +
      'Needs you means they are waiting for your OK.' +
      (c.pick ? `\nTry it: click ${upper(c.pick.agent.name)} in the list.` : ''),
    target: (c) => [...row(c.pick?.agent.id), '.crew-list'],
    clickable: (c) => row(c.pick?.agent.id),
    camera: () => ({ room: 'hangout' }),
    waitFor: (c) => (c.pick && c.selectedId === c.pick.agent.id ? 'comms' : null),
    canRead: (c) => !c.pick,
    hint: (c) => (c.pick ? `Click ${c.pick.agent.name}` : null)
  },
  {
    id: 'comms',
    section: 'basics',
    title: 'Comms',
    say: () =>
      'Clicking someone opens their Comms, on the right. It works like a chat: everything ' +
      'they say and do shows up here.\n' +
      'You can give any teammate a task directly from the box at the bottom, and ' +
      "I'll be told so I stay in the loop.",
    target: () => ['.comms-panel'],
    enter: (c, host) => {
      host.setTab('comms')
      const who = c.selectedId ?? c.sample?.agent.id
      if (who) host.select(who)
    }
  },
  {
    id: 'ceo-comms',
    section: 'basics',
    title: 'Your CEO',
    say: () =>
      "And this is my chat, the easy way to get things done. Tell me what you need and I'll " +
      'hand it to the right teammates and report back here.\n' +
      'I only hand out work and write short reports, so my part of a job is quick and uses ' +
      'very little of your Claude plan.',
    target: () => ['.comms-panel'],
    enter: (_, host) => showCeo(host)
  },
  {
    id: 'effort',
    section: 'basics',
    title: 'Effort',
    say: () =>
      'Before you send anything you can pick an Effort. Low is quick and light; High thinks ' +
      'longer and more carefully. Default is fine most of the time.\n' +
      'Model picks which version of Claude does the task: a faster one is cheaper, a smarter ' +
      "one is better at hard jobs. Default is Claude's usual choice.",
    target: () => ['.composer .composer-actions', '.composer']
  },

  // ---- The demo project ----
  {
    id: 'demo-intro',
    section: 'demo',
    title: 'Your first project',
    say: () =>
      "Now let's build something real together! Ask me for a one-page website and I'll have a " +
      'Web Designer make it for you. It takes about a minute.',
    target: () => ['.cam-screen'],
    camera: designRoom,
    choices: () => [
      { label: "Let's build it!", action: 'demo-form' },
      { label: 'Skip the demo', action: '@skip-demo' }
    ]
  },
  {
    id: 'demo-form',
    section: 'demo',
    title: 'About you',
    say: () =>
      'First, tell me about you. Your name, a one-line bio and your favourite colour go on ' +
      'your website.',
    form: true,
    hint: () => 'Fill in the form'
  },
  {
    id: 'demo-hired',
    section: 'demo',
    title: 'Meet the Web Designer',
    say: (c) =>
      `Meet the ${designer(c)}, who joins the crew for this. They work in a folder made just ` +
      'for this demo: Claude Crew Demo, then my-first-site, in your home folder.\n' +
      'They can only change files there, and they ask you before saving anything.',
    target: (c) => [...row(c.demo?.agentId), '.comms-agent'],
    camera: demoOffice,
    enter: (c, host) => {
      host.setTab('comms')
      if (c.demo) host.select(c.demo.agentId)
    }
  },
  {
    id: 'demo-send',
    section: 'demo',
    title: 'Ask the CEO',
    say: () =>
      'I wrote your request to me in the chat box. Have a read, then click Send. ' +
      "That's how you ask for anything: tell me, and I hand it out.",
    target: () => ['.composer button[type="submit"]', '.composer'],
    // Only Send: Add to to-do or an emptied box would take the request away and grey Send out.
    clickable: () => ['.composer button[type="submit"]'],
    camera: () => ({ room: 'ceo' }),
    enter: (c, host) => {
      showCeo(host)
      if (c.answers) host.setDraft(CEO_ID, ownerRequest(c.answers))
      host.setEffort(CEO_ID, 'low')
    },
    waitFor: (_, w) => (w.sent ? 'demo-delegating' : null),
    hint: () => 'Click Send'
  },
  {
    id: 'demo-delegating',
    section: 'demo',
    title: 'Handing it over',
    say: (c) =>
      `Got it! I'm reading your request and handing it to the ${designer(c)}. Watch my chat: ` +
      'you can see me pass the task on.',
    target: () => ['.comms-panel .feed'],
    camera: () => ({ follow: CEO_ID }),
    enter: (_, host) => showCeo(host),
    waitFor: (_, w) => (w.started ? 'demo-working' : w.ceoDone ? ending(w) : null),
    hint: (c) =>
      c.demoAgent?.agent.queued ? `Waiting for ${designer(c)} to be free…` : 'Handing over…'
  },
  {
    id: 'demo-working',
    section: 'demo',
    title: 'Watch them work',
    say: (c) =>
      `The ${designer(c)} is on it! The map follows them to their desk, and their chat on the ` +
      'right shows each step.',
    target: () => ['.cam-screen', '.comms-panel .feed'],
    camera: (c) => (c.demo ? { follow: c.demo.agentId } : null),
    enter: (c, host) => {
      host.setTab('comms')
      if (c.demo) host.select(c.demo.agentId)
    },
    waitFor: (_, w) => (w.pending ? 'demo-approve' : ending(w)),
    afterRead: true,
    hint: () => 'Working…'
  },
  {
    id: 'demo-approve',
    section: 'demo',
    title: 'Your approval',
    say: (c) =>
      `The ${designer(c)} wants to ${asking(c)}, so they came to ask you. Even on jobs I ` +
      'hand out, teammates ask YOU before they change files or run commands.\n' +
      'Click Allow to say yes, just this once.',
    target: () => ['.approval'],
    clickable: () => ['.approval'],
    camera: () => ({ follow: OWNER_ID }),
    enter: (c, host) => {
      host.setTab('comms')
      if (c.demo) host.select(c.demo.agentId)
    },
    waitFor: (_, w) => (w.pending ? null : (ending(w) ?? 'demo-finishing')),
    hint: () => 'Click Allow'
  },
  {
    id: 'demo-finishing',
    section: 'demo',
    title: 'Almost done',
    say: () =>
      "Allowed! They're saving the file and wrapping up. Then they report back to me, and I " +
      'tell you.',
    target: () => ['.comms-panel .feed'],
    camera: (c) => (c.demo ? { follow: c.demo.agentId } : null),
    waitFor: (_, w) => (w.pending ? 'demo-approve' : ending(w)),
    hint: () => 'Finishing…'
  },
  {
    id: 'demo-result',
    section: 'demo',
    title: 'Your website',
    say: (c) =>
      `Ta-da! The ${designer(c)} has finished and reported back; my note on it lands in my ` +
      'chat.\n' +
      `${c.answers?.name ? `${c.answers.name}'s` : 'Your'} website is a real file on your ` +
      'computer, so it opens like any web page.',
    target: () => ['.comms-panel .feed'],
    camera: () => ({ room: 'ceo' }),
    enter: (_, host) => showCeo(host),
    choices: () => [
      { label: 'Open my website', action: '@open-site' },
      { label: 'Show the folder', action: '@reveal-site' },
      { label: 'Next', action: '@next' }
    ]
  },
  {
    id: 'demo-opened',
    section: 'demo',
    title: 'Your website',
    say: () =>
      'It opened in your web browser! To find it again later, look in your home folder: ' +
      'Claude Crew Demo, then my-first-site.',
    offPath: true,
    next: 'demo-review'
  },
  {
    id: 'demo-review',
    section: 'demo',
    title: 'Review',
    say: () =>
      'Before you keep any work, you can check it here in Review. Each green line is ' +
      'something new in your folder. This is the code behind your website.',
    target: () => ['.review-diff', '.review-files'],
    review: true,
    skip: noGit
  },
  {
    id: 'demo-commit',
    section: 'demo',
    title: 'Save a checkpoint',
    say: () =>
      'Happy with it? Click Save a checkpoint to keep this version. A checkpoint is a ' +
      'snapshot you can always go back to. I wrote the note for you.',
    target: () => ['.review-actions'],
    clickable: () => ['.review-actions'],
    review: true,
    waitFor: (_, w) => (w.committed ? 'demo-committed' : null),
    hint: () => 'Click Save a checkpoint',
    skip: noGit
  },
  {
    id: 'demo-committed',
    section: 'demo',
    title: 'Saved',
    say: () =>
      "Saved! The other buttons are for sharing work with a team online, so we'll skip them " +
      'today.\nYour first crew project is done!',
    target: () => ['.review-output', '.review-actions'],
    review: true,
    skip: noGit
  },
  {
    id: 'demo-failed',
    section: 'demo',
    title: 'Hmm…',
    offPath: true,
    say: (c) => FAILURES[c.failure?.reason ?? 'other'](c.failure?.detail),
    target: (c) =>
      c.failure?.reason === 'away'
        ? ['.away-chip']
        : c.failure?.before
          ? []
          : ['.comms-panel .feed'],
    enter: (c, host) => {
      if (!c.demo || c.failure?.before) return
      host.setTab('comms')
      // Show whose turn went wrong: the CEO's own, or the Web Designer's.
      host.select(c.failure?.stage === 'designer' ? c.demo.agentId : CEO_ID)
    },
    choices: (c) => [
      ...(c.failure?.reason === 'signin' || c.failure?.reason === 'apikey'
        ? [{ label: 'Sign in', action: '@signin' }]
        : []),
      ...(c.failure?.reason === 'git' ? [{ label: 'Download Git', action: '@get-git' }] : []),
      { label: 'Try again', action: '@retry' },
      { label: 'Skip the demo', action: '@skip-demo' }
    ]
  },

  // ---- Everything else ----
  {
    id: 'approvals',
    section: 'more',
    title: 'Approvals',
    say: (c) =>
      'Anything waiting for your OK shows up in this chip at the top; right now ' +
      (c.crew.some((a) => a.permission) ? 'something is waiting' : 'it says No approvals') +
      '. Click it to answer everything in one place.\n' +
      'Each request is marked Low risk, Check or High risk, and comes with my note on what ' +
      'the teammate is doing it for.\n' +
      "Allow means yes, just this once. Always allow means yes, and don't ask again for the " +
      "same thing. Deny means no, and they'll try another way.\n" +
      'Asking first keeps you safe: no files change and no commands run unless you say so, ' +
      'or a rule you saved does. Your saved rules live in Config.',
    target: () => ['.inbox-chip'],
    camera: () => ({ room: 'ceo' })
  },
  {
    id: 'config',
    section: 'more',
    title: 'Config',
    say: () =>
      "Config holds each teammate's settings: their name and job, the instructions they " +
      'always follow, and which Claude model they use.\n' +
      'Faster models are cheaper; smarter ones handle harder jobs. I have a Config too, so ' +
      'you can change how I run things.',
    target: () => ['.config-scroll'],
    enter: (c, host) => {
      const who = configAgent(c)
      if (who) host.select(who.agent.id)
      host.setTab('config')
    },
    skip: (c) => !configAgent(c)
  },
  {
    id: 'config-access',
    section: 'more',
    title: 'Access & budget',
    say: () =>
      'Access decides what they may do without asking you first.\n' +
      'Budget caps how much work one task, or one day, may take, so a job that runs too ' +
      "long can't use up your Claude plan.",
    target: () => ['.config-card[data-section="Access"]', '.config-card[data-section="Budget"]'],
    enter: (_, host) => host.setTab('config'),
    skip: (c) => !configAgent(c)
  },
  {
    id: 'config-rules',
    section: 'more',
    title: 'Rules & hand-offs',
    say: () =>
      'Approval rules are your saved Always allow answers. Hand-offs pass a finished job to ' +
      'another teammate automatically, like a relay race.',
    target: () => [
      '.config-card[data-section^="Approval rules"]',
      '.config-card[data-section^="Hand-offs"]'
    ],
    enter: (_, host) => host.setTab('config'),
    skip: (c) => !configAgent(c)
  },
  {
    id: 'briefing',
    section: 'more',
    title: 'Briefing',
    say: () =>
      'Briefing calls everyone to a quick meeting in the Briefing room. Each manager says ' +
      "what they did and what's next, then I sum it up for you.\n" +
      'Start one whenever you want an update.',
    target: () => ['.comms-panel'],
    camera: () => ({ room: 'briefing' }),
    enter: (_, host) => host.setTab('briefing')
  },
  {
    id: 'board',
    section: 'more',
    title: 'The Board',
    say: () =>
      "The Board is the crew's notice board. Teammates post what they're working on and " +
      "say which files they're changing, so two of them don't change the same file at once.\n" +
      'If they bump into each other, a warning pops up at the top.',
    target: () => ['.comms-panel'],
    camera: () => ({ room: 'hangout' }),
    enter: (_, host) => host.setTab('board')
  },
  {
    id: 'away',
    section: 'more',
    title: 'Away mode',
    say: () =>
      'Stepping out? Switch on Away. The crew keeps working: anything a saved rule covers ' +
      'still goes ahead.\n' +
      'Everything else is safely turned down instead of waiting for you. Back again? ' +
      "Switch it off and I'll sum up what happened while you were out.",
    target: () => ['.away-chip'],
    camera: () => ({ room: 'lobby' }),
    enter: (c, host) => {
      host.setTab('comms')
      const who = configAgent(c)
      if (who) host.select(who.agent.id)
    }
  },
  {
    id: 'plan-meter',
    section: 'more',
    title: 'Your Claude plan',
    say: () =>
      'The crew runs on your Claude plan, so you are not billed per task. This meter shows ' +
      'how much of the plan is used and when it resets; if it runs out, the crew waits.\n' +
      'The $ figures around the app only estimate how big a job was. At once, next to the ' +
      'meter, sets how many managers may work at the same time.',
    target: () => ['.usage-chip', '.slots-chip']
  },
  {
    id: 'import',
    section: 'more',
    title: 'Hiring & new crews',
    say: () =>
      '+ Agent hires one new teammate. For a whole new crew, click + New project at the top ' +
      'for a fresh idea, or Import for code you already have.\n' +
      'Either way I set the crew up with you: a planning session of questions you click, or ' +
      'your own description. Nobody is hired until you click Hire this team.\n' +
      '« Collapse at the bottom of this list folds it into a strip of faces; » brings it back.',
    // (Campus shares the button style; only it has aria-pressed.)
    target: () => [
      '.crew-panel .head-actions',
      '.new-project-button:not([aria-pressed])',
      '.crew-narrow'
    ]
  },
  // ---- The rest: offered after the essentials, and skipped as a block by "Finish here" ----
  {
    id: 'extras',
    section: 'more',
    title: 'Want more?',
    say: () =>
      'Those are the essentials: you can run a crew with just that.\n' +
      'There is more to find: a to-do list, plans, schedules, shortcuts, more crews and a ' +
      'few fun extras. It takes about three minutes. Shall I go on?',
    target: () => ['.cam-screen'],
    camera: () => ({ room: 'ceo' }),
    choices: () => [
      { label: 'Show me the rest', action: '@next' },
      { label: 'Finish here', action: '@skip-extras' }
    ]
  },
  {
    id: 'composer',
    section: 'more',
    title: 'The message box',
    say: () =>
      'The message box does more than send. The + attaches files and pictures; you can also ' +
      'paste a screenshot or drop a file on the box.\n' +
      'Type / for commands: /save keeps a request you use often, to call up again by name. ' +
      'Type @ to name a file, or another manager who should get the same request.',
    target: () => ['.composer'],
    enter: (c, host) => showManager(c, host, 'comms'),
    skip: (c) => !manager(c)
  },
  {
    id: 'plan-first',
    section: 'more',
    title: 'Plan first',
    say: () =>
      'Big job? Tick Plan first. They only read and plan, then show you the plan: approve ' +
      'it, ask for changes or turn it down. Nothing changes before you approve.\n' +
      'Then hand to, under it, passes the finished result on to another teammate.',
    target: () => ['.plan-first', '.handoff-pick'],
    enter: (c, host) => showManager(c, host, 'comms'),
    skip: (c) => !manager(c)
  },
  {
    id: 'queue',
    section: 'more',
    title: 'Busy teammates',
    say: () =>
      'A teammate does one task at a time. Send while they are busy and it waits its turn ' +
      'in an Up next box, where you can move it to the front, change it or take it out.\n' +
      'In a hurry? Send now makes them drop what they are doing for the new request. Stop ' +
      'ends their task.\n' +
      'On a longer job, a Steps box at the top of their chat ticks off each step as they go.',
    target: () => ['.composer-send'],
    enter: (c, host) => showManager(c, host, 'comms'),
    skip: (c) => !manager(c)
  },
  {
    id: 'comms-tools',
    section: 'more',
    title: 'Their toolbox',
    say: () =>
      'The buttons under Info and actions are their toolbox. History keeps past ' +
      'conversations: search them, read one or pick it up again. Start fresh begins a new ' +
      'conversation.\n' +
      'Terminal lists every command they ran. Export saves the chat as a file. After a long ' +
      'chat, Compact sums it up so they have room to think.\n' +
      'And when a teammate suggests a command in a reply, it comes with a Run button: one ' +
      'click runs it in their folder.',
    // Folded away, the buttons have no place on screen: point at the line that opens them.
    target: () => ['.comms-fold[open] .comms-actions', '.comms-fold:not([open]) > summary'],
    enter: (c, host) => showManager(c, host, 'comms'),
    skip: (c) => !manager(c)
  },
  {
    id: 'config-more',
    section: 'more',
    title: 'More in Config',
    say: () =>
      'Config has more cards. Connectors & skills are the extras your Claude account has ' +
      "set up; untick any this teammate shouldn't use.\n" +
      'Schedule sends them a request by itself, every morning or every week say, while the ' +
      'app is open. Project notes are standing notes they read before every task.',
    target: () => [
      '.config-card[data-section^="Connectors"]',
      '.config-card[data-section^="Schedule"]',
      '.config-card[data-section^="Project notes"]'
    ],
    enter: (c, host) => showManager(c, host, 'config'),
    skip: (c) => !manager(c)
  },
  {
    id: 'todo',
    section: 'more',
    title: 'The to-do list',
    say: () =>
      'The to-do list, here on the Board, keeps things for later. Add to it with Add to ' +
      'to-do under any message box; teammates add ideas they notice, rather than doing ' +
      'them unasked.\n' +
      'Start now hands an item out right away. When free waits until that teammate has ' +
      'nothing else on.',
    target: () => ['.board-todo'],
    enter: (_, host) => host.setTab('board')
  },
  {
    id: 'board-tools',
    section: 'more',
    title: 'Mission log & usage',
    say: () =>
      'Mission log shows every task across the crew on one board: up next, working, waiting ' +
      'for you, and done today.\n' +
      'Usage charts the work of the last 30 days, day by day and teammate by teammate.',
    target: () => ['.briefing-head'],
    enter: (_, host) => host.setTab('board')
  },
  {
    id: 'crews',
    section: 'more',
    title: 'More crews',
    say: () =>
      'Each project can have its own crew, and they all keep working at once. This menu ' +
      'switches between them; a number next to it means another crew needs you.\n' +
      'Campus shows every crew as a building: a lit window is someone at work, and a ! over ' +
      'the roof means someone inside needs you.',
    target: () => ['.crew-switch', '.new-project-button[aria-pressed]'],
    enter: (_, host) => showCeo(host)
  },
  {
    id: 'shortcuts',
    section: 'more',
    title: 'Shortcuts',
    say: () =>
      `In a hurry? ${MOD}K, or this button, opens the command palette: type a few letters ` +
      'of a teammate, a screen or an action, then press Enter.\n' +
      `${MOD}1 to 9 jump to a teammate. ${ALT}Y allows the oldest waiting request and ` +
      `${ALT}N denies it. The ? key opens Guide.`,
    target: () => ['.palette-button']
  },
  {
    id: 'trophies',
    section: 'more',
    title: 'Levels & trophies',
    say: () =>
      'Just for fun: teammates level up as they finish tasks, and the crew earns trophies ' +
      'for milestones like a first finished task. Click the stars down here to see them all.',
    // (The stars are hidden while the crew bar is collapsed.)
    target: () => ['.trophy-button', '.crew-narrow']
  },
  {
    id: 'office-life',
    section: 'more',
    title: 'Around the office',
    say: () =>
      "The office isn't just for show. Click furniture to open things: a manager's desk " +
      'opens their Config, a whiteboard the Board, and the front desk Guide.\n' +
      'The hangout has games you can play while the crew works. In Walk the office, walk up ' +
      'to a teammate and press Enter to talk.\n' +
      'The weather follows your Claude plan: clouds mean it is running low, and rain means ' +
      'it is used up for now.',
    target: () => ['.cam-screen'],
    camera: () => ({ room: 'hangout' })
  },
  {
    id: 'settings',
    section: 'more',
    title: 'Settings',
    say: () =>
      'Settings, this sliders button, picks a colour theme, switches the sound effects and ' +
      'the map weather on or off, and lists your saved prompts.',
    target: () => ['button[aria-label="Settings"]'],
    camera: () => ({ room: 'ceo' })
  },
  {
    id: 'wrapup',
    section: 'more',
    title: 'All done',
    say: (c) =>
      "That's the tour! You can take it again any time from Settings, up here.\n" +
      'Things to try next: ' +
      (c.demoAgent
        ? `ask me for a hobbies section on your website, `
        : 'ask me for something small, ') +
      'start a Briefing, or press P to walk the office.\n' +
      'Lost? Ask Guide, our helper at the front desk: click the ? at the top right and ask ' +
      'how anything works.',
    target: () => ['button[aria-label="Settings"]'],
    camera: () => ({ room: 'ceo' }),
    enter: (_, host) => showCeo(host),
    choices: (c) =>
      c.demoAgent
        ? [
            { label: `Keep ${designer(c)}`, action: '@finish' },
            { label: `Remove ${designer(c)}`, action: '@finish-remove' }
          ]
        : [{ label: 'Finish', action: '@finish' }]
  }
]

export const stepIndex = (id: string): number => STEPS.findIndex((s) => s.id === id)

// The steps "Finish here" leaves out: everything between that question and the wrap-up.
export const isExtra = (id: string): boolean =>
  stepIndex(id) > stepIndex('extras') && stepIndex(id) < stepIndex('wrapup')

// Where a saved tour picks up. Demo steps depend on what happened since, so they restart from
// the nearest safe point.
export function resumeStep(saved: string | null, c: TourCtx, siteExists: boolean): string {
  const step = STEPS.find((s) => s.id === saved)
  if (!step || step.id === 'welcome') return 'welcome'
  if (step.section !== 'demo') return step.id
  if (!c.demoAgent || ['demo-intro', 'demo-form', 'demo-failed'].includes(step.id))
    return 'demo-intro'
  if (c.demoAgent.agent.running) return 'demo-working'
  // The CEO is still handing the request over: keep watching rather than sending it again.
  if (c.crew.find((a) => a.agent.id === CEO_ID)?.agent.running) return 'demo-delegating'
  if (siteExists && !['demo-hired', 'demo-send'].includes(step.id)) return 'demo-result'
  return 'demo-send'
}

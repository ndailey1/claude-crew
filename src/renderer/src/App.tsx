import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCrew, type CrewState } from './useCrew'
import { useProgress } from './useProgress'
import { Toasts } from './components/Toasts'
import { TrophyDialog } from './components/TrophyDialog'
import { MissionLog } from './components/MissionLog'
import { UsageHistory } from './components/UsageHistory'
import { CrewList } from './components/CrewList'
import { CrewPicker } from './components/CrewPicker'
import { CLAUDE_BANNER_KEY, showBanner } from '../../shared/claudeBanner'
import { SignInBanner } from './components/SignInBanner'
import { Comms } from './components/Comms'
import { AddAgentDialog } from './components/AddAgentDialog'
import { ImportDialog } from './components/ImportDialog'
import { NewProjectDialog, ProjectPlanCard } from './components/NewProjectDialog'
import { COMMS_MIN, CommsSplitter } from './components/CommsSplitter'
import { BriefingPanel } from './components/BriefingPanel'
import { BoardPanel } from './components/BoardPanel'
import { ConfigPanel } from './components/ConfigPanel'
import { ApprovalsInbox } from './components/ApprovalsInbox'
import { ReviewPanel } from './components/ReviewPanel'
import { SettingsDialog } from './components/SettingsDialog'
import { THEMES, type ThemeId } from './components/themes'
import { Popover } from './components/Popover'
import { CommandPalette, type Command } from './components/CommandPalette'
import { changedKeys, type ConfigEdits } from './components/configDraft'
import { AwayDigest, AwayToggle } from './components/AwayDigest'
import { GuideConfig } from './components/GuideConfig'
import { GuidePointer } from './components/GuidePointer'
import { overlayOpen, typingIn } from './world/keys'
import { World } from './world/World'
import { weatherFor } from './world/ambience'
import { Campus } from './world/Campus'
import { Tour } from './tour/Tour'
import { TourMenu } from './tour/TourMenu'
import { useTour } from './tour/useTour'
import type { TourHost } from './tour/steps'
import type { View } from './world/engine'
import { PALETTES } from './world/palette'
import { play, setSoundOn, soundOn } from './sfx'
import {
  CEO_ID,
  GUIDE_ID,
  type Effort,
  type PermissionDecision,
  type RateLimit,
  type RuleSuggestion
} from '../../shared/types'
import { describe, firstLine } from '../../shared/describe'
import { TechDetails, overlapText } from './components/details'

const PALETTE_KEY = 'crew.palette'
const COMMS_KEY = 'crew.commsWidth'
const VIEW_KEY = 'crew.view'
// Which panel has the middle of the window: the office (the default) or the conversation.
const CHAT_VIEW_KEY = 'crew.chatView'
const THEME_KEY = 'crew.theme'
const AMBIENCE_KEY = 'crew.ambience'
// Whether the chat also shows its technical side (Settings, Chat).
const DETAILS_KEY = 'crew.details'
type Tab = 'comms' | 'config' | 'briefing' | 'board'
// A question is answered by picking and a plan is read first: neither takes a quick yes or no.
const yesOrNo = (r: { toolName: string }): boolean =>
  r.toolName !== 'AskUserQuestion' && r.toolName !== 'ExitPlanMode'
// The key that goes with K and 1-9: Cmd on a Mac, Ctrl elsewhere.
const MAC = navigator.platform.startsWith('Mac')
const MOD = MAC ? '⌘' : 'Ctrl+'

function loadTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.find((t) => t.id === saved)?.id ?? 'midnight'
  } catch {
    return 'midnight'
  }
}

function loadView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY)
    return saved === 'follow' ? { mode: 'follow' } : { mode: 'map' }
  } catch {
    return { mode: 'map' }
  }
}

function loadChatView(): boolean {
  try {
    return localStorage.getItem(CHAT_VIEW_KEY) === 'on'
  } catch {
    return false
  }
}

// The width the Owner dragged the right panel to, or null for the default.
function loadCommsWidth(): number | null {
  try {
    const n = Number(localStorage.getItem(COMMS_KEY))
    return Number.isFinite(n) && n >= COMMS_MIN ? n : null
  } catch {
    return null
  }
}

function loadPalette(): number {
  try {
    const i = Number(localStorage.getItem(PALETTE_KEY))
    return Number.isInteger(i) && i >= 0 && i < PALETTES.length ? i : 0
  } catch {
    return 0
  }
}

// Chrome scale for the window size: a little larger on big screens, never so large that
// a short window runs out of room.
function uiZoom(width: number, height: number): number {
  const byWidth = width >= 2200 ? 1.25 : width >= 1700 ? 1.1 : 1
  return Math.max(1, Math.min(byWidth, Math.floor((height / 800) * 100) / 100))
}

// How much of the Claude plan's allowance the crew has used, as Claude reports it: always in
// words (the percentage, or how it stands when Claude sends no percentage, and when it resets),
// with a small meter beside them when there is a percentage to draw.
function UsageMeter({ rateLimit }: { rateLimit: RateLimit | null }): React.JSX.Element {
  const about =
    "How much of your Claude plan's allowance has been used. It fills up as the crew works and empties again when it resets."
  if (!rateLimit)
    return (
      <div className="chip usage-chip" title={`${about} Nothing to show until the first task.`}>
        <span className="chip-label">Plan</span>
        <span className="chip-value">· no data yet</span>
      </div>
    )
  const pct = rateLimit.utilization !== undefined ? Math.round(rateLimit.utilization * 100) : null
  const kind = rateLimit.type?.replace(/_/g, ' ') ?? 'plan'
  // "5 AM", or "Sun 5 AM" for a weekly allowance, which resets days from now.
  const at = rateLimit.resetsAt ? new Date(rateLimit.resetsAt * 1000) : null
  const day = rateLimit.type?.startsWith('seven_day')
    ? `${at?.toLocaleDateString([], { weekday: 'short' })} `
    : ''
  const resets = at
    ? day +
      at
        .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        .replace(/:00(?=\s?[AP]M)/i, '')
    : null
  const state =
    rateLimit.status === 'rejected'
      ? 'used up for now'
      : rateLimit.status === 'allowed_warning'
        ? 'nearly used up'
        : 'OK'
  const until = resets ? ` · resets ${resets}` : ''
  const shown =
    pct === null
      ? `${state}${until}`
      : `${pct}%${rateLimit.status === 'allowed' ? '' : ` · ${state}`}${until}`
  return (
    <div
      className={`chip usage-chip usage usage-${rateLimit.status}`}
      title={`${about} ${
        pct !== null
          ? `${pct}% used`
          : `Claude has not said what percentage is used, only that it is ${state}`
      }${until} (${kind} limit).`}
    >
      <span className="chip-label">{pct === null ? 'Plan:' : 'Plan'}</span>
      {pct !== null && (
        <span className="meter">
          <span style={{ width: `${Math.min(pct, 100)}%` }} />
        </span>
      )}
      <span className="chip-value">{shown}</span>
    </div>
  )
}

// Tasks left waiting when the app last closed, in every crew: one banner, resumed or cleared
// for all of them at once (each teammate's Chat has the same choice for their own queue).
function RestartBanner({ crews }: { crews: CrewState['crews'] }): React.JSX.Element | null {
  const count = crews.crews.reduce((n, c) => n + c.held, 0)
  if (!count) return null
  const tasks = `${count} task${count === 1 ? '' : 's'}`
  const elsewhere = crews.crews
    .filter((c) => c.held > 0 && c.id !== crews.active)
    .map((c) => `${c.held} in ${c.name}`)
  return (
    <div className="setup-banner queue-banner" role="status">
      <span>
        {tasks} {count === 1 ? 'is' : 'are'} waiting from last time
        {elsewhere.length ? ` (${elsewhere.join(', ')})` : ''}. Resume to carry on where the crews
        left off, or clear {count === 1 ? 'it' : 'them'}.
      </span>
      <span className="setup-banner-actions">
        <button className="primary" onClick={() => void window.api.resumeHeld()}>
          Resume all
        </button>
        <button
          onClick={() => {
            if (confirm(`Clear ${tasks} waiting from last time? They won't be done.`))
              void window.api.clearHeld()
          }}
        >
          Clear
        </button>
      </span>
    </div>
  )
}

function App(): React.JSX.Element {
  const [state] = useCrew()
  const progress = useProgress(state)
  const [claudeDismissed, setClaudeDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CLAUDE_BANNER_KEY)
    } catch {
      return null
    }
  })
  const claudeNote = showBanner(state.claude.reason, claudeDismissed)
  const [trophies, setTrophies] = useState(false)
  const [missions, setMissions] = useState(false)
  const [usage, setUsage] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [needsGit, setNeedsGit] = useState(false)
  useEffect(() => {
    window.api
      .needsGit()
      .then(setNeedsGit)
      .catch(() => undefined)
  }, [])
  const [importing, setImporting] = useState(false)
  const [newProject, setNewProject] = useState(false)
  const [paletteIdx, setPaletteIdx] = useState(loadPalette)
  const [view, setView] = useState<View>(loadView)
  const [theme, setTheme] = useState<ThemeId>(loadTheme)
  const [sound, setSound] = useState(soundOn)
  // Weather on the map (on unless switched off in Settings).
  const [ambience, setAmbience] = useState(() => {
    try {
      return localStorage.getItem(AMBIENCE_KEY) !== 'off'
    } catch {
      return true
    }
  })
  // The chat's technical side (tools, tokens, folders), off unless switched on in Settings.
  const [details, setDetails] = useState(() => {
    try {
      return localStorage.getItem(DETAILS_KEY) === 'on'
    } catch {
      return false
    }
  })
  const [settings, setSettings] = useState(false)
  // The list of working copies no teammate uses, opened from Settings.
  const [cleanup, setCleanup] = useState(false)
  const [tab, setTab] = useState<Tab>('comms')
  const [commanding, setCommanding] = useState(false)
  // The campus (every crew as a building) takes the office's place on screen.
  const [campus, setCampus] = useState(false)
  const [commsWidth, setCommsWidth] = useState<number | null>(loadCommsWidth)
  // Chat view: the conversation has the middle of the window and the office sits beside it.
  const [chatView, setChatView] = useState(loadChatView)
  const toggleChatView = (): void => {
    const on = !chatView
    setChatView(on)
    try {
      localStorage.setItem(CHAT_VIEW_KEY, on ? 'on' : 'off')
    } catch {
      // storage unavailable: the choice lasts for this session
    }
  }
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [attached, setAttached] = useState<Record<string, string[]>>({})
  const [efforts, setEfforts] = useState<Record<string, Effort | ''>>({})
  const [taskModels, setTaskModels] = useState<Record<string, string>>({})
  // Unsaved Profile edits survive switching agents and tabs.
  const [configEdits, setConfigEdits] = useState<ConfigEdits>({})
  // Pending approval request ids in the order they arrived.
  const [arrivals, setArrivals] = useState<string[]>([])
  // Conflicts newer than this are unseen: they light the top-bar chip and the world's text box.
  const [seenAt, setSeenAt] = useState(() => Date.now())
  const [openedAt] = useState(() => Date.now())
  // Guided tour (tour/*): the room the CEO walks to while guiding.
  const [guideRoom, setGuideRoom] = useState<string | null>(null)
  const palette = PALETTES[paletteIdx]
  // Another crew took over: drop what was open for the old crew's agents, rooms and layout.
  const [shownCrew, setShownCrew] = useState('')
  if (state.crews.active !== shownCrew) {
    setShownCrew(state.crews.active)
    setCampus(false)
    setSelected(null)
    setDrafts({})
    setAttached({})
    setEfforts({})
    setTaskModels({})
    setConfigEdits({})
    setView((v) =>
      v.mode === 'agent' || v.mode === 'room' || v.mode === 'build' ? { mode: 'map' } : v
    )
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    // Windows/Linux draw their window buttons over the top bar; match them to this theme.
    const css = getComputedStyle(document.documentElement)
    void window.api
      .setTitleBar(css.getPropertyValue('--panel').trim(), css.getPropertyValue('--text').trim())
      .catch(() => undefined)
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // storage unavailable; theme just won't persist
    }
  }, [theme])

  useEffect(() => {
    try {
      if (view.mode === 'map' || view.mode === 'follow') localStorage.setItem(VIEW_KEY, view.mode)
    } catch {
      // storage unavailable; view just won't persist
    }
  }, [view])

  useEffect(() => {
    try {
      if (commsWidth === null) localStorage.removeItem(COMMS_KEY)
      else localStorage.setItem(COMMS_KEY, String(commsWidth))
    } catch {
      // storage unavailable; the width just won't persist
    }
  }, [commsWidth])

  useEffect(() => {
    try {
      localStorage.setItem(PALETTE_KEY, String(paletteIdx))
    } catch {
      // storage unavailable; palette just won't persist
    }
  }, [paletteIdx])

  useEffect(() => {
    const apply = (): void => {
      const z = uiZoom(window.innerWidth, window.innerHeight)
      document.documentElement.style.setProperty('--ui-zoom', String(z))
      document.documentElement.style.setProperty('--ui-unzoom', String(1 / z))
    }
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [])

  // Build mode with layout changes not yet saved: whatever would end it asks first.
  const buildDirty = useRef(false)
  const leaveBuild = useCallback(
    (): boolean =>
      !buildDirty.current ||
      confirm('Leave Build mode? The layout changes you have not saved will be lost.'),
    []
  )
  // Every change of the map's view comes through here; it brings the office back from the
  // Campus too, so the view asked for is the one on screen.
  const goView = useCallback(
    (next: View): void => {
      if (next.mode !== 'build' && !leaveBuild()) return
      setCampus(false)
      setView(next)
    },
    [leaveBuild]
  )

  const crew = useMemo(() => state.order.map((id) => state.byId[id]), [state])
  // The crew the CEO runs: everyone but Guide, who only helps the Owner.
  const team = useMemo(() => crew.filter((a) => a.agent.id !== GUIDE_ID), [crew])
  // The tour starts by itself on a fresh crew: nobody has done any work yet.
  const tour = useTour(
    state.loaded,
    crew.every((a) => a.log.length === 0)
  )
  const tourHost = useMemo<TourHost>(
    () => ({
      select: setSelected,
      setTab,
      setView,
      guide: setGuideRoom,
      setDraft: (id, text) => setDrafts((d) => ({ ...d, [id]: text })),
      setEffort: (id, effort) => setEfforts((m) => ({ ...m, [id]: effort }))
    }),
    []
  )
  // Nothing picked yet: Chat opens on the CEO, the crew's single point of contact.
  const selectedId =
    selected && state.byId[selected]
      ? selected
      : state.byId[CEO_ID]
        ? CEO_ID
        : (state.order[0] ?? null)
  const current = selectedId ? state.byId[selectedId] : null

  const workdirs = useMemo(
    () => Object.fromEntries(crew.map((a) => [a.agent.id, a.agent.workdir])),
    [crew]
  )
  // Staff sit at their desks; while delegated to, their live subagent state replaces the placeholder.
  const everyone = useMemo(
    () =>
      crew.flatMap((a) => [
        a.agent,
        ...a.staff.map((p) => a.subagents.find((s) => s.id === p.id) ?? p),
        ...a.subagents.filter((s) => s.kind === 'contractor')
      ]),
    [crew]
  )

  // Approvals, oldest first. The inbox lists them in this order and the map's YES/NO answers the
  // first, so both always point at the same request.
  const waiting = crew.filter((a) => a.permission)
  const queue = [
    ...arrivals.filter((id) => waiting.some((a) => a.permission!.id === id)),
    ...waiting.map((a) => a.permission!.id).filter((id) => !arrivals.includes(id))
  ]
  if (queue.join() !== arrivals.join()) setArrivals(queue)
  const pending = queue.map((id) => waiting.find((a) => a.permission!.id === id)!)
  const asking = pending[0]
  const askingId = asking?.agent.id
  const askingRequest = asking?.permission ?? null
  // Whose request the open chat answers: its own teammate's or, in the CEO's chat, anybody's.
  const asker = current?.permission ? current : current?.agent.id === CEO_ID ? asking : undefined

  const decideFor = useCallback(
    (agentId: string, requestId: string) => (d: PermissionDecision, rule?: RuleSuggestion) =>
      void window.api.respond(agentId, requestId, d, rule),
    []
  )
  const worldDecide = useMemo(
    () => (askingId && askingRequest ? decideFor(askingId, askingRequest.id) : () => undefined),
    [askingId, askingRequest, decideFor]
  )
  const answerFor = useCallback(
    (agentId: string, requestId: string) => (answers: Record<string, string>) =>
      void window.api.answer(agentId, requestId, answers),
    []
  )
  const worldAnswer = useMemo(
    () => (askingId && askingRequest ? answerFor(askingId, askingRequest.id) : () => undefined),
    [askingId, askingRequest, answerFor]
  )

  // Select an agent's chat; with followId, the camera also follows that character.
  const focus = useCallback(
    (id: string, followId?: string, forceTab?: Tab): void => {
      setSelected(id)
      setTab((t) => forceTab ?? (t === 'briefing' || t === 'board' ? 'comms' : t))
      if (followId) goView({ mode: 'agent', id: followId })
    },
    [goView]
  )

  useEffect(() => window.api.onFocusAgent((id) => focus(id, id, 'comms')), [focus])

  // Help: the ? key whenever nothing is being typed, or Ask Guide in the ? menu, opens Guide's chat.
  const openGuide = useCallback(() => focus(GUIDE_ID, undefined, 'comms'), [focus])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '?' || typingIn(e.target) || overlayOpen()) return
      e.preventDefault()
      openGuide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openGuide])

  // Shortcuts that work from anywhere, a field being typed in included: Cmd/Ctrl+K opens the
  // command palette, Cmd/Ctrl+1-9 picks a teammate by their place in the crew list, and
  // Alt+Y / Alt+N / Alt+A answer the oldest approval (allow, deny, always allow).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey
      if (mod && e.key.toLowerCase() === 'k') {
        if (overlayOpen() && !commanding) return
        e.preventDefault()
        setCommanding(!commanding)
        return
      }
      if (overlayOpen()) return
      if (mod && /^[1-9]$/.test(e.key)) {
        const id = state.order[Number(e.key) - 1]
        if (!id) return
        e.preventDefault()
        focus(id)
        return
      }
      // A question needs an answer picked, not a yes or no.
      if (!e.altKey || e.metaKey || e.ctrlKey || e.repeat) return
      // On a Mac, Option+letter types a character (Option+N starts an ñ): in a field it is the
      // field's.
      if (MAC && typingIn(e.target)) return
      if (!askingRequest || !yesOrNo(askingRequest)) return
      const always = e.code === 'KeyA' && askingRequest.canAlwaysAllow
      const decision =
        e.code === 'KeyY' ? 'allow' : e.code === 'KeyN' ? 'deny' : always ? 'always' : null
      if (!decision) return
      e.preventDefault()
      worldDecide(decision, always ? (askingRequest.suggestedRule ?? undefined) : undefined)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [commanding, state.order, focus, askingRequest, worldDecide])

  if (!state.loaded) return <div className="loading">Assembling the crew…</div>

  const briefingLive = !!state.briefing && !state.briefing.finishedAt
  const unseen = state.board.conflicts.filter((c) => c.ts > seenAt)
  const latestConflict = state.board.conflicts[0]
  const openBoard = (): void => {
    setTab('board')
    setSeenAt(Date.now())
  }
  const configDirty =
    !!current && changedKeys(configEdits[current.agent.id], current.settings).length > 0
  const tabs = (
    <span className="tabs">
      <button className={tab === 'comms' ? 'on' : ''} onClick={() => setTab('comms')}>
        Chat
      </button>
      <button
        className={tab === 'config' ? 'on' : ''}
        onClick={() => setTab('config')}
        title={configDirty ? 'Changes still being saved' : undefined}
      >
        Profile{configDirty ? ' ●' : ''}
      </button>
      <button className={tab === 'briefing' ? 'on' : ''} onClick={() => setTab('briefing')}>
        Briefing{briefingLive ? ' ●' : ''}
      </button>
      <button className={tab === 'board' ? 'on' : ''} onClick={openBoard}>
        Board{unseen.length ? ' ●' : ''}
      </button>
    </span>
  )

  const toggleCampus = (): void => {
    if (leaveBuild()) setCampus((c) => !c)
  }
  const toggleSound = (on: boolean): void => {
    setSoundOn(on)
    setSound(on)
    if (on) play('select')
  }
  // The tour walks through the office, so the campus waits until it is over.
  const onCampus = campus && !tour.running
  // Stop all: every running task ends at once, with no model call (each queue is kept, on hold).
  const working = crew.filter((a) => a.agent.running)
  const stopAll = (): void => working.forEach((a) => void window.api.stop(a.agent.id))
  // The request on the map, in the chat's words, for the two commands that answer it.
  const askingFor = askingRequest
    ? firstLine(describe(askingRequest.toolName, askingRequest.input).ask, 60)
    : ''
  const nameOf = (id: string): string =>
    crew.find((a) => a.agent.id === id)?.agent.name ?? 'a teammate'
  const commands: Command[] = [
    ...(askingRequest && yesOrNo(askingRequest)
      ? [
          {
            label: `Allow ${askingRequest.agentName} to ${askingFor}`,
            hint: 'Alt+Y',
            run: () => worldDecide('allow')
          },
          {
            label: `Don't allow ${askingRequest.agentName} to ${askingFor}`,
            hint: 'Alt+N',
            run: () => worldDecide('deny')
          }
        ]
      : []),
    // A question to answer or a plan to read: straight to the Chat it waits in.
    ...crew.flatMap((a) =>
      a.permission && !yesOrNo(a.permission)
        ? [
            {
              label:
                a.permission.toolName === 'ExitPlanMode'
                  ? `Read ${a.permission.agentName}'s plan`
                  : `Answer ${a.permission.agentName}'s question`,
              run: () => focus(a.agent.id, undefined, 'comms')
            }
          ]
        : []
    ),
    ...crew.map((a, i) => ({
      label: `Talk to ${a.agent.name}`,
      hint: i < 9 ? `${MOD}${i + 1}` : undefined,
      run: () => focus(a.agent.id, undefined, 'comms')
    })),
    ...state.crews.crews
      .filter((c) => c.id !== state.crews.active)
      .map((c) => ({
        label: `Switch to crew: ${c.name}`,
        hint: c.approvals
          ? `${c.approvals} waiting`
          : c.working
            ? `${c.working} working`
            : undefined,
        run: () => leaveBuild() && void window.api.crews.switch(c.id)
      })),
    ...crew
      .filter((a) => a.agent.running)
      .map((a) => ({
        label: `Stop ${a.agent.name}`,
        run: () => void window.api.stop(a.agent.id)
      })),
    ...(working.length ? [{ label: 'Stop all', run: stopAll }] : []),
    { label: 'Open Chat', run: () => setTab('comms') },
    { label: 'Open Profile', run: () => setTab('config') },
    { label: 'Open Briefing', run: () => setTab('briefing') },
    ...crew.map((a) => ({
      label: `Profile: ${a.agent.name}`,
      run: () => focus(a.agent.id, undefined, 'config')
    })),
    { label: 'Open Board', run: openBoard },
    { label: 'Open the to-do list', run: openBoard },
    { label: 'Trophies and levels', run: () => setTrophies(true) },
    { label: "Mission log: the managers' work", run: () => setMissions(true) },
    { label: 'Usage history: the last 30 days', run: () => setUsage(true) },
    {
      label: 'Start briefing',
      run: () => {
        setTab('briefing')
        void window.api.startBriefing()
      }
    },
    { label: 'Ask Guide for help', hint: '?', run: openGuide },
    { label: 'New project', run: () => setNewProject(true) },
    { label: 'Hire a teammate (+ Agent)', run: () => setAdding(true) },
    { label: 'Import a project folder', run: () => setImporting(true) },
    {
      label: `Away mode: turn ${state.away.on ? 'off' : 'on'}`,
      run: () => void window.api.setAway(!state.away.on)
    },
    { label: campus ? 'Campus: back to the office' : 'Campus: see every crew', run: toggleCampus },
    { label: 'Map: whole office', run: () => goView({ mode: 'map' }) },
    { label: 'Map: follow whoever is busy', run: () => goView({ mode: 'follow' }) },
    { label: 'Map: walk the office', hint: 'P', run: () => goView({ mode: 'play' }) },
    { label: 'Map: build (move and resize rooms)', run: () => goView({ mode: 'build' }) },
    {
      label: 'Map: next colour palette',
      run: () => setPaletteIdx((i) => (i + 1) % PALETTES.length)
    },
    ...THEMES.filter((t) => t.id !== theme).map((t) => ({
      label: `Theme: ${t.label}`,
      run: () => setTheme(t.id)
    })),
    { label: `Sound effects: turn ${sound ? 'off' : 'on'}`, run: () => toggleSound(!sound) },
    { label: chatView ? 'Office view' : 'Chat view', run: toggleChatView },
    { label: 'Open Settings', run: () => setSettings(true) }
  ]

  // One switch for the whole app: every panel reads it through TechDetails.
  const ui = (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-mark" />
            CLAUDE CREW
          </div>
          <CrewPicker
            crews={state.crews}
            managers={team.filter((a) => a.agent.id !== CEO_ID).length}
            mayLeave={leaveBuild}
            campus={onCampus}
            onCampus={toggleCampus}
          />
          <button
            className="new-project-button"
            onClick={() => setNewProject(true)}
            title="Start a new project from scratch and plan it with your CEO"
          >
            + New project
          </button>
        </div>
        <div className="topbar-right">
          <ApprovalsInbox
            pending={pending}
            palette={palette}
            onOpen={(id) => focus(id, undefined, 'comms')}
          />
          {unseen.length > 0 && (
            <button
              className="chip approvals-chip"
              onClick={openBoard}
              title={unseen.map((c) => (details ? c.text : overlapText(c, nameOf))).join('\n')}
            >
              <span className="approvals-count">{unseen.length}</span>
              {details ? 'work conflict' : 'overlap'}
              {unseen.length === 1 ? '' : 's'}
            </button>
          )}
          {working.length > 0 && (
            <button
              className="chip approvals-chip"
              onClick={stopAll}
              title="Stops everyone's current task; anything queued waits until you resume or clear it."
            >
              Stop all
            </button>
          )}
          <button
            className={`chip view-switch ${chatView ? 'on' : ''}`}
            onClick={toggleChatView}
            aria-pressed={chatView}
            title={
              chatView
                ? 'Put the office back in the middle, with the conversation on the right'
                : 'Put the conversation in the middle, with the office beside it'
            }
          >
            {chatView ? 'Office view' : 'Chat view'}
          </button>
          <AwayToggle away={state.away} />
          <UsageMeter rateLimit={state.rateLimit} />
          <button
            className={`icon-button ${settings ? 'on' : ''}`}
            onClick={() => setSettings(true)}
            aria-label="Settings"
            aria-haspopup="dialog"
            title="Settings"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path
                fill="currentColor"
                d="M2 3h7v2H2zm9 0h3v2h-3zM9 2h2v4H9zM2 11h3v2H2zm5 0h7v2H7zM5 10h2v4H5z"
              />
            </svg>
          </button>
          <Popover
            label="Help"
            className="help-pop"
            trigger={(open, toggle) => (
              <button
                className={`icon-button help-button ${open || selectedId === GUIDE_ID ? 'on' : ''}`}
                onClick={toggle}
                aria-label="Help"
                aria-expanded={open}
                aria-haspopup="dialog"
                title="Help: ask Guide, take the tour, keyboard shortcuts"
              >
                ?
              </button>
            )}
          >
            {(close) => (
              <>
                <div className="popover-head">Help</div>
                <div className="tour-entries">
                  <button
                    onClick={() => {
                      close()
                      openGuide()
                    }}
                    title="Guide answers questions about how the app works"
                  >
                    Ask Guide
                  </button>
                </div>
                <TourMenu
                  tour={{ ...tour, start: (resume) => leaveBuild() && tour.start(resume) }}
                  close={close}
                />
                <div className="popover-head">Keyboard shortcuts</div>
                <dl className="shortcut-list">
                  <dt>{MOD}K</dt>
                  <dd>
                    <button
                      className="link"
                      onClick={() => {
                        close()
                        setCommanding(true)
                      }}
                    >
                      Find anything
                    </button>
                  </dd>
                  <dt>{MOD}1-9</dt>
                  <dd>Jump to a teammate</dd>
                  <dt>?</dt>
                  <dd>Ask Guide</dd>
                  <dt>P</dt>
                  <dd>Walk the office</dd>
                  <dt>Scroll</dt>
                  <dd>Zoom the map</dd>
                  <dt>Drag</dt>
                  <dd>Move around the map</dd>
                  <dt>{MAC ? 'Option' : 'Alt'}+Y / N</dt>
                  <dd>Allow or deny the oldest request</dd>
                </dl>
              </>
            )}
          </Popover>
        </div>
      </header>
      <SignInBanner crew={crew} />
      {claudeNote && (
        <div className="setup-banner" role="status">
          <span>Claude Crew is running its own copy of Claude. {claudeNote}</span>
          <button
            type="button"
            className="banner-close"
            aria-label="Dismiss this notice"
            title="Dismiss"
            onClick={() => {
              localStorage.setItem(CLAUDE_BANNER_KEY, claudeNote)
              setClaudeDismissed(claudeNote)
            }}
          >
            ×
          </button>
        </div>
      )}
      <RestartBanner crews={state.crews} />
      {needsGit && (
        <div className="setup-banner" role="alert">
          <span>
            Claude needs Git for Windows to work on this PC. Install it with the default options,
            then restart Claude Crew.
          </span>
          <button className="primary" onClick={() => void window.api.getGit()}>
            Download Git
          </button>
        </div>
      )}

      <main
        className={chatView ? 'layout chat-view' : 'layout'}
        style={commsWidth ? ({ '--comms-w': `${commsWidth}px` } as React.CSSProperties) : undefined}
      >
        <CrewList
          agents={crew}
          selectedId={selectedId}
          palette={palette}
          away={state.away}
          onSelect={(id, followId) => focus(id, followId)}
          onAdd={() => setAdding(true)}
          onImport={() => setImporting(true)}
          playing={view.mode === 'play'}
          onWalk={() => goView(view.mode === 'play' ? { mode: 'map' } : { mode: 'play' })}
          trophies={progress.earned.length}
          onTrophies={() => setTrophies(true)}
          touring={!!tour.running}
        />
        {onCampus ? (
          <Campus
            crews={state.crews}
            palette={palette}
            onEnter={(id) => {
              setCampus(false)
              if (id !== state.crews.active) void window.api.crews.switch(id)
            }}
            onNew={() => setNewProject(true)}
            onClose={() => setCampus(false)}
          />
        ) : (
          <World
            key={state.crews.active}
            layout={state.layout}
            crew={crew}
            agents={everyone}
            selectedId={selectedId}
            onSelect={focus}
            onOpen={(to, id) => {
              if (id) setSelected(id)
              if (to === 'board') openBoard()
              else setTab(to)
            }}
            onTrophies={() => setTrophies(true)}
            weather={weatherFor(state.rateLimit?.status)}
            ambience={ambience}
            view={view}
            onView={goView}
            onBuildDirty={(d) => (buildDirty.current = d)}
            briefing={state.briefing}
            notice={latestConflict && latestConflict.ts > openedAt ? latestConflict : null}
            approvalId={askingRequest?.id ?? null}
            askingRequest={askingRequest}
            onDecide={worldDecide}
            onAnswer={worldAnswer}
            palette={palette}
            guideRoom={tour.running ? guideRoom : null}
            touring={!!tour.running}
          />
        )}
        <div className="side">
          {!chatView && <CommsSplitter onWidth={setCommsWidth} />}
          {tab === 'board' ? (
            <BoardPanel
              board={state.board}
              handoffs={state.handoffs}
              hiring={state.hiring}
              todos={state.todos}
              crew={team}
              palette={palette}
              tabs={tabs}
              onMissions={() => setMissions(true)}
              onUsage={() => setUsage(true)}
            />
          ) : tab === 'briefing' ? (
            <BriefingPanel
              briefing={state.briefing}
              palette={palette}
              tabs={tabs}
              auto={state.autoBriefing}
            />
          ) : tab === 'config' && current?.agent.id === GUIDE_ID ? (
            <GuideConfig snapshot={current} palette={palette} tabs={tabs} />
          ) : tab === 'config' && current ? (
            <ConfigPanel
              key={current.agent.id}
              snapshot={current}
              crew={crew}
              schedules={state.schedules}
              palette={palette}
              tabs={tabs}
              edits={configEdits}
              setEdits={setConfigEdits}
            />
          ) : current ? (
            <Comms
              snapshot={current}
              asker={asker}
              todos={state.todos}
              crew={team}
              palette={palette}
              tabs={tabs}
              details={details}
              onDecide={decideFor(asker?.agent.id ?? '', asker?.permission?.id ?? '')}
              onAnswer={answerFor(asker?.agent.id ?? '', asker?.permission?.id ?? '')}
              drafts={drafts}
              setDrafts={setDrafts}
              attached={attached}
              setAttached={setAttached}
              crewId={state.crews.active}
              efforts={efforts}
              setEfforts={setEfforts}
              taskModels={taskModels}
              setTaskModels={setTaskModels}
              above={
                current.agent.id === CEO_ID && state.project ? (
                  <ProjectPlanCard project={state.project} />
                ) : null
              }
            />
          ) : (
            <aside className="panel comms-panel empty">No crew loaded yet.</aside>
          )}
        </div>
      </main>

      <AwayDigest away={state.away} palette={palette} workdirs={workdirs} />
      <GuidePointer />
      <Toasts toasts={progress.toasts} dismiss={progress.dismiss} />
      {trophies && (
        <TrophyDialog
          crew={team}
          earned={progress.earned}
          palette={palette}
          onClose={() => setTrophies(false)}
        />
      )}
      {usage && <UsageHistory crew={team} onClose={() => setUsage(false)} />}
      {missions && (
        <MissionLog
          crew={team}
          palette={palette}
          onOpen={(id) => focus(id, undefined, 'comms')}
          onClose={() => setMissions(false)}
        />
      )}
      {settings && (
        <SettingsDialog
          theme={theme}
          onTheme={setTheme}
          palette={paletteIdx}
          onPalette={setPaletteIdx}
          ambience={ambience}
          onAmbience={(on) => {
            setAmbience(on)
            try {
              localStorage.setItem(AMBIENCE_KEY, on ? 'on' : 'off')
            } catch {
              // storage unavailable: the choice lasts for this session
            }
          }}
          sound={sound}
          onSound={toggleSound}
          slots={state.slots}
          hiring={state.hiring}
          autoBriefing={state.autoBriefing}
          details={details}
          onDetails={(on) => {
            setDetails(on)
            try {
              localStorage.setItem(DETAILS_KEY, on ? 'on' : 'off')
            } catch {
              // storage unavailable: the choice lasts for this session
            }
          }}
          onCleanup={() => {
            setSettings(false)
            setCleanup(true)
          }}
          onClose={() => setSettings(false)}
        />
      )}
      {cleanup && (
        <ReviewPanel
          agentId=""
          agentName=""
          hasRepo={false}
          busy={false}
          onClose={() => setCleanup(false)}
        />
      )}
      {commanding && <CommandPalette commands={commands} onClose={() => setCommanding(false)} />}
      {tour.running && tour.saved && (
        <Tour
          crew={team}
          away={state.away}
          rateLimit={state.rateLimit}
          selectedId={selectedId}
          palette={palette}
          host={tourHost}
          saved={tour.saved}
          resume={tour.running.resume}
          onClose={tour.stop}
        />
      )}
      {newProject && (
        <NewProjectDialog crewSize={team.length} onClose={() => setNewProject(false)} />
      )}
      {importing && (
        <ImportDialog
          activity={state.importActivity}
          crewSize={crew.length}
          onClose={() => setImporting(false)}
          onHandedOver={() => {
            setImporting(false)
            setSelected(CEO_ID)
          }}
        />
      )}
      {adding && (
        <AddAgentDialog
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false)
            setSelected(id)
          }}
        />
      )}
    </div>
  )
  return <TechDetails.Provider value={details}>{ui}</TechDetails.Provider>
}

export default App

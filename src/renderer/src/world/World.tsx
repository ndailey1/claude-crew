import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  CEO_ID,
  GUIDE_ID,
  TEAMS,
  type AgentInfo,
  type AgentSnapshot,
  type BoardConflict,
  type Briefing,
  type OfficeLayout,
  type PermissionDecision,
  type PermissionRequest
} from '../../../shared/types'
import { activityOf, describe, inputOf, type Described } from '../../../shared/describe'
import { overlapText, useDetails } from '../components/details'
import { errorText } from '../components/fmt'
import { GameOverlay } from '../games/GameOverlay'
import type { GameResult } from '../games/common'
import { OWNER_ID, WorldEngine, type Thing, type View, type WorldAction } from './engine'
import { GAME_NAMES, type Dir, type GameId, type RoomId } from './office'
import { BuildEditor } from './BuildEditor'
import { questionsOf } from '../components/questions'
import { paginate } from './text'
import type { Palette } from './palette'
import { arrowReachesMap, mapHasKeys, overlayOpen, typingIn } from './keys'
import type { Weather } from './ambience'
import { play } from '../sfx'

const TEXTBOX_SPACE = 80
const TEXTBOX_MAX_W = 760
// The arrow keys or W A S D walk; while a menu is open the arrows move its cursor instead.
const MOVE_KEYS: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  W: 'up',
  S: 'down',
  A: 'left',
  D: 'right'
}
// Talk, use, pick: Enter or Space (Z too, for Game Boy hands).
const OK_KEYS = ['z', 'Enter', ' ']
const BACK_KEYS = ['x', 'Escape']
const ALL_GAMES: GameId[] = ['pong', 'pool', 'tetris', 'asteroids']

const NOTICE_HOLD_MS = 8000
const MIN_LINE_MS = 3000
const MAX_QUEUED = 4
const STALE_LINE_MS = 15_000
const QUIET_AFTER_MS = 8000

function firstLine(text: string, max = 140): string {
  const line = text.split('\n').find((l) => l.trim()) ?? ''
  const clean = line.replace(/[#*`_>]/g, '').trim()
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean
}

// The tool call behind an action, in the feed's words.
const said = (agent: AgentInfo, action: WorldAction): Described =>
  describe(
    action.tool ?? '',
    inputOf(action.tool ?? '', action.summary ?? '', action.about),
    agent.workdir
  )

// A request as the text box puts it: "X wants to ...! Allow it?", or the question itself.
function askLine(name: string, tool: string, ask: string): string {
  return tool === 'AskUserQuestion'
    ? `${name} has a question for you: ${firstLine(ask.replace(/^ask you a question:?\s*/, ''), 100)}`
    : tool === 'ExitPlanMode'
      ? `${name} has a plan for you! Read it in Comms.`
      : `${name} wants to ${firstLine(ask, 80)}! Allow it?`
}

// The little sounds that go with what happens on the map. Background staff finishing their
// part makes no sound; their manager's own finish does.
function sound(agent: AgentInfo, action: WorldAction): void {
  // The alert goes once, when they first ask; walking over later is quiet.
  if (action.kind === 'ask') play('alert')
  else if (action.kind === 'visit') play('talk')
  else if (agent.parentId) return
  else if (action.kind === 'done') play('done')
  else if (action.kind === 'failed') play('failed')
}

function dialogue(agent: AgentInfo, action: WorldAction): string {
  const name = agent.name.toUpperCase()
  switch (action.kind) {
    case 'idle':
      return `${name} is waiting for orders.`
    case 'think':
      return `${name} is thinking...`
    case 'tool': {
      const d = said(agent, action)
      return d.housekeeping ? '' : `${name} is ${firstLine(d.doing, 80)}`
    }
    case 'ask':
    case 'approval':
      return askLine(name, action.tool ?? '', said(agent, action).ask)
    case 'done':
      return `${name} finished the task!`
    case 'failed':
      return `${name} hit a problem. The task failed.`
    case 'arrive':
      return `${name} joined ${(TEAMS.find((t) => t.id === agent.team)?.name ?? agent.team).toUpperCase()}!`
    case 'leave':
      return `${name} clocked out. See you later!`
    case 'meeting':
      return `${name} is heading to the briefing.`
    case 'game':
      return ''
    case 'visit': {
      const to = (action.summary ?? '').toUpperCase()
      if (action.tool === 'delegate') return `${name} goes to give ${to} a job.`
      if (action.tool === 'report') return `${name} goes to tell ${to} how it went.`
      return `${name} goes over to talk to ${to}.`
    }
    case 'paused':
      return `${name} is on hold: ${(agent.paused ?? 'queue paused').toLowerCase()}.`
    case 'slot':
      return `${name} is waiting for a free run slot.`
  }
}

function statusReport(snap: AgentSnapshot): string {
  const { agent, log } = snap
  const lastTask = [...log].reverse().find((e) => e.kind === 'task')
  const lastReply = [...log].reverse().find((e) => e.kind === 'text')
  if (agent.running && lastTask) {
    const queued = agent.queued ? ` I have ${agent.queued} more request(s) queued after this.` : ''
    return `I'm working on "${firstLine(lastTask.text, 90)}". Right now: ${activityOf(agent)}.${queued}`
  }
  if (lastTask) {
    const reply = lastReply ? ` ${firstLine(lastReply.text)}` : ''
    return `Last thing I did was "${firstLine(lastTask.text, 90)}".${reply} Ready for more!`
  }
  return 'Nothing yet! Waiting for your orders, boss.'
}

interface ChoiceProps {
  options: string[]
  onPick: (index: number) => void
  onCancel?: () => void
}

function ChoiceMenu({ options, onPick, onCancel }: ChoiceProps): React.JSX.Element {
  const [cursor, setCursor] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat) return
      // Only keys meant for the map: focus on the page itself or inside the map's screen, and
      // nothing open over the app (see mapHasKeys). An arrow reaches the menu from anywhere and
      // brings the keys with it (see arrowReachesMap); any other key on a focused button or
      // field elsewhere stays there, so Enter on "Deny" in Comms never answers here.
      if (typingIn(e.target)) return
      if (!mapHasKeys() && !arrowReachesMap(e)) return
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault()
        play('cursor')
        setCursor((c) => (c + options.length - 1) % options.length)
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault()
        play('cursor')
        setCursor((c) => (c + 1) % options.length)
      } else if (OK_KEYS.includes(e.key)) {
        e.preventDefault()
        play('select')
        onPick(cursor)
      } else if (BACK_KEYS.includes(e.key) && onCancel) {
        e.preventDefault()
        play('back')
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cursor, options.length, onPick, onCancel])

  return (
    <div className="gb-menu" role="menu">
      {options.map((label, i) => (
        <button
          key={label}
          role="menuitem"
          className={cursor === i ? 'selected' : ''}
          onMouseEnter={() => setCursor(i)}
          onClick={() => {
            play('select')
            onPick(i)
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

// Mounted fresh for every new text (keyed by it), so the typing and the idle fade restart.
function TypedText({
  text,
  showMore,
  fade,
  onClick
}: {
  text: string
  showMore: boolean
  fade: boolean
  onClick?: () => void
}): React.JSX.Element {
  const [shown, setShown] = useState(0)
  const [quiet, setQuiet] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => {
      setShown((n) => {
        if (n >= text.length) clearInterval(timer)
        return Math.min(n + 1, text.length)
      })
    }, 22)
    return () => clearInterval(timer)
  }, [text])

  // Nothing new for a while: the box steps back so the office is the focus.
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(true), QUIET_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])

  const [line1, line2 = ''] = text.slice(0, shown).split('\n')
  return (
    <div
      className={`gb-textbox${fade && quiet ? ' quiet' : ''}`}
      aria-live="polite"
      onClick={onClick}
    >
      <p>{line1}</p>
      <p>{line2}</p>
      {showMore && shown >= text.length && <span className="gb-more" />}
    </div>
  )
}

interface Line {
  text: string
  agentId: string | null
  owner: string | null
  at: number
  hold: number
}

// Ambient lines for the text box. Each stays up for at least MIN_LINE_MS; a newer line
// from the same agent replaces one still waiting, and lines about the selected agent go
// first. interrupt() shows a line straight away and holds it.
function useTicker(selectedId: string | null): {
  text: string
  waiting: number
  announce: (text: string, agent: AgentInfo | null) => void
  interrupt: (text: string, hold: number) => void
} {
  const [text, setText] = useState('')
  const [waiting, setWaiting] = useState(0)
  const queue = useRef<Line[]>([])
  const shown = useRef({ text: '', until: 0 })
  const selected = useRef(selectedId)
  useEffect(() => {
    selected.current = selectedId
  }, [selectedId])

  const show = useCallback((line: string, hold: number): void => {
    shown.current = { text: line, until: Date.now() + hold }
    setText(line)
    setWaiting(queue.current.length)
  }, [])

  const pump = useCallback((): void => {
    const now = Date.now()
    if (now < shown.current.until) return
    queue.current = queue.current.filter((l) => now - l.at < STALE_LINE_MS)
    if (!queue.current.length) return setWaiting(0)
    const mine = queue.current.findIndex((l) => l.owner === selected.current)
    const [next] = queue.current.splice(Math.max(0, mine), 1)
    show(next.text, next.hold)
  }, [show])

  useEffect(() => {
    const timer = setInterval(pump, 250)
    return () => clearInterval(timer)
  }, [pump])

  const announce = useCallback(
    (line: string, agent: AgentInfo | null): void => {
      if (line === shown.current.text) return
      const agentId = agent?.id ?? null
      const rest = queue.current.filter((l) => !agentId || l.agentId !== agentId)
      rest.push({
        text: line,
        agentId,
        owner: agent ? (agent.parentId ?? agent.id) : null,
        at: Date.now(),
        hold: MIN_LINE_MS
      })
      queue.current = rest.slice(-MAX_QUEUED)
      setWaiting(queue.current.length)
      pump()
    },
    [pump]
  )

  const interrupt = useCallback((line: string, hold: number) => show(line, hold), [show])

  return { text, waiting, announce, interrupt }
}

type Choice = { label: string; run: () => void }
type Dialog =
  | { kind: 'pages'; pages: string[]; page: number; then?: () => void }
  | { kind: 'menu'; text: string; choices: Choice[] }
  | { kind: 'request'; agentId: string; name: string }

interface GameSession {
  game: GameId
  opponent: string
  agentId: string | null
}

interface Props {
  layout: OfficeLayout
  crew: AgentSnapshot[]
  agents: AgentInfo[]
  selectedId: string | null
  onSelect: (id: string, followId?: string, tab?: 'comms') => void
  // Clicking furniture opens a part of the app: a tab, for a teammate when one is given.
  onOpen: (tab: 'comms' | 'config' | 'briefing' | 'board', agentId?: string) => void
  // The awards on the CEO's wall open the trophy shelf.
  onTrophies?: () => void
  // The weather over the office (see ambience.ts), and whether it shows.
  weather?: Weather
  ambience?: boolean
  view: View
  onView: (view: View) => void
  // Whether Build mode holds layout changes not yet saved (leaving it then asks first).
  onBuildDirty: (dirty: boolean) => void
  approvalId: string | null
  // The request behind approvalId; a one-question, pick-one question shows its options as the
  // map's menu instead of YES/NO.
  askingRequest?: PermissionRequest | null
  onDecide: (decision: PermissionDecision) => void
  onAnswer?: (answers: Record<string, string>) => void
  briefing: Briefing | null
  notice: BoardConflict | null
  palette: Palette
  // Guided tour: the room the CEO walks to (null = its desk). While touring, the map's own
  // menus (game invites, YES/NO) stay away so the guide's menus are the only ones.
  guideRoom?: RoomId | null
  touring?: boolean
}

export function World({
  layout,
  crew,
  agents,
  selectedId,
  onSelect,
  onOpen,
  onTrophies,
  weather = 'clear',
  ambience = true,
  view,
  onView,
  onBuildDirty,
  approvalId,
  askingRequest = null,
  onDecide,
  onAnswer,
  briefing,
  notice,
  palette,
  guideRoom = null,
  touring = false
}: Props): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<WorldEngine | null>(null)
  const ticker = useTicker(selectedId)
  const { announce, interrupt } = ticker
  const [shownRoom, setShownRoom] = useState<{ id: RoomId; name: string } | null>(null)
  const [engine, setEngine] = useState<WorldEngine | null>(null)
  const initialLayout = useRef(layout)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hovering, setHovering] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [game, setGame] = useState<GameSession | null>(null)
  const [invite, setInvite] = useState<{ agent: AgentInfo; game: GameId } | null>(null)
  const playing = view.mode === 'play'
  // A conversation ends with the walk, however it was left.
  const [wasPlaying, setWasPlaying] = useState(playing)
  if (wasPlaying !== playing) {
    setWasPlaying(playing)
    if (!playing) setDialog(null)
  }
  const perLine = Math.max(18, Math.floor((Math.min(size.width, TEXTBOX_MAX_W) - 44) / 12))
  const crewRef = useRef(crew)
  useEffect(() => {
    crewRef.current = crew
  }, [crew])

  useLayoutEffect(() => {
    const engine = new WorldEngine(
      canvasRef.current!,
      {
        onAction: (agent, action) => {
          const text = dialogue(agent, action)
          if (text) announce(text, agent)
          sound(agent, action)
        },
        onRoom: setShownRoom,
        onBump: () => play('bump'),
        onInvite: (agent, g) => {
          setInvite(g ? { agent, game: g } : (cur) => (cur?.agent.id === agent.id ? null : cur))
          if (g) play('invite')
          if (g)
            announce(
              `${agent.name.toUpperCase()} wants to play ${GAME_NAMES[g].toUpperCase()}!`,
              agent
            )
        }
      },
      initialLayout.current
    )
    engineRef.current = engine
    setEngine(engine)
    engine.start()
    if (location.hash.includes('debug')) Object.assign(window, { __crewWorld: engine })

    const stage = stageRef.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize(engine.resize(width, height - TEXTBOX_SPACE))
    })
    observer.observe(stage)
    return () => {
      observer.disconnect()
      engine.stop()
    }
  }, [announce])

  useEffect(() => {
    engineRef.current?.sync(agents)
  }, [agents])

  useEffect(() => {
    // Standing hand-offs, for the map view's pipeline lines.
    engineRef.current?.setPipelines(
      crew.flatMap(({ agent, policy }) =>
        (policy?.handoffs ?? []).map((h) => ({ from: agent.id, to: h.to }))
      )
    )
  }, [crew])

  useEffect(() => {
    // A bar over anyone with a checklist still to follow: unfinished, or finishing up.
    engineRef.current?.setProgress(
      Object.fromEntries(
        crew.flatMap(({ agent, checklist }): [string, [number, number]][] => {
          const done = (checklist ?? []).filter((i) => i.status === 'completed').length
          const total = checklist?.length ?? 0
          return total && (agent.running || done < total) ? [[agent.id, [done, total]]] : []
        })
      )
    )
  }, [crew])

  useEffect(() => {
    engine?.setAmbience(weather, ambience)
  }, [engine, weather, ambience])

  // Agents who hand over work, report back or message each other walk over to talk.
  useEffect(
    () =>
      window.api.onEvent((e) => {
        if (e.type === 'visit') engineRef.current?.visit(e.from, e.to, e.why)
      }),
    []
  )

  // A new work conflict replaces whatever the text box was saying, and holds the box for a
  // few seconds before ambient chatter resumes.
  const details = useDetails()
  const noticeText = !notice
    ? null
    : details
      ? `CONFLICT! ${notice.text}`
      : `HEADS UP! ${overlapText(notice, (id) => agents.find((a) => a.id === id)?.name ?? 'a teammate')}`
  useEffect(() => {
    if (noticeText) interrupt(noticeText, NOTICE_HOLD_MS)
  }, [notice?.id, noticeText, interrupt])

  // Build mode edits a draft; everywhere else the office shows the saved layout.
  const building = view.mode === 'build'
  useEffect(() => {
    if (!building) engineRef.current?.setLayout(layout)
  }, [layout, building])

  useEffect(() => {
    engineRef.current?.setPalette(palette)
  }, [palette])

  useEffect(() => {
    engineRef.current?.setSelected(selectedId)
  }, [selectedId])

  useEffect(() => {
    engineRef.current?.setView(view)
  }, [view])

  // Walking starts from wherever the click landed (the footer's button, the roster row); the
  // keys then belong to the map, so its screen takes the focus.
  useEffect(() => {
    if (playing) screenRef.current?.focus({ preventScroll: true })
  }, [playing])

  useEffect(() => {
    engineRef.current?.guideTo(guideRoom)
  }, [guideRoom])

  // Briefing: tell the engine who attends and who is speaking (the CEO sums up last).
  const briefingActive = !!briefing && !briefing.finishedAt
  const speaker =
    briefing?.updates.find((u) => u.status === 'speaking') ??
    (briefing?.headline?.status === 'speaking' ? briefing.headline : undefined)
  useEffect(() => {
    engineRef.current?.setBriefing(briefingActive, speaker?.agentId ?? null)
  }, [briefingActive, speaker?.agentId])

  const close = useCallback((): void => {
    setDialog(null)
    engineRef.current?.setTalking(null)
  }, [])

  const say = useCallback(
    (text: string, then?: () => void): void =>
      setDialog({ kind: 'pages', pages: paginate(text, perLine), page: 0, then }),
    [perLine]
  )

  const startGame = useCallback(
    (g: GameId, opponent: AgentInfo | null): void => {
      close()
      const rival =
        opponent ?? crewRef.current[Math.floor(Math.random() * crewRef.current.length)]?.agent
      setGame({ game: g, opponent: rival?.name ?? 'CPU', agentId: rival?.id ?? null })
    },
    [close]
  )

  const endGame = (result: GameResult | null): void => {
    const session = game
    setGame(null)
    if (!session) return
    if (session.agentId) engineRef.current?.clearInvite(session.agentId)
    // The result is said in the walking text box; a game played from the map just ends.
    if (!result || !playing) return
    const name = session.opponent.toUpperCase()
    say(
      result.won
        ? `${name}: GG, boss! You won ${result.headline}.`
        : `${name}: Ha! I win, ${result.headline}. Rematch anytime!`,
      close
    )
  }

  const gameMenu = (agent: AgentInfo): void => {
    setDialog({
      kind: 'menu',
      text: `${agent.name.toUpperCase()}: What are we playing?`,
      choices: [
        ...ALL_GAMES.map((g) => ({ label: GAME_NAMES[g], run: () => startGame(g, agent) })),
        { label: 'Never mind', run: close }
      ]
    })
  }

  const talkTo = (agent: AgentInfo): void => {
    const engine = engineRef.current!
    engine.setTalking(agent.id)
    onSelect(agent.parentId ?? agent.id)
    const name = agent.name.toUpperCase()
    const owner = crewRef.current.find((s) => s.agent.id === (agent.parentId ?? agent.id))
    if (!owner) return close()
    const ceo = agent.id === CEO_ID

    if (agent.parentId) {
      return say(
        `${name}: I'm helping ${owner.agent.name.toUpperCase()} with "${firstLine(agent.role, 80)}". ${activityOf(agent)}.`,
        close
      )
    }

    const request = owner.permission
    if (request && request.agentId === agent.id && request.toolName === 'AskUserQuestion') {
      const asked = questionsOf(request)
      const q = asked.length === 1 && !asked[0].multiSelect ? asked[0] : null
      if (q)
        return say(`${name}: ${firstLine(q.question, 120)}`, () =>
          setDialog({
            kind: 'menu',
            text: 'Your call:',
            choices: q.options.slice(0, 4).map((o) => ({
              label: o.label.toUpperCase(),
              run: () => {
                void window.api.answer(owner.agent.id, request.id, { [q.question]: o.label })
                say(`${name}: Got it, boss!`, close)
              }
            }))
          })
        )
      return say(`${name}: I have a question for you. Could you answer it in Comms?`, close)
    }
    if (request && request.agentId === agent.id) {
      const ask = `${name}: May I ${firstLine(describe(request.toolName, request.input, agent.workdir).ask, 120)}?`
      return say(ask, () =>
        setDialog({
          kind: 'menu',
          text: 'Allow it?',
          choices: [
            {
              label: 'YES',
              run: () => {
                void window.api.respond(owner.agent.id, request.id, 'allow')
                say(`${name}: Thanks, boss!`, close)
              }
            },
            {
              label: 'NO',
              run: () => {
                void window.api.respond(owner.agent.id, request.id, 'deny')
                say(`${name}: Understood. I'll find another way.`, close)
              }
            }
          ]
        })
      )
    }

    const invited = engine.inviteOf(agent.id)
    setDialog({
      kind: 'menu',
      text: invited
        ? `${name}: Boss! Up for a game of ${GAME_NAMES[invited].toUpperCase()}?`
        : ceo
          ? `${name}: Hello! What can the crew do for you?`
          : `${name}: Hey boss! What do you need?`,
      choices: [
        { label: 'Status?', run: () => say(`${name}: ${statusReport(owner)}`, close) },
        {
          label: ceo ? 'Ask for...' : 'Request...',
          run: () => setDialog({ kind: 'request', agentId: agent.id, name })
        },
        invited
          ? { label: `Play ${GAME_NAMES[invited]}`, run: () => startGame(invited, agent) }
          : { label: 'Play a game', run: () => gameMenu(agent) },
        { label: 'Bye', run: close }
      ]
    })
  }

  const briefingMenu = (): void => {
    if (briefing && !briefing.finishedAt)
      return say('The briefing is underway. Have a seat!', close)
    const done = briefing?.updates.filter((u) => u.text) ?? []
    setDialog({
      kind: 'menu',
      text: 'DAILY BRIEFING screen. What would you like to do?',
      choices: [
        {
          label: 'Start briefing',
          run: () => {
            void window.api.startBriefing()
            say('Gather round, team! Time for the daily briefing.', close)
          }
        },
        ...(done.length
          ? [
              {
                label: 'Read last',
                run: () =>
                  say(done.map((u) => `${u.name.toUpperCase()}: ${u.text}`).join('\n'), close)
              }
            ]
          : []),
        { label: 'Cancel', run: close }
      ]
    })
  }

  const interact = (): void => {
    const target = engineRef.current?.facing()
    if (!target) return
    if (target.kind === 'agent') talkTo(target.info)
    else if (target.kind === 'screen') briefingMenu()
    else
      setDialog({
        kind: 'menu',
        text: `It's a ${GAME_NAMES[target.game].toUpperCase()} setup. Play?`,
        choices: [
          { label: 'Play', run: () => startGame(target.game, null) },
          { label: 'Later', run: close }
        ]
      })
  }

  const advancePages = (): void => {
    play('select')
    setDialog((d) => {
      if (d?.kind !== 'pages') return d
      if (d.page + 1 < d.pages.length) return { ...d, page: d.page + 1 }
      if (d.then) queueMicrotask(d.then)
      return null
    })
  }

  const interactRef = useRef(interact)
  useEffect(() => {
    interactRef.current = interact
  })

  // Keyboard: P toggles walking the office; while walking, the arrows (or W A S D) move and
  // Enter, Space or Z talks to whoever is in front of you or uses what is there.
  useEffect(() => {
    const onDown = (e: KeyboardEvent): void => {
      // The same rule as the menus: the map's keys only with the focus on the page or the map,
      // except that while walking an arrow reaches the map from anywhere.
      if (typingIn(e.target) || game) return
      // P toggles the walk from anywhere nothing is being typed or open over the app; the
      // other keys are the map's only with the focus on it (see mapHasKeys).
      const p = e.key.toLowerCase() === 'p' && !overlayOpen()
      if (!p && !mapHasKeys() && !(playing && arrowReachesMap(e))) return
      if (p && !(playing && dialog) && !building) {
        close()
        onView(playing ? { mode: 'map' } : { mode: 'play' })
        return
      }
      if (!playing) return
      if (dialog?.kind === 'pages') {
        if (!e.repeat && (OK_KEYS.includes(e.key) || BACK_KEYS.includes(e.key))) {
          e.preventDefault()
          advancePages()
        }
        return
      }
      if (dialog) return
      const dir = MOVE_KEYS[e.key]
      if (dir) {
        e.preventDefault()
        engineRef.current?.press(dir)
      } else if (OK_KEYS.includes(e.key) && !e.repeat) {
        e.preventDefault()
        interactRef.current()
      }
    }
    const onUp = (e: KeyboardEvent): void => {
      const dir = MOVE_KEYS[e.key]
      if (dir) engineRef.current?.release(dir)
    }
    // Keys released while the window is unfocused never arrive; stop walking instead.
    const onBlur = (): void => {
      for (const dir of Object.values(MOVE_KEYS)) engineRef.current?.release(dir)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
      onBlur()
    }
  }, [playing, dialog, game, building, onView, close])

  // What clicking a piece of furniture does, and the tooltip that says so. The office is the
  // menu: a desk is its owner's settings, the whiteboard the crew's Board, and so on.
  const thingAction = (thing: Thing | null): { label: string; run: () => void } | null => {
    if (!thing || touring) return null
    const { room, type, game: g } = thing
    if (g) return { label: `Play ${GAME_NAMES[g]}`, run: () => startGame(g, null) }
    const ownerId = room.kind === 'ceo' ? CEO_ID : room.kind === 'office' ? room.owner : undefined
    const owner = agents.find((a) => a.id === ownerId)
    switch (type) {
      case 'whiteboard':
        return { label: 'Open the Board', run: () => onOpen('board') }
      case 'screen':
      case 'confTable':
        return { label: 'Open the Briefing', run: () => onOpen('briefing') }
      case 'reception':
        return { label: 'Ask Guide', run: () => onOpen('comms', GUIDE_ID) }
      case 'execDesk':
        return { label: 'Talk to the CEO', run: () => onOpen('comms', CEO_ID) }
      case 'awards':
        return onTrophies ? { label: 'See the trophies', run: onTrophies } : null
      case 'desk':
      case 'staffDesk':
      case 'racks':
      case 'bookshelf':
        return owner
          ? { label: `Open ${owner.name}'s Config`, run: () => onOpen('config', owner.id) }
          : null
      default:
        return null
    }
  }
  const [tip, setTip] = useState<string | null>(null)

  const pointer = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height]
  }

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const at = pointer(e)
    const hit = engineRef.current?.characterAt(...at) ?? null
    engineRef.current?.setHovered(hit?.id ?? null)
    const act =
      hit || playing || building ? null : thingAction(engineRef.current?.thingAt(...at) ?? null)
    setTip(act?.label ?? null)
    setHovering(!!hit || !!act)
  }

  // Scroll to zoom (around the followed character, else the pointer); drag to pan.
  const viewRef = useRef(view)
  const onViewRef = useRef(onView)
  useEffect(() => {
    viewRef.current = view
    onViewRef.current = onView
  })
  // A free camera belongs to the office it was dragged around: an office opened afresh (back
  // from the Campus, another crew) starts on the whole map.
  useEffect(() => {
    if (viewRef.current.mode === 'free') onViewRef.current({ mode: 'map' })
  }, [])
  const dragged = useRef(false)
  useEffect(() => {
    const canvas = canvasRef.current!
    const toFree = (): boolean => {
      const mode = viewRef.current.mode
      if (mode === 'build') return false
      if (mode === 'map' || mode === 'room' || mode === 'follow') {
        engineRef.current?.setView({ mode: 'free' })
        onViewRef.current({ mode: 'free' })
      }
      return true
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const engine = engineRef.current
      if (!engine || !toFree()) return
      const rect = canvas.getBoundingClientRect()
      engine.zoom(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height,
        Math.exp(-e.deltaY * 0.0008)
      )
    }
    let start: { x: number; y: number } | null = null
    const onDown = (e: MouseEvent): void => {
      const mode = viewRef.current.mode
      dragged.current = false
      start =
        mode === 'build' || mode === 'play' || mode === 'agent'
          ? null
          : { x: e.clientX, y: e.clientY }
    }
    const onMoveDrag = (e: MouseEvent): void => {
      if (!start) return
      if (!dragged.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return
      if (!dragged.current) {
        dragged.current = true
        toFree()
      }
      engineRef.current?.pan(e.clientX - start.x, e.clientY - start.y)
      start = { x: e.clientX, y: e.clientY }
    }
    const onUp = (): void => {
      start = null
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMoveDrag)
    window.addEventListener('mouseup', onUp)
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMoveDrag)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const engine = engineRef.current
    if (dragged.current) {
      dragged.current = false
      return
    }
    if (!engine || playing || building) return
    const [fx, fy] = pointer(e)
    const hit = engine.characterAt(fx, fy)
    if (hit?.id === OWNER_ID) return onView({ mode: 'play' })
    if (hit) return onSelect(hit.parentId ?? hit.id, hit.id, 'comms')
    const act = thingAction(engine.thingAt(fx, fy))
    if (act) return act.run()
    if (view.mode !== 'map') return onView({ mode: 'map' })
    const target = engine.roomAtPoint(fx, fy)
    if (target) onView({ mode: 'room', room: target })
  }

  const [s0, s1, s2, s3] = palette.shades
  const working = agents.filter((a) => a.running).length

  // Conversations only exist while walking the office as the Owner.
  const talk = playing ? dialog : null
  let boxText = ticker.text
  // The ▼ only blinks when there's more to read.
  let showMore = ticker.waiting > 0
  if (briefingActive && briefing) {
    const latest = [...briefing.updates].reverse().find((u) => u.status === 'done')
    boxText = paginate(
      speaker
        ? `${speaker.name.toUpperCase()} is giving their update...`
        : `${latest?.name.toUpperCase()}: ${firstLine(latest?.text ?? '')}`,
      perLine
    )[0]
    showMore = false
  }
  if (talk?.kind === 'pages') {
    boxText = talk.pages[talk.page]
    showMore = talk.page + 1 < talk.pages.length
  } else if (talk?.kind === 'menu') {
    boxText = paginate(talk.text, perLine)[0]
    showMore = false
  }

  // The map's own menus (the crew's oldest request, a game invite) only while the office itself
  // is on screen: not while walking, in a game, building, or on the tour.
  const mapMenus = !playing && !game && !touring && !building
  const approvalMenu = mapMenus ? approvalId : null
  // While its YES/NO is up, the request's line stays in the box whatever else comes in, so the
  // question on screen is always the one being answered.
  if (approvalMenu && askingRequest) {
    const workdir = agents.find((a) => a.id === askingRequest.agentId)?.workdir
    const ask = describe(askingRequest.toolName, askingRequest.input, workdir).ask
    const name = askingRequest.agentName.toUpperCase()
    boxText = paginate(askLine(name, askingRequest.toolName, ask), perLine)[0]
    showMore = false
  }
  // An invite from someone since removed from the crew is nothing to answer.
  const watchInvite =
    mapMenus && !approvalId && invite && agents.some((a) => a.id === invite.agent.id)
      ? invite
      : null
  // A single pick-one question is answered from the map's menu; anything richer, in Comms.
  const asked = askingRequest?.toolName === 'AskUserQuestion' ? questionsOf(askingRequest) : []
  const mapQuestion =
    asked.length === 1 && !asked[0].multiSelect && asked[0].options.length <= 4 ? asked[0] : null
  // A plan is read in Comms, not answered YES or NO from the map.
  const planAsked = askingRequest?.toolName === 'ExitPlanMode'
  const seeInComms = (): void =>
    // A helper's request waits in its manager's Comms.
    onSelect(
      agents.find((a) => a.id === askingRequest!.agentId)?.parentId ?? askingRequest!.agentId,
      undefined,
      'comms'
    )
  return (
    <section className="panel cam-panel">
      <header className="panel-head">
        <span>
          CAM · {building ? 'Build mode' : (shownRoom?.name ?? 'Office')}
          {view.mode === 'follow'
            ? ' · follow'
            : view.mode === 'agent'
              ? ` · following ${view.id === OWNER_ID ? 'you' : (agents.find((a) => a.id === view.id)?.name ?? '')}`
              : view.mode === 'free'
                ? ' · free camera'
                : playing
                  ? ' · walking the office'
                  : ''}
        </span>
        <span className={`live ${working ? 'on' : ''}`}>
          {working ? `${working} working` : 'live'}
        </span>
      </header>

      <div className="cam-stage" ref={stageRef}>
        <div
          className="cam-unit"
          style={
            {
              width: size.width,
              '--gb0': s0,
              '--gb1': s1,
              '--gb2': s2,
              '--gb3': s3
            } as React.CSSProperties
          }
        >
          <div
            className="cam-screen"
            ref={screenRef}
            tabIndex={-1}
            style={{ width: size.width, height: size.height }}
          >
            <canvas
              ref={canvasRef}
              className={`cam-canvas ${playing ? 'playing' : hovering ? 'pick' : view.mode === 'map' ? 'zoomable' : ''}`}
              style={{ width: size.width, height: size.height }}
              onClick={onClick}
              onMouseMove={onMove}
              title={tip ?? undefined}
              onMouseLeave={() => {
                engineRef.current?.setHovered(null)
                setHovering(false)
                setTip(null)
              }}
            />
            {approvalMenu && !mapQuestion && asked.length > 0 && (
              // Several questions (or several picks) don't fit a map menu: open the card in
              // Comms, or skip like the card's own Skip button.
              <ChoiceMenu
                key={approvalMenu}
                options={['SEE QUESTIONS', 'SKIP']}
                onPick={(i) =>
                  i === 0
                    ? // A helper's question waits in its manager's Comms.
                      onSelect(
                        agents.find((a) => a.id === askingRequest!.agentId)?.parentId ??
                          askingRequest!.agentId,
                        undefined,
                        'comms'
                      )
                    : onDecide('deny')
                }
                onCancel={() => onDecide('deny')}
              />
            )}
            {approvalMenu && planAsked && (
              <ChoiceMenu
                key={approvalMenu}
                options={['SEE PLAN', 'APPROVE']}
                onPick={(i) => (i === 0 ? seeInComms() : onDecide('allow'))}
                onCancel={seeInComms}
              />
            )}
            {approvalMenu && !mapQuestion && !asked.length && !planAsked && (
              <ChoiceMenu
                key={approvalMenu}
                options={['YES', 'NO']}
                onPick={(i) => onDecide(i === 0 ? 'allow' : 'deny')}
                onCancel={() => onDecide('deny')}
              />
            )}
            {approvalMenu && mapQuestion && (
              <ChoiceMenu
                key={approvalMenu}
                options={mapQuestion.options.map((o) => o.label.toUpperCase())}
                onPick={(i) => onAnswer?.({ [mapQuestion.question]: mapQuestion.options[i].label })}
                onCancel={() => onDecide('deny')}
              />
            )}
            {watchInvite && (
              <ChoiceMenu
                key={`${watchInvite.agent.id}:${watchInvite.game}`}
                options={['PLAY', 'LATER']}
                onPick={(i) =>
                  i === 0
                    ? startGame(watchInvite.game, watchInvite.agent)
                    : engineRef.current?.clearInvite(watchInvite.agent.id)
                }
              />
            )}
            {talk?.kind === 'menu' && (
              <ChoiceMenu
                options={talk.choices.map((c) => c.label)}
                onPick={(i) => talk.choices[i].run()}
                onCancel={close}
              />
            )}
            {playing && !talk && !game && (
              <div className="play-hint">
                Arrows walk · Enter or Space talk/use · X back · P exit
              </div>
            )}
            {building && engine && (
              <BuildEditor
                engine={engine}
                layout={layout}
                onDone={() => {
                  // Auto-arrange has already asked about the changes it replaces.
                  onBuildDirty(false)
                  onView({ mode: 'map' })
                }}
                onDirty={onBuildDirty}
              />
            )}
            {game && (
              <GameOverlay
                game={game.game}
                opponent={game.opponent}
                palette={palette}
                onExit={endGame}
              />
            )}
          </div>
          {talk?.kind === 'request' ? (
            <form
              className="gb-textbox gb-request"
              onSubmit={async (e) => {
                e.preventDefault()
                const input = (e.currentTarget.elements.namedItem('request') as HTMLInputElement)
                  .value
                if (!input.trim()) return close()
                try {
                  const position = await window.api.run(talk.agentId, input)
                  say(
                    position === 0
                      ? `${talk.name}: On it, boss!`
                      : `${talk.name}: Got it! That's #${position} in my queue.`,
                    close
                  )
                } catch (err) {
                  say(`${talk.name}: ${errorText(err)}`, close)
                }
              }}
            >
              <label>REQUEST:</label>
              <input
                name="request"
                autoFocus
                autoComplete="off"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    close()
                  }
                }}
                placeholder={`What should ${talk.name} work on?`}
              />
            </form>
          ) : (
            <TypedText
              key={boxText}
              text={boxText}
              showMore={showMore}
              fade={!talk && !approvalMenu}
              onClick={talk?.kind === 'pages' ? advancePages : undefined}
            />
          )}
        </div>
      </div>

      <footer className="panel-foot">
        <div className="seg">
          <button
            className={view.mode === 'map' ? 'on' : ''}
            title="The whole office. Scroll to zoom, drag to move around, click a room or a desk"
            onClick={() => {
              close()
              onView({ mode: 'map' })
            }}
          >
            Map
          </button>
          <button
            className={view.mode === 'follow' || view.mode === 'agent' ? 'on' : ''}
            title="Jump to whoever is busy"
            onClick={() => onView({ mode: 'follow' })}
          >
            Follow
          </button>
          <button
            className={playing ? 'on' : ''}
            title="Walk around as yourself with the arrow keys (P)"
            onClick={() => onView({ mode: 'play' })}
          >
            Walk the office
          </button>
          <button
            className={building ? 'on' : ''}
            title="Rearrange the office"
            onClick={() => onView({ mode: 'build' })}
          >
            Build
          </button>
        </div>
        {playing && <span className="hint">Walk up to anyone and press Enter</span>}
      </footer>
    </section>
  )
}

import { useEffect, useReducer } from 'react'
import type {
  AgentSnapshot,
  AwayState,
  BoardState,
  Briefing,
  CrewEvent,
  CrewList,
  CrewSnapshot,
  HandoffEvent,
  OfficeLayout,
  RateLimit,
  HiringState,
  ProjectState,
  Schedule,
  Todo
} from '../../shared/types'
import { DEFAULT_LAYOUT } from '../../shared/layout'

export interface CrewState {
  order: string[]
  byId: Record<string, AgentSnapshot>
  rateLimit: RateLimit | null
  briefing: Briefing | null
  layout: OfficeLayout
  importActivity: string
  board: BoardState
  away: AwayState
  handoffs: HandoffEvent[]
  crews: CrewList
  autoBriefing: boolean
  project: ProjectState | null
  hiring: HiringState
  claude: CrewSnapshot['claude']
  slots: number
  schedules: Schedule[]
  todos: Todo[]
  trophies: string[]
  loaded: boolean
}

type Action =
  | ({ type: 'roster'; agents: AgentSnapshot[] } & Partial<Omit<CrewSnapshot, 'agents'>>)
  | { type: 'event'; event: CrewEvent }

function reducer(state: CrewState, action: Action): CrewState {
  if (action.type === 'roster') {
    return {
      ...state,
      loaded: true,
      briefing: action.briefing === undefined ? state.briefing : action.briefing,
      layout: action.layout ?? state.layout,
      board: action.board ?? state.board,
      away: action.away ?? state.away,
      handoffs: action.handoffs ?? state.handoffs,
      crews: action.crews ?? state.crews,
      autoBriefing: action.autoBriefing ?? state.autoBriefing,
      project: action.project === undefined ? state.project : action.project,
      hiring: action.hiring ?? state.hiring,
      claude: action.claude ?? state.claude,
      slots: action.slots ?? state.slots,
      schedules: action.schedules ?? state.schedules,
      todos: action.todos ?? state.todos,
      trophies: action.trophies ?? state.trophies,
      order: action.agents.map((a) => a.agent.id),
      byId: Object.fromEntries(action.agents.map((a) => [a.agent.id, a]))
    }
  }
  const e = action.event
  if (e.type === 'roster') return reducer(state, { type: 'roster', agents: e.agents })
  if (e.type === 'rate_limit') return { ...state, rateLimit: e.rateLimit }
  if (e.type === 'briefing') return { ...state, briefing: e.briefing }
  if (e.type === 'layout') return { ...state, layout: e.layout }
  if (e.type === 'import') return { ...state, importActivity: e.activity }
  if (e.type === 'board') return { ...state, board: e.board }
  if (e.type === 'conflict') return state
  if (e.type === 'away') return { ...state, away: e.away }
  if (e.type === 'handoffs') return { ...state, handoffs: e.handoffs }
  if (e.type === 'crews') return { ...state, crews: e.crews }
  if (e.type === 'autoBriefing') return { ...state, autoBriefing: e.on }
  if (e.type === 'project') return { ...state, project: e.project }
  if (e.type === 'hiring') return { ...state, hiring: e.hiring }
  if (e.type === 'slots') return { ...state, slots: e.slots }
  if (e.type === 'schedules') return { ...state, schedules: e.schedules }
  if (e.type === 'todos') return { ...state, todos: e.todos }
  if (e.type === 'visit') return state
  if (e.type === 'switched') return reducer(state, { type: 'roster', ...e.snapshot })
  if (e.type === 'point') return state
  const current = state.byId[e.agentId]
  if (!current) return state
  let next: AgentSnapshot
  switch (e.type) {
    case 'agent':
      // Nothing is being written once the task is over (e.g. stopped mid-sentence).
      next = { ...current, agent: e.agent, live: e.agent.running ? current.live : undefined }
      break
    case 'subagents':
      next = { ...current, subagents: e.subagents }
      break
    case 'log':
      next = { ...current, log: [...current.log, e.entry], live: undefined }
      break
    case 'queue':
      next = { ...current, queue: e.items }
      break
    case 'checklist':
      next = { ...current, checklist: e.items }
      break
    case 'stream':
      next = {
        ...current,
        live:
          current.live?.thinking === e.thinking
            ? { text: current.live.text + e.text, thinking: e.thinking }
            : { text: e.text, thinking: e.thinking }
      }
      break
    case 'permission':
      next = {
        ...current,
        permission: e.request,
        permissions: e.requests ?? (e.request ? [e.request] : [])
      }
      break
    case 'usage':
      next = { ...current, usage: e.usage }
      break
    case 'budget_stop':
      return state
  }
  return { ...state, byId: { ...state.byId, [e.agentId]: next } }
}

export function useCrew(): [CrewState, () => Promise<void>] {
  const [state, dispatch] = useReducer(reducer, {
    order: [],
    byId: {},
    rateLimit: null,
    briefing: null,
    layout: DEFAULT_LAYOUT,
    importActivity: '',
    board: { claims: [], posts: [], touches: [], branches: {}, conflicts: [] },
    away: { on: false, since: null, items: [], digest: null },
    handoffs: [],
    crews: { active: '', crews: [] },
    autoBriefing: true,
    project: null,
    hiring: { enabled: false, cap: 3, requests: [], hires: [] },
    claude: { installed: null, reason: null },
    slots: 3,
    schedules: [],
    trophies: [],
    todos: [],
    loaded: false
  })

  const resync = async (): Promise<void> => {
    dispatch({ type: 'roster', ...(await window.api.snapshot()) })
  }

  useEffect(() => {
    const off = window.api.onEvent((event) => dispatch({ type: 'event', event }))
    resync()
    return off
  }, [])

  return [state, resync]
}

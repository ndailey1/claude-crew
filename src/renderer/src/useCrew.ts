import { useEffect, useReducer } from 'react'
import type {
  AgentSnapshot,
  BoardState,
  Briefing,
  CrewEvent,
  OfficeLayout,
  RateLimit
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
  loaded: boolean
}

type Action =
  | {
      type: 'roster'
      agents: AgentSnapshot[]
      briefing?: Briefing | null
      layout?: OfficeLayout
      board?: BoardState
    }
  | { type: 'event'; event: CrewEvent }

function reducer(state: CrewState, action: Action): CrewState {
  if (action.type === 'roster') {
    return {
      ...state,
      loaded: true,
      briefing: action.briefing === undefined ? state.briefing : action.briefing,
      layout: action.layout ?? state.layout,
      board: action.board ?? state.board,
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
  const current = state.byId[e.agentId]
  if (!current) return state
  let next: AgentSnapshot
  switch (e.type) {
    case 'agent':
      next = { ...current, agent: e.agent }
      break
    case 'subagents':
      next = { ...current, subagents: e.subagents }
      break
    case 'log':
      next = { ...current, log: [...current.log, e.entry] }
      break
    case 'permission':
      next = { ...current, permission: e.request }
      break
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
    loaded: false
  })

  const resync = async (): Promise<void> => {
    const snap = await window.api.snapshot()
    dispatch({
      type: 'roster',
      agents: snap.agents,
      briefing: snap.briefing,
      layout: snap.layout,
      board: snap.board
    })
  }

  useEffect(() => {
    const off = window.api.onEvent((event) => dispatch({ type: 'event', event }))
    resync()
    return off
  }, [])

  return [state, resync]
}

import { useEffect, useReducer } from 'react'
import type { AgentSnapshot, CrewEvent, RateLimit } from '../../shared/types'

export interface CrewState {
  order: string[]
  byId: Record<string, AgentSnapshot>
  rateLimit: RateLimit | null
  loaded: boolean
}

type Action = { type: 'roster'; agents: AgentSnapshot[] } | { type: 'event'; event: CrewEvent }

function reducer(state: CrewState, action: Action): CrewState {
  if (action.type === 'roster') {
    return {
      ...state,
      loaded: true,
      order: action.agents.map((a) => a.agent.id),
      byId: Object.fromEntries(action.agents.map((a) => [a.agent.id, a]))
    }
  }
  const e = action.event
  if (e.type === 'roster') return reducer(state, { type: 'roster', agents: e.agents })
  if (e.type === 'rate_limit') return { ...state, rateLimit: e.rateLimit }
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
    loaded: false
  })

  const resync = async (): Promise<void> => {
    dispatch({ type: 'roster', agents: await window.api.snapshot() })
  }

  useEffect(() => {
    const off = window.api.onEvent((event) => dispatch({ type: 'event', event }))
    resync()
    return off
  }, [])

  return [state, resync]
}

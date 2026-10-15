import { useEffect, useReducer } from 'react'
import type {
  AgentEvent,
  AgentInfo,
  LogEntry,
  PermissionRequest,
  RateLimit
} from '../../shared/types'

export interface CrewState {
  agent: AgentInfo | null
  log: LogEntry[]
  permission: PermissionRequest | null
  rateLimit: RateLimit | null
}

type Action =
  | { type: 'snapshot'; agent: AgentInfo; log: LogEntry[]; permission: PermissionRequest | null }
  | { type: 'event'; event: AgentEvent }

function reducer(state: CrewState, action: Action): CrewState {
  if (action.type === 'snapshot') {
    return { ...state, agent: action.agent, log: action.log, permission: action.permission }
  }
  const e = action.event
  switch (e.type) {
    case 'agent':
      return { ...state, agent: e.agent }
    case 'log':
      return { ...state, log: [...state.log, e.entry] }
    case 'permission':
      return { ...state, permission: e.request }
    case 'rate_limit':
      return { ...state, rateLimit: e.rateLimit }
  }
}

export function useCrew(): [CrewState, () => Promise<void>] {
  const [state, dispatch] = useReducer(reducer, {
    agent: null,
    log: [],
    permission: null,
    rateLimit: null
  })

  const resync = async (): Promise<void> => {
    const snap = await window.api.snapshot()
    dispatch({ type: 'snapshot', ...snap })
  }

  useEffect(() => {
    const off = window.api.onEvent((event) => dispatch({ type: 'event', event }))
    resync()
    return off
  }, [])

  return [state, resync]
}

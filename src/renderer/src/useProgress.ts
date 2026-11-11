import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CEO_ID, GUIDE_ID } from '../../shared/types'
import { earnedTrophies, levelOf, TROPHIES, xpOf, type Facts } from '../../shared/progress'
import type { CrewState } from './useCrew'
import { play } from './sfx'

export interface Toast {
  id: number
  kind: 'level' | 'trophy'
  title: string
  text: string
}

// Trophies used to be kept in the window's storage; those are carried over to the crew's own
// files the first time it comes on screen.
const key = (crew: string): string => `crew.trophies.${crew}`

function legacy(crew: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(key(crew)) ?? '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

// What the trophies are judged on, counted from the crew as the dashboard has it.
function factsOf(state: CrewState): Facts {
  const crew = state.order.map((id) => state.byId[id]).filter((a) => a.agent.id !== GUIDE_ID)
  const managers = crew.filter((a) => a.agent.id !== CEO_ID)
  return {
    tasks: crew.reduce((n, a) => n + a.usage.total.tasks, 0),
    managerTasks: managers.map((a) => a.usage.total.tasks),
    topLevel: Math.max(1, ...crew.map((a) => levelOf(xpOf(a.usage.total)))),
    delegated: managers.some((a) => a.log.some((e) => e.kind === 'task' && e.delegated)),
    planApproved: crew.some((a) =>
      a.log.some(
        (e) => e.kind === 'permission' && e.toolName === 'ExitPlanMode' && e.decision !== 'deny'
      )
    ),
    checklistDone: crew.some(
      (a) => (a.checklist?.length ?? 0) >= 3 && a.checklist!.every((i) => i.status === 'completed')
    ),
    scheduleRan: state.schedules.some((s) => s.lastRun !== null),
    todosDone: state.todos.filter((t) => t.status === 'done').length,
    crews: state.crews.crews.length
  }
}

// Levels and trophies for the crew on screen. A trophy stays earned once it is (kept with the
// crew), and a new level or trophy shows a toast with a jingle. What was already
// there when the crew came on screen is taken as read: no toasts for old news.
export function useProgress(state: CrewState): {
  earned: string[]
  toasts: Toast[]
  dismiss: (id: number) => void
} {
  const crewId = state.loaded ? state.crews.active : ''
  const facts = useMemo(() => factsOf(state), [state])
  const levels = useMemo(
    () =>
      Object.fromEntries(
        state.order
          .filter((id) => id !== GUIDE_ID)
          .map((id) => [id, levelOf(xpOf(state.byId[id].usage.total))])
      ),
    [state.order, state.byId]
  )
  const [earned, setEarned] = useState<string[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const seen = useRef<{ crew: string; levels: Record<string, number>; earned: string[] } | null>(
    null
  )
  const nextId = useRef(1)
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  useEffect(() => {
    if (!crewId) return
    const now = earnedTrophies(facts)
    const before = seen.current?.crew === crewId ? seen.current : null
    const have = [
      ...new Set([...(before?.earned ?? [...state.trophies, ...legacy(crewId)]), ...now])
    ]
    const fresh: Omit<Toast, 'id'>[] = []
    if (before) {
      for (const id of have)
        if (!before.earned.includes(id)) {
          const trophy = TROPHIES.find((t) => t.id === id)
          if (trophy)
            fresh.push({ kind: 'trophy', title: `Trophy: ${trophy.name}`, text: trophy.how })
        }
      for (const [id, level] of Object.entries(levels))
        if (level > (before.levels[id] ?? level))
          fresh.push({
            kind: 'level',
            title: `${state.byId[id]?.agent.name ?? id} reached level ${level}`,
            text: 'Levels come from finished tasks.'
          })
    }
    seen.current = { crew: crewId, levels, earned: have }
    // Only what the crew doesn't have yet is sent (it keeps them for good).
    if (have.some((id) => !(before?.earned ?? state.trophies).includes(id)))
      void window.api.saveTrophies(have)
    if (have.length !== earned.length || have.some((id) => !earned.includes(id))) setEarned(have)
    if (!fresh.length) return
    play(fresh.some((t) => t.kind === 'trophy') ? 'trophy' : 'levelup')
    const added = fresh.map((t) => ({ ...t, id: nextId.current++ }))
    setToasts((t) => [...t, ...added].slice(-4))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the facts or levels change
  }, [crewId, facts, levels])

  return { earned, toasts, dismiss }
}

import { useEffect, useState } from 'react'

export type CrewName = { id: string; name: string }

// The crew's ids and names, fetched on mount and again whenever the roster changes or another
// crew takes over; call reload() to refresh (e.g. when a picker opens).
export function useCrewNames(): [CrewName[], () => void] {
  const [names, setNames] = useState<CrewName[]>([])
  const reload = (): void => void window.api.names().then(setNames)
  useEffect(() => {
    let alive = true
    const load = (): void => void window.api.names().then((n) => alive && setNames(n))
    load()
    const off = window.api.onEvent((e) => {
      if (e.type === 'roster' || e.type === 'switched') load()
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return [names, reload]
}

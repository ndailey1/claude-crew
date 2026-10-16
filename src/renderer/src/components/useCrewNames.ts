import { useEffect, useState } from 'react'

export type CrewName = { id: string; name: string }

// The crew's ids and names, fetched on mount; call reload() to refresh (e.g. when a picker opens).
export function useCrewNames(): [CrewName[], () => void] {
  const [names, setNames] = useState<CrewName[]>([])
  const reload = (): void => void window.api.names().then(setNames)
  useEffect(() => {
    let alive = true
    void window.api.names().then((n) => alive && setNames(n))
    return () => {
      alive = false
    }
  }, [])
  return [names, reload]
}

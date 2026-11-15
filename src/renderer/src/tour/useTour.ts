import { useCallback, useEffect, useRef, useState } from 'react'
import type { TourState } from '../../../shared/types'

export interface TourControl {
  // Saved progress (null until loaded).
  saved: TourState | null
  // Running, and whether it resumes the saved step.
  running: { resume: boolean } | null
  start: (resume: boolean) => void
  stop: () => void
}

// Starts the tour by itself the first time the app opens on a fresh crew (nobody has done any
// work yet); after that it only runs from the ? Help menu, or picks up a tour a quit cut short.
export function useTour(loaded: boolean, fresh: boolean): TourControl {
  const [saved, setSaved] = useState<TourState | null>(null)
  const [running, setRunning] = useState<{ resume: boolean } | null>(null)
  const freshRef = useRef(fresh)
  useEffect(() => {
    freshRef.current = fresh
  })

  useEffect(() => {
    if (!loaded) return
    let alive = true
    void window.api.tour.get().then((t) => {
      if (!alive) return
      setSaved(t)
      if (!t.seen && freshRef.current) setRunning({ resume: false })
      // Quit, crashed or reloaded mid-tour (not left on purpose): pick it up again.
      else if (!t.done && t.step) setRunning({ resume: true })
    })
    return () => {
      alive = false
    }
  }, [loaded])

  const start = useCallback((resume: boolean) => setRunning({ resume }), [])
  const stop = useCallback(() => {
    setRunning(null)
    void window.api.tour.get().then(setSaved)
  }, [])

  return { saved, running, start, stop }
}

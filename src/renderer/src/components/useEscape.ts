import { useEffect, useRef } from 'react'

// Escape closes an open dialog from wherever the focus is: listened for at the window, ahead
// of anything else that could act on the same key (the map's menus, a popover under it).
// `active` keeps the listener off while the dialog is not showing.
export function useEscape(onClose: () => void, active = true): void {
  const latest = useRef(onClose)
  useEffect(() => {
    latest.current = onClose
  })
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      latest.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active])
}

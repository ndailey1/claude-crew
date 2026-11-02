import { useRef } from 'react'

// The handle on the right panel's left edge: drag it, or press the arrow keys on it, to make
// Comms wider or narrower; double-click or Home puts it back. Comms never goes below
// COMMS_MIN and the map never below MAP_MIN (main.css enforces the same, so a wide width
// saved on a big window gives way on a small one).
export const COMMS_MIN = 380
const MAP_MIN = 420
const STEP = 24

const cssWidth = (el: Element | null): number =>
  el ? parseFloat(getComputedStyle(el).width) || 0 : 0

// What Comms is now and the widest it may be, in CSS px.
function range(side: HTMLElement): { w: number; max: number } {
  const w = cssWidth(side)
  return {
    w,
    max: Math.max(COMMS_MIN, w + cssWidth(document.querySelector('.cam-panel')) - MAP_MIN)
  }
}
const clamp = (w: number, max: number): number => Math.round(Math.min(max, Math.max(COMMS_MIN, w)))

export function CommsSplitter({
  onWidth
}: {
  // A width in CSS px, or null for the default.
  onWidth: (width: number | null) => void
}): React.JSX.Element {
  const drag = useRef<{ x: number; w: number; max: number; scale: number } | null>(null)
  const end = (): void => {
    drag.current = null
    document.documentElement.classList.remove('resizing')
  }
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Comms"
      title="Drag to resize; double-click to reset"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const side = e.currentTarget.parentElement!
        const { w, max } = range(side)
        // Screen px to CSS px: the chrome is scaled with CSS zoom on big windows.
        const scale = w / side.getBoundingClientRect().width || 1
        drag.current = { x: e.clientX, w, max, scale }
        e.currentTarget.setPointerCapture(e.pointerId)
        document.documentElement.classList.add('resizing')
        e.preventDefault()
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (d) onWidth(clamp(d.w + (d.x - e.clientX) * d.scale, d.max))
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => onWidth(null)}
      onKeyDown={(e) => {
        if (e.key === 'Home') onWidth(null)
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const { w, max } = range(e.currentTarget.parentElement!)
          onWidth(clamp(w + (e.key === 'ArrowLeft' ? STEP : -STEP), max))
        } else return
        // The arrows otherwise travel to the map (keys.ts arrowReachesMap).
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}

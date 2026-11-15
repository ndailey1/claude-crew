import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { POINT_FALLBACKS, POINT_MS, POINT_TARGETS, isPointTarget } from '../../../shared/guide'
import { useRects } from '../tour/geometry'
import { Spotlight } from '../tour/Spotlight'

// Guide's point_at: the tour's spotlight around one allowed part of the screen for a few
// seconds. It only draws: clicks go through to the app underneath. A target that is not on
// screen falls back to the place it would appear, if it has one.
export function GuidePointer(): React.JSX.Element | null {
  const [selectors, setSelectors] = useState<string[]>([])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.api.onEvent((e) => {
      if (e.type !== 'point' || !isPointTarget(e.target)) return
      const agent = e.agent?.replace(/[^\w-]/g, '')
      if (e.target === 'roster row' && !agent) return
      const fallback = POINT_FALLBACKS[e.target]
      setSelectors([
        POINT_TARGETS[e.target].replace('{id}', agent ?? ''),
        ...(fallback ? [fallback] : [])
      ])
      clearTimeout(timer)
      timer = setTimeout(() => setSelectors([]), POINT_MS)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])
  const rects = useRects(selectors)
  const at = rects.findIndex((r) => r)
  const rect = rects[at]
  if (!rect) return null
  return createPortal(
    <div className="guide-point" data-selector={selectors[at]}>
      <Spotlight targets={[rect]} clickable={[]} />
    </div>,
    document.body
  )
}

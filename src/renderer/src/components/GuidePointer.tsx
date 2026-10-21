import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { POINT_MS, POINT_TARGETS, isPointTarget } from '../../../shared/guide'
import { useRects } from '../tour/geometry'
import { Spotlight } from '../tour/Spotlight'

// Guide's point_at: the tour's spotlight around one allowed part of the screen for a few
// seconds. It only draws: clicks go through to the app underneath.
export function GuidePointer(): React.JSX.Element | null {
  const [selector, setSelector] = useState<string | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.api.onEvent((e) => {
      if (e.type !== 'point' || !isPointTarget(e.target)) return
      const agent = e.agent?.replace(/[^\w-]/g, '')
      if (e.target === 'roster row' && !agent) return
      setSelector(POINT_TARGETS[e.target].replace('{id}', agent ?? ''))
      clearTimeout(timer)
      timer = setTimeout(() => setSelector(null), POINT_MS)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])
  const [rect] = useRects(selector ? [selector] : [])
  if (!selector || !rect) return null
  return createPortal(
    <div className="guide-point" data-selector={selector}>
      <Spotlight targets={[rect]} clickable={[]} />
    </div>,
    document.body
  )
}

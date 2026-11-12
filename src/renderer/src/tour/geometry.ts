import { useEffect, useState } from 'react'

// Measuring what the tour points at.

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

// The part of an element that is actually on screen: clipped by every scrolling or clipping
// box around it (a long diff inside a dialog, a list inside a panel).
export function measure(selector: string): Rect | null {
  const el = document.querySelector(selector)
  if (!el) return null
  const r = el.getBoundingClientRect()
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom]
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const style = getComputedStyle(p)
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
    const c = p.getBoundingClientRect()
    left = Math.max(left, c.left)
    top = Math.max(top, c.top)
    right = Math.min(right, c.right)
    bottom = Math.min(bottom, c.bottom)
  }
  if (right - left < 2 || bottom - top < 2) return null
  return {
    x: Math.round(left),
    y: Math.round(top),
    w: Math.round(right - left),
    h: Math.round(bottom - top)
  }
}

// Measures elements every frame (a few getBoundingClientRect calls) and re-renders only when
// one of them moved, appeared or went away. Nothing about positions is hard-coded, so the
// highlights follow layout changes, resizes and scrolling.
export function useRects(selectors: string[]): (Rect | null)[] {
  const key = selectors.join('\n')
  const [state, setState] = useState<{ key: string; rects: (Rect | null)[] }>({
    key: '',
    rects: []
  })
  useEffect(() => {
    const list = key ? key.split('\n') : []
    let raf = 0
    let last = ''
    const tick = (): void => {
      const rects = list.map(measure)
      const sig = JSON.stringify(rects)
      if (sig !== last) {
        last = sig
        setState({ key, rects })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key])
  return state.key === key ? state.rects : []
}

export function useViewport(): { w: number; h: number } {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const onResize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h

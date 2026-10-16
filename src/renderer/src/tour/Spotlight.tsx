import { intersects, useViewport, type Rect } from './geometry'

// A dimmed screen with cut-outs around the things being explained, a ring around the main one
// and a small arrow pointing at it. Driven entirely by measured rectangles, so it follows
// layout changes, resizes and scrolling.

const PAD = 6
const RADIUS = 8
const ARROW = 18

const grow = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + by * 2,
  h: r.h + by * 2
})

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

// Under the even-odd rule two overlapping holes would cancel out, so overlapping ones merge.
function merge(rects: Rect[]): Rect[] {
  const out = [...rects]
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++)
      if (intersects(out[i], out[j])) {
        out[i] = union(out[i], out[j])
        out.splice(j, 1)
        j = i
      }
  return out
}

function roundRect({ x, y, w, h }: Rect): string {
  const r = Math.min(RADIUS, w / 2, h / 2)
  return (
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}` +
    `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}` +
    `V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  )
}

// The whole screen minus the holes; as a clip-path it hides the dim there and lets clicks
// through.
function cutout(holes: Rect[], w: number, h: number): string {
  return `path(evenodd, "M0 0H${w}V${h}H0Z${holes.map(roundRect).join('')}")`
}

type Side = 'up' | 'down' | 'left' | 'right'

// The arrow sits on the side of the target that faces the middle of the screen.
function arrowFor(r: Rect, w: number, h: number): { x: number; y: number; points: Side } {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  if (r.y + r.h < h * 0.25) return { x: cx - ARROW / 2, y: r.y + r.h + 10, points: 'up' }
  if (cx < w * 0.3 && r.x + r.w + ARROW + 16 < w)
    return { x: r.x + r.w + 10, y: cy - ARROW / 2, points: 'left' }
  if (cx > w * 0.7 && r.x - ARROW - 16 > 0)
    return { x: r.x - ARROW - 10, y: cy - ARROW / 2, points: 'right' }
  if (r.y - ARROW - 16 > 0) return { x: cx - ARROW / 2, y: r.y - ARROW - 10, points: 'down' }
  return { x: cx - ARROW / 2, y: r.y + r.h + 10, points: 'up' }
}

interface Props {
  // What stays undimmed; the first one is ringed and pointed at.
  targets: Rect[]
  // What can be clicked (also undimmed); everything else ignores clicks while the tour runs.
  clickable: Rect[]
}

export function Spotlight({ targets, clickable }: Props): React.JSX.Element {
  const { w, h } = useViewport()
  const holes = merge([...targets, ...clickable].map((r) => grow(r, PAD)))
  const open = merge(clickable.map((r) => grow(r, PAD)))
  const focus = targets[0] ? grow(targets[0], PAD) : null
  const arrow = focus && arrowFor(focus, w, h)
  return (
    <>
      <div className="tour-dim" style={{ clipPath: cutout(holes, w, h) }} />
      <div
        className="tour-block"
        style={open.length ? { clipPath: cutout(open, w, h) } : undefined}
      />
      {focus && (
        <div
          className="tour-ring"
          style={{ left: focus.x, top: focus.y, width: focus.w, height: focus.h }}
        />
      )}
      {arrow && (
        <div
          className={`tour-arrow points-${arrow.points}`}
          style={{ left: arrow.x, top: arrow.y, width: ARROW, height: ARROW }}
        />
      )}
    </>
  )
}

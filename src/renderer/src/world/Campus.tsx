import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CrewList, CrewSummary } from '../../../shared/types'
import type { Palette } from './palette'
import { bake, EMOTES, SPRITES } from './sprites'

// One plot of land per crew, in world pixels: the building, its front path and room for a sign.
const LOT_W = 112
const LOT_H = 112
const MAX_WINDOWS = 8
const MAX_SCALE = 4
const TICK_MS = 900

interface Plan {
  // CSS pixels per world pixel.
  scale: number
  // The lawn, in world pixels: at least the stage, so the grass reaches its edges.
  w: number
  h: number
  rows: number
  // Top-left corner of each lot; the last one is the empty lot for a new project.
  lots: { x: number; y: number }[]
}

// Lots in a grid, with as many columns as lets the buildings be drawn largest.
function plan(count: number, stageW: number, stageH: number): Plan {
  let cols = 1
  let best = 0
  for (let c = 1; c <= count; c++) {
    const fit = Math.min(stageW / (c * LOT_W), stageH / (Math.ceil(count / c) * LOT_H))
    if (fit > best) [best, cols] = [fit, c]
  }
  const rows = Math.ceil(count / cols)
  const scale = Math.max(1, Math.min(MAX_SCALE, Math.floor(best)))
  const w = Math.max(Math.ceil(stageW / scale), cols * LOT_W)
  const h = Math.max(Math.ceil(stageH / scale), rows * LOT_H)
  const ox = Math.floor((w - cols * LOT_W) / 2)
  const oy = Math.floor((h - rows * LOT_H) / 2)
  return {
    scale,
    w,
    h,
    rows,
    lots: Array.from({ length: count }, (_, i) => ({
      x: ox + (i % cols) * LOT_W,
      y: oy + Math.floor(i / cols) * LOT_H
    }))
  }
}

function draw(
  ctx: CanvasRenderingContext2D,
  p: Plan,
  crews: CrewList,
  pal: Palette,
  tick: number
): void {
  const fill = (x: number, y: number, w: number, h: number, color: string): void => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  fill(0, 0, p.w, p.h, pal.ground)
  // Tufts of grass, in the same places every frame.
  let seed = 7
  const rand = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  for (let i = 0; i < (p.w * p.h) / 220; i++)
    fill(Math.floor(rand() * p.w), Math.floor(rand() * p.h), 2, 1, pal.groundDark)
  for (let i = 0; i < (p.w * p.h) / 400; i++)
    fill(Math.floor(rand() * p.w), Math.floor(rand() * p.h), 1, 1, pal.groundLight)
  const shade = (x: number, y: number, w: number, h: number): void => {
    if (pal.shadow) fill(x, y, w, h, pal.shadow)
  }
  // A street along the front of each row of lots.
  const top = p.lots[0].y
  for (let r = 0; r < p.rows; r++) {
    const y = top + r * LOT_H + 80
    fill(0, y, p.w, 10, pal.path)
    fill(0, y, p.w, 1, pal.pathEdge)
    fill(0, y + 9, p.w, 1, pal.pathEdge)
    // Paving stones in two staggered courses.
    fill(0, y + 5, p.w, 1, pal.pathDark)
    for (let sx = 0; sx < p.w; sx += 8) {
      fill(sx, y + 1, 1, 4, pal.pathDark)
      fill(sx + 4, y + 6, 1, 3, pal.pathDark)
    }
  }
  const tree = (x: number, y: number): void => {
    shade(x + 1, y + 13, 11, 2)
    fill(x + 5, y + 9, 2, 5, pal.woodDark)
    fill(x + 2, y + 1, 8, 9, pal.leafDark)
    fill(x + 1, y + 3, 10, 5, pal.leafDark)
    fill(x + 2, y + 2, 6, 5, pal.leaf)
    fill(x + 3, y + 2, 3, 2, pal.groundLight)
  }
  p.lots.forEach(({ x, y }, i) => {
    tree(x + 2, y + 58 - (i % 3) * 5)
    tree(x + 99, y + 34 + (i % 2) * 9)
    // The walk from the front door to the street.
    fill(x + 50, y + 74, 12, 6, pal.path)
    const crew: CrewSummary | undefined = crews.crews[i]
    if (!crew) {
      // An empty lot, marked out for the next project.
      for (let d = 0; d < 80; d += 6) {
        fill(x + 16 + d, y + 26, 3, 1, pal.groundDark)
        fill(x + 16 + d, y + 73, 3, 1, pal.groundDark)
      }
      for (let d = 0; d < 48; d += 6) {
        fill(x + 16, y + 26 + d, 1, 3, pal.groundDark)
        fill(x + 95, y + 26 + d, 1, 3, pal.groundDark)
      }
      fill(x + 54, y + 41, 4, 18, pal.pathDark)
      fill(x + 47, y + 48, 18, 4, pal.pathDark)
      return
    }
    // The building's shadow, falling to the right and the front.
    if (pal.shadow) {
      shade(x + 96, y + 30, 4, 47)
      shade(x + 20, y + 74, 76, 3)
    } else fill(x + 18, y + 74, 80, 3, pal.groundDark)
    // Boarded walls, each board lit along its top, like the office's front.
    fill(x + 16, y + 26, 80, 48, pal.facade)
    for (let by = 28; by < 72; by += 4) fill(x + 16, y + by, 80, 1, pal.facadeLight)
    fill(x + 16, y + 26, 80, 2, pal.facadeDark)
    fill(x + 16, y + 72, 80, 2, pal.facadeDark)
    // Each crew's roof has its own colour, so a building is known at a glance.
    fill(x + 12, y + 14, 88, 12, pal.wallTop)
    fill(x + 12, y + 14, 88, 1, pal.wallTopLight)
    fill(x + 12, y + 25, 88, 1, pal.wallTopDark)
    fill(x + 13, y + 15, 86, 8, pal.accents[i % pal.accents.length])
    fill(x + 13, y + 15, 86, 1, pal.shine ?? pal.facadeLight)
    shade(x + 13, y + 21, 86, 2)
    // Hedges along the front, either side of the door.
    for (const hx of [18, 30, 68, 80]) {
      fill(x + hx, y + 67, 12, 7, pal.leafDark)
      fill(x + hx + 1, y + 67, 9, 3, pal.leaf)
      fill(x + hx + 2, y + 67, 3, 1, pal.groundLight)
    }
    // A window per manager (the CEO's, in a crew still being planned); the lit ones are at work,
    // and the light moves along so a busy building looks busy.
    const windows = Math.min(Math.max(crew.managers, 1), MAX_WINDOWS)
    for (let k = 0; k < windows; k++) {
      const wx = x + 21 + (k % 4) * 18
      const wy = y + 31 + Math.floor(k / 4) * 12
      const lit = (k + tick) % windows < Math.min(crew.working, windows)
      fill(wx, wy, 12, 9, pal.facadeDark)
      fill(wx + 1, wy + 1, 10, 7, lit ? pal.screenOn : pal.screenOff)
      fill(wx + 6, wy + 1, 1, 7, pal.facadeDark)
      fill(wx + 2, wy + 2, 2, 1, pal.shine ?? pal.facadeLight)
      fill(wx - 1, wy + 9, 14, 1, pal.facadeLight)
    }
    fill(x + 50, y + 57, 12, 17, pal.woodDark)
    fill(x + 52, y + 59, 8, 15, pal.wood)
    fill(x + 52, y + 59, 8, 1, pal.woodLight)
    fill(x + 58, y + 66, 1, 2, pal.woodDark)
    // An awning over the door.
    fill(x + 47, y + 54, 18, 3, pal.brand)
    fill(x + 47, y + 57, 18, 1, pal.brandDark)
    if (crew.id === crews.active) {
      // The flag flies over the crew on screen.
      fill(x + 92, y + 3, 1, 13, pal.wallDark)
      fill(x + 84, y + 3, 8, 5, pal.brand)
      fill(x + 84, y + 7, 8, 1, pal.brandDark)
    }
    if (crew.approvals > 0) {
      const by = y + 1 - (tick % 2)
      ctx.drawImage(bake('bubble', SPRITES.bubble, pal), x + 20, by)
      ctx.drawImage(bake('emote!', EMOTES['!'], pal), x + 23, by + 1)
    }
  })
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

interface Props {
  crews: CrewList
  palette: Palette
  // Go into a crew's office (switching to it first when it isn't the one on screen).
  onEnter: (id: string) => void
  onNew: () => void
  onClose: () => void
}

// Every crew at once, each a building: lit windows are teammates at work, a "!" over the roof
// means someone inside is waiting for the Owner, and the flag marks the crew on screen. Click a
// building to go in; the empty lot starts a new project.
export function Campus({ crews, palette, onEnter, onNew, onClose }: Props): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })
  const [tick, setTick] = useState(0)

  useLayoutEffect(() => {
    const el = stageRef.current!
    const measure = (): void => setStage({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), TICK_MS)
    return () => clearInterval(timer)
  }, [])

  const p = stage.w ? plan(crews.crews.length + 1, stage.w, stage.h) : null
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx && p) draw(ctx, p, crews, palette, tick)
  })

  const working = crews.crews.reduce((n, c) => n + c.working, 0)
  return (
    <section className="panel cam-panel">
      <header className="panel-head">
        <span>CAM · Campus</span>
        <span className={`live ${working ? 'on' : ''}`}>
          {working ? `${working} working` : plural(crews.crews.length, 'crew')}
        </span>
      </header>
      <div className="cam-stage campus-stage" ref={stageRef}>
        {p && (
          <div className="campus" style={{ width: p.w * p.scale, height: p.h * p.scale }}>
            <canvas
              ref={canvasRef}
              className="campus-canvas"
              width={p.w}
              height={p.h}
              style={{ width: p.w * p.scale, height: p.h * p.scale }}
              aria-hidden
            />
            {p.lots.map((lot, i) => {
              const crew: CrewSummary | undefined = crews.crews[i]
              const here = crew?.id === crews.active
              const status = crew
                ? [
                    plural(crew.managers, 'manager'),
                    crew.working > 0 && `${crew.working} working`,
                    crew.approvals > 0 &&
                      `${crew.approvals} need${crew.approvals === 1 ? 's' : ''} you`
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'Start a new project here'
              return (
                <button
                  key={crew?.id ?? 'new'}
                  className={`campus-lot ${here ? 'here' : ''} ${crew?.approvals ? 'needs' : ''}`}
                  style={{
                    left: lot.x * p.scale,
                    top: lot.y * p.scale,
                    width: LOT_W * p.scale,
                    height: LOT_H * p.scale
                  }}
                  title={
                    crew
                      ? `${crew.name}: ${status}. ${here ? 'Back to its office' : 'Go in'}.`
                      : status
                  }
                  onClick={() => (crew ? onEnter(crew.id) : onNew())}
                >
                  <span className="campus-sign" style={{ height: 20 * p.scale }}>
                    <span className="campus-name">{crew?.name ?? '+ New project'}</span>
                    {crew && p.scale > 1 && <span className="campus-status">{status}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      <footer className="panel-foot">
        <button onClick={onClose}>Back to the office</button>
        <span className="hint">
          Every building is a crew · lit windows are at work · ! needs you · click to go in
        </span>
      </footer>
    </section>
  )
}

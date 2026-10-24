import { centered, H, line, rect, text, W, type GameFactory } from './common'
import { play } from '../sfx'

const R = 3
const LEFT = 10
const RIGHT = W - 10
const TOP = 30
const BOTTOM = H - 12
const POCKET_R = 6
const FRICTION = 1.4
const POCKETS: [number, number][] = [
  [LEFT, TOP],
  [(LEFT + RIGHT) / 2, TOP - 1],
  [RIGHT, TOP],
  [LEFT, BOTTOM],
  [(LEFT + RIGHT) / 2, BOTTOM + 1],
  [RIGHT, BOTTOM]
]

interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  cue: boolean
  sunk: boolean
  color: number
}

type Turn = 'you' | 'them'

export const pool: GameFactory = (g) => {
  const c = g.colors
  // Read at draw time: the colours change when the palette is cycled mid-game.
  const ballColor = (i: number): string => [c.gold, c.accent, c.mid, c.fg][i % 4]
  const head = { x: LEFT + (RIGHT - LEFT) * 0.25, y: (TOP + BOTTOM) / 2 }
  const balls: Ball[] = [{ ...head, vx: 0, vy: 0, cue: true, sunk: false, color: -1 }]
  const rackX = LEFT + (RIGHT - LEFT) * 0.68
  let n = 0
  for (let col = 0; col < 3; col++)
    for (let row = 0; row <= col; row++) {
      balls.push({
        x: rackX + col * (R * 2 + 0.5),
        y: head.y + (row - col / 2) * (R * 2 + 0.5),
        vx: 0,
        vy: 0,
        cue: false,
        sunk: false,
        color: n++
      })
    }
  const cue = balls[0]
  let turn: Turn = 'you'
  let aim = 0
  let power = 0
  let charging = false
  let rotating = 0
  let potted = { you: 0, them: 0 }
  let pottedThisShot = 0
  let scratched = false
  let shooting = false
  let aiDelay = 0
  let over = false

  const moving = (): boolean => balls.some((b) => !b.sunk && Math.hypot(b.vx, b.vy) > 0.5)

  const shoot = (angle: number, strength: number): void => {
    cue.vx = Math.cos(angle) * strength
    cue.vy = Math.sin(angle) * strength
    shooting = true
    play('hit')
    pottedThisShot = 0
    scratched = false
  }

  // The agent picks the object ball/pocket pair needing the smallest cut and aims at the ghost ball.
  const aiShot = (): void => {
    let best: { angle: number; score: number; dist: number } | null = null
    for (const b of balls) {
      if (b.cue || b.sunk) continue
      for (const [px, py] of POCKETS) {
        const toPocket = Math.atan2(py - b.y, px - b.x)
        const gx = b.x - Math.cos(toPocket) * R * 2
        const gy = b.y - Math.sin(toPocket) * R * 2
        const angle = Math.atan2(gy - cue.y, gx - cue.x)
        const cut = Math.abs(Math.atan2(Math.sin(angle - toPocket), Math.cos(angle - toPocket)))
        if (cut > 1.2) continue
        const dist = Math.hypot(gx - cue.x, gy - cue.y) + Math.hypot(px - b.x, py - b.y)
        const score = cut * 60 + dist * 0.3
        if (!best || score < best.score) best = { angle, score, dist }
      }
    }
    const angle = (best?.angle ?? Math.random() * Math.PI * 2) + (Math.random() - 0.5) * 0.06
    shoot(angle, Math.min(170, 70 + (best?.dist ?? 80) * 0.6))
  }

  const endShot = (): void => {
    shooting = false
    if (scratched) {
      Object.assign(cue, { ...head, vx: 0, vy: 0, sunk: false })
      turn = turn === 'you' ? 'them' : 'you'
    } else if (!pottedThisShot) turn = turn === 'you' ? 'them' : 'you'
    if (balls.every((b) => b.cue || b.sunk)) {
      over = true
      const won = potted.you > potted.them
      g.end({ won, headline: `${potted.you} - ${potted.them}` })
      return
    }
    aiDelay = 0.9
  }

  const physics = (dt: number): void => {
    for (const b of balls) {
      if (b.sunk) continue
      b.x += b.vx * dt
      b.y += b.vy * dt
      const decay = Math.exp(-FRICTION * dt)
      b.vx *= decay
      b.vy *= decay
      if (Math.hypot(b.vx, b.vy) < 2) b.vx = b.vy = 0
      if (POCKETS.some(([px, py]) => Math.hypot(b.x - px, b.y - py) < POCKET_R)) {
        b.sunk = true
        b.vx = b.vy = 0
        play(b.cue ? 'miss' : 'point')
        if (b.cue) scratched = true
        else {
          potted = { ...potted, [turn]: potted[turn] + 1 }
          pottedThisShot++
        }
        continue
      }
      if (b.x < LEFT + R) {
        b.x = LEFT + R
        b.vx = Math.abs(b.vx) * 0.8
      }
      if (b.x > RIGHT - R) {
        b.x = RIGHT - R
        b.vx = -Math.abs(b.vx) * 0.8
      }
      if (b.y < TOP + R) {
        b.y = TOP + R
        b.vy = Math.abs(b.vy) * 0.8
      }
      if (b.y > BOTTOM - R) {
        b.y = BOTTOM - R
        b.vy = -Math.abs(b.vy) * 0.8
      }
    }
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i]
        const b = balls[j]
        if (a.sunk || b.sunk) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        if (d === 0 || d >= R * 2) continue
        const nx = dx / d
        const ny = dy / d
        const overlap = (R * 2 - d) / 2
        a.x -= nx * overlap
        a.y -= ny * overlap
        b.x += nx * overlap
        b.y += ny * overlap
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
        if (rel <= 0) continue
        a.vx -= rel * nx
        a.vy -= rel * ny
        b.vx += rel * nx
        b.vy += rel * ny
      }
  }

  return {
    key(key, down) {
      if (key === 'ArrowLeft' || key === 'a') rotating = down ? -1 : rotating === -1 ? 0 : rotating
      if (key === 'ArrowRight' || key === 'd') rotating = down ? 1 : rotating === 1 ? 0 : rotating
      if (key === ' ' || key === 'z') {
        if (turn !== 'you' || shooting || over) return
        if (down) charging = true
        else if (charging) {
          charging = false
          shoot(aim, 40 + power * 160)
          power = 0
        }
      }
    },
    update(dt) {
      if (over) return
      for (let i = 0; i < 4; i++) physics(dt / 4)
      if (shooting && !moving()) endShot()
      if (shooting) return
      if (turn === 'you') {
        aim += rotating * 1.6 * dt
        if (charging) power = Math.min(1, power + dt * 0.9)
      } else {
        aiDelay -= dt
        if (aiDelay <= 0) aiShot()
      }
    },
    draw() {
      rect(g, 0, 0, W, H, c.bg)
      rect(g, LEFT - 5, TOP - 5, RIGHT - LEFT + 10, BOTTOM - TOP + 10, c.dim)
      rect(g, LEFT, TOP, RIGHT - LEFT, BOTTOM - TOP, c.felt)
      for (const [px, py] of POCKETS) rect(g, px - 3, py - 3, 6, 6, c.bg)
      for (const b of balls) {
        if (b.sunk) continue
        rect(g, b.x - R + 1, b.y - R, R * 2 - 2, R * 2, b.cue ? c.fg : ballColor(b.color))
        rect(g, b.x - R, b.y - R + 1, R * 2, R * 2 - 2, b.cue ? c.fg : ballColor(b.color))
      }
      if (turn === 'you' && !shooting && !over) {
        const len = 14 + power * 18
        line(
          g,
          cue.x - Math.cos(aim) * 5,
          cue.y - Math.sin(aim) * 5,
          cue.x - Math.cos(aim) * len,
          cue.y - Math.sin(aim) * len,
          c.gold
        )
        for (let d = 6; d < 40; d += 4)
          rect(g, cue.x + Math.cos(aim) * d, cue.y + Math.sin(aim) * d, 1, 1, c.fg)
        rect(g, LEFT, 22, (RIGHT - LEFT) * power, 3, c.accent)
      }
      text(g, `YOU ${potted.you}`, 6, 6, c.fg)
      const theirs = `${potted.them} ${g.opponent.toUpperCase()}`
      text(g, theirs, W - 6 - theirs.length * 4, 6, c.fg)
      centered(g, turn === 'you' ? 'YOUR SHOT' : `${g.opponent.toUpperCase()}'S SHOT`, 14, c.gold)
    }
  }
}

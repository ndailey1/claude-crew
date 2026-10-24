import { centered, H, line, rect, rivalScore, text, W, type GameFactory } from './common'
import { play } from '../sfx'

interface Rock {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  spin: number
  shape: number[]
}

interface Shot {
  x: number
  y: number
  vx: number
  vy: number
  life: number
}

const wrap = (v: number, max: number): number => ((v % max) + max) % max

function makeRock(x: number, y: number, r: number): Rock {
  const angle = Math.random() * Math.PI * 2
  const speed = 12 + Math.random() * 20 + (24 - r)
  return {
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    r,
    spin: Math.random() * Math.PI,
    shape: Array.from({ length: 9 }, () => 0.75 + Math.random() * 0.35)
  }
}

export const asteroids: GameFactory = (g) => {
  const c = g.colors
  const target = rivalScore(400, 1200)
  const ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, a: -Math.PI / 2, invuln: 2 }
  let rocks: Rock[] = []
  let shots: Shot[] = []
  let lives = 3
  let score = 0
  let wave = 0
  let cooldown = 0
  let over = false
  const keys = { left: false, right: false, thrust: false, fire: false }

  const newWave = (): void => {
    wave++
    rocks = Array.from({ length: 2 + wave }, () => {
      const edge = Math.random() < 0.5
      return makeRock(edge ? 0 : Math.random() * W, edge ? Math.random() * H : 0, 12)
    })
  }
  newWave()

  return {
    key(key, down) {
      if (key === 'ArrowLeft' || key === 'a') keys.left = down
      if (key === 'ArrowRight' || key === 'd') keys.right = down
      if (key === 'ArrowUp' || key === 'w') keys.thrust = down
      if (key === ' ' || key === 'z') keys.fire = down
    },
    update(dt) {
      if (over) return
      ship.a += ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * 4 * dt
      if (keys.thrust) {
        ship.vx += Math.cos(ship.a) * 90 * dt
        ship.vy += Math.sin(ship.a) * 90 * dt
      }
      ship.vx *= 0.99
      ship.vy *= 0.99
      ship.x = wrap(ship.x + ship.vx * dt, W)
      ship.y = wrap(ship.y + ship.vy * dt, H)
      ship.invuln = Math.max(0, ship.invuln - dt)

      cooldown -= dt
      if (keys.fire && cooldown <= 0 && shots.length < 6) {
        cooldown = 0.22
        play('shoot')
        shots.push({
          x: ship.x + Math.cos(ship.a) * 6,
          y: ship.y + Math.sin(ship.a) * 6,
          vx: Math.cos(ship.a) * 150 + ship.vx,
          vy: Math.sin(ship.a) * 150 + ship.vy,
          life: 0.9
        })
      }
      for (const s of shots) {
        s.x = wrap(s.x + s.vx * dt, W)
        s.y = wrap(s.y + s.vy * dt, H)
        s.life -= dt
      }
      for (const r of rocks) {
        r.x = wrap(r.x + r.vx * dt, W)
        r.y = wrap(r.y + r.vy * dt, H)
        r.spin += dt
      }

      const survivors: Rock[] = []
      for (const r of rocks) {
        const shot = shots.find((s) => s.life > 0 && Math.hypot(s.x - r.x, s.y - r.y) < r.r)
        if (!shot) {
          survivors.push(r)
          continue
        }
        shot.life = 0
        play('boom')
        score += r.r >= 12 ? 20 : r.r >= 7 ? 50 : 100
        if (r.r > 5) survivors.push(makeRock(r.x, r.y, r.r * 0.6), makeRock(r.x, r.y, r.r * 0.6))
      }
      rocks = survivors
      shots = shots.filter((s) => s.life > 0)
      if (!rocks.length) newWave()

      if (!ship.invuln && rocks.some((r) => Math.hypot(r.x - ship.x, r.y - ship.y) < r.r + 3)) {
        lives--
        play('miss')
        if (lives <= 0) {
          over = true
          g.end({ won: score > target, headline: `${score} vs ${target}` })
          return
        }
        Object.assign(ship, { x: W / 2, y: H / 2, vx: 0, vy: 0, invuln: 2 })
      }
    },
    draw() {
      rect(g, 0, 0, W, H, c.bg)
      for (const r of rocks) {
        const pts = r.shape.map((k, i) => {
          const a = r.spin + (i / r.shape.length) * Math.PI * 2
          return [r.x + Math.cos(a) * r.r * k, r.y + Math.sin(a) * r.r * k]
        })
        pts.forEach(([x, y], i) => {
          const [nx, ny] = pts[(i + 1) % pts.length]
          line(g, x, y, nx, ny, c.mid)
        })
      }
      for (const s of shots) rect(g, s.x, s.y, 1, 1, c.fg)
      if (!over && (ship.invuln === 0 || Math.floor(ship.invuln * 8) % 2 === 0)) {
        const p = (ang: number, d: number): [number, number] => [
          ship.x + Math.cos(ship.a + ang) * d,
          ship.y + Math.sin(ship.a + ang) * d
        ]
        const [nose, left, right] = [p(0, 6), p(2.5, 5), p(-2.5, 5)]
        line(g, ...nose, ...left, c.gold)
        line(g, ...nose, ...right, c.gold)
        line(g, ...left, ...right, c.gold)
        if (keys.thrust) line(g, ...p(Math.PI, 3), ...p(Math.PI, 6), c.accent)
      }
      text(g, `SCORE ${score}`, 4, 4, c.fg)
      text(g, `${g.opponent.toUpperCase()} ${target}`, 4, 12, c.gold)
      text(g, `SHIPS ${lives}`, W - 32, 4, c.fg)
      if (wave === 1 && score === 0) centered(g, 'SPACE FIRE  UP THRUST', H - 10, c.dim)
    }
  }
}

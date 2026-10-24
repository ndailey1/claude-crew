import { centered, H, rect, text, W, type GameFactory } from './common'
import { play } from '../sfx'

const WIN_SCORE = 5
const PADDLE_H = 22
const PADDLE_W = 3
const TOP = 16

export const pong: GameFactory = (g) => {
  const c = g.colors
  let you = { y: (TOP + H) / 2 - PADDLE_H / 2, score: 0 }
  let them = { y: (TOP + H) / 2 - PADDLE_H / 2, score: 0 }
  let ball = { x: W / 2, y: (TOP + H) / 2, vx: 70, vy: 30 }
  let serveIn = 1
  let up = false
  let down = false

  const serve = (towardYou: boolean): void => {
    ball = {
      x: W / 2,
      y: (TOP + H) / 2,
      vx: towardYou ? -70 : 70,
      vy: (Math.random() - 0.5) * 80
    }
    serveIn = 0.8
  }

  const hit = (paddleY: number, dir: 1 | -1): void => {
    const offset = (ball.y - (paddleY + PADDLE_H / 2)) / (PADDLE_H / 2)
    const speed = Math.min(Math.hypot(ball.vx, ball.vy) * 1.07, 190)
    const angle = offset * 0.9
    ball.vx = Math.cos(angle) * speed * dir
    ball.vy = Math.sin(angle) * speed
    play('hit')
  }

  const clamp = (y: number): number => Math.min(Math.max(y, TOP), H - PADDLE_H)

  return {
    key(key, isDown) {
      if (key === 'ArrowUp' || key === 'w') up = isDown
      if (key === 'ArrowDown' || key === 's') down = isDown
    },
    update(dt) {
      you.y = clamp(you.y + ((down ? 1 : 0) - (up ? 1 : 0)) * 110 * dt)
      // The agent tracks the ball with limited speed and a little lag.
      const aim = ball.vx > 0 ? ball.y - PADDLE_H / 2 : (TOP + H) / 2 - PADDLE_H / 2
      const step = Math.sign(aim - them.y) * Math.min(Math.abs(aim - them.y), 78 * dt)
      them.y = clamp(them.y + step)

      if (serveIn > 0) {
        serveIn -= dt
        return
      }
      ball.x += ball.vx * dt
      ball.y += ball.vy * dt
      if (ball.y < TOP) {
        ball.y = TOP
        ball.vy = Math.abs(ball.vy)
      }
      if (ball.y > H - 2) {
        ball.y = H - 2
        ball.vy = -Math.abs(ball.vy)
      }
      if (
        ball.vx < 0 &&
        ball.x <= 8 &&
        ball.x >= 4 &&
        ball.y >= you.y - 2 &&
        ball.y <= you.y + PADDLE_H
      )
        hit(you.y, 1)
      if (
        ball.vx > 0 &&
        ball.x >= W - 10 &&
        ball.x <= W - 6 &&
        ball.y >= them.y - 2 &&
        ball.y <= them.y + PADDLE_H
      )
        hit(them.y, -1)

      if (ball.x < -4 || ball.x > W + 4) {
        const youScored = ball.x > W
        if (youScored) you = { ...you, score: you.score + 1 }
        else them = { ...them, score: them.score + 1 }
        play(youScored ? 'point' : 'miss')
        if (you.score === WIN_SCORE || them.score === WIN_SCORE) {
          const won = you.score === WIN_SCORE
          g.end({ won, headline: `${you.score} - ${them.score}` })
          serveIn = Infinity
        } else serve(!youScored)
      }
    },
    draw() {
      rect(g, 0, 0, W, H, c.bg)
      rect(g, 0, TOP - 2, W, 1, c.dim)
      for (let y = TOP; y < H; y += 6) rect(g, W / 2, y, 1, 3, c.dim)
      text(g, `YOU ${you.score}`, 6, 4, c.fg)
      const theirs = `${them.score} ${g.opponent.toUpperCase()}`
      text(g, theirs, W - 6 - theirs.length * 4, 4, c.fg)
      rect(g, 5, you.y, PADDLE_W, PADDLE_H, c.gold)
      rect(g, W - 8, them.y, PADDLE_W, PADDLE_H, c.accent)
      rect(g, ball.x - 1, ball.y - 1, 3, 3, c.fg)
      if (serveIn > 0 && serveIn < Infinity) centered(g, 'READY', H / 2 + 12, c.mid)
    }
  }
}

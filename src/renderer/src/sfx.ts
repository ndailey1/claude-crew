// Game Boy-style sound effects, made on the fly with the Web Audio API: narrow square waves like
// the Game Boy's two pulse channels, plus a little noise. Every tune here is original. Quiet,
// skipped while the window is hidden (a notification speaks then), and switched off in Settings.

type Wave = 'pulse12' | 'pulse25' | 'pulse50' | 'triangle' | 'noise'
// A note: frequency in Hz (0 = a rest) and length in milliseconds.
type Note = [number, number]
interface Sound {
  notes: Note[]
  wave: Wave
  volume: number
}

const SOUNDS = {
  // Menus: the cursor moves, A picks, B backs out.
  cursor: { notes: [[1760, 28]], wave: 'pulse25', volume: 0.45 },
  select: {
    notes: [
      [1319, 35],
      [1976, 55]
    ],
    wave: 'pulse25',
    volume: 0.6
  },
  back: {
    notes: [
      [988, 35],
      [659, 55]
    ],
    wave: 'pulse25',
    volume: 0.55
  },
  // Someone needs the Owner: the "!" over their head.
  alert: {
    notes: [
      [1568, 45],
      [0, 25],
      [2093, 45],
      [0, 25],
      [2637, 90]
    ],
    wave: 'pulse12',
    volume: 0.7
  },
  // A task finished, or failed.
  done: {
    notes: [
      [1047, 65],
      [1319, 65],
      [1568, 65],
      [2093, 150]
    ],
    wave: 'pulse25',
    volume: 0.6
  },
  // A teammate reached a new level; the crew earned a trophy.
  levelup: {
    notes: [
      [784, 70],
      [988, 70],
      [1175, 70],
      [1568, 180]
    ],
    wave: 'pulse25',
    volume: 0.6
  },
  trophy: {
    notes: [
      [1047, 90],
      [1047, 60],
      [1319, 90],
      [1568, 90],
      [2093, 260]
    ],
    wave: 'pulse12',
    volume: 0.6
  },
  failed: {
    notes: [
      [523, 110],
      [415, 110],
      [330, 240]
    ],
    wave: 'pulse50',
    volume: 0.5
  },
  // A teammate wants to play a game.
  invite: {
    notes: [
      [1175, 70],
      [0, 30],
      [1175, 70],
      [1760, 200]
    ],
    wave: 'pulse25',
    volume: 0.6
  },
  // Two teammates start talking on the map.
  talk: {
    notes: [
      [880, 30],
      [0, 25],
      [1175, 40]
    ],
    wave: 'triangle',
    volume: 0.6
  },
  // Walking into a wall.
  bump: { notes: [[98, 70]], wave: 'pulse50', volume: 0.8 },
  // Mini-games.
  hit: { notes: [[1400, 25]], wave: 'pulse50', volume: 0.45 },
  point: {
    notes: [
      [1047, 55],
      [1568, 90]
    ],
    wave: 'pulse25',
    volume: 0.55
  },
  miss: {
    notes: [
      [262, 80],
      [196, 160]
    ],
    wave: 'pulse50',
    volume: 0.5
  },
  clear: {
    notes: [
      [1047, 45],
      [1319, 45],
      [1568, 45],
      [2093, 110]
    ],
    wave: 'pulse12',
    volume: 0.55
  },
  shoot: { notes: [[3000, 40]], wave: 'noise', volume: 0.25 },
  boom: { notes: [[700, 220]], wave: 'noise', volume: 0.5 },
  win: {
    notes: [
      [1047, 90],
      [1047, 90],
      [1047, 90],
      [1397, 300],
      [1568, 120],
      [2093, 360]
    ],
    wave: 'pulse25',
    volume: 0.6
  },
  lose: {
    notes: [
      [659, 140],
      [622, 140],
      [587, 140],
      [554, 380]
    ],
    wave: 'pulse50',
    volume: 0.5
  }
} satisfies Record<string, Sound>

export type SoundName = keyof typeof SOUNDS

const KEY = 'crew.sound'
const MASTER = 0.07
// Nothing plays right after the window opens, so loading a busy crew isn't a burst of jingles.
const WARMUP_MS = 2500
const started = performance.now()

let on = ((): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
})()

export const soundOn = (): boolean => on

export function setSoundOn(next: boolean): void {
  on = next
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off')
  } catch {
    // storage unavailable; the choice lasts until the app closes
  }
}

let audio: AudioContext | null = null
const waves = new Map<Wave, PeriodicWave>()
let noise: AudioBuffer | null = null
const lastPlayed = new Map<SoundName, number>()

// A pulse wave with the given duty cycle, from its Fourier series.
function pulse(ctx: AudioContext, duty: number): PeriodicWave {
  const n = 64
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  for (let k = 1; k < n; k++) {
    real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty)
    imag[k] = 0
  }
  return ctx.createPeriodicWave(real, imag)
}

function context(): AudioContext {
  if (!audio) {
    audio = new AudioContext()
    waves.set('pulse12', pulse(audio, 0.125))
    waves.set('pulse25', pulse(audio, 0.25))
    waves.set('pulse50', pulse(audio, 0.5))
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
    const data = noise.getChannelData(0)
    // Coarse steps, like the Game Boy's noise channel, rather than smooth white noise.
    let value = 0
    for (let i = 0; i < data.length; i++) {
      if (i % 8 === 0) value = Math.random() * 2 - 1
      data[i] = value
    }
  }
  if (audio.state === 'suspended') void audio.resume()
  return audio
}

export function play(name: SoundName): void {
  if (!on || document.hidden) return
  const now = performance.now()
  if (now - started < WARMUP_MS) return
  // The same sound twice in a blink (two agents finishing together) plays once.
  if (now - (lastPlayed.get(name) ?? 0) < 90) return
  lastPlayed.set(name, now)
  try {
    const ctx = context()
    // Checks (the #debug page) read which sounds played and whether audio is running.
    if (location.hash.includes('debug')) {
      const w = window as unknown as { __crewSounds?: { name: string; state: string }[] }
      ;(w.__crewSounds ??= []).push({ name, state: ctx.state })
    }
    const sound: Sound = SOUNDS[name]
    let t = ctx.currentTime + 0.01
    for (const [freq, ms] of sound.notes) {
      const len = ms / 1000
      if (freq > 0) {
        const gain = ctx.createGain()
        const level = MASTER * sound.volume
        gain.gain.setValueAtTime(0, t)
        gain.gain.linearRampToValueAtTime(level, t + 0.003)
        gain.gain.setValueAtTime(level, t + len * 0.6)
        gain.gain.exponentialRampToValueAtTime(0.0001, t + len)
        gain.connect(ctx.destination)
        if (sound.wave === 'noise') {
          const src = ctx.createBufferSource()
          src.buffer = noise
          src.loop = true
          src.playbackRate.value = freq / 1000
          src.connect(gain)
          src.start(t)
          src.stop(t + len + 0.02)
        } else {
          const osc = ctx.createOscillator()
          if (sound.wave === 'triangle') osc.type = 'triangle'
          else osc.setPeriodicWave(waves.get(sound.wave)!)
          osc.frequency.setValueAtTime(freq, t)
          osc.connect(gain)
          osc.start(t)
          osc.stop(t + len + 0.02)
        }
      }
      t += len
    }
  } catch {
    // No audio device: the app works the same, silently.
  }
}

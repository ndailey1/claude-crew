import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CEO_ID,
  type AgentSnapshot,
  type AwayState,
  type DemoAnswers,
  type DemoInfo,
  type LogEntry,
  type RateLimit,
  type TourState
} from '../../../shared/types'
import { ReviewPanel } from '../components/ReviewPanel'
import { errorText } from '../components/fmt'
import type { Palette } from '../world/palette'
import { paginate } from '../world/text'
import {
  COLOURS,
  GIT_BASH,
  SLOW,
  classify,
  commitMessage,
  type DemoWatch,
  type Failure
} from './demo'
import { contains, intersects, measure, useRects, useViewport, type Rect } from './geometry'
import { Spotlight } from './Spotlight'
import {
  STEPS,
  isExtra,
  resumeStep,
  stepIndex,
  type Choice,
  type Step,
  type TourCtx,
  type TourHost
} from './steps'
import './tour.css'

// The guided tour: the CEO (an AI teammate) walks around the office and explains the app in
// the map's Pokémon-style text box, while the spotlight shows what it's talking about. The
// middle of the tour is a hands-on demo: the user asks the CEO for a website, the CEO hands
// the job to a Web Designer, the user approves the Designer's request and opens the website.

const TYPE_MS = 22
const BOX_MAX_W = 760
// The CEO's box shows four lines a page (the map's own box shows two), so there's less to click
// through. It grows upward from the map's box, leaving the map's controls below uncovered.
const TOUR_LINES = 4
const TOUR_BOX_H = 110
const OK_KEYS = ['z', 'Z', 'Enter', ' ']
const MAIN_PATH = STEPS.filter((s) => !s.offPath)
const NO_LOG: LogEntry[] = []
// Escape asks before leaving: Enter (the first choice) leaves, Escape again stays.
const LEAVE_TEXT = 'Leave the tour? You can pick it up again from the ? menu any time.'
const LEAVE_CHOICES: Choice[] = [
  { label: 'Leave the tour', action: '@skip' },
  { label: 'Keep going', action: '@stay' }
]
// Steps that wait on the demo task; after this long the CEO offers a way out.
const WAITING = new Set(['demo-delegating', 'demo-working', 'demo-finishing'])
const SLOW_MS = 180_000
const SLOW_CHOICES = [
  { label: 'Keep waiting', action: '@wait' },
  { label: 'Skip the demo', action: '@skip-demo' }
]
const READ_ON = 'Click the box or press Enter to continue'

interface Props {
  crew: AgentSnapshot[]
  away: AwayState
  rateLimit: RateLimit | null
  selectedId: string | null
  palette: Palette
  host: TourHost
  saved: TourState
  // Pick up where the saved tour left off, instead of starting from the welcome.
  resume: boolean
  onClose: () => void
}

const stepOf = (id: string): Step => STEPS[Math.max(0, stepIndex(id))]

function nextOnPath(i: number): number {
  let j = i + 1
  while (j < STEPS.length && STEPS[j].offPath) j++
  return j
}

// The step a jump to `id` really lands on: steps that don't apply (e.g. Review without git)
// pass on to the next one.
function forward(id: string, c: TourCtx): string {
  let i = stepIndex(id)
  while (i >= 0 && i < STEPS.length && STEPS[i].skip?.(c)) i = nextOnPath(i)
  return STEPS[i]?.id ?? 'wrapup'
}

// Four-line pages for one paragraph, wrapped like text-wrap: balance so no page ends on a stray
// word. A paragraph whose last page would hold a lone line is wrapped a little narrower into one
// more line when that still reads well.
function pagesOf(paragraph: string, perLine: number): string[] {
  const count = (w: number): number =>
    paginate(paragraph, w, TOUR_LINES).join('\n').split('\n').length
  // The narrowest width (from `min`) that fits the paragraph in `lines` lines or fewer.
  const fit = (lines: number, min: number): number => {
    for (let w = min; w < perLine; w++) if (count(w) <= lines) return w
    return perLine
  }
  const lines = count(perLine)
  if (lines > TOUR_LINES && lines % TOUR_LINES === 1) {
    const w = fit(lines + 1, Math.ceil(perLine * 0.7))
    if (count(w) === lines + 1) return paginate(paragraph, w, TOUR_LINES)
  }
  return paginate(paragraph, fit(lines, Math.ceil(perLine * 0.6)), TOUR_LINES)
}

// Types the page out letter by letter; `instant` shows it all at once (Z while typing).
function Typed({
  text,
  instant,
  onTyped
}: {
  text: string
  instant: boolean
  onTyped: () => void
}): React.JSX.Element {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (instant) return
    const timer = setInterval(() => {
      setShown((n) => {
        if (n + 1 >= text.length) clearInterval(timer)
        return Math.min(n + 1, text.length)
      })
    }, TYPE_MS)
    return () => clearInterval(timer)
  }, [text, instant])
  const done = instant || shown >= text.length
  useEffect(() => {
    if (done) onTyped()
  }, [done, onTyped])
  const lines = (done ? text : text.slice(0, shown)).split('\n')
  return (
    <>
      {Array.from({ length: TOUR_LINES }, (_, i) => (
        <p key={i}>{lines[i] ?? ''}</p>
      ))}
    </>
  )
}

function DemoForm({
  initial,
  onSubmit
}: {
  initial: DemoAnswers | null
  onSubmit: (answers: DemoAnswers) => void
}): React.JSX.Element {
  const [name, setName] = useState(initial?.name ?? '')
  const [bio, setBio] = useState(initial?.bio ?? '')
  const known = COLOURS.find((c) => c.name === initial?.colour)
  const [colour, setColour] = useState(initial?.colour ?? COLOURS[4].name)
  const [custom, setCustom] = useState(known || !initial ? '' : initial.colour)
  const chosen = custom.trim() || colour
  return (
    <form
      className="tour-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSubmit({ name: name.trim(), bio: bio.trim(), colour: chosen })
      }}
    >
      <label>
        <span>YOUR NAME</span>
        <input
          autoFocus
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Sam Rivera"
        />
      </label>
      <label>
        <span>A ONE-LINE BIO</span>
        <input
          value={bio}
          maxLength={140}
          onChange={(e) => setBio(e.target.value)}
          placeholder="e.g. Baker, hiker and part-time cat whisperer."
        />
      </label>
      <div className="tour-field">
        <span>FAVOURITE COLOUR</span>
        <div className="tour-swatches" role="radiogroup" aria-label="Favourite colour">
          {COLOURS.map((c) => (
            <button
              key={c.name}
              type="button"
              role="radio"
              aria-checked={!custom.trim() && colour === c.name}
              aria-label={c.name}
              title={c.name}
              className={!custom.trim() && colour === c.name ? 'on' : ''}
              style={{ background: c.css }}
              onClick={() => {
                setColour(c.name)
                setCustom('')
              }}
            />
          ))}
          <input
            className="tour-custom"
            value={custom}
            maxLength={30}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="or type one"
            aria-label="Another colour"
          />
        </div>
      </div>
      <div className="tour-form-foot">
        <span className="tour-form-note">
          Your site will use <strong>{chosen}</strong>.
        </span>
        <button type="submit" className="tour-go" disabled={!name.trim()}>
          MAKE MY WEBSITE!
        </button>
      </div>
    </form>
  )
}

export function Tour({
  crew,
  away,
  rateLimit,
  selectedId,
  palette,
  host,
  saved,
  resume,
  onClose
}: Props): React.JSX.Element | null {
  const [demo, setDemo] = useState<DemoInfo | null>(saved.demo)
  const [answers, setAnswers] = useState<DemoAnswers | null>(saved.answers)
  const [failure, setFailure] = useState<Failure | null>(null)
  // A line the CEO says while the tour is busy (checking the account, hiring).
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // Escape was pressed: the CEO asks whether to leave, in place of the step's own text.
  const [leaving, setLeaving] = useState(false)
  // The demo task is the first one sent at or after this time.
  const [since, setSince] = useState(0)
  const [outcome, setOutcome] = useState<DemoWatch['outcome']>(null)
  const [committed, setCommitted] = useState(false)
  // null until a resumed tour has worked out where to pick up.
  const [cur, setCur] = useState<{ id: string; page: number } | null>(
    resume ? null : { id: 'welcome', page: 0 }
  )
  const [history, setHistory] = useState<string[]>([])
  // The demo was skipped, so its steps are off this tour's path.
  const [skippedDemo, setSkippedDemo] = useState(false)
  // "Finish here" was picked, so the steps after the essentials are off the path too.
  const [skippedExtras, setSkippedExtras] = useState(false)
  // A waiting step has taken a while: `${step}|${round}` once SLOW_MS have passed.
  const [slowKey, setSlowKey] = useState('')
  const [waitRound, setWaitRound] = useState(0)
  const [typedKey, setTypedKey] = useState('')
  const [instantKey, setInstantKey] = useState('')
  const [cursor, setCursor] = useState({ key: '', at: 0 })
  const viewport = useViewport()

  // ---- What the steps can see ----
  const demoAgent = (demo && crew.find((a) => a.agent.id === demo.agentId)) || null
  const ceo = crew.find((a) => a.agent.id === CEO_ID) ?? null
  const others = crew.filter((a) => a.agent.id !== demo?.agentId && a.agent.id !== CEO_ID)
  const sample = others.find((a) => a.agent.id === selectedId) ?? others[0] ?? null
  const [pickId, setPickId] = useState<string | null>(
    () =>
      (
        others.find((a) => a.agent.id === 'designer' && a.agent.id !== selectedId) ??
        others.find((a) => a.agent.id !== selectedId)
      )?.agent.id ?? null
  )
  const pick = others.find((a) => a.agent.id === pickId) ?? null
  const ctx: TourCtx = {
    crew,
    away,
    selectedId,
    demo,
    demoAgent,
    answers,
    failure,
    sample,
    pick
  }

  // ---- The demo, watched from the CEO's and the demo teammate's logs ----
  const ceoLog = ceo?.log ?? NO_LOG
  const ceoTaskAt = since ? ceoLog.findIndex((e) => e.kind === 'task' && e.ts >= since) : -1
  const sent = ceoTaskAt >= 0
  const delegated =
    sent &&
    ceoLog.slice(ceoTaskAt).some((e) => e.kind === 'tool_use' && e.name === 'mcp__crew__delegate')
  const log = demoAgent?.log ?? NO_LOG
  const taskAt = since ? log.findIndex((e) => e.kind === 'task' && e.ts >= since) : -1
  const started = taskAt >= 0
  // The CEO's turn is over once it stops running after taking the request. Without a
  // hand-over that is the end of the demo; a handed-over task that hasn't started is queued.
  const ceoDone = sent && !ceo?.agent.running
  const ended = started ? !demoAgent?.agent.running : ceoDone && !delegated
  const watch: DemoWatch = {
    sent,
    ceoDone,
    delegated,
    started,
    pending: !!demoAgent?.permission,
    outcome: ended ? outcome : null,
    committed
  }

  const step = cur ? stepOf(cur.id) : null

  // ---- Speech: the CEO's line, in four-line pages sized to the text box ----
  const targets = step?.target?.(ctx) ?? []
  const clickable = step?.clickable?.(ctx) ?? []
  const rects = useRects([...targets, ...clickable, '.cam-panel .gb-textbox'])
  const found = targets.map((_, i) => rects[i]).filter((r): r is Rect => !!r)
  const open = clickable.map((_, i) => rects[targets.length + i]).filter((r): r is Rect => !!r)
  const measuredBox = rects[targets.length + clickable.length] ?? null
  const fallbackW = Math.min(BOX_MAX_W, viewport.w - 32)
  let box: Rect = measuredBox ?? {
    x: (viewport.w - fallbackW) / 2,
    y: viewport.h - 110,
    w: fallbackW,
    h: 70
  }
  // Never cover what's being explained: the box moves to the top of the window instead. That's
  // decided on the map box's own footprint; the extra lines then grow upward over the map's edge.
  const focus = found[0]
  if (focus && intersects(focus, box) && !contains(focus, box)) box = { ...box, y: 64 }
  else box = { ...box, y: box.y + box.h - TOUR_BOX_H }
  box = { ...box, h: TOUR_BOX_H }

  const perLine = Math.max(18, Math.floor((box.w - 44) / 12))
  const slow = !!cur && slowKey === `${cur.id}|${waitRound}`
  const text = step ? (leaving ? LEAVE_TEXT : (busy ?? (slow ? SLOW : step.say(ctx)))) : ''
  // Each paragraph starts on a fresh page.
  const pages = text.split('\n').flatMap((p) => pagesOf(p, perLine))
  const page = Math.min(cur?.page ?? 0, pages.length - 1)
  const pageKey = `${cur?.id}|${page}|${pages[page]}`
  const typed = typedKey === pageKey
  const atEnd = page === pages.length - 1 && typed
  const waiting = !!step?.waitFor
  const canRead = !!step && !busy && (step.canRead ? step.canRead(ctx) : !waiting)
  const choices =
    step && atEnd
      ? leaving
        ? LEAVE_CHOICES
        : busy
          ? []
          : slow
            ? SLOW_CHOICES
            : (step.choices?.(ctx) ?? [])
      : []
  const at = cursor.key === pageKey ? Math.min(cursor.at, Math.max(0, choices.length - 1)) : 0
  const hint =
    step && atEnd
      ? leaving
        ? 'Enter = yes · Esc = no'
        : busy || slow
          ? null
          : (step.hint?.(ctx) ?? null)
      : null

  const onTyped = useCallback(() => setTypedKey(pageKey), [pageKey])

  // ---- Moving between steps ----
  // Hands-on and waiting steps move on by themselves once their condition is met (derived
  // during render, like any state that follows props).
  const waitTarget = step?.waitFor?.(ctx, watch) ?? null
  if (cur && step && waitTarget && !busy && (!step.afterRead || atEnd)) {
    setHistory([...history, cur.id])
    setCur({ id: forward(waitTarget, ctx), page: 0 })
  }

  // Latest values for callbacks, effects and the key handler.
  const ctxRef = useRef(ctx)
  const curRef = useRef(cur)
  const logRef = useRef({ log, taskAt, ceoLog, ceoTaskAt, started, rateLimit })
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined)
  useEffect(() => {
    ctxRef.current = ctx
    curRef.current = cur
    logRef.current = { log, taskAt, ceoLog, ceoTaskAt, started, rateLimit }
  })

  // ---- Resuming: work out the step once the website's state is known ----
  useEffect(() => {
    if (!resume) return
    let alive = true
    void window.api.tour.site().then((site) => {
      if (!alive) return
      const c = ctxRef.current
      const id = resumeStep(saved.step, c, site.exists)
      // A task still running is the demo's: watch it from where it started (the Designer's
      // task, or the CEO's own turn while it is still handing the request over).
      const lastTask = (log: LogEntry[]): number =>
        [...log].reverse().find((e) => e.kind === 'task')?.ts ?? 0
      if (id === 'demo-working') setSince(lastTask(c.demoAgent?.log ?? []))
      if (id === 'demo-delegating')
        setSince(lastTask(c.crew.find((a) => a.agent.id === CEO_ID)?.log ?? []))
      setCur({ id, page: 0 })
    })
    return () => {
      alive = false
    }
  }, [resume, saved.step])

  // `back`: return to the previous step instead of adding to the history.
  const go = (id: string, back = false): void => {
    setNote(null)
    const next = back ? id : forward(id, ctxRef.current)
    if (stepOf(next).section === 'demo') setSkippedDemo(false)
    if (isExtra(next)) setSkippedExtras(false)
    if (next === 'demo-send') {
      setSince(Date.now())
      setOutcome(null)
      setCommitted(false)
    }
    if (next === 'roster') {
      const c = ctxRef.current
      const list = c.crew.filter((a) => a.agent.id !== c.demo?.agentId && a.agent.id !== CEO_ID)
      setPickId(
        (
          list.find((a) => a.agent.id === 'designer' && a.agent.id !== c.selectedId) ??
          list.find((a) => a.agent.id !== c.selectedId)
        )?.agent.id ?? null
      )
    }
    const prev = curRef.current?.id
    if (back) setHistory((h) => h.slice(0, -1))
    else if (prev && prev !== next) setHistory((h) => [...h, prev])
    setCur({ id: next, page: 0 })
  }

  const end = (finished: boolean): void => {
    void window.api.tour.save(
      finished ? { done: true, step: null } : { done: true, step: curRef.current?.id ?? null }
    )
    host.guide(null)
    host.setView({ mode: 'map' })
    host.setTab('comms')
    // The demo's request went on Low; the Owner's own next one shouldn't.
    host.setEffort(CEO_ID, '')
    onClose()
  }

  // Checks the account, makes the folder and hires the Web Designer; then `then`.
  const prepare = async (then: string): Promise<void> => {
    setBusy('Checking your Claude account…')
    const account = await window.api.tour.account().catch((err) => ({
      ok: false as const,
      reason: 'start' as const,
      detail: errorText(err)
    }))
    if (!account.ok) {
      setBusy(null)
      const reason = GIT_BASH.test(account.detail ?? '') ? 'git' : account.reason
      setFailure({ reason, detail: account.detail, before: true })
      go('demo-failed')
      return
    }
    setBusy('Hiring your Web Designer and setting up their folder…')
    try {
      const info = await window.api.tour.prepareDemo()
      setDemo(info)
      setBusy(null)
      go(then)
    } catch (err) {
      setBusy(null)
      setFailure({ reason: 'setup', detail: errorText(err), before: true })
      go('demo-failed')
    }
  }

  const run = (action: string): void => {
    const c = ctxRef.current
    const id = curRef.current?.id ?? 'welcome'
    switch (action) {
      case '@next': {
        const s = stepOf(id)
        go(s.next ?? STEPS[nextOnPath(stepIndex(id))]?.id ?? 'wrapup')
        return
      }
      case '@skip':
        return end(false)
      case '@finish':
        return end(true)
      case '@finish-remove':
        if (c.demo) void window.api.removeAgent(c.demo.agentId).catch(() => undefined)
        return end(true)
      case '@skip-demo':
        setSkippedDemo(true)
        return go('approvals')
      case '@skip-extras':
        setSkippedExtras(true)
        return go('wrapup')
      case '@wait':
        setSlowKey('')
        setWaitRound((r) => r + 1)
        return
      case '@retry':
        if (!c.answers) return go('demo-form')
        void prepare('demo-send')
        return
      case '@open-site':
        window.api.tour
          .openSite()
          .then(() => go('demo-opened'))
          .catch((err) => setNote(errorText(err)))
        return
      case '@reveal-site':
        void window.api.tour.revealSite()
        return
      case '@get-git':
        void window.api.getGit()
        return
      case '@signin':
        window.api.signIn().catch((err) => setNote(errorText(err)))
        return
      case '@stay':
        return setLeaving(false)
      default:
        go(action)
    }
  }

  const advance = (): void => {
    if (!cur || !step) return
    if (!typed) return setInstantKey(pageKey)
    if (page < pages.length - 1) return setCur({ id: cur.id, page: page + 1 })
    if (choices.length) return run(choices[at].action)
    if (canRead) run('@next')
  }

  // (Spelled out, rather than a lookup in a list: the React Compiler's lint then treats go()
  // as render-time code and rejects its Date.now().)
  const back =
    history.length > 0 &&
    step &&
    (step.section !== 'demo' ||
      step.id === 'demo-form' ||
      step.id === 'demo-hired' ||
      step.id === 'demo-send')
      ? history[history.length - 1]
      : null
  const canBack = !!back && stepOf(back).section === step?.section

  // Entering a step: put the app in the right state, move the camera and remember progress.
  // A { room } camera walks the CEO's character there and follows it.
  const stepId = cur?.id ?? null
  useEffect(() => {
    if (!stepId) return
    const s = stepOf(stepId)
    const c = ctxRef.current
    s.enter?.(c, host)
    const cam = s.camera?.(c)
    if (cam && 'room' in cam) {
      host.guide(cam.room)
      host.setView({ mode: 'agent', id: CEO_ID })
    } else if (cam && 'follow' in cam) {
      host.guide(null)
      host.setView({ mode: 'agent', id: cam.follow })
    } else if (cam) {
      host.guide(null)
      host.setView({ mode: 'map' })
    }
    // Not done until it is finished or left: a tour cut short by a quit resumes on the next start.
    void window.api.tour.save({ step: stepId, done: false })
    // In a small window what the step talks about may be scrolled right out of sight (Profile's
    // lower cards): bring it in, last first, so the first stays in view when they all fit. One
    // already partly on screen stays put (a tall approval card keeps its buttons in view).
    const timer = setTimeout(() => {
      for (const sel of [...(s.target?.(ctxRef.current) ?? [])].reverse())
        if (!measure(sel)) document.querySelector(sel)?.scrollIntoView({ block: 'nearest' })
    }, 150)
    return () => clearTimeout(timer)
  }, [stepId, host])

  // A waiting step that drags on: after a few minutes the CEO offers to keep waiting or skip.
  useEffect(() => {
    if (!stepId || !WAITING.has(stepId)) return
    const timer = setTimeout(() => setSlowKey(`${stepId}|${waitRound}`), SLOW_MS)
    return () => clearTimeout(timer)
  }, [stepId, waitRound])

  // The demo ended: did it make the website? (index.html written during the Designer's task).
  // If the CEO's turn ended without a hand-over, that turn is what went wrong.
  useEffect(() => {
    if (!ended || outcome) return
    let alive = true
    const r = logRef.current
    const [entries, from, stage] = r.started
      ? ([r.log, r.taskAt, 'designer'] as const)
      : ([r.ceoLog, r.ceoTaskAt, 'ceo'] as const)
    const startedAt = entries[from]?.ts ?? 0
    void window.api.tour.site().then((site) => {
      if (!alive) return
      const result = classify(
        entries.slice(from),
        stage === 'designer' && site.exists && site.modified >= startedAt - 2000,
        r.rateLimit,
        stage
      )
      if (result === 'ok') setOutcome('ok')
      else {
        setFailure(result)
        setOutcome(result.reason)
      }
    })
    return () => {
      alive = false
    }
  }, [ended, outcome])

  // Waiting for the commit: Review & land shows it too, this just notices.
  const demoId = demo?.agentId
  useEffect(() => {
    if (stepId !== 'demo-commit' || !demoId) return
    const timer = setInterval(() => {
      window.api
        .review(demoId)
        .then((info) => {
          if (!info.files.some((f) => !f.committed)) setCommitted(true)
        })
        .catch(() => undefined)
    }, 1000)
    return () => clearInterval(timer)
  }, [stepId, demoId])

  // Keys: Z/Enter/Space read on and pick, arrows move in a menu, Escape asks to leave the tour,
  // and P (play mode) waits until the tour is over. Captured before the map's own handlers.
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent): void => {
      const t = e.target instanceof HTMLElement ? e.target : null
      const typing =
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        !!t?.isContentEditable
      const ours = !!t?.closest('.tour-layer')
      const stop = (): void => {
        e.preventDefault()
        e.stopPropagation()
      }
      // A field keeps its keys: Escape while typing in the form is the field's, not the tour's.
      if (typing) return
      if (e.key === 'Escape') {
        stop()
        // Only the tour hears it: Review & land's own Escape would close the dialog and move on.
        e.stopImmediatePropagation()
        // Not straight out: Escape asks first, and a second Escape answers no.
        if (!e.repeat) setLeaving((l) => !l)
        return
      }
      if (e.key === 'p' || e.key === 'P') return e.stopPropagation()
      if (choices.length && ['ArrowUp', 'ArrowDown', 'w', 's'].includes(e.key)) {
        stop()
        const delta = e.key === 'ArrowUp' || e.key === 'w' ? -1 : 1
        setCursor({ key: pageKey, at: (at + delta + choices.length) % choices.length })
        return
      }
      if (!OK_KEYS.includes(e.key)) return
      // Enter and Space on one of the app's own buttons press that button.
      if (t instanceof HTMLButtonElement && !ours && e.key !== 'z' && e.key !== 'Z') return
      const mine = !typed || page < pages.length - 1 || choices.length > 0 || canRead
      if (!mine) return
      stop()
      if (!e.repeat) advance()
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => keyRef.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  useEffect(() => {
    document.body.classList.add('tour-on')
    return () => document.body.classList.remove('tour-on')
  }, [])

  if (!cur || !step) return null

  const [s0, s1, s2, s3] = palette.shades
  // The steps this tour will actually visit: none that don't apply (Review without git), and
  // none of the demo's once it was skipped (or never done), so the counter never jumps.
  const demoOff = skippedDemo || (step.section === 'more' && !demo)
  const path = MAIN_PATH.filter(
    (s) =>
      !s.skip?.(ctx) &&
      !(demoOff && s.section === 'demo' && s.id !== 'demo-intro') &&
      !(skippedExtras && isExtra(s.id))
  )
  const pathAt = Math.max(
    0,
    path.findIndex((s) => s.id === cur.id) >= 0
      ? path.findIndex((s) => s.id === cur.id)
      : path.findIndex((s) => stepIndex(s.id) > stepIndex(cur.id)) - 1
  )
  const more = page < pages.length - 1 || (atEnd && canRead && !choices.length)
  // Nothing else to do on this page: say how to go on.
  const readOn = !busy && !hint && !note && typed && (more || choices.length > 0)
  const blur = (e: React.MouseEvent<HTMLButtonElement>): void => e.currentTarget.blur()

  return createPortal(
    <div
      className="tour-layer"
      data-step={cur.id}
      data-page={`${page + 1}/${pages.length}`}
      data-ready={atEnd ? 'yes' : 'no'}
      style={{ '--gb0': s0, '--gb1': s1, '--gb2': s2, '--gb3': s3 } as React.CSSProperties}
    >
      <Spotlight targets={found} clickable={open} />
      <div className="tour-speech" style={{ left: box.x, top: box.y, width: box.w }}>
        {step.form && !busy && (
          <div className="tour-form-wrap" style={leaving ? { visibility: 'hidden' } : undefined}>
            <DemoForm
              initial={answers}
              onSubmit={(a) => {
                setAnswers(a)
                void window.api.tour.save({ answers: a })
                void prepare('demo-hired')
              }}
            />
          </div>
        )}
        {choices.length > 0 && (
          <div className="gb-menu tour-menu" role="menu">
            {choices.map((c, i) => (
              <button
                key={c.label}
                role="menuitem"
                className={i === at ? 'selected' : ''}
                // The leave prompt keeps Enter = yes: a pointer resting where the menu appears
                // must not move its cursor (a click still picks either).
                onMouseEnter={() => !leaving && setCursor({ key: pageKey, at: i })}
                onClick={(e) => {
                  blur(e)
                  run(c.action)
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
        <div className="tour-bar">
          <div className="tour-bar-inner">
            <span className="tour-name">CEO</span>
            {(note || hint) && (
              <span className={`tour-hint ${note ? 'bad' : ''}`}>{note ?? `▶ ${hint}`}</span>
            )}
            {readOn && (
              <span className="tour-hint quiet">
                {choices.length ? 'Pick an option, or use the arrow keys and Enter' : READ_ON}
              </span>
            )}
            <span className="tour-spacer" />
            <span className="tour-progress" title={step.title}>
              {step.title} · {pathAt + 1}/{path.length}
            </span>
            {canBack && (
              <button
                onClick={(e) => {
                  blur(e)
                  if (back) go(back, true)
                }}
              >
                Back
              </button>
            )}
            {step.section === 'demo' && cur.id !== 'demo-intro' && (
              <button
                onClick={(e) => {
                  blur(e)
                  run('@skip-demo')
                }}
              >
                Skip demo
              </button>
            )}
            <button
              onClick={(e) => {
                blur(e)
                end(false)
              }}
              title="You can take the tour again from the ? menu (Esc)"
            >
              Skip tour
            </button>
          </div>
        </div>
        <div
          className="gb-textbox tour-box"
          aria-live="polite"
          onClick={() => {
            if (!choices.length) advance()
          }}
        >
          <Typed
            key={pageKey}
            text={pages[page]}
            instant={instantKey === pageKey}
            onTyped={onTyped}
          />
          {more && typed && <span className="gb-more" />}
        </div>
      </div>
      {step.review && demo && (
        <ReviewPanel
          agentId={demo.agentId}
          agentName={demoAgent?.agent.name ?? 'Web Designer'}
          hasRepo
          busy={!!demoAgent?.agent.running}
          initialMessage={commitMessage(answers)}
          onClose={() => run('@next')}
        />
      )}
    </div>,
    document.body
  )
}

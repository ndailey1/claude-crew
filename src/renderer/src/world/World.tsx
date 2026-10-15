import { useEffect, useRef, useState } from 'react'
import type { AgentInfo, PermissionDecision, PermissionRequest } from '../../../shared/types'
import { WorldEngine, type View, type WorldAction } from './engine'
import { ROOMS, room, type RoomId } from './office'
import { PALETTES } from './palette'

const PALETTE_KEY = 'crew.palette'
const VIEW_KEY = 'crew.view'
const LINE_CHARS = 26

function toolLabel(tool = 'TOOL'): string {
  return (tool.startsWith('mcp__') ? tool.split('__').pop()! : tool).toUpperCase()
}

function shorten(summary?: string): string {
  if (!summary) return ''
  const line = summary.split('\n')[0].trim()
  const isPath = /^[~/]/.test(line) && !line.includes(' ')
  const text = isPath ? line.split('/').filter(Boolean).pop()! : line
  return text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS - 3)}...` : text
}

function dialogue(agent: AgentInfo, action: WorldAction): string {
  const name = agent.name.toUpperCase()
  switch (action.kind) {
    case 'idle':
      return `${name} is waiting\nfor orders.`
    case 'think':
      return `${name} is thinking...`
    case 'tool':
      return `${name} used ${toolLabel(action.tool)}!\n${shorten(action.summary)}`
    case 'approval':
      return `${name} wants to use\n${toolLabel(action.tool)}! Allow it?`
    case 'done':
      return `${name} finished\nthe task!`
    case 'failed':
      return `${name} fainted!\nThe task failed.`
    case 'arrive':
      return `${name} joined\n${room(agent.team).name.toUpperCase()}!`
    case 'leave':
      return `${name} clocked out.\nSee you later!`
  }
}

function loadView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'follow' ? { mode: 'follow' } : { mode: 'map' }
  } catch {
    return { mode: 'map' }
  }
}

function loadPalette(): number {
  try {
    const i = Number(localStorage.getItem(PALETTE_KEY))
    return Number.isInteger(i) && i >= 0 && i < PALETTES.length ? i : 0
  } catch {
    return 0
  }
}

interface Props {
  agents: AgentInfo[]
  permission: PermissionRequest | null
  onDecide: (decision: PermissionDecision) => void
}

function TypedText({ text, showMore }: { text: string; showMore: boolean }): React.JSX.Element {
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => {
      setShown((n) => {
        if (n >= text.length) clearInterval(timer)
        return Math.min(n + 1, text.length)
      })
    }, 28)
    return () => clearInterval(timer)
  }, [text])

  const [line1, line2 = ''] = text.slice(0, shown).split('\n')
  return (
    <div className="gb-textbox" aria-live="polite">
      <p>{line1}</p>
      <p>{line2}</p>
      {showMore && shown >= text.length && <span className="gb-more" />}
    </div>
  )
}

function YesNoMenu({ onDecide }: { onDecide: (d: PermissionDecision) => void }): React.JSX.Element {
  const [cursor, setCursor] = useState<0 | 1>(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        setCursor((c) => (c === 0 ? 1 : 0))
      } else if (e.key === 'Enter' || e.key === 'z') {
        e.preventDefault()
        onDecide(cursor === 0 ? 'allow' : 'deny')
      } else if (e.key === 'x' || e.key === 'Escape') {
        onDecide('deny')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cursor, onDecide])

  return (
    <div className="gb-menu" role="menu">
      {(['YES', 'NO'] as const).map((label, i) => (
        <button
          key={label}
          role="menuitem"
          className={cursor === i ? 'selected' : ''}
          onMouseEnter={() => setCursor(i as 0 | 1)}
          onClick={() => onDecide(i === 0 ? 'allow' : 'deny')}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function World({ agents, permission, onDecide }: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<WorldEngine | null>(null)
  const [message, setMessage] = useState('')
  const [paletteIdx, setPaletteIdx] = useState(loadPalette)
  const [view, setView] = useState<View>(loadView)
  const [shownRoom, setShownRoom] = useState<RoomId | null>(null)
  const palette = PALETTES[paletteIdx]

  useEffect(() => {
    const engine = new WorldEngine(
      canvasRef.current!,
      (agent, action) => setMessage(dialogue(agent, action)),
      setShownRoom
    )
    engineRef.current = engine
    engine.start()
    if (location.hash.includes('debug')) Object.assign(window, { __crewWorld: engine })
    return () => engine.stop()
  }, [])

  useEffect(() => {
    engineRef.current?.sync(agents)
  }, [agents])

  useEffect(() => {
    engineRef.current?.setPalette(palette)
    try {
      localStorage.setItem(PALETTE_KEY, String(paletteIdx))
    } catch {
      // storage unavailable; palette just won't persist
    }
  }, [palette, paletteIdx])

  useEffect(() => {
    engineRef.current?.setView(view)
    try {
      if (view.mode !== 'room') localStorage.setItem(VIEW_KEY, view.mode)
    } catch {
      // storage unavailable; view just won't persist
    }
  }, [view])

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    if (view.mode !== 'map') return setView({ mode: 'map' })
    const rect = e.currentTarget.getBoundingClientRect()
    const target = engineRef.current?.roomAtPoint(
      (e.clientX - rect.left) / rect.width,
      (e.clientY - rect.top) / rect.height
    )
    if (target) setView({ mode: 'room', room: target })
  }

  const running = agents.some((a) => a.running)
  const [s0, s1, s2, s3] = palette.shades

  return (
    <div className="gb-shell">
      <div className="gb-bezel">
        <div className="gb-power">
          <span className={`gb-led ${running ? 'on' : ''}`} />
          {running ? 'WORKING' : 'POWER'}
        </div>
        <div
          className="gb-screen"
          style={
            {
              '--gb0': s0,
              '--gb1': s1,
              '--gb2': s2,
              '--gb3': s3
            } as React.CSSProperties
          }
        >
          <canvas
            ref={canvasRef}
            className={`gb-canvas ${view.mode === 'map' ? 'zoomable' : ''}`}
            onClick={onCanvasClick}
            title={
              view.mode === 'map' ? 'Click a room to zoom in' : 'Click to see the whole office'
            }
          />
          <div className="gb-labels">
            {shownRoom === null
              ? ROOMS.filter((r) => r.name).map((r) => (
                  <span
                    key={r.id}
                    className="gb-label"
                    style={{ left: `${(r.cx / 3) * 100}%`, top: `${(r.cy / 3) * 100}%` }}
                  >
                    {r.name}
                  </span>
                ))
              : view.mode !== 'map' && (
                  <span className="gb-label" style={{ left: 0, top: 0 }}>
                    {room(shownRoom).name}
                    {view.mode === 'follow' ? ' · follow' : ''}
                  </span>
                )}
          </div>
          {permission && <YesNoMenu key={permission.id} onDecide={onDecide} />}
          <TypedText key={message} text={message} showMore={!permission} />
        </div>
      </div>
      <div className="gb-footer">
        <span className="gb-brand">Claude Crew</span>
        <button
          className="gb-select"
          onClick={() => setView(view.mode === 'map' ? { mode: 'follow' } : { mode: 'map' })}
          title="Toggle between the whole office and following the active agent"
        >
          START · {view.mode === 'map' ? 'Map' : view.mode === 'follow' ? 'Follow' : 'Room'}
        </button>
        <button
          className="gb-select"
          onClick={() => setPaletteIdx((i) => (i + 1) % PALETTES.length)}
          title="Change palette"
        >
          SELECT · {palette.name}
        </button>
      </div>
    </div>
  )
}

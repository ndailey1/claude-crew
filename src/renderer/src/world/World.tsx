import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AgentInfo, PermissionDecision } from '../../../shared/types'
import { WorldEngine, type View, type WorldAction } from './engine'
import { ROOMS, room, type RoomId } from './office'
import type { Palette } from './palette'

const VIEW_KEY = 'crew.view'
const LINE_CHARS = 30
const TEXTBOX_SPACE = 80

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
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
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

interface Props {
  agents: AgentInfo[]
  selectedId: string | null
  onSelect: (id: string) => void
  approvalId: string | null
  onDecide: (decision: PermissionDecision) => void
  palette: Palette
  onCyclePalette: () => void
}

export function World({
  agents,
  selectedId,
  onSelect,
  approvalId,
  onDecide,
  palette,
  onCyclePalette
}: Props): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<WorldEngine | null>(null)
  const [message, setMessage] = useState('')
  const [view, setView] = useState<View>(loadView)
  const [shownRoom, setShownRoom] = useState<RoomId | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hovering, setHovering] = useState(false)

  useLayoutEffect(() => {
    const engine = new WorldEngine(
      canvasRef.current!,
      (agent, action) => setMessage(dialogue(agent, action)),
      setShownRoom
    )
    engineRef.current = engine
    engine.start()
    if (location.hash.includes('debug')) Object.assign(window, { __crewWorld: engine })

    const stage = stageRef.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize(engine.resize(width, height - TEXTBOX_SPACE))
    })
    observer.observe(stage)
    return () => {
      observer.disconnect()
      engine.stop()
    }
  }, [])

  useEffect(() => {
    engineRef.current?.sync(agents)
  }, [agents])

  useEffect(() => {
    engineRef.current?.setPalette(palette)
  }, [palette])

  useEffect(() => {
    engineRef.current?.setSelected(selectedId)
  }, [selectedId])

  useEffect(() => {
    engineRef.current?.setView(view)
    try {
      if (view.mode !== 'room') localStorage.setItem(VIEW_KEY, view.mode)
    } catch {
      // storage unavailable; view just won't persist
    }
  }, [view])

  const pointer = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height]
  }

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const hit = engineRef.current?.characterAt(...pointer(e)) ?? null
    engineRef.current?.setHovered(hit?.id ?? null)
    setHovering(!!hit)
  }

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const engine = engineRef.current
    if (!engine) return
    const [fx, fy] = pointer(e)
    const hit = engine.characterAt(fx, fy)
    if (hit) return onSelect(hit.parentId ?? hit.id)
    if (view.mode !== 'map') return setView({ mode: 'map' })
    const target = engine.roomAtPoint(fx, fy)
    if (target) setView({ mode: 'room', room: target })
  }

  const [s0, s1, s2, s3] = palette.shades
  const working = agents.filter((a) => a.running).length

  return (
    <section className="panel cam-panel">
      <header className="panel-head">
        <span>
          CAM · {shownRoom ? room(shownRoom).name : 'Office'}
          {view.mode === 'follow' ? ' · follow' : ''}
        </span>
        <span className={`live ${working ? 'on' : ''}`}>
          {working ? `${working} working` : 'live'}
        </span>
      </header>

      <div className="cam-stage" ref={stageRef}>
        <div
          className="cam-unit"
          style={
            {
              width: size.width,
              '--gb0': s0,
              '--gb1': s1,
              '--gb2': s2,
              '--gb3': s3
            } as React.CSSProperties
          }
        >
          <div className="cam-screen" style={{ width: size.width, height: size.height }}>
            <canvas
              ref={canvasRef}
              className={`cam-canvas ${hovering ? 'pick' : view.mode === 'map' ? 'zoomable' : ''}`}
              style={{ width: size.width, height: size.height }}
              onClick={onClick}
              onMouseMove={onMove}
              onMouseLeave={() => {
                engineRef.current?.setHovered(null)
                setHovering(false)
              }}
            />
            {shownRoom === null && (
              <div className="cam-labels">
                {ROOMS.filter((r) => r.name).map((r) => (
                  <span
                    key={r.id}
                    className="cam-label"
                    style={{ left: `${(r.cx / 3) * 100}%`, top: `${(r.cy / 3) * 100}%` }}
                  >
                    {r.name}
                  </span>
                ))}
              </div>
            )}
            {approvalId && <YesNoMenu key={approvalId} onDecide={onDecide} />}
          </div>
          <TypedText key={message} text={message} showMore={!approvalId && !!message} />
        </div>
      </div>

      <footer className="panel-foot">
        <div className="seg">
          <button
            className={view.mode === 'map' ? 'on' : ''}
            onClick={() => setView({ mode: 'map' })}
          >
            Map
          </button>
          <button
            className={view.mode === 'follow' ? 'on' : ''}
            onClick={() => setView({ mode: 'follow' })}
          >
            Follow
          </button>
        </div>
        <span className="hint">Click a crew member to talk · click a room to zoom</span>
        <button onClick={onCyclePalette} title="Change palette">
          Palette · {palette.name}
        </button>
      </footer>
    </section>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { layoutProblem, overlaps } from '../../../shared/layout'
import {
  MIN_ROOM,
  REQUIRED_ROOMS,
  TEAMS,
  type OfficeLayout,
  type RoomSpec
} from '../../../shared/types'
import type { WorldEngine } from './engine'
import { overlayOpen, typingIn } from './keys'

// Which sides of a room a drag pulls; none of them moves the whole room.
interface Edges {
  l: boolean
  r: boolean
  t: boolean
  b: boolean
}

interface Drag {
  edges: Edges | null
  id: string
  startX: number
  startY: number
  orig: RoomSpec
  // The layout before the drag, to go back to (a bad drop) or to undo to.
  from: OfficeLayout
}

// The sides of a room a point (in tiles) is on: its outer band, never more than a third of it.
function edgesAt(r: RoomSpec, x: number, y: number): Edges | null {
  const gx = Math.min(0.6, r.w / 3)
  const gy = Math.min(0.6, r.h / 3)
  const e = {
    l: x < r.x + gx,
    r: x >= r.x + r.w - gx,
    t: y < r.y + gy,
    b: y >= r.y + r.h - gy
  }
  return e.l || e.r || e.t || e.b ? e : null
}

const cursorOf = (e: Edges | null): string =>
  !e
    ? 'move'
    : (e.l && e.t) || (e.r && e.b)
      ? 'nwse-resize'
      : (e.l && e.b) || (e.r && e.t)
        ? 'nesw-resize'
        : e.l || e.r
          ? 'ew-resize'
          : 'ns-resize'

// A room dropped within this many tiles of another sticks flush to it, so they share a door.
const SNAP = 2

// The shortest shift along one axis that puts the room flush against a neighbour it runs
// alongside (or pushes it back out of one it slightly overlaps); 0 when nothing is that near.
function snap(room: RoomSpec, others: RoomSpec[], axis: 'x' | 'y'): number {
  const [size, cross, crossSize] =
    axis === 'x' ? (['w', 'y', 'h'] as const) : (['h', 'x', 'w'] as const)
  let best = 0
  for (const o of others) {
    if (room[cross] >= o[cross] + o[crossSize] || o[cross] >= room[cross] + room[crossSize])
      continue
    for (const d of [o[axis] - (room[axis] + room[size]), o[axis] + o[size] - room[axis]])
      if (
        d &&
        Math.abs(d) <= SNAP &&
        room[axis] + d >= 0 &&
        (!best || Math.abs(d) < Math.abs(best))
      )
        best = d
  }
  return best
}

// A moved room, stuck to its neighbours where that leaves it clear of every other room.
function snapped(room: RoomSpec, others: RoomSpec[]): RoomSpec {
  const x = { ...room, x: room.x + snap(room, others, 'x') }
  const xy = { ...x, y: x.y + snap(x, others, 'y') }
  return (
    [xy, x, { ...room, y: room.y + snap(room, others, 'y') }].find(
      (r) => !others.some((o) => overlaps(r, o))
    ) ?? room
  )
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
}

interface Props {
  engine: WorldEngine
  layout: OfficeLayout
  onDone: () => void
  // Whether the draft differs from the saved layout (so leaving Build mode can ask first).
  onDirty?: (dirty: boolean) => void
}

const KIND_LABEL: Record<RoomSpec['kind'], string> = {
  team: 'Department commons',
  office: 'Manager office',
  hangout: 'Hangout',
  lobby: 'Lobby',
  ceo: 'CEO office',
  briefing: 'Briefing room',
  hall: 'Hall'
}

export function BuildEditor({ engine, layout, onDone, onDirty }: Props): React.JSX.Element {
  const [draft, setDraft] = useState<OfficeLayout>(layout)
  const [selected, setSelected] = useState<string | null>(null)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  // Layouts to step back to and forward to again, nearest last and first.
  const [past, setPast] = useState<OfficeLayout[]>([])
  const [future, setFuture] = useState<OfficeLayout[]>([])
  // The room whose name is being typed, so a whole new name is one step to undo.
  const renaming = useRef<string | null>(null)
  const drag = useRef<Drag | null>(null)
  const draftRef = useRef(draft)
  const selectedRef = useRef(selected)
  const dirty = JSON.stringify(draft) !== JSON.stringify(layout)

  useEffect(() => {
    draftRef.current = draft
    selectedRef.current = selected
  }, [draft, selected])

  useEffect(() => {
    onDirty?.(dirty)
    return () => onDirty?.(false)
  }, [dirty, onDirty])

  useEffect(() => {
    engine.setBuild({ rooms: draft.rooms, selected, invalid })
  }, [engine, draft, selected, invalid])

  useEffect(() => () => engine.setBuild(null), [engine])

  // Shows a layout: the office re-renders immediately; saving persists it.
  const show = useCallback(
    (next: OfficeLayout): void => {
      draftRef.current = next
      setDraft(next)
      setInvalid(null)
      setStatus(null)
      engine.setLayout(next)
    },
    [engine]
  )

  // Applies a change, remembering the layout it replaces (`from`) for Undo.
  const apply = useCallback(
    (next: OfficeLayout, from = draftRef.current, rename: string | null = null): void => {
      if (!rename || rename !== renaming.current) setPast((p) => [...p, from])
      renaming.current = rename
      setFuture([])
      show(next)
    },
    [show]
  )

  const undo = useCallback((): void => {
    if (!past.length) return
    renaming.current = null
    setFuture([draftRef.current, ...future])
    setPast(past.slice(0, -1))
    show(past[past.length - 1])
  }, [past, future, show])

  const redo = useCallback((): void => {
    if (!future.length) return
    renaming.current = null
    setPast([...past, draftRef.current])
    setFuture(future.slice(1))
    show(future[0])
  }, [past, future, show])

  useEffect(() => {
    const canvas = engine.canvas
    // The point under the mouse, in tiles (not rounded).
    const point = (e: MouseEvent): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect()
      return engine.tileAt(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height
      )
    }
    const roomAt = (x: number, y: number): RoomSpec | undefined =>
      draftRef.current.rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
    const onDown = (e: MouseEvent): void => {
      const { x, y } = point(e)
      const room = roomAt(x, y)
      setSelected(room?.id ?? null)
      if (!room) return
      drag.current = {
        // The selected room's sides resize it (its handles show where); anything else moves.
        edges: room.id === selectedRef.current ? edgesAt(room, x, y) : null,
        id: room.id,
        startX: Math.floor(x),
        startY: Math.floor(y),
        orig: room,
        from: draftRef.current
      }
      e.preventDefault()
    }
    const onMove = (e: MouseEvent): void => {
      const d = drag.current
      const { x, y } = point(e)
      if (!d) {
        const room = roomAt(x, y)
        canvas.style.cursor = !room
          ? 'default'
          : cursorOf(room.id === selectedRef.current ? edgesAt(room, x, y) : null)
        return
      }
      const dx = Math.floor(x) - d.startX
      const dy = Math.floor(y) - d.startY
      const { orig, edges } = d
      const min = MIN_ROOM[orig.kind]
      let moved: RoomSpec
      if (edges) {
        // A left or top side moves the room's corner with it; the far side stays put.
        const left = edges.l ? Math.max(-orig.x, Math.min(dx, orig.w - min.w)) : 0
        const top = edges.t ? Math.max(-orig.y, Math.min(dy, orig.h - min.h)) : 0
        moved = {
          ...orig,
          x: orig.x + left,
          y: orig.y + top,
          w: edges.r ? Math.max(min.w, orig.w + dx) : orig.w - left,
          h: edges.b ? Math.max(min.h, orig.h + dy) : orig.h - top
        }
      } else {
        moved = { ...orig, x: Math.max(0, orig.x + dx), y: Math.max(0, orig.y + dy) }
        // Alt drops the room exactly where it is let go.
        if (!e.altKey)
          moved = snapped(
            moved,
            d.from.rooms.filter((r) => r.id !== d.id)
          )
      }
      const next = { rooms: d.from.rooms.map((r) => (r.id === d.id ? moved : r)) }
      draftRef.current = next
      setDraft(next)
      setInvalid(layoutProblem(next))
    }
    const onUp = (): void => {
      const d = drag.current
      if (!d) return
      drag.current = null
      const current = draftRef.current
      const problem = layoutProblem(current)
      if (problem) {
        show(d.from)
        setStatus(problem)
      } else if (JSON.stringify(current) !== JSON.stringify(d.from)) apply(current, d.from)
      else setInvalid(null)
    }
    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      canvas.style.cursor = ''
    }
  }, [engine, apply, show])

  // Keys: Cmd/Ctrl+Z undoes and Shift+Cmd/Ctrl+Z (or Ctrl+Y) redoes; the arrows move the
  // selected room a tile, and with Shift make it a tile bigger or smaller.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (overlayOpen() || drag.current) return
      // A field outside the build panel (the composer, say) keeps its own keys.
      const field = typingIn(e.target)
      if (field && !(e.target as HTMLElement).closest('.build-panel')) return
      const key = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && (key === 'z' || key === 'y')) {
        e.preventDefault()
        if (key === 'y' || e.shiftKey) redo()
        else undo()
        return
      }
      const step = ARROWS[e.key]
      const room = draftRef.current.rooms.find((r) => r.id === selectedRef.current)
      if (!step || !room || field || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      const [dx, dy] = step
      const moved = e.shiftKey
        ? { ...room, w: room.w + dx, h: room.h + dy }
        : { ...room, x: room.x + dx, y: room.y + dy }
      const next = { rooms: draftRef.current.rooms.map((r) => (r.id === room.id ? moved : r)) }
      const problem = layoutProblem(next)
      if (problem) setStatus(problem)
      else apply(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [apply, undo, redo])

  const room = draft.rooms.find((r) => r.id === selected) ?? null
  const bottom = Math.max(...draft.rooms.map((r) => r.y + r.h))
  // New rooms go flush under the lowest room, so they're connected by a door straight away.
  const lowest = draft.rooms.find((r) => r.y + r.h === bottom)
  const missingTeams = TEAMS.filter((t) => !draft.rooms.some((r) => r.id === t.id))

  const addRoom = (spec: Omit<RoomSpec, 'x' | 'y'>): void => {
    const next = { rooms: [...draft.rooms, { ...spec, x: lowest?.x ?? 0, y: bottom }] }
    apply(next)
    setSelected(spec.id)
  }

  const save = async (): Promise<void> => {
    try {
      await window.api.setLayout(draft)
      setStatus('Layout saved')
    } catch (err) {
      setStatus((err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, ''))
    }
  }

  return (
    <div className="build-panel" onMouseDown={(e) => e.stopPropagation()}>
      <div className="build-title">Build mode</div>
      <p className="hint">
        Drag a room to move it; it sticks to rooms it is dropped next to (hold Alt to place it
        freely). Drag a selected room&apos;s sides or corners to resize it. Arrow keys move the
        selected room, Shift+arrows resize it. Saving a hand-made layout stops auto-arranging when
        the roster changes.
      </p>

      {room ? (
        <div className="build-room">
          <label>
            Name
            <input
              value={room.name}
              maxLength={24}
              onChange={(e) =>
                apply(
                  {
                    rooms: draft.rooms.map((r) =>
                      r.id === room.id ? { ...r, name: e.target.value } : r
                    )
                  },
                  draft,
                  room.id
                )
              }
            />
          </label>
          <div className="build-meta">
            {KIND_LABEL[room.kind]} · {room.w}×{room.h} · min {MIN_ROOM[room.kind].w}×
            {MIN_ROOM[room.kind].h}
          </div>
          {!REQUIRED_ROOMS.includes(room.kind) && (
            <button
              className="danger"
              onClick={() => {
                apply({ rooms: draft.rooms.filter((r) => r.id !== room.id) })
                setSelected(null)
              }}
            >
              Delete room
            </button>
          )}
        </div>
      ) : (
        <p className="hint">Click a room to select it.</p>
      )}

      <div className="build-add">
        <button
          onClick={() =>
            addRoom({
              id: `hall-${Date.now().toString(36)}`,
              name: 'Hall',
              kind: 'hall',
              w: 10,
              h: 3
            })
          }
        >
          + Hall
        </button>
        {missingTeams.map((t) => (
          <button
            key={t.id}
            onClick={() => addRoom({ id: t.id, name: t.name, kind: 'team', w: 12, h: 8 })}
          >
            + {t.name}
          </button>
        ))}
      </div>

      {(invalid || status) && <div className="build-status">{invalid ?? status}</div>}

      <div className="build-actions">
        <button disabled={!past.length} onClick={undo} title="Undo the last change (Cmd/Ctrl+Z)">
          Undo
        </button>
        <button
          disabled={!future.length}
          onClick={redo}
          title="Redo the change you undid (Shift+Cmd/Ctrl+Z)"
        >
          Redo
        </button>
      </div>
      <div className="build-actions">
        <button
          onClick={() => {
            if (
              (!layout.auto || dirty) &&
              !confirm(
                'Replace your hand-made layout with an automatic one? The office is then ' +
                  'rearranged by itself whenever the crew changes.'
              )
            )
              return
            void window.api.setLayout(null)
            onDone()
          }}
          title="Rebuild the office from the roster and keep it in sync automatically"
        >
          Auto-arrange
        </button>
        <button disabled={!dirty} onClick={() => apply(layout)}>
          Discard
        </button>
        <button className="primary" disabled={!dirty} onClick={() => void save()}>
          Save
        </button>
      </div>
    </div>
  )
}

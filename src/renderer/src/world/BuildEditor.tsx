import { useCallback, useEffect, useRef, useState } from 'react'
import { layoutProblem } from '../../../shared/layout'
import {
  MIN_ROOM,
  REQUIRED_ROOMS,
  TEAMS,
  type OfficeLayout,
  type RoomSpec
} from '../../../shared/types'
import type { WorldEngine } from './engine'

interface Drag {
  mode: 'move' | 'resize'
  id: string
  startX: number
  startY: number
  orig: RoomSpec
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
  const drag = useRef<Drag | null>(null)
  const draftRef = useRef(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(layout)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  useEffect(() => {
    onDirty?.(dirty)
    return () => onDirty?.(false)
  }, [dirty, onDirty])

  useEffect(() => {
    engine.setBuild({ rooms: draft.rooms, selected, invalid: !!invalid })
  }, [engine, draft, selected, invalid])

  useEffect(() => () => engine.setBuild(null), [engine])

  // Applies a committed draft: the office re-renders immediately; saving persists it.
  const apply = useCallback(
    (next: OfficeLayout): void => {
      setDraft(next)
      setInvalid(null)
      setStatus(null)
      engine.setLayout(next)
    },
    [engine]
  )

  useEffect(() => {
    const canvas = engine.canvas
    const tile = (e: MouseEvent): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect()
      const t = engine.tileAt(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height
      )
      return { x: Math.floor(t.x), y: Math.floor(t.y) }
    }
    const onDown = (e: MouseEvent): void => {
      const { x, y } = tile(e)
      const room = draftRef.current.rooms.find(
        (r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
      )
      setSelected(room?.id ?? null)
      if (!room) return
      const corner = x >= room.x + room.w - 1 && y >= room.y + room.h - 1
      drag.current = {
        mode: corner ? 'resize' : 'move',
        id: room.id,
        startX: x,
        startY: y,
        orig: room
      }
      e.preventDefault()
    }
    const onMove = (e: MouseEvent): void => {
      const d = drag.current
      if (!d) return
      const { x, y } = tile(e)
      const dx = x - d.startX
      const dy = y - d.startY
      const min = MIN_ROOM[d.orig.kind]
      const moved: RoomSpec =
        d.mode === 'move'
          ? { ...d.orig, x: Math.max(0, d.orig.x + dx), y: Math.max(0, d.orig.y + dy) }
          : { ...d.orig, w: Math.max(min.w, d.orig.w + dx), h: Math.max(min.h, d.orig.h + dy) }
      const next = { rooms: draftRef.current.rooms.map((r) => (r.id === d.id ? moved : r)) }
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
        const reverted = { rooms: current.rooms.map((r) => (r.id === d.id ? d.orig : r)) }
        draftRef.current = reverted
        setDraft(reverted)
        setInvalid(null)
        setStatus(problem)
      } else apply(current)
    }
    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [engine, apply])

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
        Drag a room to move it · drag its corner to resize. Saving a hand-made layout stops
        auto-arranging when the roster changes.
      </p>

      {room ? (
        <div className="build-room">
          <label>
            Name
            <input
              value={room.name}
              maxLength={24}
              onChange={(e) =>
                apply({
                  rooms: draft.rooms.map((r) =>
                    r.id === room.id ? { ...r, name: e.target.value } : r
                  )
                })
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

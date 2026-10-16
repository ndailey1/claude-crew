import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCrew } from './useCrew'
import { CrewList } from './components/CrewList'
import { Comms } from './components/Comms'
import { AddAgentDialog } from './components/AddAgentDialog'
import { ImportDialog } from './components/ImportDialog'
import { BriefingPanel } from './components/BriefingPanel'
import { BoardPanel } from './components/BoardPanel'
import { ConfigPanel } from './components/ConfigPanel'
import { AwayDigest, AwayToggle } from './components/AwayDigest'
import { World } from './world/World'
import type { View } from './world/engine'
import { PALETTES } from './world/palette'
import type { Effort, PermissionDecision, RateLimit, RuleSuggestion } from '../../shared/types'

const PALETTE_KEY = 'crew.palette'
const VIEW_KEY = 'crew.view'
const THEME_KEY = 'crew.theme'
const THEMES = [
  { id: 'midnight', label: 'Midnight', swatch: '#8ea6ff' },
  { id: 'forest', label: 'Forest', swatch: '#7ee0b0' },
  { id: 'synthwave', label: 'Synthwave', swatch: '#ff6ec7' },
  { id: 'daylight', label: 'Daylight', swatch: '#4b63e6' }
] as const
type ThemeId = (typeof THEMES)[number]['id']

function loadTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.find((t) => t.id === saved)?.id ?? 'midnight'
  } catch {
    return 'midnight'
  }
}

function loadView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY)
    return saved === 'follow' ? { mode: 'follow' } : { mode: 'map' }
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

function UsageMeter({ rateLimit }: { rateLimit: RateLimit | null }): React.JSX.Element {
  if (!rateLimit) return <div className="chip muted">Plan usage · no data yet</div>
  const pct = rateLimit.utilization !== undefined ? Math.round(rateLimit.utilization * 100) : null
  const label = rateLimit.type?.replace(/_/g, ' ') ?? 'plan'
  const resets = rateLimit.resetsAt
    ? new Date(rateLimit.resetsAt * 1000).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit'
      })
    : null
  return (
    <div
      className={`chip usage usage-${rateLimit.status}`}
      title={resets ? `Resets at ${resets}` : undefined}
    >
      <span className="chip-label">{label} limit</span>
      {pct !== null ? (
        <>
          <span className="meter">
            <span style={{ width: `${Math.min(pct, 100)}%` }} />
          </span>
          <span className="mono">{pct}%</span>
        </>
      ) : (
        <span className="chip-value">{rateLimit.status.replace('_', ' ')}</span>
      )}
    </div>
  )
}

function App(): React.JSX.Element {
  const [state] = useCrew()
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [paletteIdx, setPaletteIdx] = useState(loadPalette)
  const [view, setView] = useState<View>(loadView)
  const [theme, setTheme] = useState<ThemeId>(loadTheme)
  const [tab, setTab] = useState<'comms' | 'config' | 'briefing' | 'board'>('comms')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [efforts, setEfforts] = useState<Record<string, Effort | ''>>({})
  // Conflicts newer than this are unseen: they light the top-bar chip and the world's text box.
  const [seenAt, setSeenAt] = useState(() => Date.now())
  const [openedAt] = useState(() => Date.now())
  const palette = PALETTES[paletteIdx]

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // storage unavailable; theme just won't persist
    }
  }, [theme])

  useEffect(() => {
    try {
      if (view.mode === 'map' || view.mode === 'follow') localStorage.setItem(VIEW_KEY, view.mode)
    } catch {
      // storage unavailable; view just won't persist
    }
  }, [view])

  useEffect(() => {
    try {
      localStorage.setItem(PALETTE_KEY, String(paletteIdx))
    } catch {
      // storage unavailable; palette just won't persist
    }
  }, [paletteIdx])

  const crew = useMemo(() => state.order.map((id) => state.byId[id]), [state])
  const selectedId = selected && state.byId[selected] ? selected : (state.order[0] ?? null)
  const current = selectedId ? state.byId[selectedId] : null

  // Staff sit at their desks; while delegated to, their live subagent state replaces the placeholder.
  const everyone = useMemo(
    () =>
      crew.flatMap((a) => [
        a.agent,
        ...a.staff.map((p) => a.subagents.find((s) => s.id === p.id) ?? p),
        ...a.subagents.filter((s) => s.kind === 'contractor')
      ]),
    [crew]
  )

  // The world's YES/NO prompt answers the selected agent's request first, else the oldest one.
  const asking = current?.permission ? current : crew.find((a) => a.permission)
  const askingId = asking?.agent.id
  const askingRequest = asking?.permission ?? null

  const decideFor = useCallback(
    (agentId: string, requestId: string) => (d: PermissionDecision, rule?: RuleSuggestion) =>
      void window.api.respond(agentId, requestId, d, rule),
    []
  )
  const worldDecide = useMemo(
    () => (askingId && askingRequest ? decideFor(askingId, askingRequest.id) : () => undefined),
    [askingId, askingRequest, decideFor]
  )

  // Select an agent's chat; with followId, the camera also follows that character.
  const focus = useCallback((id: string, followId?: string, forceTab?: 'comms'): void => {
    setSelected(id)
    setTab((t) => forceTab ?? (t === 'briefing' || t === 'board' ? 'comms' : t))
    if (followId) setView({ mode: 'agent', id: followId })
  }, [])

  useEffect(() => window.api.onFocusAgent((id) => focus(id, id, 'comms')), [focus])

  if (!state.loaded) return <div className="loading">Assembling the crew…</div>

  const working = crew.filter((a) => a.agent.running).length
  const awaiting = crew.filter((a) => a.permission)
  const briefingLive = !!state.briefing && !state.briefing.finishedAt
  const unseen = state.board.conflicts.filter((c) => c.ts > seenAt)
  const latestConflict = state.board.conflicts[0]
  const openBoard = (): void => {
    setTab('board')
    setSeenAt(Date.now())
  }
  const tabs = (
    <span className="tabs">
      <button className={tab === 'comms' ? 'on' : ''} onClick={() => setTab('comms')}>
        Comms
      </button>
      <button className={tab === 'config' ? 'on' : ''} onClick={() => setTab('config')}>
        Config
      </button>
      <button className={tab === 'briefing' ? 'on' : ''} onClick={() => setTab('briefing')}>
        Briefing{briefingLive ? ' ●' : ''}
      </button>
      <button className={tab === 'board' ? 'on' : ''} onClick={openBoard}>
        Board{unseen.length ? ' ●' : ''}
      </button>
    </span>
  )

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          CLAUDE CREW
        </div>
        <div className="topbar-right">
          {awaiting.length > 0 && (
            <button
              className="chip approvals-chip"
              onClick={() => focus(awaiting[0].agent.id, awaiting[0].permission!.agentId, 'comms')}
              title={awaiting
                .map((a) => `${a.permission!.agentName}: ${a.permission!.toolName}`)
                .join('\n')}
            >
              <span className="approvals-count">{awaiting.length}</span>
              {awaiting.length === 1
                ? `${awaiting[0].permission!.agentName} needs approval`
                : 'approvals waiting'}
            </button>
          )}
          {unseen.length > 0 && (
            <button
              className="chip approvals-chip"
              onClick={openBoard}
              title={unseen.map((c) => c.text).join('\n')}
            >
              <span className="approvals-count">{unseen.length}</span>
              {unseen.length === 1 ? 'work conflict' : 'work conflicts'}
            </button>
          )}
          <AwayToggle away={state.away} />
          <div className="chip theme-chip" role="radiogroup" aria-label="Theme">
            <span className="chip-label">Theme</span>
            {THEMES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={theme === t.id}
                className={`theme-dot ${theme === t.id ? 'on' : ''}`}
                style={{ background: t.swatch }}
                title={t.label}
                onClick={() => setTheme(t.id)}
              />
            ))}
          </div>
          <div className="chip">
            <span className="chip-label">Crew</span>
            <span className="chip-value">
              {crew.length} · {working} working
            </span>
          </div>
          <UsageMeter rateLimit={state.rateLimit} />
        </div>
      </header>

      <main className="layout">
        <CrewList
          agents={crew}
          selectedId={selectedId}
          palette={palette}
          onSelect={(id, followId) => focus(id, followId ?? id)}
          onAdd={() => setAdding(true)}
          onImport={() => setImporting(true)}
          playing={view.mode === 'play'}
          onCeo={() => setView(view.mode === 'play' ? { mode: 'map' } : { mode: 'play' })}
        />
        <World
          layout={state.layout}
          crew={crew}
          agents={everyone}
          selectedId={selectedId}
          onSelect={focus}
          view={view}
          onView={setView}
          briefing={state.briefing}
          notice={latestConflict && latestConflict.ts > openedAt ? latestConflict : null}
          approvalId={askingRequest?.id ?? null}
          onDecide={worldDecide}
          palette={palette}
          onCyclePalette={() => setPaletteIdx((i) => (i + 1) % PALETTES.length)}
        />
        {tab === 'board' ? (
          <BoardPanel
            board={state.board}
            handoffs={state.handoffs}
            crew={crew}
            palette={palette}
            tabs={tabs}
          />
        ) : tab === 'briefing' ? (
          <BriefingPanel briefing={state.briefing} palette={palette} tabs={tabs} />
        ) : tab === 'config' && current ? (
          <ConfigPanel key={current.agent.id} snapshot={current} palette={palette} tabs={tabs} />
        ) : current ? (
          <Comms
            snapshot={current}
            palette={palette}
            tabs={tabs}
            onDecide={decideFor(current.agent.id, current.permission?.id ?? '')}
            drafts={drafts}
            setDrafts={setDrafts}
            efforts={efforts}
            setEfforts={setEfforts}
          />
        ) : (
          <aside className="panel comms-panel empty">No crew yet. Add an agent to begin.</aside>
        )}
      </main>

      <AwayDigest away={state.away} />
      {importing && (
        <ImportDialog
          activity={state.importActivity}
          crewSize={crew.length}
          onClose={() => setImporting(false)}
        />
      )}
      {adding && (
        <AddAgentDialog
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false)
            setSelected(id)
          }}
        />
      )}
    </div>
  )
}

export default App

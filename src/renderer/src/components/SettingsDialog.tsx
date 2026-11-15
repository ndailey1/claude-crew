import { useState } from 'react'
import type { HiringState } from '../../../shared/types'
import { PALETTES } from '../world/palette'
import { errorText } from './fmt'
import { Modal } from './Modal'
import { SavedPrompts } from './SavedPrompts'
import { THEMES, type ThemeId } from './themes'

interface Props {
  theme: ThemeId
  onTheme: (id: ThemeId) => void
  // The office's colours (an index into PALETTES).
  palette: number
  onPalette: (index: number) => void
  ambience: boolean
  onAmbience: (on: boolean) => void
  sound: boolean
  onSound: (on: boolean) => void
  // How many managers may work at the same time.
  slots: number
  hiring: HiringState
  autoBriefing: boolean
  // The technical side of the chat: tools, tokens, turns, folders.
  details: boolean
  onDetails: (on: boolean) => void
  // Opens the list of working copies no teammate uses (Settings closes first).
  onCleanup: () => void
  onClose: () => void
}

function Section({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="settings-section" data-section={title}>
      <h3 className="popover-head">{title}</h3>
      <div className="settings-rows">{children}</div>
    </section>
  )
}

// The app's own settings in one place. Everything here applies at once; each teammate's
// settings are in the Profile tab.
export function SettingsDialog({
  theme,
  onTheme,
  palette,
  onPalette,
  ambience,
  onAmbience,
  sound,
  onSound,
  slots,
  hiring,
  autoBriefing,
  details,
  onDetails,
  onCleanup,
  onClose
}: Props): React.JSX.Element {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>): void => {
    setError('')
    p.catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <Modal label="Settings" onClose={onClose} closeOnBackdrop className="settings">
      <header className="panel-head">
        <span>Settings</span>
      </header>
      <div className="settings-body">
        <Section title="Appearance">
          <div className="settings-row">
            <span>Theme</span>
            <div className="theme-list" role="radiogroup" aria-label="Theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  role="radio"
                  aria-checked={theme === t.id}
                  className={`theme-option ${theme === t.id ? 'on' : ''}`}
                  onClick={() => onTheme(t.id)}
                >
                  <span className="theme-dot" style={{ background: t.swatch }} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <label className="settings-row" title="The colours the office map is drawn in">
            <span>Office colours</span>
            <select value={palette} onChange={(e) => onPalette(Number(e.target.value))}>
              {PALETTES.map((p, i) => (
                <option key={p.name} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label
            className="settings-check"
            title="Clouds gather on the map as your Claude plan's allowance runs low, and it rains when it is used up"
          >
            <input
              type="checkbox"
              checked={ambience}
              onChange={(e) => onAmbience(e.target.checked)}
            />
            Weather on the map
          </label>
        </Section>
        <Section title="Sound">
          <label
            className="settings-check"
            title="Little Game Boy-style beeps and jingles when something happens"
          >
            <input type="checkbox" checked={sound} onChange={(e) => onSound(e.target.checked)} />
            Sound effects
          </label>
        </Section>
        <Section title="Crew">
          <label
            className="settings-row"
            title="At most this many managers work at once; the rest wait at their desks with an hourglass"
          >
            <span>Managers working at the same time</span>
            <select
              className="settings-slots"
              value={slots}
              onChange={(e) => run(window.api.setSlots(Number(e.target.value)))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label
            className="settings-check"
            title="Managers can ask the CEO for a new manager, and the CEO can approve or decline"
          >
            <input
              type="checkbox"
              checked={hiring.enabled}
              onChange={(e) => run(window.api.hiring.set({ enabled: e.target.checked }))}
            />
            Let the crew hire
          </label>
          <label className="settings-row" title="The crew never has more hires than this at once">
            <span>Most hires at the same time</span>
            <input
              type="number"
              min={0}
              max={20}
              value={hiring.cap}
              onChange={(e) => run(window.api.hiring.set({ cap: Number(e.target.value) }))}
            />
          </label>
          <p className="hint">Who was hired, and why, is on the Board tab.</p>
        </Section>
        <Section title="Briefing">
          <label
            className="settings-check"
            title="From 8 am, the first time the app is open each day, if your crew did anything since the last briefing"
          >
            <input
              type="checkbox"
              checked={autoBriefing}
              onChange={(e) => run(window.api.setAutoBriefing(e.target.checked))}
            />
            Run the daily briefing by itself every morning
          </label>
        </Section>
        <Section title="Chat">
          <label
            className="settings-check"
            title="Also show the technical side, everywhere in the app: each step's tool and input, board bookkeeping, tokens and turns, folders, branches and the commands behind Check changes, and the Advanced card in Profile"
          >
            <input
              type="checkbox"
              checked={details}
              onChange={(e) => onDetails(e.target.checked)}
            />
            Show technical details
          </label>
        </Section>
        <Section title="Saved prompts">
          <SavedPrompts />
        </Section>
        <Section title="Clean-up">
          <div className="settings-row">
            <span>Old working copies and leftover saved work nobody uses</span>
            <button type="button" onClick={onCleanup}>
              Find unused working copies…
            </button>
          </div>
        </Section>
        {error && (
          <p className="composer-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="panel-foot">
        <span className="hint">
          Changes apply at once. Each teammate&apos;s settings are in Profile.
        </span>
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}

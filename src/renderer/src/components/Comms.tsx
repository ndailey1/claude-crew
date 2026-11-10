import { useEffect, useRef, useState } from 'react'
import {
  CEO_ID,
  EFFORTS,
  GUIDE_ID,
  type AgentSnapshot,
  type Effort,
  type GitStatus,
  type HandoffSpec,
  type ModelOption,
  type NewAttachment,
  type PermissionDecision,
  type RuleSuggestion,
  ATTACHMENT_LIMITS,
  attachmentLimit,
  attachmentType
} from '../../../shared/types'
import { GUIDE_STARTERS } from '../../../shared/guide'
import { loadModels } from '../models'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { ApprovalPanel } from './ApprovalPanel'
import { Avatar } from './Avatar'
import { ceoFraming } from './ceo'
import { STATUS_LABEL } from './status'
import { Feed } from './Feed'
import { SHOW_IN_FOLDER, errorText } from './fmt'
import { HandoffPicker } from './HandoffPicker'
import { ReviewButton } from './ReviewPanel'
import { QueueNotice, UsageBadge } from './UsageBadge'

// Slash commands: the composer's own buttons, typed at the start of the box. /follow-up takes
// the text to send after it; the others run on Enter.
const SLASH = [
  { name: 'follow-up', hint: 'Continue the last conversation with the text after it', text: true },
  { name: 'stop', hint: 'Stop the current task' },
  { name: 'clear', hint: 'Clear the draft and attached files' },
  { name: 'review', hint: 'See what changed; checkpoint, catch up, publish' }
] as const
type SlashName = (typeof SLASH)[number]['name']
interface MenuItem {
  key: string
  label: string
  hint?: string
}

interface Props {
  snapshot: AgentSnapshot
  palette: Palette
  onDecide: (decision: PermissionDecision, rule?: RuleSuggestion) => void
  tabs: React.ReactNode
  // Owned by App so unsent text and effort survive switching tabs.
  drafts: Record<string, string>
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>
  efforts: Record<string, Effort | ''>
  setEfforts: React.Dispatch<React.SetStateAction<Record<string, Effort | ''>>>
  // A model picked for the next task only ('' = the agent's own setting), per agent.
  taskModels: Record<string, string>
  setTaskModels: React.Dispatch<React.SetStateAction<Record<string, string>>>
  // Answers to a teammate's multiple-choice question.
  onAnswer: (answers: Record<string, string>) => void
  // Shown above the feed (the CEO's plan for a new project).
  above?: React.ReactNode
}

export function Comms({
  snapshot,
  palette,
  onDecide,
  tabs,
  drafts,
  setDrafts,
  efforts,
  setEfforts,
  taskModels,
  setTaskModels,
  onAnswer,
  above
}: Props): React.JSX.Element {
  const { agent, log, permission } = snapshot
  // The CEO's Comms is a chat with your CEO: no folder, hand-offs or Remove.
  const ceo = agent.id === CEO_ID
  // Guide's Comms is for questions about the app: no model, effort, hand-offs or Remove.
  const guide = agent.id === GUIDE_ID
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null)
  const error = failure?.id === agent.id ? failure.text : null
  const draft = drafts[agent.id] ?? ''
  const [handoffs, setHandoffs] = useState<Record<string, HandoffSpec | null>>({})
  const handoff = handoffs[agent.id] ?? null
  const [details, setDetails] = useState(false)
  // A request on its way to the main process: a second Enter must not send it twice.
  const [sending, setSending] = useState(false)
  // Files dropped, pasted or picked for the next request, per agent.
  const [files, setFiles] = useState<Record<string, NewAttachment[]>>({})
  const attached = files[agent.id] ?? []
  const [dropping, setDropping] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const addFiles = async (list: Iterable<File>): Promise<void> => {
    const id = agent.id
    const next = [...(files[id] ?? [])]
    for (const file of list) {
      const mediaType = attachmentType(file.name, file.type)
      if (!mediaType) {
        setFailure({
          id,
          text: `${file.name}: Claude Crew attaches images, PDFs and text files only`
        })
        continue
      }
      const limit = attachmentLimit(mediaType)
      if (file.size > limit) {
        setFailure({
          id,
          text: `${file.name} is too big (${Math.round(file.size / 1024)} KB; the limit is ${Math.round(limit / 1024)} KB)`
        })
        continue
      }
      if (next.length >= ATTACHMENT_LIMITS.count) {
        setFailure({ id, text: `At most ${ATTACHMENT_LIMITS.count} files per request` })
        break
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      const path = window.api.attachmentPath(file)
      next.push({ name: file.name, mediaType, data: btoa(bin), ...(path && { path }) })
    }
    setFiles((f) => ({ ...f, [id]: next }))
  }
  const removeFile = (i: number): void =>
    setFiles((f) => ({ ...f, [agent.id]: (f[agent.id] ?? []).filter((_, j) => j !== i) }))
  const [models, setModels] = useState<ModelOption[]>([])
  useEffect(() => {
    let alive = true
    void loadModels().then((list) => alive && setModels(list))
    return () => {
      alive = false
    }
  }, [])
  const repo = snapshot.settings.repo
  const [git, setGit] = useState<{ id: string; status: GitStatus | null; error?: string } | null>(
    null
  )
  const refreshGit = (): void => {
    const id = agent.id
    window.api
      .gitStatus(id)
      .then((status) => setGit({ id, status }))
      .catch((err) => setGit({ id, status: null, error: errorText(err) }))
  }
  // Refresh when switching agents, changing repo, or when a task finishes.
  useEffect(() => {
    if (!repo) return
    const id = agent.id
    let alive = true
    window.api
      .gitStatus(id)
      .then((status) => alive && setGit({ id, status }))
      .catch((err) => alive && setGit({ id, status: null, error: errorText(err) }))
    return () => {
      alive = false
    }
  }, [agent.id, repo, agent.running])
  const gitNow = repo && git?.id === agent.id ? git : null

  const ownModel = snapshot.settings.model ?? 'default'
  const taskModel = taskModels[agent.id] ?? ''
  const defaultModel = models.find((m) => m.value === ownModel)
  const model = models.find((m) => m.value === (taskModel || ownModel)) ?? defaultModel
  const choices = models.filter((m) => m.value !== 'default')
  const levels = model ? model.efforts : EFFORTS
  const chosen = efforts[agent.id] ?? ''
  const effort = chosen && levels.includes(chosen) ? chosen : ''
  const busy = agent.running
  const canReview = !!repo
  const [reviewOpen, setReviewOpen] = useState(false)
  const setDraft = (text: string): void => setDrafts((d) => ({ ...d, [agent.id]: text }))

  // The menus above the box: "/" at the start offers the slash commands that apply; "@" at the
  // end offers the folder's files (fetched when it opens). Escape hides a menu until the box
  // changes; arrows move, Enter or Tab picks.
  const offered: Record<SlashName, boolean> = {
    'follow-up': !ceo && !guide,
    stop: busy,
    clear: true,
    review: canReview
  }
  const slashQuery = /^\/(\S*)$/.exec(draft)?.[1]
  const mentionQuery = guide ? undefined : /(^|\s)@([^\s@]*)$/.exec(draft)?.[2]
  const [hidden, setHidden] = useState('')
  const [active, setActive] = useState(0)
  const [paths, setPaths] = useState<{ id: string; list: string[] }>({ id: '', list: [] })
  const wantPaths = mentionQuery !== undefined
  useEffect(() => {
    if (!wantPaths) return
    const id = agent.id
    let alive = true
    window.api
      .files(id)
      .then((list) => alive && setPaths({ id, list }))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [wantPaths, agent.id])
  let items: MenuItem[] = []
  if (draft === hidden) items = []
  else if (slashQuery !== undefined)
    items = SLASH.filter((c) => offered[c.name] && c.name.startsWith(slashQuery)).map((c) => ({
      key: c.name,
      label: `/${c.name}`,
      hint: c.hint
    }))
  else if (mentionQuery !== undefined && paths.id === agent.id) {
    const q = mentionQuery.toLowerCase()
    const starts = (p: string): number => Number(p.split('/').pop()!.toLowerCase().startsWith(q))
    items = paths.list
      .filter((p) => p.toLowerCase().includes(q))
      .sort((a, b) => starts(b) - starts(a))
      .slice(0, 8)
      .map((p) => ({ key: p, label: p }))
  }
  const row = Math.min(active, items.length - 1)

  const attempt = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setFailure(null)
    try {
      await fn()
      return true
    } catch (err) {
      setFailure({ id: agent.id, text: errorText(err) })
      return false
    }
  }

  // A task starts a fresh conversation; Follow up continues the last one.
  const submit = async (text?: string, followUp = false): Promise<void> => {
    let prompt = (text ?? draft).trim()
    const typed = text === undefined && /^\/(\S+)\s*([\s\S]*)$/.exec(prompt)
    const cmd = typed && SLASH.find((c) => c.name === typed[1])
    if (cmd && !offered[cmd.name]) {
      setFailure({ id: agent.id, text: `/${cmd.name} isn't available right now` })
      return
    }
    if (cmd && !('text' in cmd)) return runSlash(cmd.name)
    if (cmd) {
      if (!agent.sessionId) {
        setFailure({ id: agent.id, text: 'Nothing to follow up yet: send a task first' })
        return
      }
      prompt = typed[2].trim()
      followUp = true
    }
    const sendFiles = text === undefined ? attached : []
    if ((!prompt && !sendFiles.length) || sending) return
    setSending(true)
    try {
      if (
        await attempt(() =>
          window.api.run(
            agent.id,
            prompt,
            effort || undefined,
            handoff,
            taskModel || undefined,
            sendFiles.length ? sendFiles : undefined,
            followUp
          )
        )
      ) {
        if (text === undefined) {
          setDrafts((d) => ({ ...d, [agent.id]: '' }))
          setFiles((f) => ({ ...f, [agent.id]: [] }))
        }
        setHandoffs((h) => ({ ...h, [agent.id]: null }))
      }
    } finally {
      setSending(false)
    }
  }

  const runSlash = (name: Exclude<SlashName, 'follow-up'>): void => {
    if (name === 'clear') {
      setFailure(null)
      setDraft('')
      setFiles((f) => ({ ...f, [agent.id]: [] }))
    } else if (name === 'stop') void attempt(() => window.api.stop(agent.id))
    else setReviewOpen(true)
  }
  const pick = (item: MenuItem): void => {
    if (slashQuery !== undefined) {
      const cmd = SLASH.find((c) => c.name === item.key)!
      if ('text' in cmd) setDraft(`/${cmd.name} `)
      else runSlash(cmd.name)
    } else setDraft(draft.replace(/@[^\s@]*$/, `@${item.key} `))
  }

  const remove = (): void => {
    if (
      !confirm(`Remove ${agent.name} from the crew? Their folder and files stay on your computer.`)
    )
      return
    void attempt(() => window.api.removeAgent(agent.id))
  }

  return (
    <aside className="panel comms-panel">
      <header className="panel-head">
        {tabs}
        <span className={`live ${busy ? 'on' : ''}`}>
          {busy ? (agent.queued ? `on task · ${agent.queued} queued` : 'on task') : 'online'}
        </span>
      </header>

      <div className={`comms-agent status-${agent.status}`}>
        <Avatar accent={agent.accent} look={lookOf(agent)} palette={palette} size={40} />
        <div className="comms-id">
          <div className="comms-name">{agent.name}</div>
          <div className="comms-role">
            {ceo
              ? 'Your CEO · runs the crew for you'
              : guide
                ? 'Here to help · ask how anything in the app works'
                : `${agent.role} · ${agent.team}`}
          </div>
        </div>
        <span className="status-pill">
          <span className="dot" />
          {STATUS_LABEL[agent.status]}
        </span>
      </div>

      <div className="comms-meta">
        {guide ? (
          log.length === 0 && (
            <span className="hint">
              Ask me how anything in Claude Crew works. I can&apos;t do work or change anything; for
              that, ask the CEO.
            </span>
          )
        ) : ceo ? (
          // The explanation is for the first visit; once there is a conversation it only repeats.
          log.length === 0 && (
            <span className="hint">
              Ask for anything here. The CEO hands the work to the right teammates and reports back;
              anything risky still comes to you for approval.
            </span>
          )
        ) : (
          <button
            className="link mono"
            onClick={() => window.api.openPath(agent.workdir)}
            title={SHOW_IN_FOLDER}
          >
            {agent.workdir}
          </button>
        )}
        {gitNow && (
          <div className="git-line">
            {gitNow.status ? (
              <>
                <span
                  title={`Branch ${gitNow.status.branch}: ${gitNow.status.changed} changed file(s) not yet committed`}
                >
                  {gitNow.status.changed} changed file{gitNow.status.changed === 1 ? '' : 's'} since
                  the last checkpoint
                </span>
                <span
                  title={`↑${gitNow.status.ahead} ↓${gitNow.status.behind} vs ${gitNow.status.base}: commits not yet in ${gitNow.status.base}, and commits in ${gitNow.status.base} not yet here`}
                >
                  {gitNow.status.ahead} checkpoint{gitNow.status.ahead === 1 ? '' : 's'} not yet in{' '}
                  {gitNow.status.base}
                  {gitNow.status.behind ? ` · ${gitNow.status.behind} behind` : ''}
                </span>
              </>
            ) : (
              <span className="composer-error">{gitNow.error ?? "Couldn't read the folder"}</span>
            )}
            <button className="link" onClick={refreshGit} title="Check again">
              ↻
            </button>
          </div>
        )}
        <UsageBadge usage={snapshot.usage} caps={snapshot.policy.caps} details={details} />
        <div className="comms-actions">
          {canReview && (
            <ReviewButton
              agentId={agent.id}
              agentName={agent.name}
              hasRepo
              busy={busy}
              open={reviewOpen}
              onOpen={setReviewOpen}
            />
          )}
          <button
            disabled={busy}
            onClick={() => {
              if (
                !confirm(
                  `Start fresh with ${agent.name}? They forget this conversation; their files stay as they are.`
                )
              )
                return
              void attempt(() => window.api.reset(agent.id))
            }}
            title="Forgets the conversation so far and starts a new one"
          >
            Start fresh
          </button>
          {!ceo && !guide && (
            <button className="danger" disabled={busy} onClick={remove}>
              Remove
            </button>
          )}
          {details && (
            <span className="mono muted comms-session">
              {agent.model ?? 'model —'} · session{' '}
              {agent.sessionId ? agent.sessionId.slice(0, 8) : 'new'}
            </span>
          )}
          <button
            className="link feed-details-toggle"
            aria-pressed={details}
            onClick={() => setDetails((d) => !d)}
            title="Also show the technical side: each step's tool and input, board bookkeeping, tokens and turns"
          >
            {details ? 'Hide details' : 'Show details'}
          </button>
        </div>
      </div>

      <QueueNotice agent={agent} />
      {above}
      <Feed
        key={agent.id}
        log={log}
        name={agent.name}
        workdir={agent.workdir}
        details={details}
        queued={agent.running ? agent.queued : 0}
        empty={
          ceo
            ? "Tell your CEO what you need below. They'll hand it to the right teammates and report back here. Lost? Ask Guide (the ? at the top right)."
            : guide
              ? 'Ask me anything about the app below, or pick a question to start.'
              : undefined
        }
      />
      {permission && (
        <ApprovalPanel
          request={permission}
          workdir={agent.workdir}
          onDecide={onDecide}
          onAnswer={onAnswer}
          framing={ceoFraming(snapshot, permission)}
          palette={palette}
        />
      )}

      <form
        className={`composer${dropping ? ' dropping' : ''}`}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onDragOver={(e) => {
          if (guide) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          if (guide) return
          e.preventDefault()
          setDropping(false)
          void addFiles(Array.from(e.dataTransfer.files))
        }}
      >
        {error && <div className="composer-error">{error}</div>}
        {attached.length > 0 && (
          <div className="attachments">
            {attached.map((a, i) => (
              <span key={`${a.name}-${i}`} className="attachment" title={a.mediaType}>
                📎 {a.name}
                <button type="button" aria-label={`Remove ${a.name}`} onClick={() => removeFile(i)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        {guide && (
          <div className="guide-starters">
            {GUIDE_STARTERS.map((q) => (
              <button key={q} type="button" disabled={sending} onClick={() => void submit(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <div className="composer-box">
          {items.length > 0 && (
            <ul className="composer-menu" role="listbox">
              {items.map((it, i) => (
                <li
                  key={it.key}
                  role="option"
                  aria-selected={i === row}
                  className={i === row ? 'active' : ''}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pick(it)
                  }}
                >
                  <span className="mono">{it.label}</span>
                  {it.hint && <span className="muted">{it.hint}</span>}
                </li>
              ))}
            </ul>
          )}
          <textarea
            ref={textBox}
            value={draft}
            onChange={(e) => {
              setActive(0)
              setDraft(e.target.value)
            }}
            onPaste={(e) => {
              // A pasted screenshot or file attaches; pasted text types as usual.
              const pasted = [...e.clipboardData.files]
              if (!guide && pasted.length) {
                e.preventDefault()
                void addFiles(pasted)
              }
            }}
            onKeyDown={(e) => {
              if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                const n = items.length
                setActive((row + (e.key === 'ArrowDown' ? 1 : -1) + n) % n)
                return
              }
              if (items.length && e.key === 'Escape') {
                setHidden(draft)
                return
              }
              if (items.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
                e.preventDefault()
                if (!e.repeat) pick(items[row])
                return
              }
              // Enter sends; Shift+Enter starts a new line. A held-down key sends nothing more.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                if (!e.repeat) void submit()
              }
            }}
            placeholder={
              guide
                ? 'Ask how anything works, e.g. "What does Away do?"… (Enter to send)'
                : ceo
                  ? busy
                    ? 'Queue a message for your CEO… (Enter to send)'
                    : 'Ask your CEO for anything, e.g. "Have Engineer add tests to the login page"… (Enter to send)'
                  : busy
                    ? `Queue a request for ${agent.name}… (Enter to send)`
                    : `Give a task to ${agent.name}… (Enter to send; Follow up continues the last one)`
            }
            rows={3}
          />
        </div>
        {!ceo && !guide && (
          <HandoffPicker
            agentId={agent.id}
            value={handoff}
            onChange={(v) => setHandoffs((h) => ({ ...h, [agent.id]: v }))}
          />
        )}
        <div className="composer-actions">
          {!guide && (
            <div className="composer-tools">
              <button
                type="button"
                className="attach"
                title="Attach an image, PDF or text file (or drop or paste one here)"
                aria-label="Attach a file"
                onClick={() => fileInput.current?.click()}
              >
                +
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept="image/png,image/jpeg,image/gif,image/webp,.pdf,.txt,.md,.csv,.json,.log,.py,.ts,.tsx,.js,.html,.xml,.yaml,.yml"
                onChange={(e) => {
                  void addFiles(Array.from(e.target.files ?? []))
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                className="mic"
                title="Dictate: with the cursor in the box, press the microphone key on your keyboard (or Edit › Start Dictation). The words land here."
                aria-label="Dictate"
                onClick={() => textBox.current?.focus()}
              >
                🎤
              </button>
            </div>
          )}
          {!guide && choices.length > 0 && (
            <label
              className="effort-pick"
              title="Which version of Claude does this task: a faster one is cheaper, a smarter one is better at hard jobs"
            >
              Model
              <select
                value={taskModel}
                onChange={(e) => setTaskModels((m) => ({ ...m, [agent.id]: e.target.value }))}
              >
                <option value="">
                  {defaultModel && ownModel !== 'default'
                    ? `Default (${defaultModel.label})`
                    : 'Default'}
                </option>
                {choices.map((m) => (
                  <option key={m.value} value={m.value} title={m.description}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!guide && levels.length > 0 && (
            <label className="effort-pick" title="How hard they think about this task">
              Effort
              <select
                value={effort}
                onChange={(e) =>
                  setEfforts((m) => ({ ...m, [agent.id]: e.target.value as Effort | '' }))
                }
              >
                <option value="">Default</option>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {l === 'xhigh' ? 'Very high' : l[0].toUpperCase() + l.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {busy && (
            <button
              type="button"
              className="danger"
              onClick={() => void attempt(() => window.api.stop(agent.id))}
            >
              Stop
            </button>
          )}
          {!ceo && !guide && (
            <button
              type="button"
              className="follow-up"
              disabled={(!draft.trim() && !attached.length) || sending || !agent.sessionId}
              onClick={() => void submit(undefined, true)}
              title="Continue the last conversation instead of starting a fresh one"
            >
              Follow up
            </button>
          )}
          <button
            type="submit"
            className="primary"
            disabled={(!draft.trim() && !attached.length) || sending}
          >
            {busy ? 'Queue' : guide ? 'Ask' : ceo ? 'Send' : 'Send task'}
          </button>
        </div>
      </form>
    </aside>
  )
}

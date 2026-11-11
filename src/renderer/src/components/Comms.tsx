import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CEO_ID,
  EFFORTS,
  GUIDE_ID,
  type AgentSnapshot,
  type Effort,
  type GitStatus,
  type HandoffSpec,
  type ModelOption,
  type PermissionDecision,
  type RuleSuggestion,
  type Todo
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
import { HistoryDialog } from './HistoryDialog'
import { TodoDialog } from './TodoDialog'
import { QueueList } from './QueueList'
import { Checklist } from './Checklist'
import { ReviewButton } from './ReviewPanel'
import { QueueNotice, UsageBadge } from './UsageBadge'

// What was typed, with the attached files named under it.
const withFiles = (text: string, files: string[]): string =>
  [
    text || (files.length ? 'See the attached files.' : ''),
    files.length ? `Attached files:\n${files.map((f) => `- ${f}`).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')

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
  // The crew's to-do list, and the crew (to name whose list an item is on).
  todos: Todo[]
  crew: AgentSnapshot[]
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
  above,
  todos,
  crew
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
  const [history, setHistory] = useState(false)
  const [listing, setListing] = useState(false)
  // "Added to the to-do list", shown for a moment where it was added.
  const [added, setAdded] = useState<{ id: string; text: string } | null>(null)
  const mine = todos.filter((t) => t.agentId === agent.id && t.status !== 'done').length
  // Plan first, for the next request to each agent.
  const [planning, setPlanning] = useState<Record<string, boolean>>({})
  const planFirst = planning[agent.id] ?? false
  // Files to send along with the next request, as paths on this computer, per agent.
  const [attached, setAttached] = useState<Record<string, string[]>>({})
  const files = attached[agent.id] ?? []
  const filePicker = useRef<HTMLInputElement>(null)
  // A request on its way to the main process: a second Enter must not send it twice.
  const [sending, setSending] = useState(false)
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

  // A file from disk is sent as where it is; a pasted one (a screenshot) is saved first.
  const attach = async (picked: Iterable<File>): Promise<void> => {
    const id = agent.id
    for (const file of picked)
      await attempt(async () => {
        const path =
          window.api.pathForFile(file) ||
          (await window.api.saveAttachment(file.name, new Uint8Array(await file.arrayBuffer())))
        setAttached((m) => ({ ...m, [id]: [...new Set([...(m[id] ?? []), path])] }))
      })
  }

  // Keeps something for later instead of doing it now: what was typed (which then clears), or
  // something the teammate said. From a manager's Comms it goes on that manager's list.
  const addTodo = useCallback(
    async (text: string, fromDraft = false): Promise<void> => {
      const id = agent.id
      setFailure(null)
      try {
        const item = await window.api.todos.add(text, id === CEO_ID || id === GUIDE_ID ? null : id)
        setAdded({ id, text: `Added to the to-do list as item ${item}. It is on the Board tab.` })
        setTimeout(() => setAdded((a) => (a?.id === id ? null : a)), 5000)
        if (!fromDraft) return
        setDrafts((d) => ({ ...d, [id]: '' }))
        setAttached((m) => ({ ...m, [id]: [] }))
      } catch (err) {
        setFailure({ id, text: errorText(err) })
      }
    },
    [agent.id, setDrafts]
  )
  const onTodo = useCallback((text: string) => void addTodo(text), [addTodo])

  // Interrupts a busy teammate with what was typed (with the attached files named).
  const sendNow = async (): Promise<void> => {
    const prompt = withFiles(draft.trim(), files)
    if (!prompt || sending) return
    setSending(true)
    try {
      if (await attempt(() => window.api.redirect(agent.id, prompt))) {
        setDrafts((d) => ({ ...d, [agent.id]: '' }))
        setAttached((m) => ({ ...m, [agent.id]: [] }))
      }
    } finally {
      setSending(false)
    }
  }

  const submit = async (text?: string): Promise<void> => {
    // A starter question (text) goes as it is; what was typed takes the attached files along.
    const sent = text === undefined ? files : []
    const prompt = withFiles((text ?? draft).trim(), sent)
    if (!prompt || sending) return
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
            planFirst && text === undefined
          )
        )
      ) {
        if (text === undefined) {
          setDrafts((d) => ({ ...d, [agent.id]: '' }))
          setAttached((m) => ({ ...m, [agent.id]: [] }))
        }
        setHandoffs((h) => ({ ...h, [agent.id]: null }))
        setPlanning((m) => ({ ...m, [agent.id]: false }))
      }
    } finally {
      setSending(false)
    }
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
          {repo && <ReviewButton agentId={agent.id} agentName={agent.name} hasRepo busy={busy} />}
          <button
            disabled={busy}
            onClick={() => {
              if (
                !confirm(
                  `Start fresh with ${agent.name}? They start a new conversation; this one is kept in History, where you can read it or pick it up again. Their files stay as they are.`
                )
              )
                return
              void attempt(() => window.api.reset(agent.id))
            }}
            title="Starts a new conversation; this one is kept in History"
          >
            Start fresh
          </button>
          <button
            onClick={() => setHistory(true)}
            title="Past conversations: search them, read them, pick one up again"
          >
            History
          </button>
          {!ceo && !guide && (
            <button
              onClick={() => setListing(true)}
              title="Their to-do list: what you sent here for later and what they suggested, in full"
            >
              To-do{mine ? ` (${mine})` : ''}
            </button>
          )}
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

      {history && (
        <HistoryDialog
          agentId={agent.id}
          name={agent.name}
          workdir={agent.workdir}
          busy={busy}
          onClose={() => setHistory(false)}
        />
      )}
      {listing && (
        <TodoDialog
          agentId={agent.id}
          name={agent.name}
          todos={todos}
          crew={crew}
          onClose={() => setListing(false)}
        />
      )}
      {added?.id === agent.id && (
        <div className="todo-added" role="status">
          {added.text}
        </div>
      )}
      <QueueNotice agent={agent} />
      <Checklist items={snapshot.checklist} running={busy} />
      {above}
      <Feed
        key={agent.id}
        log={log}
        name={agent.name}
        workdir={agent.workdir}
        details={details}
        queued={agent.running ? agent.queued : 0}
        live={snapshot.live}
        onTodo={guide ? undefined : onTodo}
        empty={
          ceo
            ? "Tell your CEO what you need below. They'll hand it to the right teammates and report back here. Lost? Ask Guide (the ? at the top right)."
            : guide
              ? 'Ask me anything about the app below, or pick a question to start.'
              : undefined
        }
      />
      <QueueList
        agentId={agent.id}
        items={snapshot.queue}
        onEdit={(text) =>
          setDrafts((d) => ({ ...d, [agent.id]: [d[agent.id], text].filter(Boolean).join('\n') }))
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
          onRevise={(note) =>
            void attempt(() => window.api.revisePlan(agent.id, permission.id, note))
          }
        />
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onDragOver={(e) => {
          if (!guide && e.dataTransfer.types.includes('Files')) e.preventDefault()
        }}
        onDrop={(e) => {
          if (guide || !e.dataTransfer.files.length) return
          e.preventDefault()
          void attach(e.dataTransfer.files)
        }}
      >
        {error && <div className="composer-error">{error}</div>}
        {files.length > 0 && (
          <div className="attachments">
            {files.map((path) => (
              <span key={path} className="attachment" title={path}>
                {path.split(/[\\/]/).pop()}
                <button
                  type="button"
                  aria-label={`Remove ${path}`}
                  onClick={() =>
                    setAttached((m) => ({ ...m, [agent.id]: files.filter((f) => f !== path) }))
                  }
                >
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
        <textarea
          value={draft}
          onChange={(e) => setDrafts((d) => ({ ...d, [agent.id]: e.target.value }))}
          onPaste={(e) => {
            if (guide || !e.clipboardData.files.length) return
            e.preventDefault()
            void attach(e.clipboardData.files)
          }}
          onKeyDown={(e) => {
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
                  : `${agent.sessionId ? 'Follow up with' : 'Give a task to'} ${agent.name}… (Enter to send)`
          }
          rows={3}
        />
        {!ceo && !guide && (
          <label
            className="plan-first"
            title="They only read and plan, then show you the plan. Nothing changes until you approve it."
          >
            <input
              type="checkbox"
              checked={planFirst}
              onChange={(e) => setPlanning((m) => ({ ...m, [agent.id]: e.target.checked }))}
            />
            Plan first, and wait for my go-ahead
          </label>
        )}
        {!ceo && !guide && (
          <HandoffPicker
            agentId={agent.id}
            value={handoff}
            onChange={(v) => setHandoffs((h) => ({ ...h, [agent.id]: v }))}
          />
        )}
        <div className="composer-actions">
          {!guide && (
            <>
              <input
                ref={filePicker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) void attach([...e.target.files])
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                className="attach-button"
                onClick={() => filePicker.current?.click()}
                title="Attach files or pictures. You can also paste them or drop them here."
              >
                Attach
              </button>
            </>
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
          {busy && !guide && (
            <button
              type="button"
              disabled={!draft.trim() || sending}
              onClick={() => void sendNow()}
              title={`${agent.name} stops what they are doing and takes this up instead; the rest of their queue stays`}
            >
              Send now
            </button>
          )}
          {!guide && (
            <button
              type="button"
              disabled={!draft.trim() || sending}
              onClick={() => void addTodo(withFiles(draft.trim(), files), true)}
              title={
                ceo
                  ? 'Keep it for later: it goes on the to-do list, and the CEO picks who does it when you start it'
                  : `Keep it for later: it goes on ${agent.name}'s to-do list instead of being done now`
              }
            >
              Add to to-do
            </button>
          )}
          <button
            type="submit"
            className="primary"
            disabled={(!draft.trim() && !files.length) || sending}
          >
            {busy ? 'Queue' : guide ? 'Ask' : ceo ? 'Send' : 'Send task'}
          </button>
        </div>
      </form>
    </aside>
  )
}

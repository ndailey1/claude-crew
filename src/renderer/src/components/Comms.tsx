import { useEffect, useState } from 'react'
import {
  CEO_ID,
  EFFORTS,
  type AgentSnapshot,
  type Effort,
  type GitStatus,
  type HandoffSpec,
  type ModelOption,
  type PermissionDecision,
  type RuleSuggestion
} from '../../../shared/types'
import { loadModels } from '../models'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { ApprovalPanel } from './ApprovalPanel'
import { Avatar } from './Avatar'
import { ceoFraming } from './ceo'
import { STATUS_LABEL } from './status'
import { Feed } from './Feed'
import { HandoffPicker } from './HandoffPicker'
import { ReviewButton } from './ReviewPanel'
import { QueueNotice, UsageBadge } from './UsageBadge'

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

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
  onAnswer
}: Props): React.JSX.Element {
  const { agent, log, permission } = snapshot
  // The CEO's Comms is a chat with your CEO: no folder, hand-offs or Remove.
  const ceo = agent.id === CEO_ID
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null)
  const error = failure?.id === agent.id ? failure.text : null
  const draft = drafts[agent.id] ?? ''
  const [handoffs, setHandoffs] = useState<Record<string, HandoffSpec | null>>({})
  const handoff = handoffs[agent.id] ?? null
  const [details, setDetails] = useState(false)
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
      .catch((err) => setGit({ id, status: null, error: String(err?.message ?? err) }))
  }
  // Refresh when switching agents, changing repo, or when a task finishes.
  useEffect(() => {
    if (!repo) return
    const id = agent.id
    let alive = true
    window.api
      .gitStatus(id)
      .then((status) => alive && setGit({ id, status }))
      .catch((err) => alive && setGit({ id, status: null, error: String(err?.message ?? err) }))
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

  const submit = async (): Promise<void> => {
    const prompt = draft.trim()
    if (!prompt) return
    if (
      await attempt(() =>
        window.api.run(agent.id, prompt, effort || undefined, handoff, taskModel || undefined)
      )
    ) {
      setDrafts((d) => ({ ...d, [agent.id]: '' }))
      setHandoffs((h) => ({ ...h, [agent.id]: null }))
    }
  }

  const remove = (): void => {
    if (!confirm(`Remove ${agent.name} from the crew? Their working directory is left untouched.`))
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
            {ceo ? 'Your CEO · runs the crew for you' : `${agent.role} · ${agent.team}`}
          </div>
        </div>
        <span className="status-pill">
          <span className="dot" />
          {STATUS_LABEL[agent.status]}
        </span>
      </div>

      <div className="comms-meta">
        {ceo ? (
          <span className="hint">
            Ask for anything here. The CEO hands the work to the right teammates and reports back;
            anything risky still comes to you for approval.
          </span>
        ) : (
          <button
            className="link mono"
            onClick={() => window.api.openPath(agent.workdir)}
            title="Open in Finder"
          >
            {agent.workdir}
          </button>
        )}
        {gitNow && (
          <div className="git-line">
            {gitNow.status ? (
              <>
                <span className="git-branch">⎇ {gitNow.status.branch}</span>
                <span>{gitNow.status.changed} changed</span>
                <span>
                  ↑{gitNow.status.ahead} ↓{gitNow.status.behind} vs {gitNow.status.base}
                </span>
              </>
            ) : (
              <span className="composer-error">{gitNow.error ?? 'No git status'}</span>
            )}
            <button className="link" onClick={refreshGit} title="Refresh git status">
              ↻
            </button>
          </div>
        )}
        <UsageBadge usage={snapshot.usage} caps={snapshot.policy.caps} />
        <div className="comms-actions">
          {repo && <ReviewButton agentId={agent.id} agentName={agent.name} hasRepo busy={busy} />}
          <button
            disabled={busy}
            onClick={() => {
              if (!confirm(`Start a new session for ${agent.name}? They forget this conversation.`))
                return
              void attempt(() => window.api.reset(agent.id))
            }}
          >
            New session
          </button>
          {!ceo && (
            <button className="danger" disabled={busy} onClick={remove}>
              Remove
            </button>
          )}
          <span className="mono muted comms-session">
            {agent.model ?? 'model —'} · session{' '}
            {agent.sessionId ? agent.sessionId.slice(0, 8) : 'new'}
          </span>
          <button
            className="link feed-details-toggle"
            aria-pressed={details}
            onClick={() => setDetails((d) => !d)}
            title="Also show crew-board bookkeeping, and each step's tool name and input"
          >
            {details ? 'Hide details' : 'Show details'}
          </button>
        </div>
      </div>

      <QueueNotice agent={agent} />
      <Feed
        key={agent.id}
        log={log}
        name={agent.name}
        workdir={agent.workdir}
        details={details}
        empty={
          ceo
            ? "Tell your CEO what you need below. They'll hand it to the right teammates and report back here."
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
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {error && <div className="composer-error">{error}</div>}
        <textarea
          value={draft}
          onChange={(e) => setDrafts((d) => ({ ...d, [agent.id]: e.target.value }))}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter starts a new line.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit()
            }
          }}
          placeholder={
            ceo
              ? busy
                ? 'Queue a message for your CEO… (Enter to send)'
                : 'Ask your CEO for anything, e.g. "Have Engineer add tests to the login page"… (Enter to send)'
              : busy
                ? `Queue a request for ${agent.name}… (Enter to send)`
                : `${agent.sessionId ? 'Follow up with' : 'Give a task to'} ${agent.name}… (Enter to send)`
          }
          rows={3}
        />
        {!ceo && (
          <HandoffPicker
            agentId={agent.id}
            value={handoff}
            onChange={(v) => setHandoffs((h) => ({ ...h, [agent.id]: v }))}
          />
        )}
        <div className="composer-actions">
          {choices.length > 0 && (
            <label className="effort-pick" title="Which Claude model does this task">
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
          {levels.length > 0 && (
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
                    {l === 'xhigh' ? 'Extra high' : l[0].toUpperCase() + l.slice(1)}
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
          <button type="submit" className="primary" disabled={!draft.trim()}>
            {busy ? 'Queue' : ceo ? 'Send' : 'Send task'}
          </button>
        </div>
      </form>
    </aside>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { attachmentProblem, secretContentProblem } from '../../../shared/secrets'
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
  type SavedPrompt,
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
import { SHOW_IN_FOLDER, effortLabel, errorText } from './fmt'
import { HandoffPicker } from './HandoffPicker'
import { HistoryDialog } from './HistoryDialog'
import { TerminalDialog } from './TerminalDialog'
import { useRunsOf } from '../commandRuns'
import { TodoDialog } from './TodoDialog'
import { QueueList } from './QueueList'
import { Checklist } from './Checklist'
import { Popover } from './Popover'
import { ReviewPanel } from './ReviewPanel'
import { QueueNotice, UsageBadge } from './UsageBadge'

// Slash commands: the composer's own buttons, typed at the start of the box. /save takes the
// text to keep after it; the others run on Enter.
const SLASH = [
  { name: 'stop', hint: 'Stop the current task' },
  { name: 'clear', hint: 'Clear the draft and attached files' },
  { name: 'review', hint: 'Check what changed; save a point, get the latest, publish' },
  {
    name: 'save',
    hint: 'Save the text after it as a prompt; bring it back with /its-name',
    text: true
  }
] as const
type SlashName = (typeof SLASH)[number]['name']
interface MenuItem {
  key: string
  label: string
  hint?: string
}

// How full the conversation's context is, with Compact to sum it up and free room. Amber from
// 60%, red from 85% (Claude compacts by itself near the end, losing detail it may need).
function ContextMeter({
  used,
  window: size,
  busy,
  onCompact
}: {
  used: number
  window: number
  busy: boolean
  onCompact: () => void
}): React.JSX.Element {
  const share = Math.min(1, used / size)
  const level = share >= 0.85 ? 'high' : share >= 0.6 ? 'mid' : 'low'
  const k = (n: number): string =>
    n >= 1_000_000 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}K`
  return (
    <div className={`context-meter context-${level}`}>
      <span title="How much of the conversation Claude holds in mind, out of what fits">
        Context {Math.round(share * 100)}% · {k(used)} of {k(size)}
      </span>
      <span className="context-bar" aria-hidden>
        <span style={{ width: `${share * 100}%` }} />
      </span>
      <button
        className="link"
        disabled={busy || share < 0.05}
        onClick={onCompact}
        title={
          busy
            ? 'Compact when they are not on a task'
            : 'Sum the conversation up so far, to free room; the details are kept in the summary'
        }
      >
        Compact
      </button>
    </div>
  )
}

// A teammate's name as it is @mentioned: no spaces.
const mention = (name: string): string => name.replace(/\s+/g, '')
// The managers a message @mentions; @everyone is all of them.
function mentioned<T extends { name: string }>(text: string, mates: T[]): T[] {
  const tags = new Set([...text.matchAll(/(^|\s)@([\w.-]+)/g)].map((m) => m[2].toLowerCase()))
  if (tags.has('everyone')) return mates
  return mates.filter((a) => tags.has(mention(a.name).toLowerCase()))
}
const firstWords = (text: string): string =>
  text.length > 60 ? `${text.slice(0, 60).trim()}…` : text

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
  // Whose request waits for an answer here: this teammate's own or, in the CEO's chat, the
  // oldest one anybody has.
  asker?: AgentSnapshot
  palette: Palette
  onDecide: (decision: PermissionDecision, rule?: RuleSuggestion) => void
  tabs: React.ReactNode
  // Whether the technical side shows too (Settings, Chat).
  details: boolean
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
  // Files to send with the next request, per agent: owned by App, so they survive tab switches.
  attached: Record<string, string[]>
  setAttached: React.Dispatch<React.SetStateAction<Record<string, string[]>>>
  // The crew on screen: a send that arrives after a switch to another crew is refused.
  crewId: string
}

export function Comms({
  snapshot,
  asker,
  palette,
  onDecide,
  tabs,
  details,
  drafts,
  setDrafts,
  efforts,
  setEfforts,
  taskModels,
  setTaskModels,
  attached,
  setAttached,
  crewId,
  onAnswer,
  above,
  todos,
  crew
}: Props): React.JSX.Element {
  const { agent, log } = snapshot
  const permission = asker?.permission
  // The CEO's Comms is a chat with your CEO: no folder, hand-offs or Remove.
  const ceo = agent.id === CEO_ID
  // Guide's Comms is for questions about the app: no model, effort, hand-offs or Remove.
  const guide = agent.id === GUIDE_ID
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null)
  const error = failure?.id === agent.id ? failure.text : null
  const draft = drafts[agent.id] ?? ''
  const [handoffs, setHandoffs] = useState<Record<string, HandoffSpec | null>>({})
  const handoff = handoffs[agent.id] ?? null
  const [history, setHistory] = useState(false)
  const [terminal, setTerminal] = useState(false)
  const running = useRunsOf(agent.id, agent.workdir).filter((r) => r.endedAt === null).length
  const [listing, setListing] = useState(false)
  // "Added to the to-do list", shown for a moment where it was added.
  const [added, setAdded] = useState<{ id: string; text: string } | null>(null)
  const mine = todos.filter((t) => t.agentId === agent.id && t.status !== 'done').length
  // Plan first, for the next request to each agent.
  const [planning, setPlanning] = useState<Record<string, boolean>>({})
  const planFirst = planning[agent.id] ?? false
  const files = attached[agent.id] ?? []
  const filePicker = useRef<HTMLInputElement>(null)
  // A request on its way to the main process: a second Enter must not send it twice.
  const [sending, setSending] = useState(false)
  const [dropping, setDropping] = useState(false)
  const textBox = useRef<HTMLTextAreaElement>(null)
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
  // Shown next to the status only while there is something to review.
  const changes = gitNow?.status
  const toReview = !changes
    ? null
    : changes.changed
      ? `Check ${changes.changed} change${changes.changed === 1 ? '' : 's'}`
      : changes.ahead
        ? `Check ${changes.ahead} saved point${changes.ahead === 1 ? '' : 's'}`
        : null
  // How full the conversation's context is (Guide's is not shown).
  const contextShare =
    agent.context && !guide ? Math.min(1, agent.context.used / agent.context.window) : null
  const compact = (): void => void attempt(() => window.api.compact(agent.id))
  const setDraft = (text: string): void => setDrafts((d) => ({ ...d, [agent.id]: text }))

  // The menus above the box: "/" at the start offers the slash commands that apply; "@" at the
  // end offers the folder's files (fetched when it opens). Escape hides a menu until the box
  // changes; arrows move, Enter or Tab picks.
  const offered: Record<SlashName, boolean> = {
    stop: busy,
    clear: true,
    review: canReview,
    save: !guide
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
  // Saved prompts, read again whenever the "/" menu opens (one may have been saved elsewhere).
  const [prompts, setPrompts] = useState<SavedPrompt[]>([])
  const wantPrompts = slashQuery !== undefined || /^\/\S+$/.test(draft)
  useEffect(() => {
    if (!wantPrompts) return
    let alive = true
    window.api.prompts
      .list()
      .then((list) => alive && setPrompts(list))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [wantPrompts])
  // The other managers, who can be @mentioned (from a manager's Comms, they get a copy).
  const mates = crew
    .map((s) => s.agent)
    .filter(
      (a) => a.kind === 'manager' && a.id !== CEO_ID && a.id !== GUIDE_ID && a.id !== agent.id
    )
  let items: MenuItem[] = []
  if (draft === hidden) items = []
  else if (slashQuery !== undefined)
    items = [
      ...SLASH.filter((c) => offered[c.name] && c.name.startsWith(slashQuery)).map((c) => ({
        key: c.name,
        label: `/${c.name}`,
        hint: c.hint
      })),
      ...(guide ? [] : prompts)
        .filter((p) => p.name.startsWith(slashQuery))
        .map((p) => ({ key: `prompt:${p.name}`, label: `/${p.name}`, hint: firstWords(p.text) }))
    ].slice(0, 10)
  else if (mentionQuery !== undefined) {
    const q = mentionQuery.toLowerCase()
    const people = [
      ...mates.map((a) => ({
        key: `mate:${mention(a.name)}`,
        label: `@${mention(a.name)}`,
        hint: a.role
      })),
      ...(ceo
        ? []
        : [{ key: 'mate:everyone', label: '@everyone', hint: 'Every other manager gets a copy' }])
    ].filter((m) => m.label.slice(1).toLowerCase().startsWith(q))
    const starts = (p: string): number => Number(p.split('/').pop()!.toLowerCase().startsWith(q))
    const found =
      paths.id === agent.id
        ? paths.list
            .filter((p) => p.toLowerCase().includes(q))
            .sort((a, b) => starts(b) - starts(a))
            .slice(0, 8)
            .map((p) => ({ key: p, label: p }))
        : []
    items = [...people, ...found].slice(0, 10)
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

  // A file from disk is sent as where it is; a pasted one (a screenshot) is saved first, and
  // so is a picture of a kind the teammate can be shown (see imagePrompt in attachments.ts).
  // Files that look like secrets (keys, .env, credentials) are refused.
  const attach = async (picked: Iterable<File>): Promise<void> => {
    const id = agent.id
    for (const file of picked)
      await attempt(async () => {
        const where = window.api.pathForFile(file)
        const problem =
          attachmentProblem(file.name, where || undefined) ??
          secretContentProblem(file.name, await file.slice(0, 256 * 1024).text())
        if (problem) throw new Error(problem)
        const path =
          (!/^image\/(png|jpeg|gif|webp)$/.test(file.type) && where) ||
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
    [agent.id, setDrafts, setAttached]
  )
  const onTodo = useCallback((text: string) => void addTodo(text), [addTodo])

  // Interrupts a busy teammate with what was typed (with the attached files named).
  const sendNow = async (): Promise<void> => {
    const prompt = withFiles(draft.trim(), files)
    if (!prompt || sending) return
    setSending(true)
    try {
      if (
        await attempt(() =>
          window.api.redirect(agent.id, prompt, effort || undefined, taskModel || undefined, crewId)
        )
      ) {
        setDrafts((d) => ({ ...d, [agent.id]: '' }))
        setAttached((m) => ({ ...m, [agent.id]: [] }))
        setTaskModels((m) => ({ ...m, [agent.id]: '' }))
        setEfforts((m) => ({ ...m, [agent.id]: '' }))
      }
    } finally {
      setSending(false)
    }
  }

  // A task continues the conversation with this teammate (Start fresh begins a new one). A
  // starter question (text) goes as it is; what was typed takes the attached files along.
  const submit = async (text?: string): Promise<void> => {
    const typedText = (text ?? draft).trim()
    const typed = text === undefined && /^\/(\S+)\s*([\s\S]*)$/.exec(typedText)
    // "/stop", "/clear" and "/review" are commands only on their own: "/clear the cache and
    // rebuild" is a message, sent as typed.
    const cmd = typed && SLASH.find((c) => c.name === typed[1] && ('text' in c || !typed[2].trim()))
    if (cmd && !offered[cmd.name]) {
      setFailure({ id: agent.id, text: `/${cmd.name} isn't available right now` })
      return
    }
    if (cmd && !('text' in cmd)) return runSlash(cmd.name)
    if (typed && cmd) {
      const id = agent.id
      const body = typed[2]
      await attempt(async () => {
        const saved = await window.api.prompts.save(body)
        setDraft('')
        setAdded({ id, text: `Saved. Type /${saved.name} to bring it back.` })
        setTimeout(() => setAdded((a) => (a?.id === id ? null : a)), 5000)
      })
      return
    }
    // "/name" of a saved prompt on its own puts the prompt in the box, to read before sending.
    const saved = typed && !cmd && !typed[2].trim() && prompts.find((p) => p.name === typed[1])
    if (saved) {
      setDraft(saved.text)
      return
    }
    const sent = text === undefined ? files : []
    const prompt = withFiles(typedText, sent)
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
            planFirst && text === undefined,
            false,
            crewId
          )
        )
      ) {
        if (text === undefined) {
          setDrafts((d) => ({ ...d, [agent.id]: '' }))
          setAttached((m) => ({ ...m, [agent.id]: [] }))
        }
        setHandoffs((h) => ({ ...h, [agent.id]: null }))
        setPlanning((m) => ({ ...m, [agent.id]: false }))
        // Model and Effort are picked for one request: the next goes back to the defaults.
        setTaskModels((m) => ({ ...m, [agent.id]: '' }))
        setEfforts((m) => ({ ...m, [agent.id]: '' }))
        // From a manager's Comms, @mentioned managers (or @everyone) get the same request.
        const copies = ceo || guide || text !== undefined ? [] : mentioned(typedText, mates)
        if (copies.length) {
          const id = agent.id
          const sent = await Promise.allSettled(
            copies.map((a) =>
              window.api.run(a.id, prompt, undefined, null, undefined, false, false, crewId)
            )
          )
          const ok = copies.filter((_, i) => sent[i].status === 'fulfilled').map((a) => a.name)
          const failed = copies.filter((_, i) => sent[i].status === 'rejected').map((a) => a.name)
          setAdded({
            id,
            text:
              (ok.length ? `Also sent to ${ok.join(', ')}.` : '') +
              (failed.length ? ` Couldn't send to ${failed.join(', ')}.` : '')
          })
          setTimeout(() => setAdded((a) => (a?.id === id ? null : a)), 6000)
        }
      }
    } finally {
      setSending(false)
    }
  }

  const runSlash = (name: Exclude<SlashName, 'save'>): void => {
    if (name === 'clear') {
      setFailure(null)
      setDraft('')
      setAttached((m) => ({ ...m, [agent.id]: [] }))
    } else if (name === 'stop') void attempt(() => window.api.stop(agent.id))
    else setReviewOpen(true)
  }
  const pick = (item: MenuItem): void => {
    if (item.key.startsWith('prompt:')) {
      const saved = prompts.find((p) => `prompt:${p.name}` === item.key)
      if (saved) setDraft(saved.text)
    } else if (slashQuery !== undefined) {
      const cmd = SLASH.find((c) => c.name === item.key)!
      if ('text' in cmd) setDraft(`/${cmd.name} `)
      else runSlash(cmd.name)
    } else {
      const token = item.key.startsWith('mate:') ? item.key.slice(5) : item.key
      setDraft(draft.replace(/@[^\s@]*$/, `@${token} `))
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
        <Avatar
          accent={agent.accent}
          look={lookOf(agent)}
          palette={palette}
          skin={agent.skin}
          size={40}
        />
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
        {guide
          ? log.length === 0 && (
              <span className="hint">
                Ask me how anything in Claude Crew works. I can&apos;t do work or change anything;
                for that, ask the CEO.
              </span>
            )
          : ceo &&
            // The explanation is for the first visit; once there is a conversation it only repeats.
            log.length === 0 && (
              <span className="hint">Ask for anything. Risky steps still come to you first.</span>
            )}
        <div className="comms-status">
          <UsageBadge usage={snapshot.usage} details={details} />
          {contextShare !== null && contextShare < 0.6 && (
            <span
              className="comms-context"
              title="How much of the conversation Claude holds in mind, out of what fits"
            >
              context {Math.round(contextShare * 100)}%
            </span>
          )}
          {!guide && running > 0 && (
            <button className="link" onClick={() => setTerminal(true)}>
              {running} command{running === 1 ? '' : 's'} running
            </button>
          )}
          {toReview && (
            <button
              className="comms-review"
              onClick={() => setReviewOpen(true)}
              title="See what changed; save a point, get the latest from the main project, publish for review"
            >
              {toReview}
            </button>
          )}
          <Popover
            label={`More for ${agent.name}`}
            className="comms-menu"
            trigger={(open, toggle) => (
              <button
                className={`icon-button comms-more ${open ? 'on' : ''}`}
                onClick={toggle}
                aria-label={`More for ${agent.name}`}
                aria-expanded={open}
                aria-haspopup="dialog"
                title="More: history, a fresh start and the rest"
              >
                ⋯
              </button>
            )}
          >
            {(close) => {
              const item = (run: () => void) => (): void => {
                close()
                run()
              }
              return (
                <>
                  {canReview && (
                    <button
                      onClick={item(() => setReviewOpen(true))}
                      title="See what changed; save a point, get the latest from the main project, publish for review"
                    >
                      Check changes
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={item(() => {
                      if (
                        !confirm(
                          `Start fresh with ${agent.name}? They start a new conversation; this one is kept in History, where you can read it or pick it up again. Their files stay as they are.`
                        )
                      )
                        return
                      void attempt(() => window.api.reset(agent.id))
                    })}
                    title="Starts a new conversation; this one is kept in History"
                  >
                    Start fresh
                  </button>
                  <button
                    onClick={item(() => setHistory(true))}
                    title="Past conversations: search them, read them, pick one up again"
                  >
                    History
                  </button>
                  {!guide && (
                    <button
                      onClick={item(() => setTerminal(true))}
                      title="Every command they ran, and every one you ran from a Run button, with the output"
                    >
                      Terminal{running ? ` (${running} running)` : ''}
                    </button>
                  )}
                  {!guide && (
                    <button
                      disabled={!snapshot.log.length}
                      onClick={item(
                        () => void attempt(() => window.api.exportConversation(agent.id))
                      )}
                      title="Save this conversation as a Markdown file"
                    >
                      Export
                    </button>
                  )}
                  {!ceo && !guide && (
                    <button
                      onClick={item(() => setListing(true))}
                      title="Their to-do list: what you sent here for later and what they suggested, in full"
                    >
                      To-do{mine ? ` (${mine})` : ''}
                    </button>
                  )}
                  {contextShare !== null && (
                    <button
                      disabled={busy || contextShare < 0.05}
                      onClick={item(compact)}
                      title={
                        busy
                          ? 'Compact when they are not on a task'
                          : 'Sum the conversation up so far, to free room; the details are kept in the summary'
                      }
                    >
                      Compact
                    </button>
                  )}
                  {!ceo && !guide && (
                    <button
                      onClick={item(() => void window.api.openPath(agent.workdir))}
                      title={SHOW_IN_FOLDER}
                    >
                      Open folder
                    </button>
                  )}
                  {!ceo && !guide && (
                    <button className="danger" disabled={busy} onClick={item(remove)}>
                      Remove
                    </button>
                  )}
                </>
              )
            }}
          </Popover>
        </div>
        {agent.context && contextShare !== null && contextShare >= 0.6 && (
          <ContextMeter
            used={agent.context.used}
            window={agent.context.window}
            busy={busy}
            onCompact={compact}
          />
        )}
        {details && !ceo && !guide && (
          <button
            className="link mono"
            onClick={() => window.api.openPath(agent.workdir)}
            title={SHOW_IN_FOLDER}
          >
            {agent.workdir}
          </button>
        )}
        {details && gitNow && (
          <div className="git-line">
            {gitNow.status ? (
              <>
                <span
                  title={`${gitNow.status.changed} changed file${gitNow.status.changed === 1 ? '' : 's'} not yet in a saved point`}
                >
                  {gitNow.status.changed} changed file{gitNow.status.changed === 1 ? '' : 's'} since
                  the last saved point
                </span>
                <span
                  title={`${gitNow.status.ahead} saved point${gitNow.status.ahead === 1 ? '' : 's'} here not yet in ${gitNow.status.base}${gitNow.status.behind ? `, and ${gitNow.status.behind} in ${gitNow.status.base} not yet here` : ''}`}
                >
                  {gitNow.status.ahead} saved point{gitNow.status.ahead === 1 ? '' : 's'} not yet in{' '}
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
        {details && (
          <span className="mono muted comms-session">
            {agent.model ?? 'model —'} · session{' '}
            {agent.sessionId ? agent.sessionId.slice(0, 8) : 'new'}
          </span>
        )}
      </div>

      {reviewOpen && canReview && (
        <ReviewPanel
          agentId={agent.id}
          agentName={agent.name}
          hasRepo
          busy={busy}
          onClose={() => setReviewOpen(false)}
        />
      )}
      {terminal && (
        <TerminalDialog
          agentId={agent.id}
          name={agent.name}
          log={snapshot.log}
          workdir={agent.workdir}
          onClose={() => setTerminal(false)}
        />
      )}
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
        agentId={guide ? undefined : agent.id}
        live={snapshot.live}
        onTodo={guide ? undefined : onTodo}
        empty={
          ceo
            ? 'Tell your CEO what you need below. Stuck? Click ? at the top right.'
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
      {asker && permission && (
        <ApprovalPanel
          key={permission.id}
          request={permission}
          workdir={asker.agent.workdir}
          onDecide={onDecide}
          onAnswer={onAnswer}
          framing={ceoFraming(asker, permission)}
          palette={palette}
          onRevise={(note) =>
            void attempt(() => window.api.revisePlan(asker.agent.id, permission.id, note))
          }
        />
      )}

      <form
        className={`composer${dropping ? ' dropping' : ''}`}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onDragOver={(e) => {
          if (guide || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          setDropping(false)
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
              if (guide || !e.clipboardData.files.length) return
              e.preventDefault()
              void attach(e.clipboardData.files)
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
                    : `Give a task to ${agent.name}… (Enter to send)`
            }
            rows={3}
          />
        </div>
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
            <div className="composer-tools">
              <button
                type="button"
                className="attach"
                title="Attach files or pictures. You can also paste them or drop them here."
                aria-label="Attach a file"
                onClick={() => filePicker.current?.click()}
              >
                +
              </button>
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
                    {effortLabel(l)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {/* The buttons get a row of their own, under the pickers, so they never wrap. */}
          <div className="composer-send">
            {busy && (
              <button
                type="button"
                className="danger"
                onClick={() => void attempt(() => window.api.stop(agent.id))}
                title="Stops the current task; anything queued waits until you resume or clear it."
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
        </div>
      </form>
    </aside>
  )
}

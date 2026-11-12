import { useRef, useState } from 'react'
import type { PermissionRequest } from '../../../shared/types'
import { questionsOf, type Question } from './questions'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'

interface Props {
  request: PermissionRequest
  onAnswer: (answers: Record<string, string>) => void
  onSkip: () => void
  framing?: string | null
  palette?: Palette
}

// Room for a typed answer: a sentence or two, not an essay.
const OTHER_MAX = 300

// A teammate's multiple-choice question, answered by clicking. One single-choice question
// answers on the click; several questions (or pick-many) collect first, then Send.
export function QuestionPanel({
  request,
  onAnswer,
  onSkip,
  framing,
  palette
}: Props): React.JSX.Element {
  const questions = questionsOf(request)
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const single = questions.length === 1 && !questions[0].multiSelect
  const answerFor = (q: Question): string => {
    const typed = other[q.question]?.trim()
    return [...(picked[q.question] ?? []), ...(typed ? [typed] : [])].join(', ')
  }
  const card = useRef<HTMLDivElement>(null)
  // The card scrolls inside itself, so later questions can sit out of sight under the pinned
  // buttons. Until every one is answered the button leads to the next open one instead of
  // sitting there disabled with no reason given.
  const open = questions.findIndex((q) => !answerFor(q))
  const complete = questions.length > 0 && open < 0
  const showOpen = (): void =>
    card.current
      ?.querySelectorAll('.question-block')
      [open]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const send = (): void =>
    onAnswer(Object.fromEntries(questions.map((q) => [q.question, answerFor(q)])))
  const choose = (q: Question, label: string): void => {
    if (single && !other[q.question]?.trim()) return onAnswer({ [q.question]: label })
    setPicked((p) => {
      const cur = p[q.question] ?? []
      const next = q.multiSelect
        ? cur.includes(label)
          ? cur.filter((l) => l !== label)
          : [...cur, label]
        : [label]
      return { ...p, [q.question]: next }
    })
  }
  return (
    <div ref={card} className="approval question" role="alertdialog" aria-label="Question for you">
      {framing && palette && (
        <div className="ceo-note">
          <Avatar accent={0} look="ceo" palette={palette} size={22} />
          <span>
            <strong>CEO:</strong> {framing}
          </span>
        </div>
      )}
      <div className="approval-head">
        <span className="approval-badge question-badge">Question</span>
        <span>{request.agentName} needs your call</span>
      </div>
      {questions.map((q) => (
        <div key={q.question} className="question-block">
          {q.header && <span className="question-chip">{q.header}</span>}
          <p className="question-text">{q.question}</p>
          <div className="question-options">
            {q.options.map((o) => {
              const on = (picked[q.question] ?? []).includes(o.label)
              return (
                <button
                  key={o.label}
                  type="button"
                  className={`question-option ${on ? 'on' : ''}`}
                  onClick={() => choose(q, o.label)}
                  aria-pressed={on}
                >
                  <span className="question-label">{o.label}</span>
                  {o.description && <span className="question-desc">{o.description}</span>}
                </button>
              )
            })}
          </div>
          <input
            className="question-other"
            value={other[q.question] ?? ''}
            maxLength={OTHER_MAX}
            onChange={(e) => setOther((m) => ({ ...m, [q.question]: e.target.value }))}
            placeholder={
              q.multiSelect
                ? 'Anything else? A sentence or two (optional)'
                : 'Or type your own answer, a sentence or two…'
            }
          />
          {(other[q.question]?.length ?? 0) > OTHER_MAX - 60 && (
            <span className="hint">
              {other[q.question]!.length}/{OTHER_MAX} characters
            </span>
          )}
        </div>
      ))}
      <div className="approval-actions">
        {single || complete ? (
          <button className="primary" onClick={send} disabled={!complete}>
            {single ? 'Send answer' : 'Send answers'}
          </button>
        ) : (
          <button className="primary" onClick={showOpen} disabled={!questions.length}>
            Question {open + 1} of {questions.length} still needs an answer
          </button>
        )}
        <button onClick={onSkip} title="They'll pick the most sensible option themselves">
          Skip
        </button>
      </div>
    </div>
  )
}

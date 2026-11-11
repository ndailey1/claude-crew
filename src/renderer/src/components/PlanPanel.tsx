import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { PermissionRequest } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { Modal } from './Modal'

interface Props {
  request: PermissionRequest
  onApprove: () => void
  onReject: () => void
  // Absent where changes can't be asked for (the plan can still be approved or turned down).
  onRevise?: (note: string) => void
  framing?: string | null
  palette?: Palette
}

// A teammate's plan, waiting for the Owner. The card in Comms says so and opens the whole plan
// in a dialog (a plan is a page of text; the card has a few lines of room): approve it (the
// work starts), ask for changes (it comes back revised) or turn it down. Nothing changes
// before that.
export function PlanPanel({
  request,
  onApprove,
  onReject,
  onRevise,
  framing,
  palette
}: Props): React.JSX.Element {
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const plan = typeof request.input.plan === 'string' ? request.input.plan : ''
  const then = (act: () => void) => (): void => {
    setReading(false)
    act()
  }
  return (
    <div className="approval plan-card" role="alertdialog" aria-label="Plan to approve">
      {framing && palette && (
        <div className="ceo-note">
          <Avatar accent={0} look="ceo" palette={palette} size={22} />
          <span>
            <strong>CEO:</strong> {framing}
          </span>
        </div>
      )}
      <div className="approval-head">
        <span className="approval-badge">Plan ready</span>
        <span>{request.agentName} would like to go ahead with a plan</span>
      </div>
      <div className="approval-actions">
        <button className="primary" onClick={() => setReading(true)}>
          Read the plan
        </button>
        <button onClick={onApprove}>Approve plan</button>
        <button className="danger" onClick={onReject}>
          Turn it down
        </button>
      </div>
      {reading && (
        <Modal
          label={`${request.agentName}'s plan`}
          onClose={() => setReading(false)}
          closeOnBackdrop
          className="plan-modal"
        >
          <header className="panel-head">
            <span>{request.agentName} · Plan</span>
          </header>
          <div className="prose plan-text">
            <Markdown remarkPlugins={[remarkGfm]}>
              {plan || '(The plan came without any text.)'}
            </Markdown>
          </div>
          {onRevise && (
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Want something different? Say what should change…"
              aria-label="What should change in the plan"
            />
          )}
          <footer className="panel-foot">
            <button className="danger" onClick={then(onReject)}>
              Turn it down
            </button>
            {onRevise && (
              <button disabled={!note.trim()} onClick={then(() => onRevise(note.trim()))}>
                Ask for changes
              </button>
            )}
            <button className="primary" onClick={then(onApprove)}>
              Approve plan
            </button>
          </footer>
        </Modal>
      )}
    </div>
  )
}

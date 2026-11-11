import type { ChecklistItem } from '../../../shared/types'
import { progress } from './status'

const MARK: Record<ChecklistItem['status'], string> = {
  pending: '○',
  in_progress: '▶',
  completed: '✓'
}

// The steps of the work in hand, pinned above the feed: what is done, what is being done now
// and what is still to come. The teammate keeps it up to date as it works.
export function Checklist({
  items,
  running
}: {
  items: ChecklistItem[] | undefined
  running: boolean
}): React.JSX.Element | null {
  if (!items || !progress(items, running)) return null
  const done = items.filter((i) => i.status === 'completed').length
  return (
    <details className="checklist" open>
      <summary>
        <span>
          Steps · {done} of {items.length} done
        </span>
        <span className="meter" aria-hidden>
          <span style={{ width: `${(done / items.length) * 100}%` }} />
        </span>
      </summary>
      <ol>
        {items.map((item, i) => (
          <li key={i} className={`step-${item.status}`}>
            <span className="step-mark" aria-hidden>
              {MARK[item.status]}
            </span>
            <span>
              {item.text}
              <span className="sr-only">
                {item.status === 'completed'
                  ? ' (done)'
                  : item.status === 'in_progress'
                    ? ' (in progress)'
                    : ' (to do)'}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </details>
  )
}

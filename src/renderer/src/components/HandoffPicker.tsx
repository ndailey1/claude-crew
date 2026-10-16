import type { HandoffSpec } from '../../../shared/types'
import { useCrewNames } from './useCrewNames'

// "Then hand to …" next to the composer: a one-off hand-off for the task being sent.
export function HandoffPicker({
  agentId,
  value,
  onChange
}: {
  agentId: string
  value: HandoffSpec | null
  onChange: (value: HandoffSpec | null) => void
}): React.JSX.Element | null {
  const [names, reload] = useCrewNames()
  const others = names.filter((n) => n.id !== agentId)
  if (!others.length) return null
  return (
    <div className="handoff-pick">
      <label title="When this task finishes successfully, its final summary goes to another agent as a new task">
        Then hand to
        <select
          value={value?.to ?? ''}
          onFocus={reload}
          onChange={(e) =>
            onChange(
              e.target.value ? { to: e.target.value, instruction: value?.instruction ?? '' } : null
            )
          }
        >
          <option value="">Nobody</option>
          {others.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <input
          value={value.instruction}
          onChange={(e) => onChange({ ...value, instruction: e.target.value })}
          // Sending stays on ⌘↵ in the message box; Enter here shouldn't submit the form.
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          placeholder="Optional note for them, e.g. review it and add tests"
        />
      )}
    </div>
  )
}

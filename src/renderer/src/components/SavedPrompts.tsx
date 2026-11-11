import { useEffect, useState } from 'react'
import type { SavedPrompt } from '../../../shared/types'

// Settings' list of prompts saved with /save: each by its /name, with a button to delete it.
export function SavedPrompts(): React.JSX.Element {
  const [list, setList] = useState<SavedPrompt[]>([])
  useEffect(() => {
    void window.api.prompts.list().then(setList)
  }, [])
  return (
    <>
      <div className="popover-head">Saved prompts</div>
      {list.length === 0 ? (
        <p className="popover-empty saved-prompts-empty">
          None yet. Type /save and a prompt in any Comms box; /its-name brings it back.
        </p>
      ) : (
        <ul className="saved-prompts">
          {list.map((p) => (
            <li key={p.name} title={p.text}>
              <span className="mono">/{p.name}</span>
              <button
                type="button"
                aria-label={`Delete /${p.name}`}
                onClick={() => void window.api.prompts.remove(p.name).then(setList)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

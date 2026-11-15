import { useEffect, useState } from 'react'
import { useDetails } from './details'
import { errorText } from './fmt'

// The CLAUDE.md in a teammate's folder: notes Claude reads at the start of every task there
// (how to build and test, conventions, what to avoid). Edited here and saved to that file.
export function ProjectNotes({ agentId }: { agentId: string }): React.JSX.Element {
  const [file, setFile] = useState<{ path: string; text: string | null } | null>(null)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const details = useDetails()

  useEffect(() => {
    let alive = true
    window.api.claudeMd
      .get(agentId)
      .then((f) => {
        if (!alive) return
        setFile(f)
        setDraft(f.text ?? '')
      })
      .catch((err) => alive && setNote({ ok: false, text: errorText(err) }))
    return () => {
      alive = false
    }
  }, [agentId])

  if (!file) return <p className="hint">{note?.text ?? 'Reading…'}</p>
  const changed = draft !== (file.text ?? '')
  return (
    <>
      <p className="hint">
        Claude reads these notes at the start of every task in this folder: how to build and test,
        conventions, things to avoid. {file.text === null && 'There is none yet; saving makes it.'}
      </p>
      {details && <div className="mono hint">{file.path}</div>}
      <textarea
        className="project-notes"
        rows={12}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          setNote(null)
        }}
        placeholder={'# Project notes\n\n- Run the tests with `npm test`\n- Keep changes small'}
        spellCheck={false}
      />
      <div className="config-actions">
        <button
          type="button"
          className="primary"
          disabled={!changed}
          onClick={() =>
            void window.api.claudeMd
              .save(agentId, draft)
              .then(() => {
                setFile({ ...file, text: draft })
                setNote({ ok: true, text: 'Saved' })
              })
              .catch((err) => setNote({ ok: false, text: errorText(err) }))
          }
        >
          {details ? 'Save CLAUDE.md' : 'Save notes'}
        </button>
        {changed && (
          <button type="button" onClick={() => setDraft(file.text ?? '')}>
            Undo changes
          </button>
        )}
        {note && <span className={note.ok ? 'saved' : 'composer-error'}>{note.text}</span>}
      </div>
    </>
  )
}

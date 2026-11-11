import { localUrls } from '../previewUrls'

// A Preview button for each local web address in some output (a dev server saying where it
// listens): it opens the page in the preview window.
export function PreviewLinks({ text }: { text: string }): React.JSX.Element | null {
  const urls = localUrls(text)
  if (!urls.length) return null
  return (
    <span className="preview-links">
      {urls.map((u) => (
        <button
          key={u}
          type="button"
          onClick={() => void window.api.preview(u)}
          title={`Open ${u} in the preview window`}
        >
          Preview {u.replace(/^https?:\/\//, '')}
        </button>
      ))}
    </span>
  )
}

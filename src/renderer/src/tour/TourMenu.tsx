import { STEPS, stepIndex } from './steps'
import type { TourControl } from './useTour'

// The Settings popover's tour entries: replay from the start, or pick up where you left off.
export function TourMenu({
  tour,
  close
}: {
  tour: TourControl
  close: () => void
}): React.JSX.Element {
  const at = tour.saved?.step ? stepIndex(tour.saved.step) : -1
  const resumable = !tour.running && at > 0
  return (
    <>
      <div className="popover-head">Guided tour</div>
      <div className="tour-entries">
        <button
          disabled={!!tour.running}
          onClick={() => {
            close()
            tour.start(false)
          }}
        >
          Take the tour
        </button>
        {resumable && (
          <button
            onClick={() => {
              close()
              tour.start(true)
            }}
            title={`Pick up at "${STEPS[at].title}"`}
          >
            Resume where I left off
          </button>
        )}
      </div>
      <p className="popover-empty">
        A short walk around the app with your CEO, and a hands-on demo: you ask the CEO for a
        one-page website and a Web Designer builds it.
      </p>
    </>
  )
}

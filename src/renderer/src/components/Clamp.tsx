import { useLayoutEffect, useRef, useState } from 'react'

// Model-written text cut to a few lines, with "Show all" when there is more.
// ponytail: overflow is measured when the text changes, not on window resize.
export function Clamp({
  lines,
  className,
  children
}: {
  lines: number
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1)
  }, [children, open])
  return (
    <>
      <div
        ref={ref}
        className={open ? className : `${className ?? ''} clamp`}
        style={{ WebkitLineClamp: lines }}
      >
        {children}
      </div>
      {long && (
        <button className="link clamp-toggle" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  )
}

import { type RefObject, useEffect, useState } from 'react'
import { keyPressed } from '../../lib/settings'
import { PLACE_ICONS, PLACE_NAMES, PLACES } from './places'
import { Projects } from './Projects'
import { placeLink } from './routes'

// Lies over the review and takes no width from it, so nothing you read moves when it opens.
export const useProjectsDrawer = (opener: RefObject<HTMLElement | null>) => {
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
    opener.current?.focus()
  }
  const toggle = () => (open ? close() : setOpen(true))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const filtered = event.target instanceof HTMLInputElement && event.target.value !== ''
      const leaves = open && event.key === 'Escape' && !filtered && !document.querySelector('[role="dialog"]')
      if (!leaves && !keyPressed('drawer', event, 'always')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      toggle()
    }
    // Before the page: Esc closes the drawer and does nothing else.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  return { open, toggle, close }
}

export const ProjectsDrawer = ({ pr, onClose }: { pr: string | null; onClose: () => void }) => (
  <>
    <div className="sf-drawer-back" onClick={onClose} />
    <nav className="sf-side sf-drawer" aria-label="Places and projects" onClick={(event) => (event.target as Element).closest('a') && onClose()}>
      {PLACES.map((name) => (
        <a key={name} href={placeLink(name)} className={`sf-place-${name}`}>
          {PLACE_ICONS[name]}
          {PLACE_NAMES[name]}
        </a>
      ))}
      <Projects pr={pr} autoFocus />
    </nav>
  </>
)

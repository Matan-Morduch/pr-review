import type { ReactNode } from 'react'
import { type Named, type Place, placeText, sayNamed } from '../projectOf'
import './projectPath.css'

// A name with its id small beside it. Too long a name is cut; the whole of it is in the title.
export const NamedTicket = ({ id, name, className = '' }: Named & { className?: string }) => (
  <span className={`sf-named ${className}`.trim()} title={sayNamed({ id, name })}>
    <span>{name || id}</span>
    {name && id && <small> {id}</small>}
  </span>
)

const Part = ({ named, href, onClick }: { named: Named; href?: string; onClick?: () => void }) =>
  onClick ? (
    <button type="button" className="sf-path-part" title="Read the ticket here: description, comments, and what Claude found and did" onClick={onClick}>
      <NamedTicket {...named} />
    </button>
  ) : href ? (
    <a href={href} className="sf-path-part">
      <NamedTicket {...named} />
    </a>
  ) : (
    <NamedTicket {...named} />
  )

// The place of something, then what there is to say about it. `title` is the text above it: a name it has already is not said twice.
export const PlaceLine = ({ place, title = '', children }: { place: Place; title?: string; children?: ReactNode }) => {
  if (!place.project) return <>{children}</>
  return (
    <span className="sf-place-line">
      <ProjectPath place={place} subTold={place.sub !== null && place.sub.name !== '' && title.includes(place.sub.name)} />
      {children && <> · {children}</>}
    </span>
  )
}

// Under a heading that names the project, only the sub-ticket is left to say.
export const SubLine = ({ place, children }: { place: Place; children?: ReactNode }) => (
  <span className="sf-place-line">
    {place.sub && (
      <>
        <NamedTicket {...place.sub} className="sf-path" /> ·{' '}
      </>
    )}
    {children}
  </span>
)

// "project › sub-ticket". `subTold`: the text beside it has the name of the sub-ticket already, so here its id is enough.
export const ProjectPath = ({ place, subTold = false, href, subHref, onSub }: { place: Place; subTold?: boolean; href?: string; subHref?: string; onSub?: () => void }) => {
  const { project, sub } = place
  if (!project) return null
  return (
    <span className={sub ? 'sf-path two' : 'sf-path'} title={placeText(place)}>
      <Part named={project} href={href} />
      {sub && (
        <>
          <span className="sf-path-arrow"> › </span>
          {subTold ? <small className="sf-path-id">{sub.id}</small> : <Part named={sub} href={subHref} onClick={onSub} />}
        </>
      )}
    </span>
  )
}

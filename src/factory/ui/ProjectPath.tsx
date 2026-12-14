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

// "project › sub-ticket". `subTold`: the text beside it has the name of the sub-ticket already, so here its id is enough.
export const ProjectPath = ({ place, subTold = false, href, subHref, onSub }: { place: Place; subTold?: boolean; href?: string; subHref?: string; onSub?: () => void }) => {
  const { project, sub } = place
  if (!project && !sub) return null
  return (
    <span className={sub && project ? 'sf-path two' : 'sf-path'} title={placeText(place)}>
      {project ? <Part named={project} href={href} /> : <span className="sf-path-none">No project</span>}
      {sub && (
        <>
          <span className="sf-path-arrow"> › </span>
          <Part named={subTold ? { id: sub.id, name: '' } : sub} href={subHref} onClick={onSub} />
        </>
      )}
    </span>
  )
}

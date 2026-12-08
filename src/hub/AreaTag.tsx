import { AREA_LABEL, type DeskArea, isDeskArea, projectArea } from './desk'
import { setProjectArea, useDesk } from './useDesk'

export const AreaTag = ({ project }: { project: string }) => {
  const { items, areas } = useDesk()
  const { area, tagged } = projectArea(items ?? [], areas, project)
  return (
    <select
      className={`area-tag area-tag-${area}${tagged ? ' area-tag-set' : ''}`}
      value={tagged ? area : ''}
      aria-label={`Desk area for ${project}`}
      title={tagged ? 'You tagged this project. Pick Auto to let the Desk decide.' : 'The Desk picked this from the project items. Pick one to tag it.'}
      draggable={false}
      onDragStart={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => void setProjectArea(project, isDeskArea(event.target.value) ? event.target.value : null)}
    >
      <option value="">{tagged ? 'Auto' : `Auto: ${AREA_LABEL[area]}`}</option>
      {(Object.keys(AREA_LABEL) as DeskArea[]).map((option) => (
        <option key={option} value={option}>
          {AREA_LABEL[option]}
        </option>
      ))}
    </select>
  )
}

import { timeAgo } from '../../lib/time'
import { restoreProject } from '../settings/ProjectSetup'
import type { ProjectsView } from '../settings/projects'
import { useResource } from '../shell/api'
import { Btn, Group, Label, Row } from '../ui/kit'
import { NamedTicket } from '../ui/ProjectPath'

// Projects you archived on their page. Everything they had is kept, so they come back as they were.
export const ArchivedProjects = () => {
  const { data, reload } = useResource<ProjectsView>('/settings/projects')
  const archived = data?.archived ?? []
  if (archived.length === 0) return null
  return (
    <>
      <Label>Archived projects · {archived.length}</Label>
      <Group lines label="Archived projects">
        {archived.map(({ ticket, title, archivedAt }) => (
          <Row
            key={ticket}
            id={ticket}
            tone="waiting"
            title={<NamedTicket id={ticket} name={title === ticket ? '' : title} />}
            detail={`Archived ${timeAgo(archivedAt).replace(/^now$/, 'just now')}`}
            actions={
              <Btn onClick={() => restoreProject(ticket).then(reload)} aria-label={`Put ${ticket} back`}>
                Put back
              </Btn>
            }
          />
        ))}
      </Group>
    </>
  )
}

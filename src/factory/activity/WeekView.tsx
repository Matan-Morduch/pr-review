import { useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Group, Label, LinkBtn, Loading, Row } from '../ui/kit'
import { measureLines, type WeekAnswer } from './activityView'
import { usePlaces } from '../usePlaces'
import { sayNamed } from '../projectOf'
import { Trouble } from './parts'
import { ProjectCosts } from './ProjectCosts'

export const WeekView = () => {
  const places = usePlaces()
  const { data, error } = useResource<WeekAnswer>('/events/measures', 60_000)
  const read = data?.thisWeek.read
  const audit = data?.thisWeek.foldAudit
  return (
    <>
      <Trouble error={error} />
      {read && (
        <>
          <Label>This week · how much you read</Label>
          <div className="sf-card act-week">
            <b>{read.percent}%</b>
            <div>
              <span className="sf-row-title">You read {read.percent}% of changed lines</span>
              {read.before && (
                <div className="sf-row-detail">
                  {read.percent < read.before.percent ? 'Down from' : read.percent > read.before.percent ? 'Up from' : 'The same as'} {read.before.percent}% {read.before.weeks === 1 ? 'last week' : `${read.before.weeks} weeks ago`}
                </div>
              )}
            </div>
          </div>
          <Group lines label="By tag">
            {read.tags.map(({ tag, lines, percent }) => (
              <Row key={tag} tone={tag === 'logic' ? 'moving' : 'waiting'} title={tag} detail={`${lines.toLocaleString('en-US')} lines · you read ${percent}%`} actions={<span className={tag === 'logic' ? 'act-value logic' : 'act-value'}>{percent}%</span>} />
            ))}
            {read.laterBugs && (
              <Row
                tone={read.laterBugs.length > 0 ? 'you' : 'done'}
                title="Bugs found later in lines you did not read"
                detail={read.laterBugs.length > 0 ? read.laterBugs.map((bug) => `${sayNamed({ id: bug.ticket, name: places.nameOf(bug.ticket) })}, in a ${bug.tag} step`).join(' · ') : 'none this week'}
                actions={read.laterBugs[0] && <LinkBtn href={itemLink(`bug:${read.laterBugs[0].ticket}`)}>Open</LinkBtn>}
              />
            )}
          </Group>
        </>
      )}
      <Label>This week · how the factory did</Label>
      {!data && !error && <Loading />}
      {data && (
        <Group lines label="Measures">
          {audit && <Row tone={audit.checked === 0 ? 'waiting' : audit.hiddenLogic > 0 ? 'you' : 'done'} title="Fold checks" detail="folded steps that hid logic, of the ones you checked" actions={<span className="act-value">{audit.checked === 0 ? 'nothing yet' : `${audit.hiddenLogic} of ${audit.checked}`}</span>} />}
          {measureLines(data).map((line) => (
            <Row key={line.name} tone={line.tone} title={line.name} detail={line.detail} actions={<span className="act-value">{line.value}</span>} />
          ))}
        </Group>
      )}
      <ProjectCosts />
      {data?.thisWeek.since && <div className="sf-muted">Counted since {new Date(data.thisWeek.since).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.</div>}
    </>
  )
}

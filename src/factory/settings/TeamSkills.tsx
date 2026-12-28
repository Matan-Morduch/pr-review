import { type MachineSkills, skillName, type SkillsState, stateOfSkills } from '../../hub/teamSkills'
import { call, useResource } from '../shell/api'
import { tried } from '../activity/parts'
import { Btn, Group, Label, Pill, Row, type Tone, Trouble } from '../ui/kit'

interface View {
  machines: { id: string; name: string; skills?: MachineSkills }[]
}

const SHOWN: Record<SkillsState, { tone: Tone; text: string }> = {
  newest: { tone: 'done', text: 'newest versions' },
  none: { tone: 'waiting', text: 'no team skills' },
  away: { tone: 'waiting', text: 'no answer' },
  failed: { tone: 'stopped', text: 'not updated' },
  unknown: { tone: 'waiting', text: 'not checked yet' },
}

const when = (at: string) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const About = ({ skills }: { skills: MachineSkills }) => {
  const names = Object.entries(skills.versions).map(([id, version]) => `${skillName(id)} ${version}`)
  return (
    <>
      {skills.checkedAt ? `Checked ${when(skills.checkedAt)}` : 'Not checked yet'}
      {skills.away && ' · updated within 10 minutes after it is back'}
      {names.length > 0 && <div>{names.join(' · ')}</div>}
      {skills.changes.length > 0 && (
        <div>
          Last update {when(skills.changes[0].at)}: {skills.changes.map((change) => `${skillName(change.id)} ${change.from} → ${change.to}`).join(' · ')}
        </div>
      )}
      {skills.problem && !skills.away && <div>{skills.problem}</div>}
    </>
  )
}

/** The skills the team shares, per machine: which version it has, and what the last update changed. */
export const TeamSkills = () => {
  const { data, error, reload } = useResource<View>('/machines/team-skills', 60_000)
  if (!data) return <Trouble error={error} />
  return (
    <>
      <div className="sf-line">
        <Label>Team skills for Claude</Label>
        <span className="sf-right">
          <Btn look="ghost" busyText="Updating…" onClick={() => tried(() => call('/machines/team-skills', {})).then(reload)}>
            Update now
          </Btn>
        </span>
      </div>
      <Group label="Team skills for Claude">
        {data.machines.map(({ id, name, skills }) => {
          const { tone, text } = SHOWN[stateOfSkills(skills)]
          return <Row key={id} id={`skills:${id}`} tone={tone} title={name} pill={<Pill tone={tone}>{text}</Pill>} detail={skills && <About skills={skills} />} />
        })}
      </Group>
      <p className="sf-muted">The app looks for new versions every hour and installs them on every machine. A Claude session that is already open gets them when you start it again.</p>
    </>
  )
}

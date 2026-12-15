import { useState } from 'react'
import type { BugPr, ItemTone } from '../itemTypes'
import { Btn, Group, Label, Row } from '../ui/kit'
import { sideTitle } from '../shell/sideProjects'
import { splitBugPrs } from './prsOfBug'

const TONE: Record<BugPr['state'], ItemTone> = { open: 'waiting', merged: 'done', closed: 'stopped' }
const WORD: Record<BugPr['state'], string> = { open: 'open', merged: 'merged', closed: 'closed without merging' }

const PrRow = ({ pr }: { pr: BugPr }) => <Row tone={TONE[pr.state]} title={sideTitle(pr.title)} href={pr.href} detail={[pr.title !== `#${pr.number}` && `#${pr.number}`, WORD[pr.state], pr.author && `by ${pr.author}`].filter(Boolean).join(' · ')} />

// Every pull request that names the bug in its title or is linked on its ticket, yours and your teammates'.
export const BugPrs = ({ prs, ticket }: { prs: BugPr[]; ticket: string | null }) => {
  const [showClosed, setShowClosed] = useState(false)
  if (prs.length === 0) return null
  const { shown, closed } = splitBugPrs(prs)
  return (
    <>
      <Label>Pull requests{ticket ? ` of ${ticket}` : ''}</Label>
      <Group label="Pull requests">
        {shown.map((pr) => (
          <PrRow key={pr.number} pr={pr} />
        ))}
        {closed.length > 0 && (
          <Row
            tone="stopped"
            title={`${closed.length} closed without merging`}
            actions={
              <Btn look="ghost" aria-expanded={showClosed} aria-label={`${showClosed ? 'Hide' : 'Show'} the pull requests closed without merging`} onClick={() => setShowClosed(!showClosed)}>
                {showClosed ? 'Hide' : 'Show'}
              </Btn>
            }
          />
        )}
        {showClosed && closed.map((pr) => <PrRow key={pr.number} pr={pr} />)}
      </Group>
    </>
  )
}

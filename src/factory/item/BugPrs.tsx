import type { BugPr, ItemTone } from '../itemTypes'
import { Group, Label, Row } from '../ui/kit'
import { sideTitle } from '../shell/sideProjects'

const TONE: Record<BugPr['state'], ItemTone> = { open: 'waiting', merged: 'done', closed: 'stopped' }
const WORD: Record<BugPr['state'], string> = { open: 'open', merged: 'merged', closed: 'closed without merging' }

// Every pull request that names the bug, yours and your teammates'.
export const BugPrs = ({ prs }: { prs: BugPr[] }) =>
  prs.length === 0 ? null : (
    <>
      <Label>Pull requests</Label>
      <Group label="Pull requests">
        {prs.map((pr) => (
          <Row key={pr.number} tone={TONE[pr.state]} title={sideTitle(pr.title)} href={pr.href} detail={[pr.title !== `#${pr.number}` && `#${pr.number}`, WORD[pr.state], pr.author && `by ${pr.author}`].filter(Boolean).join(' · ')} />
        ))}
      </Group>
    </>
  )

import { useState } from 'react'
import { changesOf, readDraft } from '../autopilotDraft'
import { type AutopilotStatus, AutopilotTable } from '../AutopilotTable'
import { ALL } from '../autopilotWork'
import { useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Group, LinkBtn, Problem } from '../ui/kit'
import { Continue, Frame, SetupRow, type StepProps } from './parts'

const LATER = [
  { name: 'Alerts', text: 'Claude reads your alert channels every hour. Needs Slack and at least one channel.', button: 'Choose channels', href: placeLink('settings', { section: 'slack' }) },
  { name: 'Test on demo', text: 'Claude tries a feature in a browser, like a user. Needs write access to anchor-g/playwright-e2e on GitHub.', button: 'How it works', href: placeLink('settings', { section: 'how-to-use' }) },
  { name: 'Deploy to production', text: 'Shows what waits for production and deploys it. Needs the anchor-deployment repo and access to its workflow.', button: 'Set up', href: placeLink('deploy', { setup: '1' }) },
]

export const AutopilotStep = ({ next }: StepProps) => {
  const { data, reload } = useResource<AutopilotStatus>('/autopilot')
  const [problem, setProblem] = useState<string | null>(null)
  const go = () => {
    if (data && changesOf(readDraft(window.localStorage, ALL), data.all)) return setProblem('You chose something else but did not save it. Press Save or Cancel first.')
    setProblem(null)
    return next()
  }
  return (
    <Frame title="How much Claude may do" sub="Autopilot starts the next step of your work by itself. You choose how far it may go." video="autopilot" foot={<Continue onClick={go} />}>
      <AutopilotTable
        place={ALL}
        onChanged={() => {
          setProblem(null)
          return reload()
        }}
      />
      <Problem>{problem}</Problem>
      <h2 className="su-h2">When you need more</h2>
      <Group label="When you need more">
        {LATER.map((one) => (
          <SetupRow key={one.name} name={one.name} text={one.text} end={<LinkBtn href={one.href}>{one.button}</LinkBtn>} />
        ))}
      </Group>
    </Frame>
  )
}

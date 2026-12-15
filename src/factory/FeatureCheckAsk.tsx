import type { Level } from './autopilot'
import type { AutopilotStatus } from './AutopilotTable'
import { call, useResource } from './shell/api'
import { Btn } from './ui/kit'

const CHOICES: [Level, string][] = [
  ['self', 'By itself'],
  ['ask', 'Ask me'],
  ['never', 'Never'],
]

// Asked once on a project that never chose this row: its default moved from By itself to Ask me.
export const FeatureCheckAsk = ({ project }: { project: string }) => {
  const { data, reload } = useResource<AutopilotStatus>(`/autopilot?project=${encodeURIComponent(project)}`)
  if (!data?.project?.unanswered?.includes('feature-check')) return null
  const choose = (level: Level) => call('/autopilot/setup', { ticket: project, answers: { 'feature-check': level } }).then(reload)
  return (
    <section className="sf-card" aria-label="Dev test when all PRs are merged">
      <b>Run the dev test on demo by itself when all PRs are merged?</b>
      <div className="sf-card-actions">
        {CHOICES.map(([level, label]) => (
          <Btn key={level} look={level === 'ask' ? 'primary' : undefined} onClick={() => choose(level)}>
            {label}
          </Btn>
        ))}
      </div>
    </section>
  )
}

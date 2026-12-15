import type { StepState, StepView } from '../../hub/agentSteps'
import { aliveLine } from './runStatus'

const PHASE: Record<StepState, string> = { done: 'passed', now: 'current', next: '', failed: 'failed', skipped: '' }

interface Props {
  run: { state: string; startedAt: string | null; finishedAt: string | null }
  steps: StepView[] | null
  lastAt: string | null
  latest: string
  now: number
}

export const RunStatusHead = ({ run, steps, lastAt, latest, now }: Props) => {
  const alive = aliveLine(now, run, lastAt)
  return (
    <div className="act-status" role="status" aria-label="Where it is">
      {steps && (
        <ol className="sf-track act-phases" aria-label="Phases">
          {steps.map((step) => (
            <li key={step.key} className={PHASE[step.state]} aria-current={step.state === 'now' ? 'step' : undefined}>
              {step.label}
            </li>
          ))}
        </ol>
      )}
      <div className={alive.stuck ? 'act-alive stuck' : 'act-alive'}>{alive.text}</div>
      {latest && <div className="act-latest">{latest}</div>}
    </div>
  )
}

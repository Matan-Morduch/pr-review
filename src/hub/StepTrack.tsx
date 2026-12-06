import type { StepView } from './agentSteps'

const MARK: Record<StepView['state'], string> = { done: '✓', now: '', next: '', failed: '✕', skipped: '–' }
const SPOKEN: Record<StepView['state'], string> = { done: ' done', now: ' in progress', next: ' not started', failed: ' failed', skipped: ' skipped' }

const Note = ({ step }: { step: StepView }) => {
  if (step.state === 'skipped') return <span className="step-note">skipped</span>
  if (!step.note) return step.key === 'polish' && step.state === 'next' ? <span className="step-note">only the first time</span> : null
  if (!step.href) return <span className="step-note">{step.note}</span>
  const external = step.href.startsWith('http')
  return (
    <a className="step-note step-link" href={step.href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>
      {step.key === 'ticket' ? (/[A-Z][A-Z0-9]+-\d+/.exec(step.note)?.[0] ?? step.note) : step.note}
    </a>
  )
}

export const StepTrack = ({ steps, compact = false }: { steps: StepView[]; compact?: boolean }) => (
  <ol className={compact ? 'step-track step-track-compact' : 'step-track'} aria-label="Progress">
    {steps.map((step) => (
      <li key={step.key} className={`step step-${step.state}`} title={step.note ? `${step.label}: ${step.note}` : step.label}>
        <span className="step-mark" aria-hidden="true">
          {step.state === 'now' ? <span className="spinner" /> : MARK[step.state]}
        </span>
        <span className="step-label">
          {step.label}
          {!compact && <Note step={step} />}
        </span>
        <span className="visually-hidden">{SPOKEN[step.state]}</span>
      </li>
    ))}
  </ol>
)

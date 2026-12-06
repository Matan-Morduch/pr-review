import type { StepView } from './agentSteps'

const MARK: Record<StepView['state'], string> = { done: '✓', now: '', next: '', failed: '✕' }

export const StepTrack = ({ steps, compact = false }: { steps: StepView[]; compact?: boolean }) => (
  <ol className={compact ? 'step-track step-track-compact' : 'step-track'} aria-label="Progress">
    {steps.map((step) => (
      <li key={step.key} className={`step step-${step.state}`} title={step.note ? `${step.label}: ${step.note}` : step.label}>
        <span className="step-mark" aria-hidden="true">
          {step.state === 'now' ? <span className="spinner" /> : MARK[step.state]}
        </span>
        <span className="step-label">
          {step.label}
          {!compact && step.note && <span className="step-note">{step.note}</span>}
        </span>
        <span className="visually-hidden">{step.state === 'done' ? ' done' : step.state === 'now' ? ' in progress' : step.state === 'failed' ? ' failed' : ' not started'}</span>
      </li>
    ))}
  </ol>
)

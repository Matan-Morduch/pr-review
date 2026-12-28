import type { FixProgress } from '../../hub/fixProgress'
import type { ConflictFixShown } from '../../hub/previewTest'
import type { Notice } from '../../components/pr/StateBar'
import { LinkBtn, Mark } from '../ui/kit'
import { ConflictFix, runLink } from './ConflictFix'

const TONE = { fixing: 'moving', preview: 'moving', testing: 'moving', stuck: 'stopped', bug: 'you', passed: 'done' } as const
const STEP_MARK = { done: '✓', now: '●', stuck: '■', next: '○' } as const
const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Where the fix you clicked is. It stays in sight while you scroll the list. */
export const FixProgressBar = ({ progress, conflictFix, onFixConflicts }: { progress: FixProgress; conflictFix: ConflictFixShown | null; onFixConflicts: (() => unknown) | null }) => {
  const stuck = progress.steps.find((step) => step.state === 'stuck')
  return (
    <section className={`pt-progress ${progress.stage}`} aria-label="Progress of the fix" role="status">
      <div className="pt-progress-head">
        <Mark tone={TONE[progress.stage]} />
        <b>{progress.title}</b>
        {progress.watch && (
          <LinkBtn look="ghost" href={runLink(progress.watch)}>
            Watch
          </LinkBtn>
        )}
      </div>
      <ol>
        {progress.steps.map((step) => (
          <li key={step.name} className={step.state} aria-current={step.state === 'now' || step.state === 'stuck' ? 'step' : undefined}>
            <span aria-hidden="true">{STEP_MARK[step.state]}</span>
            <div>
              <b>{step.name}</b>
              <span>
                {step.state === 'stuck' && progress.stage === 'stuck' ? 'stopped' : step.text}
                {step.at && ` · ${clock(step.at)}`}
              </span>
            </div>
          </li>
        ))}
      </ol>
      {progress.stage === 'stuck' && stuck && (
        <p>
          {stuck.text}
          {conflictFix && onFixConflicts && <ConflictFix shown={conflictFix} fix={onFixConflicts} look="primary" />}
        </p>
      )}
    </section>
  )
}

/** The same on every other tab of the PR, one line. */
export const fixNotice = (progress: FixProgress | null | undefined, onOpen: () => unknown): Notice | null => {
  if (!progress || progress.stage === 'passed' || progress.stage === 'bug') return null
  const stuck = progress.stage === 'stuck'
  return { id: 'preview-fix', label: progress.title, sub: stuck ? 'it does not go on by itself' : 'it goes on by itself', shape: stuck ? 'needs-you' : 'moving', actions: [{ label: 'See where it is', look: stuck ? 'primary' : 'ghost', leaves: true, run: onOpen }] }
}

import { useState } from 'react'
import { Btn, Tag } from '../ui/kit'
import type { StepJudgement } from './steps'
import type { StepsView } from './useSteps'
import './stepTags.css'
import { Caret } from '../ui/Caret'

// In the narrow list the name of the step matters more than the whole tag.
export const StepTag = ({ judgement, isShort = false }: { judgement: StepJudgement | null; isShort?: boolean }) =>
  judgement?.label ? (
    <span className="sf step-tag" title={judgement.label === 'claimed mechanical' ? 'Claude says this step is mechanical; the app could not prove it, so it stays open' : undefined}>
      <Tag>{isShort && judgement.label === 'claimed mechanical' ? 'claimed' : judgement.label}</Tag>
    </span>
  ) : null

const OPEN_KEY = 'pr-review.folded-open'
const lineText = (count: number) => `${count} line${count === 1 ? '' : 's'}`

export const FoldedSteps = ({ steps, current, onPick }: { steps: StepsView; current: string | null; onPick: (id: string) => void }) => {
  const [open, setOpen] = useState(() => window.localStorage.getItem(OPEN_KEY) === '1')
  const { folded } = steps
  if (folded.length === 0) return null
  const toggle = () => {
    window.localStorage.setItem(OPEN_KEY, open ? '0' : '1')
    setOpen(!open)
  }
  const isOpen = open || folded.some(({ step }) => step.id === current)
  return (
    <section className="sf folded-steps">
      <button type="button" className="folded-head" aria-expanded={isOpen} onClick={toggle}>
        <Caret open={isOpen} />
        <span>
          {folded.length} proven mechanical · {lineText(folded.reduce((sum, { lines }) => sum + lines, 0))}
        </span>
      </button>
      {isOpen && (
        <ul>
          {folded.map(({ step, judgement, lines }) => (
            <li key={step.id}>
              <button type="button" aria-current={step.id === current} onClick={() => onPick(step.id)} title={step.why}>
                <b>{step.title}</b>
                <span>
                  {judgement.note} · {lineText(lines)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export const StepTagLine = ({ steps, id }: { steps: StepsView; id: string }) => {
  const judgement = steps.of(id)
  if (!judgement?.label) return null
  return (
    <div className="sf step-tag-line">
      <Tag>{judgement.label}</Tag>
      <span>{judgement.folded ? `Folded: ${judgement.note}` : judgement.note}</span>
      {judgement.yours ? (
        <Btn look="ghost" onClick={() => steps.sayLogic(id, false)} busyText="Saving…">
          Undo
        </Btn>
      ) : (
        judgement.label !== 'logic' && (
          <Btn look="ghost" onClick={() => steps.sayLogic(id, true)} busyText="Saving…" title="A wrong tag: this step decides something. The next order learns it.">
            This is logic
          </Btn>
        )
      )}
    </div>
  )
}

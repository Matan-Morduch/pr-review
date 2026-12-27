import { type ReactNode, useState } from 'react'
import { type FlowId, videoOf } from '../../help/howToUse'
import { copyText } from '../../lib/copyText'
import { useMachines } from '../../lib/machines'
import type { SetupView } from '../../../server/setup'
import { Btn, LinkBtn, Pill } from '../ui/kit'
import type { SetupChange } from './setupState'

export interface StepProps {
  view: SetupView
  // Saves what was skipped and opens the next step, or Work after the last one.
  next: (skipped?: SetupChange['skipped']) => Promise<unknown>
}

// The name on the pages comes from the setup; the list of machines may still say its address.
export const useOtherMachines = () => {
  const machines = useMachines()
  return { ...machines, others: machines.machines.filter((machine) => !machine.builtIn), own: machines.loads?.find((load) => load.id === machines.defaultMachine) ?? null }
}

export const Ready = () => <Pill tone="done">Ready</Pill>
export const NeedsYou = () => <Pill tone="you">Needs you</Pill>
export const Optional = () => <Pill>Optional</Pill>
export const Checking = () => (
  <Pill>
    <span className="sf-spin su-spin" aria-hidden="true" /> Checking
  </Pill>
)

// The whole width under the first line is for what to do about it.
export const SetupRow = ({ name, text, end, children }: { name: ReactNode; text: ReactNode; end?: ReactNode; children?: ReactNode }) => (
  <li className="su-row">
    <div className="su-row-head">
      <div className="su-row-text">
        <b>{name}</b>
        <span className="sf-muted">{text}</span>
      </div>
      {end && <div className="su-row-end">{end}</div>}
    </div>
    {children}
  </li>
)

export const Command = ({ text, children }: { text: string | null; children?: ReactNode }) => {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await copyText(text ?? '')
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }
  return (
    <>
      {text && <code className="su-command">{text}</code>}
      <div className="su-buttons">
        {text && <Btn onClick={copy}>{copied ? 'Copied' : 'Copy'}</Btn>}
        {children}
      </div>
    </>
  )
}

export const Frame = ({ title, sub, video, foot, children }: { title: string; sub: ReactNode; video: FlowId; foot: ReactNode; children: ReactNode }) => {
  const watch = videoOf(video)
  return (
    <>
      <header className="su-head">
        <h1>{title}</h1>
        <p className="sf-muted">{sub}</p>
      </header>
      {children}
      <footer className="su-foot">
        {watch && (
          <LinkBtn look="ghost" href={watch} external>
            Watch this step
          </LinkBtn>
        )}
        <div className="su-foot-end">{foot}</div>
      </footer>
    </>
  )
}

export const Continue = ({ onClick, children = 'Continue' }: { onClick: () => unknown; children?: ReactNode }) => (
  <Btn look="primary" onClick={onClick}>
    {children}
  </Btn>
)

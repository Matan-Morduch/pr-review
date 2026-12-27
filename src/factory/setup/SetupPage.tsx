import { type ComponentType, useEffect, useRef } from 'react'
import type { SetupView } from '../../../server/setup'
import { openPage } from '../../lib/pageHistory'
import { call, useResource } from '../shell/api'
import { placeLink, setupLink } from '../shell/routes'
import { Btn, Loading, Toasts, Trouble } from '../ui/kit'
import { AutopilotStep } from './AutopilotStep'
import { ComputerStep } from './ComputerStep'
import { ConnectStep } from './ConnectStep'
import { MachinesStep } from './MachinesStep'
import type { StepProps } from './parts'
import { PracticeStep } from './PracticeStep'
import { isStep, positionOf, type SetupChange, stepAfter, type StepId, STEPS } from './setupState'
import '../settings/settings.css'
import './setup.css'

const PAGES: Record<StepId, ComponentType<StepProps>> = { computer: ComputerStep, connect: ConnectStep, machines: MachinesStep, autopilot: AutopilotStep, practice: PracticeStep }

const save = (change: SetupChange) => call<SetupView>('/setup', change, 'PUT')

const Steps = ({ now, reached }: { now: StepId; reached: StepId }) => (
  <ol className="su-steps">
    {STEPS.map((step, position) => {
      const isOpen = position <= positionOf(reached)
      const inside = (
        <>
          <span className="su-step-mark" aria-hidden="true">
            {position < positionOf(now) ? '✓' : position + 1}
          </span>
          <span className="su-step-name">{step.name}</span>
        </>
      )
      return (
        <li key={step.id} className={position < positionOf(now) ? 'done' : step.id === now ? 'now' : undefined}>
          {isOpen ? (
            <a href={setupLink(step.id)} aria-current={step.id === now ? 'step' : undefined}>
              {inside}
            </a>
          ) : (
            <span>{inside}</span>
          )}
        </li>
      )
    })}
  </ol>
)

export const SetupPage = ({ step: asked }: { step: string | null }) => {
  const { data: view, error, reload } = useResource<SetupView>('/setup')
  const step = isStep(asked) ? asked : null
  const start = view?.start
  const main = useRef<HTMLElement>(null)
  // Without a step in the address you go on where you stopped, and the address says so for a reload.
  useEffect(() => {
    if (!step && start) window.history.replaceState(window.history.state, '', setupLink(start))
  }, [step, start])
  const now = step ?? start
  const saved = view?.state.step
  useEffect(() => {
    if (step && saved && step !== saved) void save({ step }).catch(() => undefined)
    // Once per step, as soon as the saved place is known; a later answer of the server is not a new place.
  }, [step, saved === undefined])
  useEffect(() => void main.current?.scrollTo(0, 0), [now])
  const leave = async () => {
    await save({ leave: true })
    openPage(placeLink('work'))
  }
  const next: StepProps['next'] = async (skipped) => {
    const after = now && stepAfter(now)
    await save(after ? { step: after, skipped } : { finish: true, skipped })
    await reload()
    openPage(after ? setupLink(after) : placeLink('work'))
  }
  const Page = now && PAGES[now]
  return (
    <div className="sf su">
      <nav className="su-side" aria-label="Setup steps">
        <div className="su-brand">
          <img src="/favicon.svg" alt="" width={36} height={36} />
          <div>
            <b>Software Factory</b>
            <span className="sf-muted">Setup</span>
          </div>
        </div>
        {now && view && <Steps now={now} reached={positionOf(now) > positionOf(view.state.reached) ? now : view.state.reached} />}
        <p className="su-later sf-muted">Everything here can be changed later in Settings.</p>
        <Btn look="ghost" className="su-leave" onClick={leave}>
          Leave the setup
        </Btn>
      </nav>
      <main className="su-main" ref={main}>
        <div className="su-content" key={now}>
          {!view && (error ? <Trouble title="The setup could not be read." error={error} /> : <Loading />)}
          {view && Page && <Page view={view} next={next} />}
        </div>
      </main>
      <Toasts />
    </div>
  )
}

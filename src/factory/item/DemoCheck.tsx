import { useState } from 'react'
import type { ItemDetail } from '../itemTypes'
import { call, useResource } from '../shell/api'
import type { AutopilotStatus } from '../AutopilotTable'
import { Btn, Sheet } from '../ui/kit'
import { readKept, saveKept } from './store'

type Check = NonNullable<ItemDetail['demoCheck']>

const LEVEL = { self: 'By itself', ask: 'Ask me', never: 'Never' } as const

const choose = (item: string, on: boolean, why: string) => call('/item/mark', { id: item, featureCheck: on ? 'on' : 'off', why })

export const demoCheckLabel = (check: Check) => `Test the whole feature on demo: ${check.on ? 'On' : 'Off'}…`

const adviceText = (check: Check) => (check.advice ? `Claude suggests ${check.advice.on ? 'On' : 'Off'}${check.advice.why ? `: ${check.advice.why}` : ''}` : '')

// Claude suggested no check in the plan: you decide before Verify, and until you do the check stays on.
export const DemoCheckAdvice = ({ item, check, done }: { item: string; check: Check; done: () => Promise<void> }) => {
  if (!check.advice || check.advice.on || check.chosen || check.skipped) return null
  return (
    <section className="sf-card" aria-label="Test the whole feature on demo">
      <b>Test the whole feature on demo once all PRs are merged?</b>
      <span className="sf-muted">{adviceText(check)}. Until you choose, the test stays on.</span>
      <div className="sf-card-actions">
        <Btn onClick={() => choose(item, true, '').then(done)}>Keep it on</Btn>
        <Btn look="primary" onClick={() => choose(item, false, check.advice?.why ?? '').then(done)}>
          Turn it off
        </Btn>
      </div>
    </section>
  )
}

export const DemoCheckSheet = ({ item, project, check, onClose, done }: { item: string; project: string | null; check: Check; onClose: () => void; done: () => Promise<void> }) => {
  const [on, setOn] = useState(check.on)
  const [why, setWhy] = useState(() => readKept(item, 'demo-check-why') || check.chosen?.why || '')
  const pilot = useResource<AutopilotStatus>(project ? `/autopilot?project=${encodeURIComponent(project)}` : null)
  const level = pilot.data?.project?.levels['feature-check']
  const keep = (text: string) => {
    setWhy(text)
    saveKept(item, 'demo-check-why', text)
  }
  const save = async () => {
    await choose(item, on, why.trim())
    saveKept(item, 'demo-check-why', '')
    await done()
    onClose()
  }
  return (
    <Sheet
      title="Test the whole feature on demo"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={save}>
            Save
          </Btn>
        </>
      }
    >
      {check.advice && <span className="sf-muted">{adviceText(check)}.</span>}
      <fieldset className="sf-choices">
        <legend className="sf-hidden">Test the whole feature on demo</legend>
        <label>
          <input type="radio" name="demo-check" checked={on} onChange={() => setOn(true)} />
          <b>On</b>
          <span className="sf-muted">When all PRs are merged, Claude tests it on demo in Verify{level ? `; in Autopilot this is set to ${LEVEL[level]}` : ''}.</span>
        </label>
        <label>
          <input type="radio" name="demo-check" checked={!on} onChange={() => setOn(false)} />
          <b>Off</b>
          <span className="sf-muted">When all PRs are merged, Verify is skipped and the item goes to Close. Autopilot does not start the test for this feature.</span>
        </label>
      </fieldset>
      <label className="sf-field">
        <span className="sf-muted">Why (optional, kept in the history)</span>
        <input value={why} placeholder="Only the backend changed, a user sees nothing new" onChange={(event) => keep(event.target.value)} />
      </label>
    </Sheet>
  )
}

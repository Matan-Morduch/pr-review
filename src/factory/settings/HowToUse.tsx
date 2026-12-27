import { useState } from 'react'
import { FLOW_GROUPS, type FlowId, flowsIn } from '../../help/howToUse'
import { Label } from '../ui/kit'
import { WatchVideo } from '../ui/WatchVideo'
import './howToUse.css'

const OPEN_KEY = 'pr-review.how-to-use-open'

const readOpen = (): FlowId[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is FlowId => typeof id === 'string') : []
  } catch {
    return []
  }
}

// Settings › How to use: the flows a new teammate needs, in order, each with its video and its written steps.
export const HowToUse = () => {
  const [open, setOpen] = useState<FlowId[]>(readOpen)
  const toggle = (id: FlowId, on: boolean) => {
    const next = on ? [...new Set([...open, id])] : open.filter((one) => one !== id)
    setOpen(next)
    try {
      window.localStorage.setItem(OPEN_KEY, JSON.stringify(next))
    } catch {
      // Without storage the flows only close again on reload.
    }
  }
  return (
    <>
      {FLOW_GROUPS.map((group) => (
        <section key={group} className="sf-block" aria-label={group}>
          <Label>{group}</Label>
          <ul className="sf-group sf-how">
            {flowsIn(group).map((flow) => (
              <li key={flow.id}>
                <details open={open.includes(flow.id)} onToggle={(event) => event.currentTarget.open !== open.includes(flow.id) && toggle(flow.id, event.currentTarget.open)}>
                  <summary>
                    <span className="sf-how-title">
                      <b>{flow.title}</b>
                      <span className="sf-muted sf-small">{flow.summary}</span>
                    </span>
                  </summary>
                  <ol className="sf-how-steps">
                    {flow.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </details>
                <WatchVideo flow={flow.id} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

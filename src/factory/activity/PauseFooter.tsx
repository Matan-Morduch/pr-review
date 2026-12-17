import type { Limits } from '../autopilot'
import { call, useResource } from '../shell/api'
import { Btn } from '../ui/kit'
import { pauseText } from './activityView'
import { tried } from './parts'

export interface AutopilotAnswer {
  paused: string | null
  limit: { reached: 'cap' | 'budget' } | null
  limits: Limits
  today: { runs: number; cost: number }
}

// The sidebar and Activity show the same switch, so both read it here.
export const useAutopilot = () => {
  const { data, reload } = useResource<AutopilotAnswer>('/autopilot', 30_000)
  const paused = data !== null && data.paused !== null
  const toggle = () => tried(() => call('/autopilot/pause', { paused: !paused }), paused ? 'Autopilot works again.' : 'Autopilot is paused. What runs finishes, nothing new starts by itself.').then(reload)
  return { data, paused, toggle, text: pauseText(data) }
}

export const PauseFooter = () => {
  const { data, paused, toggle, text } = useAutopilot()
  if (!data) return null
  return (
    <footer>
      <span className="sf-side-note">{text}</span>
      <Btn look="ghost" onClick={toggle}>
        {paused ? 'Resume' : 'Pause all'}
      </Btn>
    </footer>
  )
}

import { useState } from 'react'
import { call } from '../shell/api'
import { Btn } from '../ui/kit'
import { tried } from './parts'

export const StopRun = ({ id, onStopped, ghost }: { id: string; onStopped?: () => unknown; ghost?: boolean }) => {
  const [sure, setSure] = useState(false)
  if (!sure)
    return (
      <Btn look={ghost ? 'ghost' : 'plain'} onClick={() => setSure(true)}>
        Stop
      </Btn>
    )
  const stop = async () => {
    const stopped = await tried(() => call('/activity/stop', { id }), 'Stopped. The transcript is kept.')
    setSure(false)
    if (stopped) await onStopped?.()
  }
  return (
    <span className="act-sure" role="group" aria-label="Stop this run?">
      <span>Stop this run? The transcript is kept.</span>
      <Btn look="danger" busyText="Stopping…" onClick={stop}>
        Stop
      </Btn>
      <Btn onClick={() => setSure(false)}>Keep running</Btn>
    </span>
  )
}

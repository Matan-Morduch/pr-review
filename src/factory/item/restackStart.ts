import { call } from '../shell/api'

export interface RestackStarted {
  ref: string
  queued?: true
  run?: { id: string }
}

export const startRestack = (ticket: string) => call<RestackStarted>('/stack/restack', { ticket })

export const startedText = ({ ref, queued }: RestackStarted) => `#${ref.split('#')[1]}: ${queued ? 'the restack waits for the session to end, then starts by itself' : 'restacking in its session'}`

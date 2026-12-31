import { openPage } from '../../lib/pageHistory'
import { call } from '../shell/api'
import { Btn } from '../ui/kit'

export interface OwnConversation {
  machine: string
  session: string
  folder: string
  title: string
}

export const ContinueHere = ({ of, className }: { of: OwnConversation; className?: string }) => (
  <Btn className={className} title="Opens it as a task with the same conversation. Write to it only here from then on." busyText="Opening…" onClick={() => call<{ id: string }>('/session/continue', of).then(({ id }) => openPage(`?work=${id}`))}>
    Go on with it here
  </Btn>
)

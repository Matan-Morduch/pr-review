import type { Level } from './autopilot'
import type { PolicyRow } from './events'
import { call, useResource } from './shell/api'
import { Btn, Pill, showToast } from './ui/kit'

interface PolicyAnswer {
  project: { levels: Partial<Record<string, Level>> } | null
}
const addressOf = ({ project }: PolicyRow) => `/autopilot?project=${encodeURIComponent(project)}`

const setToAsk = async ({ project, action }: PolicyRow) => {
  await call('/autopilot', { project, levels: { [action]: 'ask' } }, 'PUT')
  showToast('From now on Autopilot asks you first.')
}

// Right after Undo, where the row itself may be gone: the same offer in the toast.
export const undoEvent = async (id: string, policy: PolicyRow | null | undefined): Promise<void> => {
  const { text } = await call<{ text: string }>('/events/undo', { id })
  const level = policy ? await call<PolicyAnswer>(addressOf(policy)).then((answer) => answer.project?.levels[policy.action], () => undefined) : undefined
  showToast(text, policy && level === 'self' ? { label: 'Set this to Ask me', run: () => setToAsk(policy) } : undefined)
}

export const AskNextTime = ({ policy }: { policy: PolicyRow }) => {
  const { data } = useResource<PolicyAnswer>(addressOf(policy))
  const level = data?.project?.levels[policy.action]
  if (level === 'self') return <Btn onClick={() => setToAsk(policy)}>Set this to Ask me</Btn>
  return level === 'ask' ? <Pill>Asks you first</Pill> : null
}

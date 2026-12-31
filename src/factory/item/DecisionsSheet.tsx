import { timeAgo } from '../../lib/time'
import type { LoggedDecision } from '../../work/decisionLog'
import { useResource } from '../shell/api'
import { Btn, Empty, Loading, Row, Sheet, Trouble } from '../ui/kit'

export const DecisionsSheet = ({ ticket, work, onClose }: { ticket: string | null; work: string | null; onClose: () => void }) => {
  const query = new URLSearchParams({ ...(ticket ? { ticket } : {}), ...(work ? { work } : {}) })
  const log = useResource<{ decisions: LoggedDecision[] }>(`/decisions?${query}`)
  const decisions = log.data?.decisions
  return (
    <Sheet title="Decisions" wide onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
      <span className="sf-muted">What you answered on this feature and what was settled in the chat, newest first. A new conversation with Claude starts with this list.</span>
      <Trouble error={log.error} />
      {!decisions && !log.error && <Loading />}
      {decisions?.length === 0 && <Empty title="No decisions yet">Your answers to Claude’s questions show here, from the spec, the plan, the chat and the test on demo.</Empty>}
      {decisions && decisions.length > 0 && (
        <ul className="sf-group" aria-label="Decisions">
          {decisions.map((entry, at) => (
            <Row key={`${entry.at}:${at}`} title={entry.answer} detail={entry.question} why={`${entry.from} · ${timeAgo(entry.at)}`} />
          ))}
        </ul>
      )}
    </Sheet>
  )
}

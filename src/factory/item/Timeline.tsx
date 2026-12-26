import { firstSentence } from '../../lib/firstSentence'
import { timeAgo } from '../../lib/time'
import { AskNextTime } from '../AskNextTime'
import type { TimelineRow } from '../itemTimeline'
import type { ItemAction } from '../itemTypes'
import { Btn, LinkBtn, Row } from '../ui/kit'
import { StopRun } from '../activity/StopRun'

interface Doing {
  act: (action: ItemAction) => unknown
  undo: (row: TimelineRow) => Promise<unknown>
  read: (job: string) => void
}

const Line = ({ row, act, undo, read }: { row: TimelineRow } & Doing) => {
  const { action } = row
  return (
    <Row
      id={row.id}
      tone={row.tone}
      title={firstSentence(row.text)}
      full={row.text}
      pill={<span className="sf-muted">{[row.undoneAt ? 'undone' : '', row.at.startsWith('1970') ? '' : timeAgo(row.at)].filter(Boolean).join(' · ')}</span>}
      detail={firstSentence(row.detail ?? '')}
      more={row.read ? undefined : (row.detail ?? '')}
      actions={
        <>
          {row.undo && !row.undoneAt && <Btn onClick={() => undo(row)}>Undo</Btn>}
          {row.read && action?.do !== 'report' && (
            <Btn look="ghost" aria-label={`Read the answer: ${row.text}`} onClick={() => read(row.read ?? '')}>
              Read
            </Btn>
          )}
          {row.undoneAt && row.policy && <AskNextTime policy={row.policy} />}
          {action?.do === 'watch' && action.data?.job && <StopRun ghost id={`job:${action.data.job}`} />}
          {action &&
            (action.do === 'open' && action.href ? (
              <LinkBtn look="ghost" href={action.href} external={/^(http|\/api\/)/.test(action.href)}>
                {action.label}
              </LinkBtn>
            ) : (
              <Btn look="ghost" onClick={() => act(action)}>
                {action.label}
              </Btn>
            ))}
        </>
      }
    />
  )
}

export const Timeline = ({ rows, ...doing }: { rows: TimelineRow[] } & Doing) =>
  rows.length === 0 ? null : (
    <ul className="sf-group sf-lines" aria-label="Timeline">
      {rows.map((row) => (
        <Line key={row.id} row={row} {...doing} />
      ))}
    </ul>
  )

import { useState } from 'react'
import { firstSentence } from '../../lib/firstSentence'
import { timeAgo } from '../../lib/time'
import { AskNextTime } from '../AskNextTime'
import { foldRepeats, type TimelineRow } from '../itemTimeline'
import type { ItemAction } from '../itemTypes'
import { Btn, Label, LinkBtn, Row } from '../ui/kit'
import { StopRun } from '../activity/StopRun'

const LATEST = 5

interface Doing {
  act: (action: ItemAction) => unknown
  undo: (row: TimelineRow) => Promise<unknown>
  read: (job: string) => void
}

const Line = ({ row, times, act, undo, read }: { row: TimelineRow; times: number } & Doing) => {
  const { action } = row
  return (
    <Row
      id={row.id}
      tone={row.tone}
      title={firstSentence(row.text)}
      full={row.text}
      pill={<span className="sf-muted">{[times > 1 ? `${times} times` : '', row.undoneAt ? 'undone' : '', row.at.startsWith('1970') ? '' : timeAgo(row.at)].filter(Boolean).join(' · ')}</span>}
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

export const Timeline = ({ rows, everything = false, ...doing }: { rows: TimelineRow[]; everything?: boolean } & Doing) => {
  const [all, setAll] = useState(everything)
  if (rows.length === 0) return null
  const folded = foldRepeats(rows)
  const shown = all ? rows.map((row) => ({ row, times: 1 })) : folded.slice(0, LATEST)
  const hasMore = !everything && (folded.length > LATEST || rows.length > folded.length)
  return (
    <>
      {!everything && <Label>Timeline</Label>}
      <ul className="sf-group sf-lines" aria-label="Timeline">
        {shown.map(({ row, times }) => (
          <Line key={row.id} row={row} times={times} {...doing} />
        ))}
        {hasMore && (
          <li className="sf-row">
            <span className="sf-no-lead" />
            <button type="button" className="sf-btn ghost sf-flush" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show only the latest' : `Show all ${rows.length}`}
            </button>
          </li>
        )}
      </ul>
    </>
  )
}

import { useState } from 'react'
import type { WorkView } from '../../api'
import { Btn, Label, Row, Sheet } from '../ui/kit'
import { Context } from './Context'
import { ReadingSheet } from './ReadingPanel'
import { type PageId, readingOf } from './reading'

export const DocsSheet = ({ ticket, work, act, focusLink, onClose }: { ticket: string | null; work: WorkView | null; act: (run: () => Promise<unknown>) => Promise<unknown>; focusLink: boolean; onClose: () => void }) => {
  const [page, setPage] = useState<PageId | null>(null)
  if (page) return <ReadingSheet ticket={ticket} work={work} open={page} setOpen={setPage} />
  const pages = readingOf(ticket, work)
  return (
    <Sheet title="Docs" wide focusField={focusLink} onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
      {pages.length > 0 && (
        <>
          <Label>Read</Label>
          <ul className="sf-group">
            {pages.map((entry) => (
              <Row key={entry.id} title={entry.label} actions={<Btn look="ghost" onClick={() => setPage(entry.id)}>Read</Btn>} />
            ))}
          </ul>
        </>
      )}
      {work && <Context work={work} act={act} focusLink={focusLink} />}
    </Sheet>
  )
}

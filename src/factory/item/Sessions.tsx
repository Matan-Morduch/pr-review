import type { JobView, WorkView } from '../../api'
import { JOB_TITLE } from '../../hub/jobs'
import { useMachines } from '../../lib/machines'
import { timeAgo } from '../../lib/time'
import type { ItemDetail, ItemTone } from '../itemTypes'
import { Btn, Empty, LinkBtn, Row, Sheet } from '../ui/kit'
import { openRun } from '../activity/openRun'
import { ContinueHere, type OwnConversation } from '../session/ContinueHere'

interface Line {
  id: string
  tone: ItemTone
  title: string
  detail: string
  href?: string
  // The chat of this page is this very conversation.
  isChat?: boolean
  // The id of its run or its sheet.
  run?: string
  own?: OwnConversation
}

export const sessionLines = (item: Pick<ItemDetail, 'kind' | 'rows' | 'ticket'>, work: WorkView | null, jobs: readonly JobView[], nameOf: (id: string) => string): Line[] => {
  const lead: Line[] = work?.sessionId && work.started ? [{ id: work.sessionId, tone: work.running ? 'moving' : 'done', title: item.kind === 'feature' ? 'Claude on the project' : 'Claude on this item', detail: [work.machineName, work.running ? 'busy' : 'free', work.branch].filter(Boolean).join(' · '), isChat: true }] : []
  const earlier = (work?.previousSessions ?? []).map((id, index): Line => ({ id, tone: 'waiting', title: `Earlier conversation ${index + 1}`, detail: `${work?.machineName} · replaced by a new one`, ...(work?.worktree ? { own: { machine: work.machine, session: id, folder: work.worktree, title: `${work.title} (earlier conversation ${index + 1})` } } : {}) }))
  const slices = (work?.sessions ?? []).map((session, index): Line => ({ id: `${session.name}:${index}`, tone: session.error ? 'stopped' : 'moving', title: session.name, detail: session.error ? `did not open on ${nameOf(session.machine)}: ${session.error}` : `on ${nameOf(session.machine)} · ${session.branch} · ${timeAgo(session.at)}`, ...(session.error ? {} : { run: `herdr:${session.machine}:${session.name}` }) }))
  const own = jobs.filter((job) => job.sessionId && item.kind === 'bug' && (job.subject === item.ticket || (job.input.bugs ?? '').includes(item.ticket ?? '-')))
  const seen = new Set<string>()
  const ofBug = own.flatMap((job): Line[] => {
    if (!job.sessionId || seen.has(job.sessionId)) return []
    seen.add(job.sessionId)
    return [{ id: job.sessionId, tone: job.state === 'running' ? 'moving' : 'done', title: JOB_TITLE[job.kind], detail: timeAgo(job.finishedAt ?? job.createdAt), run: `job:${job.id}` }]
  })
  const prs = item.rows.filter((row) => row.kind === 'pr' && row.status !== 'merged').map((row): Line => ({ id: row.id, tone: row.filter === 'claude' ? 'moving' : 'waiting', title: `Claude on ${[row.label, `#${row.number}`].filter(Boolean).join(' ')}`, detail: row.statusText, href: row.href ?? undefined }))
  return [...lead, ...ofBug, ...slices, ...prs, ...earlier]
}

export const Sessions = ({ item, work, jobs, openChat, onClose }: { item: ItemDetail; work: WorkView | null; jobs: JobView[]; openChat: () => void; onClose: () => void }) => {
  const { machines } = useMachines()
  const lines = sessionLines(item, work, jobs, (id) => machines.find((machine) => machine.id === id)?.name ?? id)
  return (
    <Sheet wide title="Conversations" onClose={onClose} actions={<Btn onClick={onClose}>Close</Btn>}>
      {lines.length === 0 ? (
        <Empty title="No conversation yet">One opens with the first message or step.</Empty>
      ) : (
        <ul className="sf-group" aria-label="Conversations">
          {lines.map((line) => (
            <Row
              key={line.id}
              tone={line.tone}
              title={line.title}
              detail={line.detail}
              actions={
                line.href ? (
                  <LinkBtn href={line.href}>Open the PR</LinkBtn>
                ) : line.isChat ? (
                  <Btn onClick={openChat}>Write to it</Btn>
                ) : line.run ? (
                  <Btn onClick={() => openRun(line.run ?? '')}>Read and write</Btn>
                ) : (
                  line.own && <ContinueHere of={line.own} />
                )
              }
            />
          ))}
        </ul>
      )}
    </Sheet>
  )
}

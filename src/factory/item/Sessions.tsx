import type { JobView, WorkView } from '../../api'
import { JOB_TITLE } from '../../hub/jobs'
import { useMachines } from '../../lib/machines'
import { timeAgo } from '../../lib/time'
import type { ItemDetail, ItemTone } from '../itemTypes'
import { Btn, Empty, LinkBtn, Row, Sheet, showToast } from '../ui/kit'
import { copyText } from '../../lib/copyText'

interface Line {
  id: string
  tone: ItemTone
  title: string
  detail: string
  resume?: string
  href?: string
}

export const sessionLines = (item: Pick<ItemDetail, 'kind' | 'rows' | 'ticket'>, work: WorkView | null, jobs: readonly JobView[], nameOf: (id: string) => string): Line[] => {
  const resume = (cwd: string | null | undefined, id: string) => `${cwd ? `cd ${cwd} && ` : ''}claude --resume ${id}`
  const lead: Line[] = work?.sessionId && work.started ? [{ id: work.sessionId, tone: work.running ? 'moving' : 'done', title: item.kind === 'feature' ? 'Claude on the project' : 'Claude on this item', detail: [work.machineName, work.running ? 'busy' : 'free', work.branch].filter(Boolean).join(' · '), resume: resume(work.worktree, work.sessionId) }] : []
  const earlier = (work?.previousSessions ?? []).map((id, index): Line => ({ id, tone: 'waiting', title: `Earlier conversation ${index + 1}`, detail: `${work?.machineName} · replaced by a new one`, resume: resume(work?.worktree, id) }))
  const slices = (work?.sessions ?? []).map((session, index): Line => ({ id: `${session.name}:${index}`, tone: session.error ? 'stopped' : 'moving', title: session.name, detail: session.error ? `did not open on ${nameOf(session.machine)}: ${session.error}` : `in a terminal on ${nameOf(session.machine)} · ${session.branch} · ${timeAgo(session.at)}` }))
  const own = jobs.filter((job) => job.sessionId && item.kind === 'bug' && (job.subject === item.ticket || (job.input.bugs ?? '').includes(item.ticket ?? '-')))
  const seen = new Set<string>()
  const ofBug = own.flatMap((job): Line[] => {
    if (!job.sessionId || seen.has(job.sessionId)) return []
    seen.add(job.sessionId)
    return [{ id: job.sessionId, tone: job.state === 'running' ? 'moving' : 'done', title: JOB_TITLE[job.kind], detail: timeAgo(job.finishedAt ?? job.createdAt), resume: resume(job.cwd, job.sessionId) }]
  })
  const prs = item.rows.filter((row) => row.kind === 'pr' && row.status !== 'merged').map((row): Line => ({ id: row.id, tone: row.filter === 'claude' ? 'moving' : 'waiting', title: `Claude on ${[row.label, `#${row.number}`].filter(Boolean).join(' ')}`, detail: row.statusText, href: row.href ?? undefined }))
  return [...lead, ...ofBug, ...slices, ...prs, ...earlier]
}

export const Sessions = ({ item, work, jobs, onClose }: { item: ItemDetail; work: WorkView | null; jobs: JobView[]; onClose: () => void }) => {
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
              actions={line.href ? <LinkBtn href={line.href}>Open the PR</LinkBtn> : line.resume && <Btn onClick={() => copyText(line.resume ?? '').then(() => showToast('Copied: run it in a terminal on that machine'))} title="Copies the command that continues this conversation in a terminal">Copy command</Btn>}
            />
          ))}
        </ul>
      )}
    </Sheet>
  )
}

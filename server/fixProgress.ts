import { prNumberOf } from '../src/hub/automation.ts'
import { fixAttempts } from '../src/work/fixProgress.ts'
import { fixTicketOf } from '../src/work/work.ts'
import { trackQueueMerge } from './automation.ts'
import { onQueueMerged } from './mergeQueue.ts'
import { allJobs } from './jobs.ts'
import { listWork } from './work.ts'

onQueueMerged(async ({ owner, repo, number }, mergeSha) => {
  const name = `${owner}/${repo}`
  const [{ items }, jobs] = await Promise.all([listWork(true), allJobs()])
  const fixed = items.find((item) => {
    const first = prNumberOf(item.fix?.pr)
    const ticket = fixTicketOf(item)
    if (first === null || !ticket || !item.fix?.pr?.toLowerCase().includes(`/${name.toLowerCase()}/pull/`)) return false
    return fixAttempts(first, jobs.filter((job) => job.ticket === ticket)).includes(number)
  })
  await trackQueueMerge(name, number, mergeSha, fixed ? fixTicketOf(fixed) : null)
})

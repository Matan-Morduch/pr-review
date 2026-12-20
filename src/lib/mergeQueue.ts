import { useEffect, useSyncExternalStore } from 'react'
import { cancelMerge, closePr, commitMergePastHook, fetchMergeQueue, type MergeEntry, queueMerge, retryMerge } from '../api'
import { clearNotice, setNotice } from './notices'
import { watchTopics } from './stream/useTopic'

const CHECK_EVERY_MS = 20_000

let entries: readonly MergeEntry[] = []
let noticed: string[] = []
let started = false
const listeners = new Set<() => void>()

const prUrl = (entry: MergeEntry) => `/?pr=${encodeURIComponent(`${entry.owner}/${entry.repo}#${entry.number}`)}`

const publish = (next: MergeEntry[]) => {
  entries = next
  const wanted = next.filter((entry) => entry.state === 'stopped' || (entry.state === 'queued' && entry.needsYou))
  for (const id of noticed.filter((known) => !wanted.some((entry) => `merge:${entry.key}` === known))) clearNotice(id)
  noticed = wanted.map((entry) => `merge:${entry.key}`)
  for (const entry of wanted) {
    const ref = `${entry.owner}/${entry.repo}#${entry.number}`
    setNotice({
      id: `merge:${entry.key}`,
      level: entry.state === 'stopped' ? 'error' : 'warning',
      title: entry.state === 'stopped' ? `Merge of #${entry.number} stopped` : `Merge of #${entry.number} waits for you`,
      text: entry.note,
      detail: entry.title,
      actions: [
        { label: 'Open the PR', run: () => window.location.assign(prUrl(entry)) },
        { label: 'Stop merging', run: () => void change(cancelMerge(ref)) },
      ],
    })
  }
  listeners.forEach((listener) => listener())
}

const change = (work: Promise<{ entries: MergeEntry[] }>) => work.then((answer) => publish(answer.entries))

export const refreshMergeQueue = () => change(fetchMergeQueue()).catch(() => undefined)

export const useMergeQueue = () => {
  const list = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => entries,
  )
  useEffect(() => {
    if (started) return
    started = true
    watchTopics(['merge-queue'], refreshMergeQueue, { downMs: CHECK_EVERY_MS })
  }, [])
  return {
    entries: list,
    queue: (ref: string) => change(queueMerge(ref)),
    cancel: (ref: string) => change(cancelMerge(ref)),
    retry: (ref: string, hint: string) => change(retryMerge(ref, hint)),
    commitPastHook: (ref: string, tree: string) => change(commitMergePastHook(ref, tree)),
    close: (ref: string) => change(closePr(ref)),
  }
}

export const MergeWatch = () => {
  useMergeQueue()
  return null
}

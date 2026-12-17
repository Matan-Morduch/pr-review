import path from 'node:path'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { serialized } from './serialized.ts'

// What Track this PR remembers beside the work item, for code that cannot read work items.
// fixes: tickets whose own PR is the fix, so its merge is watched for demo also when it was merged on GitHub.
// escalations: tickets you tracked as a CS escalation though Linear has no escalation label on them.
const FILE = path.join(DATA_DIR, 'tracked-prs.json')

interface Stored {
  fixes: string[]
  escalations: string[]
}

const read = async (): Promise<Stored> => {
  const stored = (await readJson(FILE)) as Partial<Stored> | null
  return { fixes: stored?.fixes ?? [], escalations: stored?.escalations ?? [] }
}

export const trackedFixes = async (): Promise<string[]> => (await read()).fixes
export const trackedEscalations = async (): Promise<string[]> => (await read()).escalations

export const rememberTracked = (ticket: string, escalation: boolean): Promise<void> =>
  serialized(FILE, async () => {
    const before = await read()
    const add = (list: string[], wanted: boolean) => (wanted && !list.includes(ticket) ? [...list, ticket] : list)
    const after = { fixes: add(before.fixes, true), escalations: add(before.escalations, escalation) }
    if (after.fixes !== before.fixes || after.escalations !== before.escalations) await writeJson(FILE, after)
  })

export const withEscalationLabel = <T extends { id: string; labels?: string[] }>(tickets: readonly T[], marked: readonly string[]): T[] =>
  tickets.map((ticket) => (marked.includes(ticket.id) ? { ...ticket, labels: [...(ticket.labels ?? []), 'Escalation (tracked)'] } : ticket))

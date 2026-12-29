import { isStoppedByYou } from '../factory/runText'
import { parseDesign } from './work'

interface Reader {
  id: string
}

// A claude.ai page opens only for some accounts, and the machines are signed in to different ones: the machine that could read it goes first the next time.
export const readerFirst = <M extends Reader>(item: { designOn?: string }, machines: readonly M[]): M | null => machines.find((machine) => machine.id === item.designOn) ?? null

export const nextReaders = <M extends Reader>(machines: readonly M[], workMachine: string, tried: readonly string[]): M[] => {
  const left = machines.filter((machine) => !tried.includes(machine.id))
  return [...left.filter((machine) => machine.id === workMachine), ...left.filter((machine) => machine.id !== workMachine)]
}

export const shouldReadElsewhere = (status: 'done' | 'error', result: string): boolean => !isStoppedByYou(result) && (status === 'error' || parseDesign(result) === null)

export const triedReaders = (payload: Record<string, unknown> | undefined): string[] => (Array.isArray(payload?.tried) ? payload.tried.filter((id): id is string => typeof id === 'string') : [])

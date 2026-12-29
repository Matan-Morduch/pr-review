import { describe, expect, it } from 'vitest'
import { STOPPED_BY_YOU } from '../factory/runText'
import { nextReaders, readerFirst, shouldReadElsewhere, triedReaders } from './designReaders'

const machines = [{ id: 'dev-vm' }, { id: 'homebox' }, { id: 'anchor-mac', account: 'team' as const }, { id: 'macbook' }]
const BOARDS = '```json\n{"boards":[{"name":"A","title":"t","summary":"s","file":"A.html"}]}\n```'

describe('which machine reads a design', () => {
  it('starts with the one that could read it the last time', () => {
    expect(readerFirst({ designOn: 'macbook' }, machines)?.id).toBe('macbook')
  })
  it('has no favourite before the first read, or once that machine is gone', () => {
    expect(readerFirst({}, machines)).toBeNull()
    expect(readerFirst({ designOn: 'old' }, machines)).toBeNull()
  })
  it('goes on with the machine of the work, then every other one, each once', () => {
    expect(nextReaders(machines, 'homebox', ['anchor-mac']).map((machine) => machine.id)).toEqual(['homebox', 'dev-vm', 'macbook'])
    expect(nextReaders(machines, 'homebox', ['anchor-mac', 'homebox', 'dev-vm']).map((machine) => machine.id)).toEqual(['macbook'])
    expect(nextReaders(machines, 'homebox', machines.map((machine) => machine.id))).toEqual([])
  })
})

describe('when another machine gets a try', () => {
  it('after a refusal or an error', () => {
    expect(shouldReadElsewhere('done', 'It is in another organization.')).toBe(true)
    expect(shouldReadElsewhere('error', 'ssh failed')).toBe(true)
  })
  it('not after a read that found boards, and not after Stop', () => {
    expect(shouldReadElsewhere('done', BOARDS)).toBe(false)
    expect(shouldReadElsewhere('error', STOPPED_BY_YOU)).toBe(false)
  })
})

it('reads the tried machines from a saved run, also one an older version started', () => {
  expect(triedReaders({ tried: ['anchor-mac', 3] })).toEqual(['anchor-mac'])
  expect(triedReaders(undefined)).toEqual([])
})

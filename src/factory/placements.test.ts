import { expect, it } from 'vitest'
import { plainSshReason } from '../lib/machineHealth'
import { workOnMachines } from './placements'

const project = (ticket: string, numbers: number[] = [], stateType = 'started') => ({ ticket, tickets: [{ id: ticket, stateType }], prs: numbers.map((number) => ({ repo: 'A/b', number, state: 'open' })) })

it('lists open work by machine, and a pull request only when it lives apart from its feature', () => {
  const placed = { projects: { 'AB-2': 'homebox' }, prs: { 'a/b#1': 'homebox', 'a/b#2': 'homebox' }, usual: 'dev-vm' }
  const items = [{ machine: 'homebox', ticket: null, title: 'Digest', archived: false }, { machine: 'homebox', ticket: null, title: 'Old', archived: true }]
  const found = workOnMachines([project('AB-1', [1]), project('AB-2', [2]), project('AB-3', [], 'completed')], items, placed)
  expect(Object.fromEntries(found)).toEqual({ 'dev-vm': ['AB-1'], homebox: ['AB-2', 'Digest', '#1'] })
})

it('says why ssh failed in plain words', () => {
  expect(plainSshReason('ssh: connect to host homebox port 22: Connection timed out')).toBe('ssh timed out')
  expect(plainSshReason('something else')).toBe('something else')
})

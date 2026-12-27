import { describe, expect, it } from 'vitest'
import { freeMachineId, machineCalled } from './machineNames'

const machines = [
  { id: 'dev-vm', name: 'This Mac' },
  { id: 'dev-vm-2', name: 'dev-vm' },
]

describe('which machine a word means', () => {
  it('takes a name before an id, because the default machine keeps its old id under any name', () => {
    expect(machineCalled('dev-vm', machines)?.id).toBe('dev-vm-2')
    expect(machineCalled('this mac', machines)?.id).toBe('dev-vm')
    expect(machineCalled('dev-vm', [machines[0]])?.id).toBe('dev-vm')
    expect(machineCalled('homebox', machines)).toBeNull()
  })

  it('gives a new machine an id nobody has', () => {
    expect(freeMachineId('Home Box', machines)).toBe('home-box')
    expect(freeMachineId('dev-vm', machines)).toBe('dev-vm-3')
    expect(freeMachineId('…', machines)).toBe('')
  })
})

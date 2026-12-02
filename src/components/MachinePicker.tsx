import { useEffect } from 'react'
import type { MachineInfo } from '../api'
import { isReady, loadSummary, type MachineLoad, recommendMachine } from '../hub/machinePick'
import { checkMachineLoads } from '../lib/machines'

interface Props {
  id?: string
  machines: MachineInfo[]
  loads: MachineLoad[] | null
  loadsLoading: boolean
  value: string
  onChange: (id: string) => void
  compact?: boolean
}

export const notReady = (loads: MachineLoad[] | null, id: string) => {
  const load = loads?.find((candidate) => candidate.id === id)
  return load !== undefined && load.reachable && !isReady(load)
}

export const MachinePicker = ({ id, machines, loads, loadsLoading, value, onChange, compact = false }: Props) => {
  useEffect(() => checkMachineLoads(false), [])
  const recommended = loads ? recommendMachine(loads) : null
  const loadOf = (machine: string) => loads?.find((candidate) => candidate.id === machine) ?? null
  const chosen = loadOf(value)
  const tagOf = (machine: MachineInfo) => {
    const load = loadOf(machine.id)
    if (machine.id === recommended) return ' · recommended'
    if (load && !load.reachable) return ' · no answer'
    if (load && !isReady(load)) return ' · not ready'
    return ''
  }
  return (
    <div className={compact ? 'machine-picker machine-picker-compact' : 'machine-picker'}>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} aria-label="Machine">
        {machines.map((machine) => (
          <option key={machine.id} value={machine.id}>
            {machine.name}
            {tagOf(machine)}
          </option>
        ))}
      </select>
      <div className="machine-load muted">
        {chosen ? loadSummary(chosen) : loadsLoading ? 'Checking how busy the machines are…' : ''}
        {chosen && chosen.reachable && chosen.problems.map((problem) => (
          <span className="hub-text-changed machine-problem" key={problem}>
            {problem}
          </span>
        ))}
      </div>
      {recommended && recommended !== value && (
        <button type="button" className="link-button machine-use" onClick={() => onChange(recommended)}>
          Use {machines.find((machine) => machine.id === recommended)?.name}, the least busy
        </button>
      )}
    </div>
  )
}

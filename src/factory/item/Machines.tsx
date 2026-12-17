import { useEffect } from 'react'
import { busyShare, cpuBusy, isReady, type MachineLoad, overCeiling, recommendMachine } from '../../hub/machinePick'
import { checkMachineLoads, useMachines } from '../../lib/machines'

// The fuller of processor and memory is what decides whether another session fits.
export const fullness = (load: MachineLoad): number => Math.round(busyShare(load) * 100)

export const barNote = (load: MachineLoad, full: boolean): string =>
  [
    load.sessions === 0 ? 'free' : `${load.sessions} session${load.sessions === 1 ? '' : 's'}`,
    load.herdr === false ? 'no herdr, so no build sessions' : overCeiling(load) && load.ceiling !== undefined ? `at its CPU limit (${Math.round(cpuBusy(load) * 100)}%)` : full ? 'full' : '',
    load.last ? 'used last' : '',
  ]
    .filter(Boolean)
    .join(' · ')

const EVERY_MS = 30_000

export const Machines = () => {
  const { machines, loads } = useMachines()
  useEffect(() => {
    checkMachineLoads(false)
    const timer = window.setInterval(() => document.visibilityState === 'visible' && checkMachineLoads(false), EVERY_MS)
    return () => window.clearInterval(timer)
  }, [])
  if (!loads) return null
  return (
    <ul className="sf-machines" aria-label="Machines">
      {loads.map((load) => {
        const name = machines.find((machine) => machine.id === load.id)?.name ?? load.id
        const full = recommendMachine([load]) === null
        const percent = fullness(load)
        return (
          <li key={load.id}>
            <div>
              <b>{name}</b>
              <span className="sf-muted">{isReady(load) ? `${percent}%` : 'not ready'}</span>
            </div>
            {isReady(load) && (
              <span className="sf-load-bar">
                <meter min={0} max={100} high={85} optimum={0} value={percent} aria-label={`${name} is ${percent}% busy`} />
                {load.ceiling !== undefined && <i className="sf-ceiling" style={{ left: `${Math.round(load.ceiling * 100)}%` }} title={`CPU limit ${Math.round(load.ceiling * 100)}%`} />}
              </span>
            )}
            <span className="sf-muted">
              {isReady(load) ? barNote(load, full) : (load.problems[0] ?? 'does not answer')}
              {isReady(load) && load.ceiling !== undefined && ` · limit ${Math.round(load.ceiling * 100)}%`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

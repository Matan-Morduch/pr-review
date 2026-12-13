import { useEffect } from 'react'
import { cpuBusy, isReady, type MachineLoad, recommendMachine } from '../../hub/machinePick'
import { checkMachineLoads, useMachines } from '../../lib/machines'

// The fuller of processor and memory is what decides whether another session fits.
export const fullness = (load: MachineLoad): number => Math.round(Math.max(cpuBusy(load), load.totalMemBytes > 0 ? 1 - load.freeMemBytes / load.totalMemBytes : 0) * 100)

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
            {isReady(load) && <meter min={0} max={100} high={85} optimum={0} value={percent} aria-label={`${name} is ${percent}% busy`} />}
            <span className="sf-muted">{isReady(load) ? [load.sessions === 0 ? 'free' : `${load.sessions} session${load.sessions === 1 ? '' : 's'}`, load.herdr === false ? 'no herdr, so no build sessions' : full ? 'full' : ''].filter(Boolean).join(' · ') : (load.problems[0] ?? 'does not answer')}</span>
          </li>
        )
      })}
    </ul>
  )
}

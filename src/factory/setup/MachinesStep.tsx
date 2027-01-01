import { useEffect, useRef, useState } from 'react'
import type { MachineInfo } from '../../api'
import { isReady, loadSummary, type MachineLoad } from '../../hub/machinePick'
import { checkMachineLoads } from '../../lib/machines'
import { AddMachine } from '../settings/Machines'
import { BugSkills } from '../settings/BugSkills'
import { SignInButton } from '../signin/SignIn'
import { saveOr } from '../settings/parts'
import { Btn, Group, Pill } from '../ui/kit'
import { SLEEP, sleepCaseOf } from './computer'
import { Checking, Continue, Frame, NeedsYou, Optional, Ready, SetupRow, type StepProps, useOtherMachines } from './parts'

const HAS = ['Answers over ssh', 'Claude Code signed in', 'GitHub signed in', 'Repo found']

const pillOf = (load: MachineLoad | null | undefined) => (!load ? <Checking /> : isReady(load) ? <Ready /> : <NeedsYou />)

const Missing = ({ load, name }: { load: MachineLoad; name: string }) => (
  <>
    <ul className="su-missing">
      {load.problems.map((problem) => (
        <li key={problem}>{load.reachable ? problem : `It does not answer: ${problem}`}</li>
      ))}
    </ul>
    {load.signIns && load.signIns.length > 0 && (
      <div className="su-buttons">
        {load.signIns.map((kind) => (
          <SignInButton key={kind} kind={kind} machine={load.id} machineName={name} onDone={() => checkMachineLoads(true)} />
        ))}
      </div>
    )}
  </>
)

const OtherMachine = ({ machine, load, remove }: { machine: MachineInfo; load?: MachineLoad; remove: () => unknown }) => (
  <SetupRow name={machine.name} text={[`ssh ${machine.host}`, load && isReady(load) && loadSummary(load)].filter(Boolean).join(' · ')} end={pillOf(load)}>
    {load && isReady(load) && (
      <ul className="su-has">
        {HAS.map((one) => (
          <li key={one}>
            <span aria-hidden="true">✓</span> {one}
          </li>
        ))}
      </ul>
    )}
    <BugSkills machine={machine.id} load={load} />
    {load && !isReady(load) && (
      <>
        <Missing load={load} name={machine.name} />
        <div className="su-buttons">
          <Btn onClick={() => checkMachineLoads(true)}>Check again</Btn>
          <Btn look="ghost" onClick={remove} aria-label={`Remove ${machine.name}`}>
            Remove
          </Btn>
        </div>
      </>
    )}
  </SetupRow>
)

export const MachinesStep = ({ view, next }: StepProps) => {
  const machines = useOtherMachines()
  const [adding, setAdding] = useState(false)
  useEffect(() => checkMachineLoads(false), [])
  const { place } = view
  const { own, others, loads, loadsLoading } = machines
  const here = sleepCaseOf(place, others.length)
  // A machine added while the first check still ran is not in its answer. It is asked for once, so a failing check does not repeat itself.
  const unasked = others.filter((machine) => loads && !loads.some((load) => load.id === machine.id)).map((machine) => machine.id).join(' ')
  const askedFor = useRef('')
  useEffect(() => {
    if (loadsLoading || unasked === '' || askedFor.current === unasked) return
    askedFor.current = unasked
    checkMachineLoads(false)
  }, [loadsLoading, unasked])
  // While a new check runs, an old "does not answer" must not stay on screen.
  const shown = (load: MachineLoad | null | undefined) => (load && (isReady(load) || !loadsLoading) ? load : undefined)
  return (
    <Frame title="Add more machines" sub="Claude can work on several at once. New work goes to the least busy one." video="connect" foot={<Continue onClick={() => next()} />}>
      <Group label="Machines">
        <SetupRow name={place.machine} text={place.kind === 'apart' ? 'The default for new work.' : 'Where the app runs. The default for new work.'} end={pillOf(shown(own))}>
          {own && !isReady(own) && !loadsLoading && <Missing load={own} name={place.machine} />}
          <BugSkills machine={machines.defaultMachine} load={shown(own) ?? undefined} />
        </SetupRow>
        {others.map((machine) => (
          <OtherMachine key={machine.id} machine={machine} load={shown(loads?.find((one) => one.id === machine.id))} remove={() => saveOr(machines.remove(machine.id))} />
        ))}
        <SetupRow
          name={others.length > 0 ? 'One more' : 'Another machine'}
          text="Any machine you can reach with ssh, such as a dev VM. It needs the code, Claude Code and gh."
          end={
            <>
              <Optional />
              <Btn onClick={() => setAdding(true)}>{others.length > 0 ? 'Add another' : 'Add a machine'}</Btn>
            </>
          }
        />
      </Group>
      <h2 className="su-h2">What goes on while your Mac sleeps</h2>
      <Group label="What goes on while your Mac sleeps">
        {SLEEP.map((one) => (
          <SetupRow
            key={one.id}
            name={
              <>
                {one.name} {one.id === here && <Pill tone="moving">This copy</Pill>}
              </>
            }
            text={one.text}
            end={<Pill tone={one.isGood ? 'done' : undefined}>{one.says}</Pill>}
          />
        ))}
      </Group>
      {place.kind !== 'apart' && (
        <p className="sf-muted">
          To move the app to {place.kind === 'mac' ? 'a VM' : 'your Mac'} with your settings and reviews: <code>./install move</code>
        </p>
      )}
      {adding && <AddMachine add={machines.add} onClose={() => setAdding(false)} />}
    </Frame>
  )
}

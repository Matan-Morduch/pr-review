import { useState, useSyncExternalStore } from 'react'
import { clockText } from '../activity/activityView'
import { tried, Trouble } from '../activity/parts'
import { call, useResource } from '../shell/api'
import { Btn, Empty, Group, Label, Row, Sheet } from '../ui/kit'
import { chosen, comesBack, type MovePlan, staysBehind } from './move'
import { askedMove, closeMove, subscribeToMove } from './openMove'
import './move.css'

export const MoveHost = () => {
  const of = useSyncExternalStore(subscribeToMove, askedMove)
  return of ? <MoveSheet key={of} of={of} /> : null
}

const MoveSheet = ({ of }: { of: string }) => {
  const { data, error, reload } = useResource<MovePlan>(`/machines/move?of=${encodeURIComponent(of)}`, 4000)
  const [picked, setPicked] = useState<string | null>(null)
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const now = Date.now()
  const clock = (at: string) => clockText(at, now)
  if (!data)
    return (
      <Sheet title="Move to another machine" onClose={closeMove} actions={<Btn onClick={closeMove}>Close</Btn>}>
        <Trouble error={error} />
        {!error && <p className="sf-muted">Looking at what can be restored…</p>}
      </Sheet>
    )
  const { from, state } = data
  const usable = data.targets.filter((target) => target.ready)
  const to = usable.find((target) => target.id === picked) ?? usable.find((target) => target.best) ?? usable[0]
  const groups = new Set(data.groups.filter((group) => !left.has(group.id)).map((group) => group.id))
  const plan = chosen(data, groups)
  const name = data.title || (data.groups.length === 1 ? data.groups[0].title : 'the work')
  const start = () => tried(() => call('/machines/move', { of, to: to?.id, groups: [...groups] })).then(reload)
  const leave = () => {
    closeMove()
    if (state?.finished) void call('/machines/move', { of, seen: true }).catch(() => undefined)
  }
  if (state)
    return (
      <Sheet title={state.finished ? `Moved to ${state.to}` : `Moving to ${state.to}…`} wide onClose={leave} actions={<Btn look="primary" onClick={leave}>{state.finished ? 'Close' : 'Go on in the background'}</Btn>}>
        <p className="sf-muted" role="status">
          {state.finished ? (state.total === 0 ? 'There was nothing to restore. Claude works there from now on.' : `${state.results.filter((result) => result.ok).length} of ${state.total} restored.`) : `${state.done} of ${state.total} restored`}
        </p>
        <Group label="Restored">
          {state.results.map((result) => (
            <Row key={result.id} tone={result.ok ? 'done' : 'stopped'} title={result.what} detail={result.text} />
          ))}
        </Group>
      </Sheet>
    )
  if (!from.down)
    return (
      <Sheet title={`${from.name} answers again`} onClose={closeMove} actions={<Btn look="primary" onClick={closeMove}>Close</Btn>}>
        <p>Its work goes on by itself, so nothing has to move.</p>
      </Sheet>
    )
  return (
    <Sheet
      title={`Move ${name} off ${from.name}`}
      wide
      onClose={closeMove}
      actions={
        <>
          <Btn onClick={closeMove}>Not now</Btn>
          <Btn look="primary" busyText="Starting…" disabled={!to || groups.size === 0} onClick={start}>
            {to ? `Move to ${to.name}` : 'No other machine is ready'}
          </Btn>
        </>
      }
    >
      <p className="sf-muted">
        {from.name} does not answer{from.since ? ` since ${clock(from.since)}` : ''}. {data.running > 0 ? `${data.running} run${data.running === 1 ? '' : 's'} there ${data.running === 1 ? 'is' : 'are'} cut off and can start again on the new machine.` : 'You can also wait: its work goes on when it answers.'}
      </p>
      <Label>To</Label>
      <div className="sf-card move-targets" role="radiogroup" aria-label="Machine">
        {data.targets.map((target) => (
          <label key={target.id}>
            <input type="radio" name="move-to" checked={target.id === to?.id} disabled={!target.ready} onChange={() => setPicked(target.id)} />
            <span>
              <b>{target.name}</b>
              {target.best && ' · least busy'}
              <span className="sf-row-detail">{target.note}</span>
            </span>
          </label>
        ))}
      </div>
      {data.groups.length === 0 && <Empty title="Nothing waits for this machine">No open work has its files there.</Empty>}
      {data.groups.length > 1 && (
        <>
          <Label>What to move</Label>
          <div className="sf-card move-targets">
            {data.groups.map((group) => (
              <label key={group.id}>
                <input
                  type="checkbox"
                  checked={groups.has(group.id)}
                  onChange={(event) => {
                    const next = new Set(left)
                    event.target.checked ? next.delete(group.id) : next.add(group.id)
                    setLeft(next)
                  }}
                />
                <span>{group.title}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {plan.parts.length > 0 && (
        <>
          <Label>What is restored</Label>
          <Group label="What is restored">
            {plan.parts.map((part) => (
              <Row key={part.id} tone={part.from === 'backup' ? 'done' : part.from === 'branch' ? 'moving' : 'waiting'} title={part.what} detail={comesBack(part, clock)} />
            ))}
          </Group>
        </>
      )}
      {plan.groups.length > 0 && plan.parts.length === 0 && <p>There are no files to restore. Claude works on it on the new machine from now on.</p>}
      {plan.groups.length > 0 && (
        <>
          <Label>What stays on {from.name}</Label>
          <ul className="sf-card move-left">
            {staysBehind(plan, clock).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  )
}

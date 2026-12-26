import { useEffect, useId, useState } from 'react'
import { ALWAYS_LABEL, ALWAYS_TIP, canAlways, undoOf } from './alwaysDo'
import { type ActionId, ACTIONS, hasLimit, headerText, type Level, type Levels, type Limits, limitsWords, NO_LIMITS } from './autopilot'
import { changesOf, type PolicyDraft, readDraft, withLevel, writeDraft } from './autopilotDraft'
import type { RowRecord } from './autopilotRecord'
import { STANDALONE } from './autopilotWork'
import type { InboxRequest } from './inboxTypes'
import type { ProposalCard } from './proposals'
import type { WorkHours } from './sendQueue'
import { call, useResource } from './shell/api'
import { Btn, Group, Label, Loading, Problem, Row, Segmented, Sheet, Strip, Switch } from './ui/kit'
import './autopilotTable.css'

export interface AutopilotStatus {
  paused: string | null
  limit: { reached: 'cap' | 'budget'; at: string; text: string } | null
  today: { runs: number; cost: number; costAll: number }
  limits: Limits
  workHours: WorkHours
  onForNew: boolean
  standalone: { on: boolean; levels: Levels; header: string }
  project: { ticket: string; on: boolean; levels: Levels; header: string; dropped: Partial<Record<ActionId, { at: string; why: string }>>; unanswered?: ActionId[]; records: Partial<Record<ActionId, RowRecord | null>> } | null
}

const LEVEL_TEXT: Record<Level, string> = { self: 'By itself', ask: 'Ask me', never: 'Never' }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const daysText = (days: number[]): string => {
  const isRun = days.length > 2 && days.every((day, position) => position === 0 || day === days[position - 1] + 1)
  return isRun ? `${DAYS[days[0]]} to ${DAYS[days.at(-1) ?? 0]}` : days.map((day) => DAYS[day]).join(', ')
}

const reasonOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

export const limitsText = ({ limits }: Pick<AutopilotStatus, 'limits'>): string => limitsWords(limits)
export const hoursText = (hours: WorkHours): string => `Messages leave ${daysText(hours.days)}, ${hours.from} to ${hours.to}`

export const LimitsSheet = ({ status, onSaved, onClose }: { status: AutopilotStatus; onSaved: (next: AutopilotStatus) => void; onClose: () => void }) => {
  const [limited, setLimited] = useState(hasLimit(status.limits))
  const [runs, setRuns] = useState(String(status.limits.runsPerDay ?? 60))
  const [budget, setBudget] = useState(String(status.limits.budgetPerDay ?? 40))
  const [hours, setHours] = useState(status.workHours)
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()
  const save = () =>
    call<AutopilotStatus>('/autopilot', { limits: limited ? { runsPerDay: Number(runs), budgetPerDay: Number(budget) } : NO_LIMITS, workHours: { days: hours.days, from: hours.from, to: hours.to } }, 'PUT').then(
      (next) => {
        onSaved(next)
        onClose()
      },
      (failure: unknown) => setProblem(reasonOf(failure)),
    )
  const toggle = (day: number) => setHours({ ...hours, days: (hours.days.includes(day) ? hours.days.filter((known) => known !== day) : [...hours.days, day]).sort() })
  return (
    <Sheet
      title="Daily limits and work hours · all projects"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>
            Cancel
          </Btn>
          <Btn look="primary" busyText="Saving…" onClick={save}>
            Save
          </Btn>
        </>
      }
    >
      <Row title="Limit Autopilot per day" detail={limited ? 'Reaching a limit pauses Autopilot until midnight' : 'No limit. Autopilot never pauses for runs or cost'} actions={<Switch on={limited} label="Limit Autopilot per day" onChange={setLimited} />} />
      {limited && (
        <>
          <div className="sf-muted">For runs Autopilot starts by itself. Build slices and runs you start do not count. Reaching either one pauses Autopilot until midnight and puts one item in your Inbox.</div>
          <div className="apt-fields">
            <label className="sf-field" htmlFor={`${id}-runs`}>
              Runs per day
              <input id={`${id}-runs`} type="number" min={0} max={1000} value={runs} onChange={(event) => setRuns(event.target.value)} />
            </label>
            <label className="sf-field" htmlFor={`${id}-budget`}>
              Budget per day, in dollars
              <input id={`${id}-budget`} type="number" min={0} max={10000} value={budget} onChange={(event) => setBudget(event.target.value)} />
            </label>
          </div>
        </>
      )}
      <div className="sf-muted">Messages Autopilot writes to people leave only inside these hours ({hours.zone}).</div>
      <div className="sf-chips" role="group" aria-label="Work days">
        {DAYS.map((name, day) => (
          <button key={name} type="button" className="sf-chip" aria-pressed={hours.days.includes(day)} onClick={() => toggle(day)}>
            {name}
          </button>
        ))}
      </div>
      <div className="apt-fields">
        <label className="sf-field" htmlFor={`${id}-from`}>
          From
          <input id={`${id}-from`} type="time" value={hours.from} onChange={(event) => setHours({ ...hours, from: event.target.value })} />
        </label>
        <label className="sf-field" htmlFor={`${id}-to`}>
          To
          <input id={`${id}-to`} type="time" value={hours.to} onChange={(event) => setHours({ ...hours, to: event.target.value })} />
        </label>
      </div>
      <Problem>{problem}</Problem>
    </Sheet>
  )
}

export const AutopilotAsks = ({ project, onAnswered }: { project: string; onAnswered?: () => unknown }) => {
  const { data, reload } = useResource<{ cards: ProposalCard[] }>(`/proposals?project=${encodeURIComponent(project)}`)
  const [said, setSaid] = useState<string | null>(null)
  const [undo, setUndo] = useState<InboxRequest | null>(null)
  const answer = (ids: string[], act: 'accept' | 'always' | 'later' | 'dismiss') =>
    call<{ text: string }>('/proposals/act', { ids, act, key: `page:${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`.replace('.', '')}` })
      .then(
        (done) => {
          setSaid(done.text)
          setUndo(undoOf(done))
        },
        (failure: unknown) => {
          setSaid(reasonOf(failure))
          setUndo(null)
        },
      )
      .then(reload)
      .then(() => onAnswered?.())
  const takeBack = (request: InboxRequest) =>
    call<{ text: string }>(request.path.replace(/^\/api/, ''), request.body ?? {}, request.method)
      .then(
        ({ text }) => {
          setSaid(text)
          setUndo(null)
        },
        (failure: unknown) => setSaid(reasonOf(failure)),
      )
      .then(reload)
      .then(() => onAnswered?.())
  const cards = data?.cards ?? []
  if (cards.length === 0 && !said) return null
  return (
    <section className="apt-asks" aria-label="Autopilot asks">
      <Label>Autopilot asks</Label>
      {cards.length > 0 && (
        <Group label="Autopilot asks">
          {cards.map((card) => {
            const ids = card.rows.map((row) => row.id)
            return (
              <Row
                key={card.id}
                id={card.id}
                tone="you"
                title={card.title}
                detail={card.why}
                actions={
                  <>
                    <Btn look="ghost" title="Never ask for this again" onClick={() => answer(ids, 'dismiss')}>
                      No
                    </Btn>
                    <Btn look="ghost" title="Ask again tomorrow" onClick={() => answer(ids, 'later')}>
                      Not now
                    </Btn>
                    {canAlways(card) && (
                      <Btn look="ghost" title={ALWAYS_TIP} busyText="Starting…" onClick={() => answer(card.options[0].ids, 'always')}>
                        {ALWAYS_LABEL}
                      </Btn>
                    )}
                    {card.options.map((option, position) => (
                      <Btn key={option.label} look={position === 0 ? 'primary' : 'plain'} busyText="Starting…" onClick={() => answer(option.ids, 'accept')}>
                        {option.label}
                      </Btn>
                    ))}
                  </>
                }
              />
            )
          })}
        </Group>
      )}
      {said && (
        <div role="status" className="sf-muted">
          {said}{' '}
          {undo && (
            <Btn look="ghost" onClick={() => takeBack(undo)}>
              Undo
            </Btn>
          )}
        </div>
      )}
    </section>
  )
}

export const AutopilotTable = ({ project, titled = true, onChanged }: { project: string | null; titled?: boolean; onChanged?: () => unknown }) => {
  const place = project ?? STANDALONE
  const { data, error, reload } = useResource<AutopilotStatus>(project ? `/autopilot?project=${encodeURIComponent(project)}` : '/autopilot')
  const [draft, setDraftState] = useState<PolicyDraft>(() => readDraft(window.localStorage, place))
  const [preview, setPreview] = useState<{ of: string; text: string } | null>(null)
  const [limits, setLimits] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const saved = project ? (data?.project ?? null) : (data?.standalone ?? null)
  const changes = saved ? changesOf(draft, saved) : null
  const asked = changes ? JSON.stringify(changes) : null
  const setDraft = (next: PolicyDraft | null) => {
    setDraftState(next ?? {})
    writeDraft(window.localStorage, place, next)
    setProblem(null)
  }
  useEffect(() => {
    if (asked === null) return
    let current = true
    call<{ text: string }>('/autopilot/preview', { ...(project ? { project } : {}), ...(JSON.parse(asked) as PolicyDraft) }).then(
      ({ text }) => current && setPreview({ of: asked, text }),
      (failure: unknown) => current && setPreview({ of: asked, text: `could not be checked: ${reasonOf(failure)}` }),
    )
    return () => {
      current = false
    }
  }, [asked, project])
  if (!data || !saved) return <div className="sf apt">{error ? <Problem>{error}</Problem> : <Loading>Loading Autopilot…</Loading>}</div>

  const policy = { on: draft.on ?? saved.on, levels: { ...saved.levels, ...draft.levels } }
  const save = () =>
    call<AutopilotStatus>('/autopilot', project ? { project, ...changes } : { standalone: changes }, 'PUT')
      .then(() => setDraft(null))
      .then(reload)
      .then(() => onChanged?.())
      .catch((failure: unknown) => setProblem(reasonOf(failure)))
  const pause = () =>
    call('/autopilot/pause', { paused: data.paused === null })
      .then(reload)
      .then(() => onChanged?.())
      .catch((failure: unknown) => setProblem(reasonOf(failure)))
  return (
    <section className="sf apt" aria-label={`Autopilot of ${project ?? 'bugs without a feature'}`}>
      <header className="apt-head">
        {titled && <h3>Autopilot · {project ?? 'bugs without a feature'}</h3>}
        <span className="sf-muted">{headerText(policy)}</span>
        <div className="sf-right">
          <Btn onClick={pause} title={data.paused ? 'Autopilot goes on in every project' : 'In every project: what runs finishes, nothing new starts'}>
            {data.paused ? 'Resume' : 'Pause all'}
          </Btn>
          <Switch on={policy.on} label={`Autopilot of ${project ?? 'bugs without a feature'}`} onChange={(on) => setDraft({ ...draft, on })} />
        </div>
      </header>
      {data.paused && <Strip title="Autopilot paused.">What already runs finishes; nothing new starts, in any project.</Strip>}
      {!data.paused && data.limit && <Strip title={data.limit.reached === 'cap' ? 'Daily cap reached · Autopilot paused.' : 'Budget reached · Autopilot paused.'}>{data.limit.text}. It goes on at midnight, or when you raise the limit.</Strip>}
      {project && <AutopilotAsks project={project} onAnswered={onChanged} />}
      <ul className="sf-group" aria-label="What Autopilot may do">
        {ACTIONS.map((row) => {
          const record = data.project?.records[row.id]
          const dropped = data.project?.dropped[row.id]
          const level = policy.levels[row.id]
          return (
            <li className={draft.levels?.[row.id] && draft.levels[row.id] !== saved.levels[row.id] ? 'sf-row apt-changed' : 'sf-row'} key={row.id} data-action={row.id}>
              <span className="sf-no-lead" />
              <div>
                <div className="sf-row-head">
                  <span className="sf-row-title">{row.name}</span>
                </div>
                <div className="sf-row-detail">{row.note}</div>
                {record && <div className="sf-row-why">{record.text}</div>}
                {dropped && level !== 'self' && (
                  <div className="sf-row-why">
                    <span aria-hidden="true">■</span> Back to Ask me: {dropped.why}
                  </div>
                )}
                {record?.canPromote && level === 'ask' && (
                  <button type="button" className="apt-promote" onClick={() => setDraft(withLevel(draft, row.id, 'self'))}>
                    It earned it: let it run by itself
                  </button>
                )}
              </div>
              <div className="sf-row-actions">
                <Segmented label={row.name} choices={row.levels.map((value) => ({ value, label: LEVEL_TEXT[value] }))} value={level} onChange={(value) => setDraft(withLevel(draft, row.id, value))} />
              </div>
            </li>
          )
        })}
      </ul>
      {changes && (
        <div className="apt-save" role="status">
          <Strip
            title="Preview"
            action={
              <>
                <Btn look="ghost" onClick={() => setDraft(null)}>
                  Cancel
                </Btn>
                <Btn look="primary" busyText="Saving…" onClick={save}>
                  Save
                </Btn>
              </>
            }
          >
            {preview?.of === asked ? `This ${preview.text}.` : 'Checking what this starts…'}
          </Strip>
        </div>
      )}
      <Problem>{problem}</Problem>
      <div className="sf-next">
        <div>
          <b>{limitsText(data)}</b>
          <div className="sf-row-detail">
            all projects · {data.today.runs} {data.today.runs === 1 ? 'run' : 'runs'}, ${data.today.cost.toFixed(2)} today · build slices and your own runs do not count
          </div>
          <div className="sf-row-detail">{hoursText(data.workHours)}</div>
        </div>
        <div className="sf-right">
          <Btn onClick={() => setLimits(true)}>Change</Btn>
        </div>
      </div>
      {limits && <LimitsSheet status={data} onSaved={() => void reload()} onClose={() => setLimits(false)} />}
    </section>
  )
}

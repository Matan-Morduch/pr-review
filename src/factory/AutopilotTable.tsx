import { useEffect, useState } from 'react'
import { ALWAYS_LABEL, ALWAYS_TIP, canAlways, undoOf } from './alwaysDo'
import type { ActionId, Level, Levels } from './autopilot'
import { changesOf, type PolicyDraft, readDraft, withLevel, writeDraft } from './autopilotDraft'
import type { RowRecord } from './autopilotRecord'
import { type ChosenPolicy, choiceDraft, countsText, type LevelId, levelName, levelOf, LEVELS, rowsShown } from './autopilotLevels'
import { ALL, STANDALONE } from './autopilotWork'
import type { InboxRequest } from './inboxTypes'
import type { ProposalCard } from './proposals'
import type { WorkHours } from './sendQueue'
import { call, useResource } from './shell/api'
import { QaRule } from './settings/QaRule'
import { Btn, Group, Label, Loading, Problem, Row, Segmented, Strip } from './ui/kit'
import './autopilotTable.css'

export interface AutopilotStatus {
  paused: string | null
  today: { runs: number; cost: number; costAll: number }
  workHours: WorkHours
  // The people whose fixed bugs go to Ready for QA.
  qaPeople: string[]
  // The choice for all projects.
  all: ChosenPolicy & { header: string }
  // Work that belongs to no project, like an alert.
  standalone: ChosenPolicy & { header: string }
  project: (ChosenPolicy & { ticket: string; header: string; dropped: Partial<Record<ActionId, { at: string; why: string }>>; unanswered?: ActionId[]; records: Partial<Record<ActionId, RowRecord | null>> }) | null
  // Only without a project: how many follow the choice, and the ones that do not.
  following?: number
  own?: { project: string; header: string }[]
}

const LEVEL_TEXT: Record<Level, string> = { self: 'By itself', ask: 'Ask me', never: 'Never' }

const reasonOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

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

const savedOf = (data: AutopilotStatus | null, place: string): ChosenPolicy | null => (!data ? null : place === ALL ? data.all : place === STANDALONE ? data.standalone : data.project)
// What the server calls the change of one place.
const bodyOf = (place: string, changes: PolicyDraft | null) => (place === ALL ? { all: changes } : place === STANDALONE ? { standalone: changes } : { project: place, ...changes })
const titleOf = (place: string) => (place === ALL ? 'all projects' : place === STANDALONE ? 'work without a project' : place)

const Choice = ({ name, checked, title, text, onPick }: { name: string; checked: boolean; title: string; text: string; onPick: () => void }) => (
  <label>
    <input type="radio" name={name} checked={checked} onChange={onPick} />
    <b>{title}</b>
    <span className="sf-muted">{text}</span>
  </label>
)

// How much Autopilot may do in one place: one of the levels, or a list to choose from for each action.
export const AutopilotTable = ({ place, titled = true, onChanged }: { place: string; titled?: boolean; onChanged?: () => unknown }) => {
  const project = place === ALL || place === STANDALONE ? null : place
  const { data, error, reload } = useResource<AutopilotStatus>(project ? `/autopilot?project=${encodeURIComponent(project)}` : '/autopilot')
  const [draft, setDraftState] = useState<PolicyDraft>(() => readDraft(window.localStorage, place))
  const [preview, setPreview] = useState<{ of: string; text: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const saved = savedOf(data, place)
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
    call<{ text: string }>('/autopilot/preview', { project: place, ...(JSON.parse(asked) as PolicyDraft) }).then(
      ({ text }) => current && setPreview({ of: asked, text }),
      (failure: unknown) => current && setPreview({ of: asked, text: `could not be checked: ${reasonOf(failure)}` }),
    )
    return () => {
      current = false
    }
  }, [asked, place])
  if (!data || !saved) return <div className="sf apt">{error ? <Problem>{error}</Problem> : <Loading>Loading Autopilot…</Loading>}</div>

  const follows = draft.follows ?? saved.follows ?? false
  const policy = follows ? data.all : { on: draft.on ?? saved.on, levels: { ...saved.levels, ...draft.levels } }
  const choice: LevelId | 'same' = follows ? 'same' : draft.custom && policy.on ? 'custom' : levelOf(policy)
  const save = () =>
    call('/autopilot', bodyOf(place, changes), 'PUT')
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
    <section className="sf apt" aria-label={`Autopilot of ${titleOf(place)}`}>
      {(titled || project) && (
        <header className="apt-head">
          {titled && <h3>Autopilot of {titleOf(place)}</h3>}
          {project && !data.paused && (
            <div className="sf-right">
              <Btn onClick={pause} title="In every project: what runs finishes, nothing new starts">
                Pause all
              </Btn>
            </div>
          )}
        </header>
      )}
      {data.paused && (
        <Strip title="Autopilot is paused." action={<Btn onClick={pause}>Resume</Btn>}>
          What already runs finishes. Nothing new starts, in any project.
        </Strip>
      )}
      {project && <AutopilotAsks project={project} onAnswered={onChanged} />}
      <fieldset className="sf-choices">
        <legend className="sf-hidden">How much Autopilot may do</legend>
        {saved.follows !== undefined && <Choice name={`level-${place}`} checked={choice === 'same'} title="Same as all projects" text={`Now: ${levelName(levelOf(data.all))}. It changes when you change it in Settings.`} onPick={() => setDraft({ follows: true })} />}
        {LEVELS.map(({ id, name, text }) => (
          <Choice key={id} name={`level-${place}`} checked={choice === id} title={name} text={id === 'custom' && choice === 'custom' ? `${text} Now: ${countsText(policy.levels)}.` : text} onPick={() => setDraft(choiceDraft(id, saved))} />
        ))}
      </fieldset>
      <p className="sf-muted">It never merges without your approval.</p>
      {choice === 'off' && policy.levels['next-slices'] === 'self' && <p className="sf-muted">A plan that you started still goes on: "Start the next part of the plan" is set to By itself under Custom.</p>}
      {choice === 'custom' && (
        <ul className="sf-group" aria-label="What Autopilot may do">
          {rowsShown(saved.levels, policy.levels).map((row) => {
            const record = data.project?.records[row.id]
            const dropped = data.project?.dropped[row.id]
            const level = policy.levels[row.id]
            return (
              <li className={level !== saved.levels[row.id] ? 'sf-row apt-changed' : 'sf-row'} key={row.id} data-action={row.id}>
                <span className="sf-no-lead" />
                <div>
                  <div className="sf-row-head">
                    <span className="sf-row-title">{row.name}</span>
                  </div>
                  <div className="sf-row-detail">{row.note}</div>
                  {row.id === 'move' && <QaRule people={data.qaPeople} onSaved={reload} />}
                  {record && <div className="sf-row-why">{record.text}</div>}
                  {dropped && level !== 'self' && (
                    <div className="sf-row-why">
                      <span aria-hidden="true">■</span> Back to Ask me: {dropped.why}
                    </div>
                  )}
                  {record?.canPromote && level === 'ask' && (
                    <button type="button" className="apt-promote" onClick={() => setDraft({ ...withLevel(draft, row.id, 'self'), custom: true })}>
                      It earned it: let it run by itself
                    </button>
                  )}
                </div>
                <div className="sf-row-actions">
                  <Segmented label={row.name} choices={row.levels.map((value) => ({ value, label: LEVEL_TEXT[value] }))} value={level} onChange={(value) => setDraft({ ...withLevel(draft, row.id, value), custom: true })} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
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
    </section>
  )
}

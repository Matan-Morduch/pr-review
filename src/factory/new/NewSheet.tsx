import { sayNamed } from '../projectOf'
import { NamedTicket } from '../ui/ProjectPath'
import { type ChangeEvent, type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { addWorkFile, createWork, fetchTicketsForMe, type OpenTicket, runWorkStep, saveProjectMachine } from '../../api'
import { loadSummary, recommendMachine } from '../../hub/machinePick'
import { refreshHub, useHub } from '../../hub/useHub'
import { checkMachineLoads, useMachines } from '../../lib/machines'
import { keyPressed } from '../../lib/settings'
import { openPage } from '../../lib/pageHistory'
import { namedFile, pastedFiles } from '../../lib/pastedFiles'
import { firstStep } from '../../work/work'
import { call } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Caret } from '../ui/Caret'
import { Btn, Group, Label, Problem, Row, Segmented, Sheet } from '../ui/kit'
import { inheritedFrom, type SetupKind } from '../autopilotSetup'
import { saveSetupAnswers, SetupQuestions, useSetupAnswers } from '../SetupQuestions'
import { EMPTY_DRAFT, guessOf, kindOf, NEW_KINDS, type NewDraft, type NewKind, readDraft, requestOf, startLabel, ticketIn } from './newWork'
import type { AskedNew } from './openNew'
import './new.css'

const DRAFT_KEY = 'pr-review.new-sheet'
const OPTIONS_KEY = 'pr-review.new-options'
const NAMES: Record<NewKind, string> = { feature: 'Feature', bug: 'Bug', task: 'Task', idea: 'Just talk' }
const LOOKS: Record<NewKind, string> = { feature: 'a feature', bug: 'a bug', task: 'a task', idea: 'something to talk about' }
const ABOUT: Record<NewKind, string> = {
  feature: 'Claude reads the ticket, asks you questions and makes a plan. It builds nothing before you approve the plan.',
  bug: 'Claude looks for the cause and only reads. It changes nothing before you choose the next step.',
  task: 'Claude makes a plan. After you approve it, Claude does the work in one pull request.',
  idea: 'You and Claude talk about it, and Claude keeps the notes. It builds nothing.',
}

const SETUP: Record<NewKind, SetupKind | null> = { feature: 'project', bug: 'bug', task: 'task', idea: null }

const base64Of = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

const TicketsForYou = ({ picked, onPick }: { picked: string | null; onPick: (ticket: OpenTicket) => void }) => {
  const [tickets, setTickets] = useState<OpenTicket[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetchTicketsForMe(false).then(
      (answer) => {
        setTickets(answer.tickets)
        setError(answer.error)
      },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }, [])
  if (error) return <Problem>Your tickets could not be read: {error}</Problem>
  if (!tickets || tickets.length === 0) return null
  return (
    <>
      <Label>Tickets for you</Label>
      <Group lines label="Tickets for you">
        {tickets.slice(0, 6).map((ticket) => (
          <Row
            key={ticket.id}
            tone={ticket.id === picked ? 'moving' : 'waiting'}
            selected={ticket.id === picked}
            title={<NamedTicket id={ticket.id} name={ticket.title} />}
            detail={`${ticket.state} · assigned to you${ticket.parent ? ` · part of ${sayNamed({ id: ticket.parent.id, name: ticket.parent.title })}` : ''}`}
            actions={
              <Btn look="ghost" aria-label={`Use ${ticket.id}`} onClick={() => onPick(ticket)}>
                Use
              </Btn>
            }
          />
        ))}
      </Group>
    </>
  )
}

const MachineLine = ({ machine, onPick }: { machine: string | null; onPick: (id: string | null) => void }) => {
  const { machines, loads, loadsLoading } = useMachines()
  const [change, setChange] = useState(false)
  useEffect(() => checkMachineLoads(false), [])
  const best = loads ? recommendMachine(loads) : null
  const shown = machine ?? best
  const name = (id: string) => machines.find((entry) => entry.id === id)?.name ?? id
  return (
    <div className="sf-new-machine">
      <span className="sf-muted">Machine</span>
      {change ? (
        <select aria-label="Machine" value={machine ?? ''} onChange={(event) => onPick(event.target.value || null)}>
          <option value="">Pick for me{best ? `: ${name(best)}` : ''}</option>
          {machines.map((entry) => {
            const load = loads?.find((candidate) => candidate.id === entry.id)
            return (
              <option key={entry.id} value={entry.id}>
                {entry.name}
                {load ? ` · ${loadSummary(load)}` : ''}
              </option>
            )
          })}
        </select>
      ) : (
        <span>{shown ? `${name(shown)}${machine ? '' : ' · least busy · picked for you'}` : loadsLoading ? 'checking which one is least busy…' : 'the project’s machine'}</span>
      )}
      {!change && (
        <Btn look="ghost" onClick={() => setChange(true)}>
          Change
        </Btn>
      )}
    </div>
  )
}

export const NewSheet = ({ kind, with: values, onClose }: AskedNew & { onClose: () => void }) => {
  // What you write about one ticket is kept apart, so it does not replace something half-written.
  const draftKey = values ? `${DRAFT_KEY}:${values.ticket ?? values.text}` : DRAFT_KEY
  const [draft, setDraft] = useState<NewDraft>(() => {
    const kept = window.localStorage.getItem(draftKey)
    const stored = kept === null && values ? { ...EMPTY_DRAFT, text: values.ticket ? `${values.ticket} ` : (values.text ?? '') } : readDraft(kept)
    return { ...stored, ...(kind === true ? {} : { kind }), ...(values?.track === undefined ? {} : { track: values.track }) }
  })
  const [options, setOptions] = useState(() => window.localStorage.getItem(OPTIONS_KEY) === 'open')
  const guess = guessOf(draft.text)
  const work = kindOf(draft)
  const ticket = work === 'feature' ? ticketIn(draft.text) : null
  const isTracked = work === 'feature' && draft.track
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const { loads } = useMachines()
  const { hub } = useHub()
  const inherits = work === 'feature' ? inheritedFrom(hub?.projects ?? [], ticket) : null
  const setup = inherits || work === null ? null : SETUP[work]
  const [answers, setAnswers] = useSetupAnswers(setup ?? 'task')
  // A second try after a failed first step goes on with the item that was made, instead of making another.
  const made = useRef<{ key: string; id: string; started: boolean; canvas: boolean; team: boolean; sent: Set<File>; answered: boolean } | null>(null)
  const change = (part: Partial<NewDraft>) => {
    const next = { ...draft, ...part }
    setDraft(next)
    window.localStorage.setItem(draftKey, JSON.stringify(next))
  }
  const request = requestOf(draft)
  const done = (href: string) => {
    window.localStorage.removeItem(draftKey)
    onClose()
    openPage(href)
  }
  const start = async (now: boolean) => {
    if (!request) return
    setError(null)
    try {
      const machine = request.machine ?? (loads ? recommendMachine(loads) : null)
      if (request.do === 'track') {
        await call('/hub/projects', { ticket: request.ticket })
        if (machine) await saveProjectMachine(request.ticket, machine)
        if (setup) await saveSetupAnswers(setup, { ticket: request.ticket }, answers)
        await refreshHub(true)
        return done(itemLink(`feature:${request.ticket}`))
      }
      const { body } = request
      if (body.kind === 'ticket' && body.ticket && machine) await saveProjectMachine(body.ticket, machine)
      const key = JSON.stringify(body)
      if (made.current?.key !== key) {
        const created = await createWork(body)
        made.current = { key, id: created.id, started: Boolean(created.step || created.running || created.started), canvas: created.links.some((link) => link.kind === 'canvas'), team: Boolean(created.teamMachineName), sent: new Set(), answered: false }
      }
      if (setup && !made.current.answered) {
        await saveSetupAnswers(setup, body.ticket ? { ticket: body.ticket } : { work: made.current.id }, answers)
        made.current.answered = true
      }
      for (const file of files) {
        if (made.current.sent.has(file)) continue
        await addWorkFile(made.current.id, { name: file.name, type: file.type, data: await base64Of(file) })
        made.current.sent.add(file)
      }
      if (!made.current.started) {
        await runWorkStep(made.current.id, { ...firstStep(body.kind, { canvas: made.current.canvas, team: made.current.team, now }), guided: true })
        made.current.started = true
      }
      done(itemLink(`work:${made.current.id}`))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const paste = (event: ClipboardEvent) => {
    const pasted = pastedFiles(event)
    if (pasted.length === 0) return
    event.preventDefault()
    setFiles((current) => [...current, ...pasted.map((file, index) => namedFile(file, current.length + index))])
  }
  const starting = useRef(false)
  const onKey = (event: KeyboardEvent) => {
    if (!keyPressed('send', event.nativeEvent, 'always')) return
    event.preventDefault()
    if (!request || starting.current) return
    starting.current = true
    void start(false).finally(() => (starting.current = false))
  }
  const pickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const added = [...(event.target.files ?? [])]
    setFiles((current) => [...current, ...added])
    event.target.value = ''
  }
  const toggleOptions = () => {
    window.localStorage.setItem(OPTIONS_KEY, options ? 'closed' : 'open')
    setOptions(!options)
  }
  return (
    <Sheet
      title="What should Claude work on?"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          {work === 'task' && (
            <Btn disabled={!request} onClick={() => start(true)}>
              Start without a plan
            </Btn>
          )}
          <Btn look="primary" disabled={!request} onClick={() => start(false)}>
            {startLabel(draft)}
          </Btn>
        </>
      }
    >
      <textarea autoFocus className="sf-new-box" rows={4} aria-label="What should Claude work on?" placeholder="Paste a ticket or a link, or write what you want" value={draft.text} onPaste={paste} onKeyDown={onKey} onChange={(event) => change({ text: event.target.value })} />
      {files.length > 0 && !isTracked && (
        <span className="sf-chips">
          {files.map((file) => (
            <button key={file.name} type="button" className="sf-chip" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((other) => other !== file))}>
              {file.name} ×
            </button>
          ))}
        </span>
      )}
      <Segmented<NewKind | ''> label="Kind of work" value={work ?? ''} onChange={(next) => next && change({ kind: next })} choices={NEW_KINDS.map((value) => ({ value, label: NAMES[value] }))} />
      <div className="sf-new-about" role="status">
        {draft.kind === null && guess && (
          <b>
            This looks like {LOOKS[guess.kind]}, because {guess.why}.
          </b>
        )}
        {work && <span>{isTracked ? 'The app finds its sub-tickets and all your pull requests for them. Claude makes no plan.' : ABOUT[work]}</span>}
        {work === 'feature' && !ticket && draft.text.trim() && <span>A feature needs a ticket. Add its number, or choose Task or Just talk.</span>}
        {!work && <span className="sf-muted">You can change what the app thinks it is.</span>}
      </div>
      {!draft.text.trim() && <TicketsForYou picked={null} onPick={(one) => change({ text: `${one.id} ` })} />}
      <div className="sf-new-options">
        <button type="button" className="sf-btn ghost" aria-expanded={options} onClick={toggleOptions}>
          <Caret open={options} /> Options
        </button>
        {options && (
          <>
            {work === 'feature' && (
              <label className="sf-new-check">
                <input type="checkbox" checked={draft.track} onChange={(event) => change({ track: event.target.checked })} />
                <span>I already work on it</span>
              </label>
            )}
            {work === 'feature' && <MachineLine machine={draft.machine} onPick={(machine) => change({ machine })} />}
            {!isTracked && (
              <label className="sf-field">
                <span className="sf-muted">Files. You can also paste a screenshot into the box.</span>
                <input type="file" multiple onChange={pickFiles} />
              </label>
            )}
            {(setup || inherits) && <SetupQuestions kind={setup ?? 'project'} answers={answers} onChange={setAnswers} inherits={inherits?.title || inherits?.ticket} />}
          </>
        )}
      </div>
      <Problem>{error}</Problem>
    </Sheet>
  )
}

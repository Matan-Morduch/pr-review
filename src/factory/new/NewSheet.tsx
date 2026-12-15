import { sayNamed } from '../projectOf'
import { NamedTicket } from '../ui/ProjectPath'
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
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
import { Btn, Group, Label, Problem, Row, Sheet } from '../ui/kit'
import { inheritedFrom, type SetupKind } from '../autopilotSetup'
import { saveSetupAnswers, SetupQuestions, useSetupAnswers } from '../SetupQuestions'
import { NEW_KINDS, type NewDraft, type NewKind, EMPTY_DRAFT, readDraft, requestOf, startLabel, ticketIn } from './newWork'
import type { AskedNew } from './openNew'
import './new.css'

const DRAFT_KEY = 'pr-review.new-sheet'
const ABOUT: Record<NewKind, [string, string]> = {
  feature: ['Feature', 'From a ticket: understand, decide, build a stack of PRs'],
  bug: ['Bug', 'Investigate read-only, then fix, hand over or not a bug'],
  task: ['Task', 'Plan, approve, one PR'],
  idea: ['Idea', 'Think it through with Claude, then draft a ticket'],
}
const ASKS: Record<Exclude<NewKind, 'feature'>, { label: string; note: string; hint: string }> = {
  bug: { label: 'What is wrong, or a link to the alert or ticket', note: 'Runs read-only on the investigations machine. Nothing is changed until you pick a next step.', hint: 'Paste a Slack, Sentry or Linear link, or describe it' },
  task: { label: 'What should happen', note: 'No ticket needed. Claude asks you before anything that writes outside its machine.', hint: 'Burn down the anchorlint baseline in billing/' },
  idea: { label: 'The idea in one line', note: 'No ticket yet. Claude keeps an idea page while you talk.', hint: 'Weekly digest of merged fixes' },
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
  const [draft, setDraft] = useState<NewDraft>(() => {
    const stored = readDraft(window.localStorage.getItem(DRAFT_KEY))
    return { ...stored, ...(kind === true ? {} : { kind }), ...values }
  })
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const { loads } = useMachines()
  const { hub } = useHub()
  const inherits = draft.kind === 'feature' ? inheritedFrom(hub?.projects ?? [], ticketIn(draft.ticket)) : null
  const setup = inherits ? null : SETUP[draft.kind]
  const [answers, setAnswers] = useSetupAnswers(setup ?? 'task')
  // A second try after a failed first step goes on with the item that was made, instead of making another.
  const made = useRef<{ key: string; id: string; started: boolean; canvas: boolean; team: boolean; sent: Set<File>; answered: boolean } | null>(null)
  const change = (part: Partial<NewDraft>) => {
    const next = { ...draft, ...part }
    setDraft(next)
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(next))
  }
  const request = requestOf(draft)
  const done = (href: string) => {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...EMPTY_DRAFT, kind: draft.kind }))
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
  const asks = draft.kind === 'feature' ? null : ASKS[draft.kind]
  return (
    <Sheet
      title={kind === true ? 'New…' : `New ${kind}`}
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>
            Cancel
          </Btn>
          {draft.kind === 'task' && (
            <Btn disabled={!request} onClick={() => start(true)}>
              Start now
            </Btn>
          )}
          <Btn look="primary" disabled={!request} onClick={() => start(false)}>
            {startLabel(draft)}
          </Btn>
        </>
      }
    >
      {kind === true && (
        <fieldset className="sf-choices">
          <legend className="sf-hidden">Kind of work</legend>
          {NEW_KINDS.map((option) => (
            <label key={option}>
              <input type="radio" name="new-kind" checked={draft.kind === option} onChange={() => change({ kind: option })} />
              <b>{ABOUT[option][0]}</b>
              <span className="sf-muted">{ABOUT[option][1]}</span>
            </label>
          ))}
        </fieldset>
      )}
      {asks ? (
        <>
          <label className="sf-field">
            <span className="sf-muted">{asks.label}</span>
            <textarea autoFocus rows={3} placeholder={asks.hint} value={draft.text} onPaste={paste} onKeyDown={onKey} onChange={(event) => change({ text: event.target.value })} />
          </label>
          <p className="sf-muted">{asks.note}</p>
        </>
      ) : (
        <>
          <label className="sf-field">
            <span className="sf-muted">Ticket</span>
            <input autoFocus placeholder="ANCR-1234 or a Linear link" value={draft.ticket} onKeyDown={onKey} onChange={(event) => change({ ticket: event.target.value })} />
          </label>
          <fieldset className="sf-choices">
            <legend className="sf-hidden">How to start</legend>
            <label>
              <input type="radio" name="new-track" checked={!draft.track} onChange={() => change({ track: false })} />
              <b>Start it</b>
              <span className="sf-muted">Claude reads the ticket, asks, plans the slices and builds.</span>
            </label>
            <label>
              <input type="radio" name="new-track" checked={draft.track} onChange={() => change({ track: true })} />
              <b>I already work on it</b>
              <span className="sf-muted">Finds its sub-tickets and every PR of yours on them. No planning run.</span>
            </label>
          </fieldset>
          {!draft.track && (
            <label className="sf-field">
              <span className="sf-muted">What you already know, and links: the design canvas, Slack threads (optional)</span>
              <textarea rows={3} aria-label="What you already know" placeholder="Who decided what, what worries you, where you would start" value={draft.text} onPaste={paste} onKeyDown={onKey} onChange={(event) => change({ text: event.target.value })} />
            </label>
          )}
          <MachineLine machine={draft.machine} onPick={(machine) => change({ machine })} />
          {!draft.track && <TicketsForYou picked={ticketIn(draft.ticket)} onPick={(ticket) => change({ ticket: ticket.id })} />}
        </>
      )}
      {(draft.kind !== 'feature' || !draft.track) && (
        <label className="sf-field">
          <span className="sf-muted">Files (optional, or paste a screenshot above)</span>
          <input type="file" multiple onChange={(event) => {
            const added = [...(event.target.files ?? [])]
            setFiles((current) => [...current, ...added])
            event.target.value = ''
          }} />
          {files.length > 0 && (
            <span className="sf-chips">
              {files.map((file) => (
                <button key={file.name} type="button" className="sf-chip" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((other) => other !== file))}>
                  {file.name} ×
                </button>
              ))}
            </span>
          )}
        </label>
      )}
      {(setup || inherits) && <SetupQuestions kind={setup ?? 'project'} answers={answers} onChange={setAnswers} inherits={inherits?.title || inherits?.ticket} />}
      <Problem>{error}</Problem>
    </Sheet>
  )
}

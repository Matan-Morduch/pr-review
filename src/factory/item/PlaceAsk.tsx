import { useState } from 'react'
import { placeWork, promoteTask } from '../../api'
import { isFinished } from '../../hub/hubFold'
import { refreshHub, useHub } from '../../hub/useHub'
import { useNames } from '../../hub/useNames'
import { openPage } from '../../lib/pageHistory'
import type { PlaceAsk, PlaceChoice } from '../place'
import { itemLink } from '../shell/routes'
import { Btn, Sheet, showToast } from '../ui/kit'
import { saveSetupAnswers, SetupQuestions, useSetupAnswers } from '../SetupQuestions'

interface Work {
  workId: string | null
  kind: string
  project: string | null
}

const ON_ITS_OWN = ''

const saidOf = (name: string, told: boolean | null, trouble: string | null) => (told === false ? `Put under ${name}. Claude on that project was not told: ${trouble ?? 'it did not answer'}` : told ? `Put under ${name}. Claude on that project was told.` : `Put under ${name}.`)

const usePlace = (work: Work, done: () => Promise<void>) => {
  const { nameOf } = useNames()
  const name = (choice: PlaceChoice) => nameOf(choice.ticket, choice.title)
  const put = async (choice: PlaceChoice, create = false) => {
    const { told, trouble } = await placeWork(work.workId ?? '', { project: choice.ticket, create })
    showToast(saidOf(name(choice), told, trouble))
    await Promise.all([done(), refreshHub(true)])
  }
  const alone = async () => {
    await placeWork(work.workId ?? '', { alone: true })
    await done()
  }
  const create = async (ticket: string) => {
    if (work.kind !== 'task') return put({ ticket, title: ticket }, true)
    await promoteTask(work.workId ?? '', ticket)
    await refreshHub(true)
    openPage(itemLink(`feature:${ticket}`))
  }
  return { name, put, alone, create }
}

export const PlaceCard = ({ work, place, done }: { work: Work; place: PlaceAsk; done: () => Promise<void> }) => {
  const { name, put, alone, create } = usePlace(work, done)
  const [open, setOpen] = useState<'other' | 'new' | null>(null)
  const { guess, picks } = place
  return (
    <section className="sf-card sf-place" aria-label="Where it goes">
      <b>{guess ? `Put it under ${name(guess)} (${guess.ticket})?` : 'Put it under a project?'}</b>
      <p className="sf-muted">Claude on that project gets one short message about it.</p>
      <div className="sf-card-actions">
        {guess && (
          <Btn look="primary" onClick={() => put(guess)}>
            Put under
          </Btn>
        )}
        {!guess &&
          picks.map((pick) => (
            <Btn key={pick.ticket} onClick={() => put(pick)} title={pick.ticket}>
              {name(pick)}
            </Btn>
          ))}
        {guess && <Btn onClick={() => setOpen('other')}>Another project…</Btn>}
        <Btn onClick={() => setOpen('new')}>New project…</Btn>
        <Btn look="ghost" onClick={alone}>
          Leave on its own
        </Btn>
      </div>
      {open === 'other' && <MoveSheet work={work} done={done} onClose={() => setOpen(null)} />}
      {open === 'new' && <NewProjectSheet onClose={() => setOpen(null)} create={create} />}
    </section>
  )
}

const NewProjectSheet = ({ onClose, create }: { onClose: () => void; create: (ticket: string) => Promise<unknown> }) => {
  const [ticket, setTicket] = useState('')
  const [answers, setAnswers] = useSetupAnswers('project')
  const make = async () => {
    const id = ticket.trim().toUpperCase()
    await saveSetupAnswers('project', { ticket: id }, answers)
    await create(id)
    onClose()
  }
  return (
    <Sheet
      title="New project"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!ticket.trim()} onClick={make}>
            Make the project
          </Btn>
        </>
      }
    >
      <span className="sf-muted">The Linear ticket of the new project. Nothing runs and Linear is not changed.</span>
      <label className="sf-field">
        <span className="sf-muted">Ticket</span>
        <input value={ticket} placeholder="ANCR-1234" onChange={(event) => setTicket(event.target.value)} />
      </label>
      <SetupQuestions kind="project" answers={answers} onChange={setAnswers} />
    </Sheet>
  )
}

export const MoveSheet = ({ work, done, onClose }: { work: Work; done: () => Promise<void>; onClose: () => void }) => {
  const { name, put, alone } = usePlace(work, done)
  const { hub } = useHub()
  const projects = (hub?.projects ?? []).filter((project) => !isFinished(project) || project.ticket === work.project)
  const [picked, setPicked] = useState(work.project ?? ON_ITS_OWN)
  const choice = projects.find((project) => project.ticket === picked)
  const move = () => (choice ? put({ ticket: choice.ticket, title: choice.title }) : alone()).then(onClose)
  return (
    <Sheet
      title="Move to project"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={work.project !== null && picked === work.project} onClick={move}>
            Move
          </Btn>
        </>
      }
    >
      <label className="sf-field">
        <span className="sf-muted">Project</span>
        <select value={picked} onChange={(event) => setPicked(event.target.value)}>
          <option value={ON_ITS_OWN}>On its own</option>
          {projects.map((project) => (
            <option key={project.ticket} value={project.ticket}>
              {name(project)} · {project.ticket}
            </option>
          ))}
        </select>
      </label>
      <span className="sf-muted">Under a project, Claude on that project gets one short message about it.</span>
    </Sheet>
  )
}

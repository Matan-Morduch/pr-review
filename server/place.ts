import { placedText, readPlace, withPlace } from '../src/factory/place.ts'
import { addProject, loadHub } from './hub.ts'
import { setProjectMachine } from './machines.ts'
import { runOrchestrator } from './orchestrator.ts'
import { HttpError } from './store.ts'
import { change, loadWork, type WorkView } from './work.ts'

const answerOf = (body: Record<string, unknown>) => {
  try {
    return readPlace(body)
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : String(error))
  }
}

// Your click is the consent to tell the lead; if that fails the work stays where you put it and the page says so.
export const placeWork = async (id: string, body: Record<string, unknown>): Promise<{ work: WorkView; told: boolean | null; trouble: string | null }> => {
  const answer = answerOf(body)
  const before = await loadWork(id)
  const { project } = answer
  const tracked = project !== null && (await loadHub(false)).projects.some((candidate) => candidate.ticket === project)
  if (project && !tracked && !answer.create) throw new HttpError(400, `${project} is not one of your projects`)
  if (project && !tracked) {
    await addProject(project)
    await setProjectMachine({ ticket: project, machine: before.machine }).catch((error: unknown) => {
      if (!(error instanceof HttpError && error.status === 409)) throw error
    })
  }
  await change(id, (item) => withPlace(item, answer))
  const work = await loadWork(id)
  if (!project || !tracked || before.project === project) return { work, told: null, trouble: null }
  const text = placedText({ kind: work.kind, title: work.title, summary: work.alert?.summary ?? '' }, project)
  return runOrchestrator(project, { text, queue: true }).then(
    () => ({ work, told: true, trouble: null }),
    (error: unknown) => ({ work, told: false, trouble: error instanceof Error ? error.message : String(error) }),
  )
}

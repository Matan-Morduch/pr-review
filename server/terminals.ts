import { answerText, choiceKind, type Look, lookOf, refuseText, sayText } from '../src/hub/terminals.ts'
import { sessionPrefix } from '../src/work/sessions.ts'
import { events } from './events.ts'
import { ANSWER_SCRIPT, CHOOSE_SCRIPT, LOOK_SCRIPT, REFUSE_SCRIPT, SAY_SCRIPT, STOP_SCRIPT } from './herdrScript.ts'
import { forgetRow, markAnswered } from './herdrAgents.ts'
import { allMachines } from './machines.ts'
import { HttpError } from './store.ts'
import { runRemoteNode } from './vm.ts'
import { keepPartAnswers, listWork } from './work.ts'

// Everything a person does with a Claude that works in a session of its own on a machine: read it, answer it, write to it, stop it.
const MAX_WORDS = 4000
const LOOK_TIMEOUT_MS = 60_000
const SEND_TIMEOUT_MS = 120_000
const NAME = /^[a-z][a-z0-9_-]{0,31}$/
const sending = new Set<string>()

interface Sent {
  ok?: true
  error?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, MAX_WORDS) : '')

const placeOf = async (machineId: unknown, name: unknown) => {
  if (typeof name !== 'string' || !NAME.test(name)) throw new HttpError(400, 'Which conversation?')
  const machine = (await allMachines()).find((entry) => entry.id === machineId)
  if (!machine) throw new HttpError(409, 'Its machine is not in Settings any more')
  return { machine, name }
}
type Place = Awaited<ReturnType<typeof placeOf>>

export const lookAtTerminal = async (machineId: unknown, name: unknown): Promise<Look> => {
  const { machine, name: known } = await placeOf(machineId, name)
  return lookOf(await runRemoteNode<Record<string, unknown>>(LOOK_SCRIPT, { name: known }, machine.host, LOOK_TIMEOUT_MS))
}

// The work item that opened this session, to keep an answer with it.
const ownerOf = async ({ machine, name }: Place) => {
  const { items } = await listWork(true)
  return items.find((item) => (item.sessions ?? []).some((session) => session.name === name && session.machine === machine.id && !session.error)) ?? null
}

// One thing at a time goes to a session, so a second click or a second tab cannot send twice.
const send = async (place: Place, script: string, input: Record<string, unknown>): Promise<void> => {
  const key = `${place.machine.id}:${place.name}`
  if (sending.has(key)) throw new HttpError(409, 'Something is on its way to it already')
  sending.add(key)
  try {
    const sent = await runRemoteNode<Sent>(script, { ...input, name: place.name }, place.machine.host, SEND_TIMEOUT_MS)
    if (!sent.ok) throw new HttpError(409, sent.error ?? 'It was not sent')
  } finally {
    sending.delete(key)
  }
}

const note = async (place: Place, what: string) => {
  const owner = await ownerOf(place).catch(() => null)
  events.note({ type: 'session.told', text: what, ...(owner?.ticket ? { ticket: owner.ticket } : {}), where: 'app', data: { machine: place.machine.id, session: place.name } })
}

const answer = async (place: Place, body: Record<string, unknown>) => {
  const look = await lookAtTerminal(place.machine.id, place.name)
  const ask = look.state === 'asks' ? look.ask : null
  if (!ask || ask.id !== body.ask) throw new HttpError(409, 'Claude does not wait for this question any more')
  const answers = (Array.isArray(body.answers) ? body.answers : []).map(text)
  if (answers.length !== ask.questions.length || answers.some((entry) => !entry)) throw new HttpError(400, 'Answer every question first')
  await send(place, ANSWER_SCRIPT, { ask: ask.id, text: answerText(ask.questions, answers) })
  const owner = await ownerOf(place)
  const prefix = owner ? sessionPrefix(owner.ticket) : ''
  if (!owner || !place.name.startsWith(prefix)) return
  const at = new Date().toISOString()
  const part = place.name.slice(prefix.length).toUpperCase()
  await keepPartAnswers(owner.id, ask.questions.map((entry, position) => ({ at, part, question: entry.question, answer: answers[position] })))
}

const choose = async (place: Place, body: Record<string, unknown>) => {
  const label = typeof body.label === 'string' ? body.label : ''
  if (typeof body.screen !== 'string' || !Number.isInteger(body.choice) || !label) throw new HttpError(400, 'Choose an answer first')
  await send(place, CHOOSE_SCRIPT, { screen: body.screen, choice: body.choice, label })
  const kind = choiceKind(label)
  await note(place, `${kind === 'once' || kind === 'more' ? 'You allowed it' : kind === 'no' ? 'You said no' : 'You chose'}: ${text(body.about) || label}${kind === 'more' ? ` (${label})` : ''}`)
}

const refuse = async (place: Place, body: Record<string, unknown>) => {
  const words = text(body.text)
  if (typeof body.screen !== 'string' || !words) throw new HttpError(400, 'Write what Claude should do instead')
  await send(place, REFUSE_SCRIPT, { screen: body.screen, text: refuseText(words) })
  await note(place, `You said no and wrote to Claude: ${words.slice(0, 200)}`)
}

const say = async (place: Place, body: Record<string, unknown>) => {
  if (typeof body.stamp !== 'string') throw new HttpError(400, 'Open the conversation again')
  const owner = await ownerOf(place).catch(() => null)
  const words = sayText(text(body.text), owner !== null)
  await send(place, SAY_SCRIPT, { stamp: body.stamp, text: words })
  await note(place, `You wrote to Claude on ${place.name}: ${words.slice(0, 200)}`)
}

const ACTS: Record<string, (place: Place, body: Record<string, unknown>) => Promise<void>> = { answer, choose, refuse, say }

export const stopTerminal = async (machineId: unknown, name: unknown): Promise<void> => {
  const place = await placeOf(machineId, name)
  await send(place, STOP_SCRIPT, {})
  forgetRow(place.machine.id, place.name)
}

export const terminalRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (method === 'GET' && url.pathname === '/terminal') return lookAtTerminal(url.searchParams.get('machine'), url.searchParams.get('name'))
  const act = ACTS[url.pathname.replace('/terminal/', '')]
  if (method !== 'POST' || !act) throw new HttpError(404, 'Unknown route')
  const sent = await body()
  const place = await placeOf(sent.machine, sent.name)
  await act(place, sent)
  markAnswered(place.machine.id, place.name)
  return { ok: true }
}

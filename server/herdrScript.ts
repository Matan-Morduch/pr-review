import { READ_LOG, READ_SCREEN } from './herdrRead.ts'

const READ = READ_LOG + READ_SCREEN

// Runs on each machine: every Claude in herdr, when it last did something, and what a blocked one asks.
// The question comes from the log of its session, because herdr itself only knows that it waits; what is not in the log is read from its screen.
export const HERDR_SCRIPT = READ + String.raw`let agents = []
try { agents = herdr('agent', 'list').agents || [] } catch (error) {}
for (const agent of agents) {
  if (!agent.name || !agent.cwd) continue
  const isBlocked = waits(agent)
  if (isBlocked) agent.agent_status = 'blocked'
  try {
    const log = isBlocked ? ownLog(agent) : newestLog(agent.cwd)
    if (log) agent.last_at = new Date(log.at).toISOString()
    if (!isBlocked) continue
    Object.assign(agent, askedNow(agent, log, false))
  } catch (error) {}
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ agents }))
`

const FIND = READ + String.raw`
const done = (result) => { process.stdout.write('\n@@RESULT@@' + JSON.stringify(result)); process.exit(0) }
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const why = (error) => String(error.stderr || error.message || error).trim().slice(0, 200)
const find = () => {
  try {
    const one = (herdr('agent', 'list').agents || []).find((entry) => entry.name === INPUT.name)
    return one && { ...one, agent_status: waits(one) ? 'blocked' : one.agent_status }
  } catch (error) { done({ error: 'This machine cannot reach its Claude conversations now, so nothing was sent' }) }
}
const agent = find()
const log = agent ? ownLog(agent) : null
const isBlocked = (one) => Boolean(one) && one.agent_status === 'blocked'
const isFree = (one) => Boolean(one) && (one.agent_status === 'idle' || one.agent_status === 'done')
const firstWords = path.join(require('os').homedir(), 'pr-review-work', 'first-words', INPUT.name + '.txt')
`

const MUST_BE_OPEN = String.raw`if (!agent) done({ error: 'This conversation is closed, so nothing was sent', moved: true })
`

const DELIVER = String.raw`
const deliver = (text, failed) => {
  let failure = ''
  for (let tries = 0; tries < 3; tries += 1) {
    try { herdr('agent', 'prompt', INPUT.name, text); done({ ok: true }) } catch (error) { failure = why(error) }
    pause(1000)
  }
  done({ error: failed + failure })
}
const closeQuestion = () => {
  try {
    herdr('agent', 'send-keys', INPUT.name, 'esc')
    for (let tries = 0; tries < 30; tries += 1) {
      pause(500)
      if (isFree(find())) return
    }
  } catch (error) {}
  done({ error: 'Its question did not close, so your answer was not sent. Try again.' })
}
const LOST = 'Its question is closed, but your answer did not arrive. Look again and write it as a message. The reason: '
`

// What a page shows of one conversation: what Claude said last and did last, and what it waits for.
export const LOOK_SCRIPT = FIND + String.raw`
if (!agent) done({ state: 'closed' })
const { stamp, said, did } = talkOf(log)
const seen = { stamp, said, did, title: agent.terminal_title_stripped || '', lastAt: log ? new Date(log.at).toISOString() : null }
if (!isBlocked(agent)) done({ ...seen, state: isFree(agent) ? 'stopped' : agent.agent_status === 'working' ? 'working' : 'unknown' })
done({ ...seen, state: 'asks', ...askedNow(agent, log, INPUT.whole === true) })
`

// Gives the owner's answer to a Claude that waits on its question. The question is a list on the screen, so Escape closes it and the
// answer follows as a message. Escape would stop a Claude that works, so it is pressed only while that very question is still open.
export const ANSWER_SCRIPT = FIND + MUST_BE_OPEN + DELIVER + String.raw`
const { ask, screen } = isBlocked(agent) ? askedNow(agent, log, true) : { ask: null, screen: null }
const asked = ask || (screen && screen.kind === 'question' ? screen : null)
if (!asked || asked.id !== INPUT.ask) done({ error: 'Claude does not wait for this question any more, so nothing was sent', moved: true })
closeQuestion()
deliver(INPUT.text, LOST)
`

const SAME_SCREEN = String.raw`
const screenNow = () => { try { const one = find(); return isBlocked(one) ? screenOf(one, talkOf(ownLog(one)).open) : null } catch (error) { return null } }
const screen = screenNow()
if (!screen || screen.id !== INPUT.screen) done({ error: 'Claude does not ask this any more, so nothing was pressed', moved: true })
`

// Presses one of the choices on the screen. The mark is moved first and the screen is read again: Enter follows only when the same question stands there with the mark on the choice that was clicked.
export const CHOOSE_SCRIPT = FIND + MUST_BE_OPEN + SAME_SCREEN + String.raw`
if (screen.kind === 'question') done({ error: 'This is a question. Answer it in your own words, so nothing was pressed' })
const at = INPUT.choice
if (screen.choices[at] !== INPUT.label) done({ error: 'This choice is not there any more, so nothing was pressed', moved: true })
try {
  const steps = at - screen.marked
  if (steps !== 0) herdr('agent', 'send-keys', INPUT.name, ...Array(Math.abs(steps)).fill(steps > 0 ? 'down' : 'up'))
  pause(400)
  const ready = screenNow()
  if (!ready || ready.id !== screen.id || ready.marked !== at) done({ error: 'The choice could not be marked, so nothing was chosen. Look again.', moved: true })
  herdr('agent', 'send-keys', INPUT.name, 'enter')
} catch (error) { done({ error: 'Your choice did not arrive: ' + why(error) }) }
let isTaken = false
for (let tries = 0; tries < 16 && !isTaken; tries += 1) {
  pause(500)
  const later = screenNow()
  isTaken = !later || later.id !== screen.id
}
if (!isTaken) done({ error: 'Your choice was pressed, but the question is still there. Look again.', moved: true })
let words = ''
try { words = fs.readFileSync(firstWords, 'utf8') } catch (error) {}
if (!words || screen.takesText) done({ ok: true })
// It asked before it got its task, so the task follows now.
for (let tries = 0; tries < 60; tries += 1) {
  const one = find()
  if (!one) { fs.rmSync(firstWords, { force: true }); done({ ok: true }) }
  if (isBlocked(one)) done({ ok: true })
  if (isFree(one)) {
    try { herdr('agent', 'prompt', INPUT.name, words) } catch (error) { done({ error: 'It is open now, but its task did not arrive: ' + why(error) }) }
    fs.rmSync(firstWords, { force: true })
    done({ ok: true })
  }
  pause(1000)
}
done({ error: 'It is open now, but it did not take its task. Look again.' })
`

// Your own words instead of a choice: the question is closed with Escape, which refuses what Claude wanted to do, and the words follow.
export const REFUSE_SCRIPT = FIND + MUST_BE_OPEN + DELIVER + SAME_SCREEN + String.raw`
if (screen.kind === 'question') done({ error: 'This is a question, so nothing was refused. Look again.', moved: true })
if (!screen.takesText) done({ error: 'Choose one of its answers first, so nothing was sent' })
closeQuestion()
deliver(INPUT.text, LOST)
`

// A message to a Claude that stopped, and only while it stands where the page showed it. It is sent once: a second try could give it twice.
export const SAY_SCRIPT = FIND + MUST_BE_OPEN + String.raw`
if (!isFree(agent)) done({ error: isBlocked(agent) ? 'Claude asks something now, so your message was not sent' : 'Claude works again, so your message was not sent', moved: true })
if (talkOf(log).stamp !== INPUT.stamp) done({ error: 'This conversation went on since you opened it, so your message was not sent', moved: true })
try { herdr('agent', 'prompt', INPUT.name, INPUT.text, '--wait', '--until', 'working', '--until', 'blocked', '--until', 'idle', '--until', 'done', '--timeout', '15000') }
catch (error) {
  pause(1000)
  if (talkOf(ownLog(find() || agent)).stamp === INPUT.stamp) done({ error: 'Claude did not take your message: ' + why(error), moved: true })
}
done({ ok: true })
`

// Escape stops what Claude does and keeps the conversation open.
export const STOP_SCRIPT = FIND + MUST_BE_OPEN + String.raw`
if (isFree(agent)) done({ ok: true })
let open = []
try { open = talkOf(log).open } catch (error) {}
if (isBlocked(agent) && !screenOf(agent, open).takesText) done({ error: 'It has not started yet. Answer its question instead.' })
try {
  herdr('agent', 'send-keys', INPUT.name, 'esc')
  herdr('agent', 'wait', INPUT.name, '--until', 'idle', '--until', 'done', '--timeout', '15000')
} catch (error) { done({ error: 'Claude did not stop. Try again.' }) }
done({ ok: true })
`

const READ_LOG = String.raw`
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const TAIL = 400000
const projects = path.join(require('os').homedir(), '.claude', 'projects')
const newestLog = (cwd) => {
  const folder = path.join(projects, cwd.replace(/[^A-Za-z0-9]/g, '-'))
  const logs = fs.readdirSync(folder).filter((name) => name.endsWith('.jsonl')).map((name) => ({ file: path.join(folder, name), at: fs.statSync(path.join(folder, name)).mtimeMs }))
  return logs.sort((left, right) => right.at - left.at)[0]
}
const tailOf = (file) => {
  const size = fs.statSync(file).size
  const from = Math.max(0, size - TAIL)
  const handle = fs.openSync(file, 'r')
  try {
    const bytes = Buffer.alloc(size - from)
    fs.readSync(handle, bytes, 0, bytes.length, from)
    return bytes.toString('utf8')
  } finally { fs.closeSync(handle) }
}
const askIn = (text) => {
  let ask = null
  for (const line of text.split('\n')) {
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    if (entry.isSidechain || (entry.type !== 'assistant' && entry.type !== 'user')) continue
    const parts = entry.message && Array.isArray(entry.message.content) ? entry.message.content : []
    for (const part of parts) {
      if (part.type === 'tool_use' && part.name === 'AskUserQuestion') ask = { id: part.id, at: entry.timestamp || null, questions: (part.input && part.input.questions) || [] }
      else if (part.type === 'tool_result' && ask && part.tool_use_id === ask.id) ask = null
    }
  }
  return ask && Array.isArray(ask.questions) && ask.questions.length > 0
    ? { id: ask.id, at: ask.at, questions: ask.questions.slice(0, 4).map((one) => ({ question: String(one.question || '').slice(0, 1500), many: one.multiSelect === true, options: (Array.isArray(one.options) ? one.options : []).slice(0, 6).map((option) => ({ label: String(option.label || '').slice(0, 200), detail: String(option.description || '').slice(0, 600) })) })) }
    : null
}
`

// Runs on each machine: every Claude in herdr, when it last did something, and what a blocked one asks.
// The question comes from the log of its session, because herdr itself only knows that it waits.
export const HERDR_SCRIPT = READ_LOG + String.raw`let agents = []
try { agents = JSON.parse(execFileSync('herdr', ['agent', 'list'], { encoding: 'utf8', timeout: 20000 })).result.agents || [] } catch (error) {}
for (const agent of agents) {
  if (!agent.name || !agent.cwd) continue
  try {
    const log = newestLog(agent.cwd)
    if (!log) continue
    agent.last_at = new Date(log.at).toISOString()
    if (agent.agent_status === 'blocked') agent.ask = askIn(tailOf(log.file))
  } catch (error) {}
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ agents }))
`

// Gives the owner's answer to a Claude that waits in its terminal. Its question is a list on the screen, so Escape closes it and the
// answer follows as a message. Escape would stop a Claude that works, so it is pressed only while that very question is still open.
export const ANSWER_SCRIPT = READ_LOG + String.raw`
const herdr = (...args) => JSON.parse(execFileSync('herdr', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25000 })).result
const done = (result) => { process.stdout.write('\n@@RESULT@@' + JSON.stringify(result)); process.exit(0) }
let agent
try { agent = (herdr('agent', 'list').agents || []).find((one) => one.name === INPUT.name) } catch (error) { done({ error: 'herdr does not answer there, so nothing was sent' }) }
if (!agent) done({ error: 'Its terminal is closed, so nothing was sent' })
let ask = null
try { ask = agent.agent_status === 'blocked' ? askIn(tailOf(newestLog(agent.cwd).file)) : null } catch (error) {}
if (!ask || ask.id !== INPUT.ask) done({ error: 'Claude does not wait for this question any more, so nothing was sent' })
try {
  herdr('agent', 'send-keys', INPUT.name, 'esc')
  herdr('agent', 'wait', INPUT.name, '--until', 'idle', '--until', 'done', '--timeout', '15000')
} catch (error) { done({ error: 'Its question did not close, so your answer was not sent. Try again.' }) }
let failure = ''
for (let tries = 0; tries < 3; tries += 1) {
  try { herdr('agent', 'prompt', INPUT.name, INPUT.text); done({ ok: true }) } catch (error) { failure = String(error.stderr || error.message || error).trim().slice(0, 200) }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)
}
done({ error: 'Its question is closed, but your answer did not arrive: ' + failure + '. Tell Claude on the project your answer in the chat.' })
`

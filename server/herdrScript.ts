// Runs on each machine: every Claude in herdr, when it last did something, and what a blocked one asks.
// The question comes from the log of its session, because herdr itself only knows that it waits.
export const HERDR_SCRIPT = String.raw`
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
    ? { at: ask.at, questions: ask.questions.slice(0, 4).map((one) => ({ question: String(one.question || '').slice(0, 1500), options: (Array.isArray(one.options) ? one.options : []).slice(0, 6).map((option) => String(option.label || '').slice(0, 200)) })) }
    : null
}
let agents = []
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

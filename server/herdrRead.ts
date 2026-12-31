// Read on the machine itself: the log of a Claude session, and the question on its screen when the log does not hold it.
export const READ_LOG = String.raw`
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const TAIL = 400000
const WHOLE_TAIL = 8000000
const claudeHome = path.join(require('os').homedir(), '.claude')
const projects = path.join(claudeHome, 'projects')
const herdr = (...args) => JSON.parse(execFileSync('herdr', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25000 })).result
const folderOf = (cwd) => path.join(projects, cwd.replace(/[^A-Za-z0-9]/g, '-'))
const logAt = (file) => ({ file, at: fs.statSync(file).mtimeMs })
const newestLog = (cwd) => {
  const folder = folderOf(cwd)
  const logs = fs.readdirSync(folder).filter((name) => name.endsWith('.jsonl')).map((name) => logAt(path.join(folder, name)))
  return logs.sort((left, right) => right.at - left.at)[0]
}
// Several conversations can share one folder, so the running program says which one it is.
const ownLog = (agent) => {
  try {
    const { foreground_processes: programs } = herdr('pane', 'process-info', '--pane', agent.pane_id).process_info
    for (const { pid } of programs || []) {
      try {
        const session = JSON.parse(fs.readFileSync(path.join(claudeHome, 'sessions', pid + '.json'), 'utf8'))
        return logAt(path.join(folderOf(session.cwd), session.sessionId + '.jsonl'))
      } catch {}
    }
  } catch {}
  try { return newestLog(agent.cwd) || null } catch { return null }
}
const tailOf = (file, most = TAIL) => {
  const size = fs.statSync(file).size
  const from = Math.max(0, size - most)
  const handle = fs.openSync(file, 'r')
  try {
    const bytes = Buffer.alloc(size - from)
    fs.readSync(handle, bytes, 0, bytes.length, from)
    return bytes.toString('utf8')
  } finally { fs.closeSync(handle) }
}
const linesOf = (text) => text.split('\n').flatMap((line) => {
  let entry
  try { entry = JSON.parse(line) } catch { return [] }
  if (entry.isSidechain || (entry.type !== 'assistant' && entry.type !== 'user')) return []
  return [{ entry, parts: entry.message && Array.isArray(entry.message.content) ? entry.message.content : [] }]
})
const askIn = (text) => {
  let ask = null
  for (const { entry, parts } of linesOf(text)) {
    for (const part of parts) {
      if (part.type === 'tool_use' && part.name === 'AskUserQuestion') ask = { id: part.id, at: entry.timestamp || null, questions: (part.input && part.input.questions) || [] }
      else if (part.type === 'tool_result' && ask && part.tool_use_id === ask.id) ask = null
    }
  }
  return ask && Array.isArray(ask.questions) && ask.questions.length > 0
    ? { id: ask.id, at: ask.at, questions: ask.questions.slice(0, 4).map((one) => ({ question: String(one.question || '').slice(0, 1500), many: one.multiSelect === true, options: (Array.isArray(one.options) ? one.options : []).slice(0, 6).map((option) => ({ label: String(option.label || '').slice(0, 200), detail: String(option.description || '').slice(0, 600) })) })) }
    : null
}
const toolLine = ({ name, input }) => (name + ' ' + String((input && (input.description || input.command || input.file_path || input.pattern || input.prompt)) || '').replace(/\s+/g, ' ').slice(0, 200)).trim()
// What Claude said last, what it did last, what it wants to do and may not yet, and the last line, by which a later look sees whether the conversation went on.
const talkIn = (text) => {
  let stamp = '', said = '', saidIn = null, did = ''
  const open = new Map()
  for (const { entry, parts } of linesOf(text)) {
    if (entry.uuid) stamp = entry.uuid
    for (const part of parts) {
      if (part.type === 'text' && entry.type === 'assistant' && String(part.text || '').trim()) {
        const id = (entry.message && entry.message.id) || entry.uuid
        said = saidIn === id ? said + '\n\n' + part.text : part.text
        saidIn = id
      }
      if (part.type === 'tool_use') { did = toolLine(part); open.set(part.id, part) }
      if (part.type === 'tool_result') open.delete(part.tool_use_id)
    }
  }
  return { stamp, said: said.slice(0, 30000), did, open: [...open.values()] }
}
const talkOf = (log) => {
  if (!log) return talkIn('')
  const near = talkIn(tailOf(log.file))
  return near.said ? near : talkIn(tailOf(log.file, WHOLE_TAIL))
}
`

// The question of Claude Code as its screen shows it: the box under the last line across the screen, with one choice marked.
export const READ_SCREEN = String.raw`
const LINE_ACROSS = /^[─━]{20,}$/
const CUT_OFF = /[↑↓]\s*\d+ more lines?|…\s*\+\d+ (more )?lines?/
const squeezed = (text) => text.replace(/[\s│❯]+/g, '')
const indentOf = (line) => line.search(/\S/)
const numbered = (lines) => {
  let best = null
  for (let start = 0; start < lines.length; start += 1) {
    if (!/^\s*(❯\s*)?1\.\s+\S/.test(lines[start])) continue
    const found = []
    let column = 0
    for (let at = start; at < lines.length; at += 1) {
      const option = /^(\s*(❯\s*)?)(\d+)(\.\s+)(\S.*)$/.exec(lines[at])
      if (option && Number(option[3]) === found.length + 1) {
        column = option[1].length + option[3].length + option[4].length
        found.push({ label: option[5].trim(), marked: Boolean(option[2]), at })
      } else if (lines[at].trim() && indentOf(lines[at]) >= column) found[found.length - 1].label += ' ' + lines[at].trim()
      else break
    }
    if (found.length > 1) best = found
  }
  return best
}
const plain = (lines) => {
  const marked = lines.findIndex((line) => /^\s*❯\s+\S/.test(line))
  if (marked < 0) return null
  const column = lines[marked].search(/❯/) + /❯\s+/.exec(lines[marked])[0].length
  const isOne = (line) => line !== undefined && line.trim() !== '' && line.replace('❯', ' ').search(/\S/) === column
  let from = marked, to = marked
  while (isOne(lines[from - 1])) from -= 1
  while (isOne(lines[to + 1])) to += 1
  return to > from ? lines.slice(from, to + 1).map((line, index) => ({ label: line.replace('❯', ' ').trim(), marked: from + index === marked, at: from + index })) : null
}
const partsOfTool = (input) => Object.values(input || {}).filter((value) => typeof value === 'string')
// What Claude wants to do, whole, from its log: only when it is surely what this screen asks about.
const wantedOn = (seen, open) => {
  const fits = open.filter(({ name, input }) => name !== 'Task' && name !== 'Agent' && partsOfTool(input).some((value) => value.split('\n').some((line) => squeezed(line).length > 3 && seen.includes(squeezed(line)))))
  if (fits.length !== 1) return null
  const { name, input } = fits[0]
  const isCommand = name === 'Bash' && typeof input.command === 'string'
  return { id: fits[0].id, tool: name, text: isCommand ? input.command : JSON.stringify(input, null, 2) }
}
const MAX_WANTED = 60000
const screenIn = (text, open) => {
  const all = text.replace(/\r/g, '').split('\n').map((line) => line.trimEnd())
  let top = all.length, lines = [], choices = null
  while (top >= 0 && !choices) {
    top = all.slice(0, top).findLastIndex((line) => LINE_ACROSS.test(line))
    lines = all.slice(top + 1)
    choices = numbered(lines) || (/enter to confirm/i.test(lines.join('\n')) ? plain(lines) : null)
  }
  if (choices && choices.filter((one) => one.marked).length !== 1) choices = null
  if (!choices) lines = all
  while (lines.length && !lines[0].trim()) { lines.shift(); if (choices) for (const one of choices) one.at -= 1 }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  const box = lines.join('\n')
  const hasTop = choices !== null && top >= 0 && !CUT_OFF.test(box)
  const wanted = wantedOn(squeezed(box), open)
  const isWhole = (hasTop && box.length <= 12000) || (choices !== null && wanted !== null && wanted.text.length <= MAX_WANTED)
  const asked = choices ? lines.slice(0, choices[0].at) : lines
  const about = asked.map((line) => line.replace(/│/g, '').trim()).filter((line) => line && !/^[╌─━]+$/.test(line))
  return {
    id: require('crypto').createHash('sha256').update(squeezed(box) + (wanted ? wanted.id : '')).digest('hex').slice(0, 24),
    text: asked.map((line) => (/^[╌\s]+$/.test(line) ? '' : line)).join('\n').trim().slice(0, 12000),
    about: (hasTop ? about.slice(0, 2).join(' · ') : (wanted ? wanted.tool + ': ' + wanted.text : about.slice(-1)[0] || '')).replace(/\s+/g, ' ').slice(0, 300),
    // The box itself is shown when all of it is on the screen; its log when part of it is not.
    wanted: !hasTop && wanted && wanted.text.length <= MAX_WANTED ? { tool: wanted.tool, text: wanted.text } : null,
    choices: isWhole ? choices.map((one) => one.label.slice(0, 1000)) : [],
    marked: isWhole ? choices.findIndex((one) => one.marked) : -1,
    // Escape closes most questions; here it would close Claude itself.
    takesText: !/trust this folder/i.test(box),
  }
}
const screenOf = (agent, open) => screenIn(execFileSync('herdr', ['agent', 'read', agent.name, '--source', 'visible'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25000 }), open)
`

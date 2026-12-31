import { COMMON } from './vm.ts'

// The rules, as text: they run on the machine, on processes that change while they are looked at. Tested in src/hub/cpuGroups.test.ts.
export const CPU_RULES = String.raw`
const UNIT_PREFIX = 'pr-review-cpu-'
const unitOf = (ticket) => UNIT_PREFIX + ticket.toLowerCase() + '.scope'
const ticketOfUnit = (unit) => { const found = /^pr-review-cpu-([a-z][a-z0-9]*-\d+)\.scope$/.exec(unit); return found ? found[1].toUpperCase() : null }
// Servers that hold the terminals of every project, and what logs people in. They stay where they are, and nothing belongs to a project because it was started by one of them.
const SHARED = /^(herdr\S*|tmux.*|screen|SCREEN|sshd.*|login|systemd\S*|\(sd-pam\)|init|launchd|mosh-server)$/
const inside = (folder, cwd) => cwd === folder || cwd.startsWith(folder + '/')
const SESSION_TICKET = /^([a-z][a-z0-9]*-\d+)(?![A-Za-z0-9])/
// Only folders the app made count as a place of a project: your own clone does not become one because a session ran there.
const projectOfFolder = (cwd, claims, home) => {
  if (!cwd) return null
  const made = [home + '/pr-review-work/', home + '/pr-review-worktrees/']
  let best = null
  for (const claim of claims.folders) {
    const folder = claim.folder.replace(/^~(?=\/)/, home).replace(/\/+$/, '')
    if (!made.some((place) => folder.startsWith(place)) || folder === home + '/pr-review-work/sessions' || !inside(folder, cwd)) continue
    if (!best || folder.length > best.length) best = { length: folder.length, project: claim.project }
  }
  if (best) return best.project
  const sessions = home + '/pr-review-work/sessions/'
  const found = cwd.startsWith(sessions) ? SESSION_TICKET.exec(cwd.slice(sessions.length)) : null
  if (!found) return null
  const ticket = found[1].toUpperCase()
  return claims.tickets[ticket] || ticket
}
// pid -> project. A Claude session by its id or folder, everything it started, and what else runs inside the folder of a session.
const ownersOf = (processes, claims, home) => {
  const byPid = new Map(processes.map((one) => [one.pid, one]))
  const known = new Map()
  const ownerOf = (pid) => {
    if (known.has(pid)) return known.get(pid)
    known.set(pid, null)
    const one = byPid.get(pid)
    if (!one || SHARED.test(one.name)) return null
    const own = (one.claude && one.id && claims.ids[one.id]) || (one.claude ? projectOfFolder(one.cwd, claims, home) : null)
    const parent = own ? null : ownerOf(one.ppid)
    // Somebody's own Claude, started from a terminal that happens to be in the folder, is not the project's.
    const inherited = parent && (parent.claude || !one.claude) ? parent : null
    const placed = own || inherited || one.claude ? null : projectOfFolder(one.cwd, claims, home)
    const owner = own ? { project: own, claude: true } : inherited || (placed ? { project: placed, claude: false } : null)
    known.set(pid, owner)
    return owner
  }
  return new Map(processes.flatMap((one) => { const owner = ownerOf(one.pid); return owner ? [[one.pid, owner.project]] : [] }))
}
// While one project is high or low every project has a group: without one, all sessions in the same terminal server share one part, and a run over ssh competes with all groups together.
// units: { ticket: weight }, the groups that are there now.
const groupPlan = (processes, owners, levels, units, weights) => {
  const weightOf = (ticket) => weights[levels[ticket] || 'normal']
  const uneven = Object.keys(levels).length > 0
  const members = new Map()
  if (uneven) for (const one of processes) {
    const ticket = owners.get(one.pid)
    if (!ticket || one.group === unitOf(ticket) || /^snap\./.test(one.group)) continue
    members.set(ticket, [...(members.get(ticket) || []), { pid: one.pid, start: one.start }])
  }
  return [...new Set([...Object.keys(units), ...members.keys()])].sort().flatMap((ticket) => {
    const exists = ticket in units
    const weight = weightOf(ticket)
    const pids = members.get(ticket) || []
    const change = exists && units[ticket] !== weight
    return change || pids.length > 0 ? [{ ticket, unit: unitOf(ticket), exists, weight, change, pids }] : []
  })
}
const sameProcess = (left, right) => left.pid === right.pid && left.start === right.start
// slowed: what this app slowed on this Mac before. A process that is slow for another reason is left alone in both directions.
const slowPlan = (processes, owners, levels, slowed) => {
  const byPid = new Map(processes.map((one) => [one.pid, one]))
  const ours = (one) => slowed.some((before) => sameProcess(before, one))
  const fromOurs = (one) => {
    const seen = new Set()
    for (let at = byPid.get(one.ppid); at && !seen.has(at.pid); at = byPid.get(at.ppid)) { if (ours(at)) return true; seen.add(at.pid) }
    return false
  }
  const isLow = (one) => levels[owners.get(one.pid)] === 'low'
  const mine = processes.filter((one) => ours(one) || (one.slow && fromOurs(one)))
  const brief = (one) => ({ pid: one.pid, start: one.start })
  return {
    slow: processes.filter((one) => isLow(one) && !ours(one) && (!one.slow || fromOurs(one))).map(brief),
    free: mine.filter((one) => !isLow(one)).map(brief),
    keep: mine.filter((one) => isLow(one) && ours(one)).map(brief),
  }
}
`

// Which processes run here, of this user only. The id of a Claude session is read from its file or its command line, and nothing of either leaves the machine.
const READING = String.raw`
const uid = process.getuid()
const isMac = os.platform() === 'darwin'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const wait = (seconds) => execFileSync('sleep', [String(seconds)])
const idOf = (pid, words) => {
  try { const file = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'sessions', pid + '.json'), 'utf8')); if (file && UUID.test(file.sessionId)) return file.sessionId } catch {}
  for (const name of ['--session-id', '--resume', '-r']) { const at = words.indexOf(name); if (at >= 0 && UUID.test(words[at + 1] || '')) return words[at + 1] }
  return null
}
const statOf = (pid) => {
  const text = fs.readFileSync('/proc/' + pid + '/stat', 'utf8')
  const close = text.lastIndexOf(')')
  const rest = text.slice(close + 2).split(' ')
  return { name: text.slice(text.indexOf('(') + 1, close), ppid: Number(rest[1]), start: rest[19], dead: rest[0] === 'Z' || rest[0] === 'X' }
}
const startOf = (pid) => { try { return statOf(pid).start } catch { return null } }
const ofLinux = () => fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((name) => {
  try {
    if (fs.statSync('/proc/' + name).uid !== uid) return []
    const pid = Number(name), stat = statOf(pid)
    if (stat.dead) return []
    const words = fs.readFileSync('/proc/' + name + '/cmdline', 'utf8').split('\0')
    const claude = stat.name === 'claude' || path.basename(words[0] || '') === 'claude'
    let cwd = null
    try { cwd = fs.readlinkSync('/proc/' + name + '/cwd').replace(/ \(deleted\)$/, '') } catch {}
    const group = fs.readFileSync('/proc/' + name + '/cgroup', 'utf8').trim().split('\n').pop().split(':').slice(2).join(':')
    return [{ pid, ppid: stat.ppid, start: stat.start, name: stat.name, claude, id: claude ? idOf(pid, words) : null, cwd, group: group.split('/').filter((part) => /\.(scope|service)$/.test(part)).pop() || '' }]
  } catch { return [] }
})
const ofMac = () => {
  const listed = execFileSync('ps', ['-ww', '-axo', 'pid=,ppid=,uid=,pri=,lstart=,args='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } })
  let folders = ''
  try { folders = execFileSync('lsof', ['-a', '-d', 'cwd', '-u', String(uid), '-Fpn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 20000 }) }
  catch (error) { folders = String(error.stdout || '') }
  const cwds = new Map()
  let at = null
  for (const line of folders.split('\n')) { if (line[0] === 'p') at = Number(line.slice(1)); else if (line[0] === 'n' && at !== null) cwds.set(at, line.slice(1)) }
  return listed.split('\n').flatMap((line) => {
    const found = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line)
    if (!found || Number(found[3]) !== uid) return []
    const pid = Number(found[1]), words = found[6].split(/\s+/), name = path.basename(words[0])
    const claude = name === 'claude'
    // Everything in the background of macOS runs at priority 4 or lower.
    return [{ pid, ppid: Number(found[2]), start: found[5].replace(/\s+/g, ' '), name, claude, id: claude ? idOf(pid, words) : null, cwd: cwds.get(pid) || null, slow: Number(found[4]) <= 4 }]
  })
}
`

const ON_LINUX = String.raw`
const runtime = process.env.XDG_RUNTIME_DIR || '/run/user/' + uid
const env = { ...process.env, XDG_RUNTIME_DIR: runtime }
const base = '/sys/fs/cgroup/user.slice/user-' + uid + '.slice/user@' + uid + '.service'
const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 })
const manager = (...args) => run('busctl', '--user', 'call', 'org.freedesktop.systemd1', '/org/freedesktop/systemd1', 'org.freedesktop.systemd1.Manager', ...args)
const cannotBecause = () => {
  try { if (!fs.readFileSync(base + '/cgroup.controllers', 'utf8').split(/\s+/).includes('cpu')) return 'its user may not share the CPU between groups' }
  catch { return 'it has no systemd session of its user' }
  try { run('systemctl', '--user', 'show', '--property=Version') } catch { return 'systemd of its user does not answer' }
  return null
}
const weightAt = (unit) => { try { return Number(fs.readFileSync(base + '/app.slice/' + unit + '/cpu.weight', 'utf8')) } catch { return null } }
const unitsNow = () => {
  let names = []
  try { names = fs.readdirSync(base + '/app.slice') } catch {}
  return Object.fromEntries(names.flatMap((name) => { const ticket = ticketOfUnit(name); return ticket ? [[ticket, weightAt(name)]] : [] }))
}
const isThere = (unit) => fs.existsSync(base + '/app.slice/' + unit)
const move = (step, pids) => {
  const words = [String(pids.length), ...pids.map((one) => String(one.pid))]
  if (isThere(step.unit)) return manager('AttachProcessesToUnit', 'ssau', step.unit, '', ...words)
  manager('StartTransientUnit', 'ssa(sv)a(sa(sv))', step.unit, 'fail', '4', 'PIDs', 'au', ...words, 'CPUWeight', 't', String(step.weight), 'Delegate', 'b', 'true', 'Slice', 's', 'app.slice', '0')
  for (let tries = 0; tries < 20 && !isThere(step.unit); tries++) wait(0.1)
}
const problems = []
const doStep = (step) => {
  const alive = (pids) => pids.filter((one) => startOf(one.pid) === one.start)
  try {
    if (step.change && isThere(step.unit)) run('systemctl', '--user', 'set-property', '--runtime', step.unit, 'CPUWeight=' + step.weight)
  } catch (error) { if (isThere(step.unit)) problems.push(String(error.stderr || error.message).trim().slice(0, 200)) }
  // One process that ended in the meantime makes the whole call fail, so what is left goes one by one then.
  const pids = alive(step.pids)
  if (pids.length === 0) return
  try { move(step, pids) }
  catch { for (const one of pids) if (alive([one]).length > 0) try { move(step, [one]) } catch (error) { if (alive([one]).length > 0) problems.push(String(error.stderr || error.message).trim().slice(0, 200)) } }
}
const shareOnLinux = () => {
  const why = cannotBecause()
  if (why) return { can: false, why, holds: false }
  const PASSES = 4
  for (let pass = 0; pass < PASSES; pass++) {
    const processes = ofLinux()
    const steps = groupPlan(processes, ownersOf(processes, INPUT.claims, home), INPUT.levels, unitsNow(), INPUT.weights)
    if (steps.length === 0) break
    problems.length = 0
    steps.forEach(doStep)
  }
  const groups = unitsNow()
  return { can: true, holds: Object.values(groups).some((weight) => weight !== INPUT.weights.normal), groups, problems: [...new Set(problems)].slice(0, 3) }
}
`

const ON_MAC = String.raw`
const SLOWED = path.join(home, '.pr-review', 'slowed-processes.json')
const readSlowed = () => { try { const kept = JSON.parse(fs.readFileSync(SLOWED, 'utf8')); return Array.isArray(kept) ? kept.filter((one) => one && Number.isInteger(one.pid) && typeof one.start === 'string') : [] } catch { return [] } }
const keepSlowed = (list) => {
  if (list.length === 0) return fs.rmSync(SLOWED, { force: true })
  fs.mkdirSync(path.dirname(SLOWED), { recursive: true })
  fs.writeFileSync(SLOWED + '.tmp', JSON.stringify(list))
  fs.renameSync(SLOWED + '.tmp', SLOWED)
}
const policy = (flag, one) => {
  try {
    const start = execFileSync('ps', ['-o', 'lstart=', '-p', String(one.pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim().replace(/\s+/g, ' ')
    if (start !== one.start) return true
    execFileSync('/usr/sbin/taskpolicy', [flag, '-p', String(one.pid)], { stdio: 'ignore' })
    return true
  } catch { return false }
}
const shareOnMac = () => {
  const PASSES = 4
  const freed = []
  for (let pass = 0; pass < PASSES; pass++) {
    const processes = ofMac()
    // What a process started just before it was freed is still slow, so its parent counts for one more look.
    const plan = slowPlan(processes, ownersOf(processes, INPUT.claims, home), INPUT.levels, [...readSlowed(), ...freed])
    const { slow, keep } = plan
    const free = plan.free.filter((one) => !freed.some((before) => sameProcess(before, one)) || processes.some((now) => sameProcess(now, one) && now.slow))
    // Written down first: if this stops half way, the next look still knows what to undo.
    keepSlowed([...keep, ...free, ...slow])
    const stillSlow = free.filter((one) => !policy('-B', one) && processes.some((now) => sameProcess(now, one)))
    slow.forEach((one) => policy('-b', one))
    keepSlowed([...keep, ...stillSlow, ...slow])
    freed.push(...free)
    if (slow.length === 0 && free.length === 0) break
  }
  return { can: true, mac: true, holds: readSlowed().length > 0 }
}
`

export const CPU_SHARE_SCRIPT = String.raw`${COMMON}
${CPU_RULES}
${READING}
${ON_LINUX}
${ON_MAC}
finish(isMac ? shareOnMac() : os.platform() === 'linux' ? shareOnLinux() : { can: false, why: 'it runs ' + os.platform(), holds: false })
`

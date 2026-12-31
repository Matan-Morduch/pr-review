// How much CPU each Claude session and everything it started used in one moment. Part of the look at a machine (`LOAD_SCRIPT`), so it costs no connection of its own.
// Only numbers, and the folders the app made itself, leave the machine.
export const CPU_USE_PART = String.raw`
const hasProc = fs.existsSync('/proc/self/stat')
const TICKS = 100
const secondsIn = (time) => (time || '').replace('-', ':').split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
// pid -> { ppid, start, seconds }: the CPU time it used since it started. On Linux with that of the processes it started and that ended, such as the many short ones of a build.
const cpuTable = () => {
  const table = new Map()
  if (hasProc) {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        const text = fs.readFileSync('/proc/' + name + '/stat', 'utf8')
        const rest = text.slice(text.lastIndexOf(')') + 2).split(' ')
        table.set(Number(name), { ppid: Number(rest[1]), start: rest[19], seconds: rest.slice(11, 15).reduce((sum, ticks) => sum + Number(ticks), 0) / TICKS })
      } catch {}
    }
    return table
  }
  for (const line of (sh('ps -axo pid=,ppid=,time=') || '').split('\n')) {
    const found = /^\s*(\d+)\s+(\d+)\s+([\d:.-]+)\s*$/.exec(line)
    if (found) table.set(Number(found[1]), { ppid: Number(found[2]), start: '', seconds: secondsIn(found[3]) })
  }
  return table
}
const GROUPS = '/sys/fs/cgroup/user.slice/user-' + process.getuid() + '.slice/user@' + process.getuid() + '.service/app.slice'
const groupTable = () => {
  const table = new Map()
  let names = []
  try { names = fs.readdirSync(GROUPS) } catch {}
  for (const name of names) {
    const found = /^pr-review-cpu-([a-z][a-z0-9]*-\d+)\.scope$/.exec(name)
    if (found) try { table.set(found[1].toUpperCase(), Number(/^usage_usec (\d+)$/m.exec(fs.readFileSync(GROUPS + '/' + name + '/cpu.stat', 'utf8'))[1]) / 1e6) } catch {}
  }
  return table
}
const cpuMoment = () => ({ at: process.hrtime.bigint(), processes: cpuTable(), groups: groupTable() })
const cpuUseBetween = (before, after, claudes) => {
  const all = (Number(after.at - before.at) / 1e9) * os.cpus().length
  if (!(all > 0) || after.processes.size === 0) return undefined
  const share = (seconds) => Math.min(1, Math.max(0, seconds / all))
  const roots = new Map(claudes.map((pid) => [pid, 0]))
  const rootOf = (pid) => {
    for (let at = pid, steps = 0; at > 1 && steps < 100; at = (after.processes.get(at) || {}).ppid, steps++) if (roots.has(at)) return at
    return null
  }
  const isSame = (pid) => { const then = before.processes.get(pid), now = after.processes.get(pid); return then && now && then.start === now.start }
  // The whole time of a process that ended went to the one that started it; what it used before this moment does not count.
  const earlier = new Map()
  if (hasProc) for (const [pid, then] of before.processes) {
    if (isSame(pid)) continue
    let at = then.ppid
    for (let steps = 0; at > 1 && !isSame(at) && steps < 100; steps++) at = (before.processes.get(at) || {}).ppid
    if (at > 1) earlier.set(at, (earlier.get(at) || 0) + then.seconds)
  }
  const others = new Map()
  for (const [pid, now] of after.processes) {
    const used = now.seconds - (isSame(pid) ? before.processes.get(pid).seconds + (earlier.get(pid) || 0) : 0)
    if (!(used > 0)) continue
    const root = rootOf(pid)
    if (root === null) others.set(pid, used)
    else roots.set(root, roots.get(root) + used)
  }
  const isMac = !hasProc && os.platform() === 'darwin'
  const folders = isMac ? lsofFolders([...others.keys()]) : {}
  const made = [path.join(home, 'pr-review-work') + path.sep, path.join(home, 'pr-review-worktrees') + path.sep]
  return {
    mac: isMac,
    claude: [...roots].map(([pid, used]) => ({ pid, use: share(used) })),
    others: [...others].flatMap(([pid, used]) => { const cwd = folders[pid] || procFolder(pid); return cwd && made.some((place) => cwd.startsWith(place)) ? [{ cwd, use: share(used) }] : [] }),
    groups: [...after.groups].flatMap(([ticket, used]) => (before.groups.has(ticket) ? [{ ticket, use: share(used - before.groups.get(ticket)) }] : [])),
  }
}
`

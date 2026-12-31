// Sandbox stand-in for ps on a made-up machine: its Claude sessions are the session files in its home (~/.claude/sessions/<pid>.json),
// plus the processes listed in ~/.claude/fake-ps.json ({ pid, args, minutes, cpu }). Only the columns asked with -o, in their order.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const home = process.env.HOME
const folder = path.join(home, '.claude', 'sessions')
const read = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
const fromFiles = (existsSync(folder) ? readdirSync(folder) : [])
  .filter((name) => /^\d+\.json$/.test(name))
  .flatMap((name) => {
    const file = read(path.join(folder, name))
    return file ? [{ pid: Number(name.slice(0, -5)), args: 'claude --permission-mode auto', minutes: typeof file.startedAt === 'number' ? (Date.now() - file.startedAt) / 60_000 : 1, cpu: file.cpu ?? 0.4 }] : []
  })
const listed = read(path.join(home, '.claude', 'fake-ps.json')) ?? []
const two = (value) => String(Math.floor(value)).padStart(2, '0')
const etime = (minutes) => {
  const seconds = Math.max(0, Math.round(minutes * 60))
  const days = Math.floor(seconds / 86400)
  const clock = `${two((seconds % 86400) / 3600)}:${two((seconds % 3600) / 60)}:${two(seconds % 60)}`
  return days > 0 ? `${days}-${clock}` : clock
}
const asked = process.argv.slice(2)
const columns = (asked[asked.findIndex((word) => /^-\w*o$/.test(word)) + 1] ?? 'pid,args').split(',').map((column) => column.replace(/=$/, ''))
// Grows as fast as a process that uses `cpu` percent of one processor.
const cpuTime = (cpu) => {
  const seconds = ((Date.now() - 1_700_000_000_000) / 1000) * (cpu / 100)
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`
}
const cell = { ppid: (row) => String(row.ppid ?? 1), time: (row) => cpuTime(row.cpu ?? 0), pid: (row) => String(row.pid).padStart(7), etime: (row) => etime(row.minutes ?? 1).padStart(11), etimes: (row) => String(Math.round((row.minutes ?? 1) * 60)), pcpu: (row) => (row.cpu ?? 0).toFixed(1).padStart(5), args: (row) => row.args }
for (const row of [{ pid: 1, args: '/sbin/init', minutes: 6000 }, ...fromFiles, ...listed]) console.log(columns.map((column) => (cell[column] ?? (() => '-'))(row)).join(' '))

// Loaded by the fake ssh for every host: what that machine says about its processors, memory and disk.
// A host without a file in <sandbox>/load is a calm machine, never the real one this runs on: a busy or full Mac would make every made-up machine full.
const fs = require('fs'), os = require('os'), path = require('path')
const file = path.join(process.env.PR_REVIEW_SANDBOX, 'load', `${process.env.PR_REVIEW_SANDBOX_HOST}.json`)
const load = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { cpus: 8, busy: 0.05, load1: 0.4, freeGb: 24, totalGb: 32 }
const GB = 1024 ** 3, read = fs.readFileSync, started = Date.now()
os.freemem = () => load.freeGb * GB
os.totalmem = () => load.totalGb * GB
os.loadavg = () => [load.load1, load.load1, load.load1]
os.cpus = () => {
  const passed = 100000 + Date.now() - started
  return Array.from({ length: load.cpus }, () => ({ model: 'made up', speed: 3000, times: { user: passed * load.busy, nice: 0, sys: 0, irq: 0, idle: passed * (1 - load.busy) } }))
}
// On a Mac the free memory is read from vm_stat, which would report the real machine instead.
os.platform = () => 'linux'
fs.readFileSync = (file, ...rest) => (file === '/proc/meminfo' ? `MemAvailable: ${load.freeGb * 1048576} kB\n` : read(file, ...rest))
fs.statfsSync = () => ({ bavail: (load.freeDiskGb ?? 200) * 1024 * 1024, bsize: 1024 })
// A made-up machine reaches only a PR's preview, answered from the made-up PR. Nothing leaves this computer.
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url)
  const method = (init.method || 'GET').toUpperCase()
  fs.appendFileSync(path.join(process.env.PR_REVIEW_SANDBOX, 'outward.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), host: process.env.PR_REVIEW_SANDBOX_HOST, to: url.hostname, action: 'machine fetch', method })}\n`)
  const preview = /^pr-(\d+)\.preview\.anchor-hq\.io$/.exec(url.hostname)
  if (!preview || method !== 'GET') throw new Error(`The sandbox does not let a machine reach ${url.hostname}`)
  const world = JSON.parse(read(path.join(process.env.PR_REVIEW_SANDBOX, 'world.json'), 'utf8'))
  const pr = world.prs.find((candidate) => candidate.repo === 'anchor-g/mono' && candidate.number === Number(preview[1]))
  return new Response(pr && !pr.previewDown ? '<title>Anchor</title>' : 'Bad gateway', { status: pr && !pr.previewDown ? 200 : 502 })
}

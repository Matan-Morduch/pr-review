// Loaded by the fake ssh for a host with a file in <sandbox>/load: what that machine says about its processors and memory.
const fs = require('fs'), os = require('os'), path = require('path')
const load = JSON.parse(fs.readFileSync(path.join(process.env.PR_REVIEW_SANDBOX, 'load', `${process.env.PR_REVIEW_SANDBOX_HOST}.json`), 'utf8'))
const GB = 1024 ** 3, read = fs.readFileSync, started = Date.now()
os.freemem = () => load.freeGb * GB
os.totalmem = () => load.totalGb * GB
os.loadavg = () => [load.load1, load.load1, load.load1]
os.cpus = () => {
  const passed = 100000 + Date.now() - started
  return Array.from({ length: load.cpus }, () => ({ model: 'made up', speed: 3000, times: { user: passed * load.busy, nice: 0, sys: 0, irq: 0, idle: passed * (1 - load.busy) } }))
}
fs.readFileSync = (file, ...rest) => (file === '/proc/meminfo' ? `MemAvailable: ${load.freeGb * 1048576} kB\n` : read(file, ...rest))

import { COMMON } from './vm.ts'

export const ACCESS_SCRIPT = String.raw`${COMMON}
const net = require('net')
const logs = (() => {
  try {
    execFileSync('gcloud', ['logging', 'read', 'severity>=ERROR', '--configuration=investigate', '--limit=1', '--freshness=10m', '--format=value(timestamp)'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 40000 })
    return 'ok'
  } catch (error) {
    const text = String((error && error.stderr) || (error && error.message) || error)
    return /configuration.*investigate.*(not|does)/i.test(text) ? 'no investigate gcloud profile on this machine'
      : /getAccessToken|serviceAccountTokenCreator/i.test(text) ? 'this machine may not read the logs of production yet'
      : /PERMISSION_DENIED|logging\.logEntries\.list/i.test(text) ? 'the account of this machine has no logs permission on production yet'
      : /ENOENT/.test(text) ? 'gcloud is not installed here'
      : 'gcloud failed: ' + text.split('\n').filter(Boolean).slice(-1)[0].slice(0, 160)
  }
})()
const tool = (() => {
  const claude = [path.join(home, '.local/bin/claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'].find((candidate) => fs.existsSync(candidate)) || 'claude'
  try {
    const out = execFileSync(claude, ['mcp', 'get', 'prod-db'], { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 45000 })
    return out.split('\n').find((line) => /status/i.test(line)) || out.slice(0, 200)
  } catch (error) {
    return String((error && (error.stdout || error.stderr)) || (error && error.message) || error).slice(0, 200)
  }
})()
const socket = net.connect({ host: '127.0.0.1', port: 6543 })
let answered = false
const done = (db) => { if (answered) return; answered = true; socket.destroy(); finish({ logs, db, tool }) }
socket.setTimeout(4000, () => done('the database proxy does not answer on 127.0.0.1:6543'))
const notRunning = 'the database proxy on this machine is not running: it waits for the database roles on production'
socket.on('connect', () => socket.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47])))
socket.on('data', () => done('ok'))
socket.on('close', () => done(notRunning))
socket.on('error', () => done(notRunning))
`

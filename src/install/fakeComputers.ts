// A made-up Mac and made-up machines behind ssh, in a temporary folder: homes of their own, and stand-ins for every program
// that could reach the real computer. The stand-ins refuse to touch a file outside that folder.
import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

const REPO = path.resolve(import.meta.dirname, '../..')

const START = `#!/usr/bin/env node
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process')
const T = process.env.FAKE_ROOT
const args = process.argv.slice(2)
const log = (text) => fs.appendFileSync(path.join(T, 'log'), text + '\\n')
const inside = (file) => { if (!fs.realpathSync(file).startsWith(T + '/')) { log('OUTSIDE ' + file); process.exit(99) } return file }
const services = path.join(T, 'services')
fs.mkdirSync(services, { recursive: true })
const pidFile = (name) => path.join(services, path.basename(process.env.HOME) + '__' + name)
const pidOf = (name) => { try { return Number(fs.readFileSync(pidFile(name), 'utf8')) } catch { return 0 } }
const alive = (name) => { const pid = pidOf(name); if (!pid) return false; try { process.kill(pid, 0); return true } catch { return false } }
const stop = (name) => { if (alive(name)) process.kill(pidOf(name), 'SIGKILL'); fs.rmSync(pidFile(name), { force: true }) }
const start = (name, program, cwd, env) => {
  const child = spawn(program[0], program.slice(1), { cwd: inside(cwd), env: { HOME: process.env.HOME, FAKE_ROOT: T, ...env }, stdio: 'ignore', detached: true })
  fs.writeFileSync(pidFile(name), String(child.pid)); child.unref()
}
`

const PROGRAMS: Record<string, string> = {
  launchctl: `
const file = args[2]
if (args[0] === 'print') { const name = args[1].split('/')[2]; if (!fs.existsSync(pidFile(name))) process.exit(113); console.log(alive(name) ? '\\tstate = running' : '\\tstate = spawn scheduled'); process.exit(0) }
log('launchctl ' + args.join(' '))
if (args[0] === 'bootout') { stop(args[1].split('/')[2]); process.exit(0) }
if (args[0] === 'bootstrap') {
  const plist = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', inside(file)]))
  fs.mkdirSync(path.dirname(inside(path.dirname(plist.StandardOutPath)) + '/x'), { recursive: true })
  start(plist.Label, plist.ProgramArguments, plist.WorkingDirectory, plist.EnvironmentVariables)
  process.exit(0)
}
process.exit(1)`,
  systemctl: `
const [what, ...rest] = args.slice(1)
const unit = rest.at(-1)
const file = path.join(process.env.HOME, '.config/systemd/user', unit || '')
if (what === 'is-active') { console.log(alive(unit) ? 'active' : 'inactive'); process.exit(alive(unit) ? 0 : 3) }
log('systemctl ' + args.join(' '))
if (what === 'stop' || what === 'disable' || what === 'restart') stop(unit)
if (what === 'restart' || what === 'start') {
  const text = fs.readFileSync(inside(file), 'utf8')
  const env = Object.fromEntries([...text.matchAll(/^Environment="([^=]+)=(.*)"$/gm)].map((found) => [found[1], found[2]]))
  start(unit, [...text.match(/^ExecStart=(.*)$/m)[1].matchAll(/"([^"]*)"/g)].map((found) => found[1]), text.match(/^WorkingDirectory=(.*)$/m)[1], env)
}`,
  loginctl: `
const flag = path.join(T, 'linger')
if (args[0] === 'show-user') console.log('Linger=' + (fs.existsSync(flag) ? 'yes' : 'no'))
else if (fs.existsSync(path.join(T, 'no-linger'))) process.exit(1)
else fs.writeFileSync(flag, '')`,
  ssh: `
if (args.includes('-O') || args.includes('-MNf')) process.exit(0)
if (args.includes('-N')) {
  log('tunnel ' + args.slice(-2).join(' '))
  if (fs.existsSync(path.join(T, 'no-tunnel'))) { console.error('bind: Address already in use'); process.exit(255) }
  setInterval(() => undefined, 1000)
} else {
  const [host, command] = args.slice(-2)
  if (fs.existsSync(path.join(T, 'down-' + host))) { console.error('ssh: connect to host ' + host + ' port 22: Operation timed out'); process.exit(255) }
  const home = path.join(T, host)
  const child = spawn('bash', ['-c', command], { cwd: home, env: { ...process.env, HOME: home, FAKE_OS: 'Linux' }, stdio: 'inherit' })
  child.on('close', (code) => process.exit(code ?? 1))
}`,
  npm: `
log('npm ' + args.join(' ') + ' in ' + path.basename(process.env.HOME))
if (args[0] === 'ci') {
  if (fs.existsSync(path.join(T, 'slow-npm'))) { setTimeout(() => process.exit(1), 60000); return }
  if (fs.existsSync(path.join(T, 'no-npm'))) { console.error('npm error network'); process.exit(1) }
  const folder = path.join(process.cwd(), 'node_modules/vite/bin'); fs.mkdirSync(folder, { recursive: true }); inside(folder)
  fs.copyFileSync(path.join(T, 'app.cjs'), path.join(folder, 'vite.js'))
  fs.writeFileSync(path.join(process.cwd(), 'node_modules/package.json'), '{"type":"commonjs"}')
} else {
  fs.mkdirSync('dist', { recursive: true })
  fs.writeFileSync('dist/build-id.txt', 'build-' + Date.now())
  if (fs.existsSync(path.join(T, 'bad-build'))) fs.writeFileSync('dist/bad', '')
}`,
  gh: `if (args[0] === 'auth') console.log('hidden'); process.exit(0)`,
  uname: `console.log(process.env.FAKE_OS || 'Darwin')`,
  'xcode-select': `process.exit(0)`,
  swiftc: `
if (fs.existsSync(path.join(T, 'no-swift'))) process.exit(127)
if (args.includes('-o')) fs.writeFileSync(args[args.indexOf('-o') + 1], 'program')`,
  swift: `fs.writeFileSync(args.at(-1), 'icon')`,
  sips: `fs.writeFileSync(args.at(-1), 'icon')`,
  iconutil: `fs.writeFileSync(args.at(-1), 'icons')`,
  codesign: ``,
  lsregister: `log('lsregister ' + inside(args.at(-1)).slice(T.length))`,
  open: `log('open ' + args[0])`,
}

const APP = `
const fs = require('fs'), path = require('path')
const { PR_REVIEW_HOST, PR_REVIEW_PORT } = process.env
fs.writeFileSync('environment.json', JSON.stringify(process.env))
if (fs.existsSync('dist/bad')) process.exit(1)
const build = fs.readFileSync('dist/build-id.txt', 'utf8')
fs.writeFileSync('data/started.json', JSON.stringify({ build }))
require('http').createServer((request, response) => {
  const runs = () => { try { return JSON.parse(fs.readFileSync(path.join(process.env.FAKE_ROOT, 'runs.json'), 'utf8')) } catch { return [] } }
  response.end(JSON.stringify(request.url === '/api/version' ? { build } : { runs: runs() }))
}).listen(Number(PR_REVIEW_PORT), PR_REVIEW_HOST)
`

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

export interface Said {
  code: number
  out: string
}

export const makeComputers = async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'install-')))
  const bin = path.join(root, 'bin')
  const clone = path.join(root, 'clone')
  const homes = { mac: path.join(root, 'mac'), vm: path.join(root, 'dev-vm') }
  const searchPath = `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`
  for (const folder of [bin, clone, homes.mac, homes.vm]) mkdirSync(folder)
  for (const home of Object.values(homes)) writeFileSync(path.join(home, '.bash_profile'), `export PATH="${searchPath}"\n`)
  for (const [name, text] of Object.entries(PROGRAMS)) {
    writeFileSync(path.join(bin, name), START + text)
    chmodSync(path.join(bin, name), 0o755)
  }
  // The installer puts the folder of Node first, so Node stands beside the stand-ins and not beside the real npm.
  symlinkSync(process.execPath, path.join(bin, 'node'))
  writeFileSync(path.join(bin, 'package.json'), '{"type":"commonjs"}')
  writeFileSync(path.join(root, 'app.cjs'), APP)
  writeFileSync(path.join(root, 'log'), '')

  const git = (cwd: string, ...args: string[]) => String(execFileSync('git', ['-c', 'user.name=Dana', '-c', 'user.email=dana@example.com', '-C', cwd, ...args], { stdio: 'pipe', env: { ...process.env, HOME: homes.mac } })).trim()
  for (const name of ['install', 'installer', 'macos', 'scripts/data-check.mjs', 'public/favicon.svg']) cpSync(path.join(REPO, name), path.join(clone, name), { recursive: true })
  writeFileSync(path.join(clone, 'package.json'), '{"type":"module"}')
  writeFileSync(path.join(clone, '.gitignore'), 'data\nnode_modules\ndist\n')
  git(clone, 'init', '-q', '-b', 'main')
  git(clone, 'add', '-A')
  git(clone, 'commit', '-qm', 'first')
  git(root, 'clone', '-q', '--bare', clone, 'origin.git')
  git(clone, 'remote', 'add', 'origin', path.join(root, 'origin.git'))
  git(clone, 'fetch', '-q', 'origin')
  git(clone, 'branch', '-q', '--set-upstream-to=origin/main')
  git(root, 'clone', '-q', path.join(root, 'origin.git'), 'teammate')

  const port = await freePort()
  const log = () => readFileSync(path.join(root, 'log'), 'utf8')
  const env = { HOME: homes.mac, PATH: searchPath, SHELL: '/bin/bash', USER: 'dana', LANG: 'en_US.UTF-8', FAKE_ROOT: root, LSREGISTER: path.join(bin, 'lsregister'), SOFTWARE_FACTORY_WAIT_SECONDS: '10' }
  const run = (words: string, { input = '', stopAt = '' } = {}): Promise<Said> =>
    new Promise((resolve) => {
      const child = execFile(path.join(clone, 'install'), words.split(' ').filter(Boolean), { env, cwd: root }, (_error, stdout, stderr) => {
        clearInterval(looking)
        resolve({ code: child.exitCode ?? 1, out: stdout + stderr })
      })
      child.stdin?.end(input)
      const looking = setInterval(() => {
        if (!stopAt || !log().includes(stopAt)) return
        clearInterval(looking)
        child.kill('SIGINT')
      }, 100)
    })

  return {
    root, clone, homes, port, run, git,
    flag: (name: string, on = true) => (on ? writeFileSync(path.join(root, name), '') : rmSync(path.join(root, name), { force: true })),
    runs: (list: unknown[]) => writeFileSync(path.join(root, 'runs.json'), JSON.stringify(list)),
    log,
    clearLog: () => writeFileSync(path.join(root, 'log'), ''),
    folder: (home: string, name = '.software-factory') => path.join(home, name),
    list: (folder: string) => (existsSync(folder) ? readdirSync(folder).sort() : []),
    build: async () => ((await (await fetch(`http://127.0.0.1:${port}/api/version`)).json()) as { build: string }).build,
    answers: () => fetch(`http://127.0.0.1:${port}/api/version`).then(() => true, () => false),
    newerVersion: () => {
      writeFileSync(path.join(root, 'teammate', 'news.txt'), String(Date.now()))
      git(path.join(root, 'teammate'), 'add', '-A')
      git(path.join(root, 'teammate'), 'commit', '-qm', 'news')
      git(path.join(root, 'teammate'), 'push', '-q')
    },
    end: () => {
      const services = path.join(root, 'services')
      for (const name of existsSync(services) ? readdirSync(services) : []) {
        try {
          process.kill(Number(readFileSync(path.join(services, name), 'utf8')), 'SIGKILL')
        } catch {
          continue
        }
      }
      rmSync(root, { recursive: true, force: true })
    },
  }
}

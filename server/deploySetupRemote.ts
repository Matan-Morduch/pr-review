import { DEPLOYMENT_REPO, type SetupRepair } from '../src/deploy/setupChecks.ts'
import { DEPLOY_HELPERS } from './deployRemote.ts'

export interface SetupInput {
  // look: find anchor-deployment and mono in the home folder; clone: clone anchor-deployment into dir; check: what a deploy needs in dir.
  // repair: one of the fixed commands below.
  mode: 'look' | 'clone' | 'check' | 'repair'
  repair?: SetupRepair
  dir: string
  shell: 'login-zsh' | 'none'
}

// Runs on the machine the owner chose, with `node -`. Look and check only read (check fetches origin); clone writes only the new folder.
export const SETUP_SCRIPT =
  DEPLOY_HELPERS +
  String.raw`
const REPO = ${JSON.stringify(DEPLOYMENT_REPO)}
const SKIP = new Set(['node_modules', 'Library', 'Applications', 'Pictures', 'Music', 'Movies', 'snap'])
const look = () => {
  const folders = [], monos = []
  let seen = 0
  const walk = (at, depth) => {
    if (depth > 4 || seen > 20000) return
    let entries = []
    try { entries = fs.readdirSync(at, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue
      seen += 1
      const full = path.join(at, entry.name)
      const isGit = fs.existsSync(path.join(full, '.git'))
      if (isGit && entry.name === 'anchor-deployment') folders.push(full)
      else if (isGit && entry.name === 'mono') monos.push(full)
      else if (!isGit) walk(full, depth + 1)
    }
  }
  walk(os.homedir(), 1)
  finish({ folders, monos })
}
const loginOrNull = () => (INPUT.shell === 'login-zsh' ? loginEnv() : null)
const envWith = (login) => {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  delete env.SLACK_REPORTER_TOKEN
  if (login && login.PATH) env.PATH = login.PATH
  const ghToken = (login && login.GH_TOKEN) || process.env.GH_TOKEN || ''
  if (ghToken) {
    env.GH_TOKEN = ghToken
    ghConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-review-gh-'))
    env.GH_CONFIG_DIR = ghConfig
  }
  return { env, ghToken }
}
const clone = () => {
  if (fs.existsSync(dir)) return finish({ error: dir + ' is already there.' })
  if (!fs.existsSync(path.dirname(dir))) return finish({ error: path.dirname(dir) + ' does not exist.' })
  const login = loginOrNull()
  if (INPUT.shell === 'login-zsh' && !(login && login.PATH)) return finish({ error: 'The settings in ~/.zshrc could not be read on this machine.' })
  const { env } = envWith(login)
  try {
    execFileSync('gh', ['repo', 'clone', REPO, dir, '--', '--branch', 'production'], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000 })
    finish({ cloned: true })
  } catch (error) {
    finish({ error: ('The copy from GitHub failed (gh repo clone): ' + String((error.stderr && error.stderr.toString()) || error.message)).trim().slice(-400) })
  }
}
const check = () => {
  const login = loginOrNull()
  const { env, ghToken } = envWith(login)
  const facts = { checkout: fs.existsSync(path.join(dir, '.git')), mono: fs.existsSync(path.join(path.resolve(dir, '..', 'mono'), '.git')) }
  if (facts.checkout) {
    const state = stateOf()
    facts.branch = state.branch
    facts.changed = state.changed
    facts.fetched = git(dir, 'fetch', '--quiet', 'origin') !== null
    const ahead = git(dir, 'rev-list', '--count', 'origin/production..HEAD')
    facts.ahead = ahead === null ? null : Number(ahead)
    try { facts.lifecycle = Boolean(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.lifecycle) } catch { facts.lifecycle = false }
    facts.installed = fs.existsSync(path.join(dir, 'node_modules')) || fs.existsSync(path.join(dir, '.pnp.cjs'))
  }
  facts.login = INPUT.shell !== 'login-zsh' || Boolean(login && login.PATH)
  facts.yarn = succeeds('yarn', ['--version'], env) === true
  facts.slack = INPUT.shell !== 'login-zsh' || Boolean(login && SLACK_TOKEN.test(login.SLACK_REPORTER_TOKEN))
  facts.gh = readiness(env, true, ghToken)
  finish(facts)
}
const repairs = {
  mono: () => {
    const mono = path.resolve(dir, '..', 'mono')
    if (fs.existsSync(mono)) return mono + ' is already there.'
    return ['gh', ['repo', 'clone', 'anchor-g/mono', mono]]
  },
  yarn: () => ['npm', ['install', '-g', 'yarn']],
  branch: () => (stateOf().changed?.length === 0 ? ['git', ['-C', dir, 'checkout', 'production']] : 'It has changes that are not committed, so the branch stays.'),
  install: () => ['yarn', ['install']],
}
const repairIt = () => {
  const login = loginOrNull()
  const { env } = envWith(login)
  const command = Object.hasOwn(repairs, INPUT.repair) ? repairs[INPUT.repair]() : 'The app does not know this repair.'
  if (typeof command === 'string') return finish({ error: command })
  try {
    execFileSync(command[0], command[1], { cwd: INPUT.repair === 'install' ? dir : os.homedir(), env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 1500000, maxBuffer: 64000000 })
    finish({ repaired: true })
  } catch (error) {
    finish({ error: ('It did not work: ' + String((error.stderr && error.stderr.toString()) || error.message)).trim().slice(-400) })
  }
}
if (INPUT.mode === 'look') look()
else if (INPUT.mode === 'repair') repairIt()
else if (INPUT.mode === 'clone') clone()
else check()
`

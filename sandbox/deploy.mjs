// The made-up deploy machine: an anchor-deployment checkout on production and a mono clone next to it, as on the MacBook.
// The fake yarn (sandbox/bin/yarn.mjs) reads <sandbox>/deploy-fake.json for the commits it can deploy.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gitIn } from './parts.mjs'

const COMMITS = [
  { email: '39908600+you@users.noreply.github.com', message: 'feat(billing): [ANCR-5790] S1 Story 1 test and the return (#14734)' },
  { email: 'dana@example.com', message: 'refactor(go): [ANCR-9001] one finder call for the agreements a client affects (#14801)' },
  { email: '39908600+you@users.noreply.github.com', message: 'fix(pricing): [ANCR-8062] pricing keeps the rounding of the history (#14799)' },
  { email: '41898282+github-actions[bot]@users.noreply.github.com', message: 'docs: update OpenWiki (#14802)' },
  { email: 'sam@example.com', message: 'test(scout): [ANCR-9010] pin the consumers to one message at a time (#14805)', failedE2e: true },
  { email: 'alex@example.com', message: 'feat(frontend): [ANCR-9020] the invoice list header shows the filter (#14806)', failedE2e: true },
]

const values = (sha) => `images:\n  anchor-scout: ${sha}\n  anchor-cato: ${sha}\n  anchor-frontend-server: ${sha}\n`

export const seedDeploy = (root, save, host = 'macbook') => {
  const git = gitIn(root)
  const home = path.join(root, 'home', host)
  const mono = path.join(home, 'mono')
  mkdirSync(mono, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'master', mono])
  const shas = []
  for (const [at, entry] of [{ message: 'chore: what production runs today' }, ...COMMITS].entries()) {
    writeFileSync(path.join(mono, 'CHANGES.md'), `${at}\n`)
    git(mono, 'add', '-A')
    git(mono, 'commit', '-qm', entry.message)
    shas.push(execFileSync('git', ['-C', mono, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim())
  }
  const origin = path.join(root, 'origin', 'anchor-deployment.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'production', origin])
  const checkout = path.join(home, 'anchor-deployment')
  execFileSync('git', ['clone', '-q', origin, checkout], { stdio: 'ignore' })
  git(checkout, 'checkout', '-q', '-b', 'production')
  writeFileSync(path.join(checkout, 'values.yaml'), values(shas[0]))
  writeFileSync(path.join(checkout, 'deploy-settings.json'), `${JSON.stringify({ deployFreeze: false }, null, 4)}\n`)
  writeFileSync(path.join(checkout, 'package.json'), `${JSON.stringify({ name: 'anchor-deployment', private: true, scripts: { lifecycle: 'node scripts/lifecycle.js' } }, null, 2)}\n`)
  writeFileSync(path.join(checkout, '.gitignore'), 'node_modules\n')
  git(checkout, 'add', '-A')
  git(checkout, 'commit', '-qm', 'deploy anchor to production')
  git(checkout, 'push', '-q', '-u', 'origin', 'production')
  mkdirSync(path.join(checkout, 'node_modules'))
  save('deploy-fake.json', { commits: COMMITS.map((entry, at) => ({ ...entry, sha: shas[at + 1] })).reverse(), failWith: null, delayMs: 120 })
  // No deploy.json: the Deploy page starts with its setup, as in a new copy.
  return { checkout, origin }
}

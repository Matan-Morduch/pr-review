import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { log, readJson, root, setupFake } from './lib.mjs'

// deploy-fake.json ghAuthFails: the deploy machine's gh is not logged in, as the MacBook's was over ssh with a locked keychain.
const args = process.argv.slice(2)
const { ghSignedOut, ghCannotRead } = setupFake()
// The sign-in waits, as the real one does, until somebody allows it: ghSignedOut taken out of setup-fake.json.
if (args[0] === 'auth' && args[1] === 'login') {
  log({ to: 'gh', args })
  console.error('\n! First copy your one-time code: ABCD-1234\nOpen this URL to continue in your web browser: https://github.com/login/device')
  while (setupFake().ghSignedOut) await new Promise((resolve) => setTimeout(resolve, 200))
} else if (ghSignedOut && args[0] === 'auth') process.exit(1)
else if (args[0] === 'auth' && args[1] === 'token') console.log('sandbox-token')
else if (args[0] === 'auth' && args[1] === 'status' && readJson('deploy-fake.json', {}).ghAuthFails === true) {
  console.error('github.com\n  X Failed to log in to github.com account you (default)')
  process.exit(1)
} else if (args[0] === 'api' && args[1] === 'repos/anchor-g/mono/actions/workflows') console.log('12')
else if (args[0] === 'api' && args[1] === 'user') {
  const { viewer, viewerName } = readJson('world.json', {})
  console.log(JSON.stringify({ login: viewer, name: viewerName }))
} else if (args[0] === 'api' && args[1] === 'repos/anchor-g/mono') {
  if (ghCannotRead) process.exit(1)
  console.log(JSON.stringify({ full_name: 'anchor-g/mono' }))
}
// deploy-fake.json e2eNoPush: gh there may read playwright-e2e but not push to it.
else if (args[0] === 'api' && args[1] === 'repos/anchor-g/playwright-e2e') console.log(JSON.stringify({ admin: false, maintain: false, push: readJson('deploy-fake.json', {}).e2eNoPush !== true, triage: true, pull: true }))
// The Deploy setup's Clone it: the made-up anchor-deployment origin, into a folder inside the sandbox.
else if (args[0] === 'repo' && args[1] === 'clone' && args[2] === 'anchor-g/anchor-deployment' && path.resolve(args[3] ?? '/').startsWith(`${root}/`)) {
  log({ to: 'gh', args })
  execFileSync('git', ['clone', '-q', '-b', 'production', path.join(root, 'origin', 'anchor-deployment.git'), path.resolve(args[3])], { stdio: 'inherit' })
} else if (args[0] === 'auth') console.log("Logged in to github.com account you (sandbox)\n  - Token scopes: 'repo', 'workflow'")
else {
  log({ to: 'gh', args })
  console.log(args.includes('--json') ? '[]' : '')
}

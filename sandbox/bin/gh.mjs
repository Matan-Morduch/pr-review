import { log, readJson } from './lib.mjs'

// deploy-fake.json ghAuthFails: the deploy machine's gh is not logged in, as the MacBook's was over ssh with a locked keychain.
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'token') console.log('sandbox-token')
else if (args[0] === 'auth' && args[1] === 'status' && readJson('deploy-fake.json', {}).ghAuthFails === true) {
  console.error('github.com\n  X Failed to log in to github.com account you (default)')
  process.exit(1)
} else if (args[0] === 'api' && args[1] === 'repos/anchor-g/mono/actions/workflows') console.log('12')
// deploy-fake.json e2eNoPush: gh there may read playwright-e2e but not push to it.
else if (args[0] === 'api' && args[1] === 'repos/anchor-g/playwright-e2e') console.log(JSON.stringify({ admin: false, maintain: false, push: readJson('deploy-fake.json', {}).e2eNoPush !== true, triage: true, pull: true }))
else if (args[0] === 'auth') console.log("Logged in to github.com account you (sandbox)\n  - Token scopes: 'repo', 'workflow'")
else {
  log({ to: 'gh', args })
  console.log(args.includes('--json') ? '[]' : '')
}

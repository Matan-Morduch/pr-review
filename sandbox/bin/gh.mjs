import { log } from './lib.mjs'

const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'token') console.log('sandbox-token')
else if (args[0] === 'auth') console.log('Logged in to github.com account you (sandbox)')
else {
  log({ to: 'gh', args })
  console.log(args.includes('--json') ? '[]' : '')
}

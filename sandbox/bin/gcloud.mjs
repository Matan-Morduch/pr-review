import { createInterface } from 'node:readline'
import { log } from './lib.mjs'

// A sign-in at Google that takes one made-up code. Everything else says nothing.
const args = process.argv.slice(2)
if (args.join(' ') !== 'auth login --no-launch-browser') process.exit(0)
log({ to: 'gcloud', args })
console.error('Go to the following link in your browser, and complete the sign-in prompts:\n\n    https://accounts.google.com/o/oauth2/auth?made=up\n')
process.stdout.write('Once finished, enter the verification code provided in your browser: ')
const lines = createInterface({ input: process.stdin })
lines.once('line', (code) => {
  if (code === '4/made-up') process.exit(0)
  console.error('ERROR: (gcloud.auth.login) (invalid_grant) Malformed auth code.')
  process.exit(1)
})
lines.once('close', () => process.exit(1))

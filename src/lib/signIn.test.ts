import { expect, it } from 'vitest'
import { OWN_SECRETS, secretFrom } from './ownSecrets'
import { pastedCode, problemIn, waitingIn } from './signIn'

// What gh 2.96.0 and gcloud 575.0.1 print when nobody sits at a keyboard, read from a made-up GitHub and a made-up Google.
const GH = '\n! First copy your one-time code: ABCD-1234\nOpen this URL to continue in your web browser: https://github.com/login/device\n'
const LINK = 'https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=1.apps.googleusercontent.com&state=x&code_challenge_method=S256'
const GCLOUD = `Go to the following link in your browser, and complete the sign-in prompts:\n\n    ${LINK}\n\nOnce finished, enter the verification code provided in your browser: `

it('shows the link and the code of GitHub, and the link of Google with a place for its code', () => {
  expect(waitingIn('github', GH)).toEqual({ link: 'https://github.com/login/device', code: 'ABCD-1234', takesCode: false })
  expect(waitingIn('gcloud', GCLOUD)).toEqual({ link: LINK, code: null, takesCode: true })
  expect([waitingIn('github', '\n'), waitingIn('gcloud', GCLOUD.slice(0, 120))]).toEqual([null, null])
})

it('never shows an address of somebody else', () => {
  expect(waitingIn('gcloud', GCLOUD.replaceAll('accounts.google.com', 'accounts.google.com.example.org'))).toBeNull()
  expect(waitingIn('github', GH.replace('github.com', 'example.org'))?.link).toBe('https://github.com/login/device')
})

it('says why it failed in its own words, and repeats nothing the program said', () => {
  expect(problemIn('github', 'The value of the GH_TOKEN environment variable is being used for authentication.')).toContain('GH_TOKEN')
  expect(problemIn('gcloud', 'ERROR: (gcloud.auth.login) (invalid_grant) Malformed auth code.')).toBe('Google did not take this code. Start again and paste the new one.')
  expect(problemIn('gcloud', 'token ya29.secret')).toBe('The sign-in did not work. Start again.')
})

it('takes one word as a code', () => {
  expect(pastedCode('  4/0Ab_cd-ef \n')).toBe('4/0Ab_cd-ef')
  expect([pastedCode('4/0A\nsecond'), pastedCode('two words'), pastedCode(''), pastedCode(7)]).toEqual([null, null, null, null])
})

it('takes only what looks like the secret it asks for', () => {
  expect(secretFrom('deploy-slack', ' xoxb-1234567890-abc ')).toBe('xoxb-1234567890-abc')
  expect([secretFrom('deploy-slack', 'xoxp-1234567890-abc'), secretFrom('deploy-slack', 'xoxb-1234567890\nx'), secretFrom('demo-backoffice', 'short')]).toEqual([null, null, null])
  expect(OWN_SECRETS['demo-backoffice'].replaces).toBe(false)
})

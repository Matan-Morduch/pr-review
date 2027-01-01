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

// What Claude Code 2.1.358 prints with no keyboard. The link is a terminal link, so it stands there twice, ended by a bell.
const CLAUDE_LINK = 'https://claude.ai/oauth/authorize?z-AbC_d-1'
const CLAUDE = `Opening browser to sign in…\nIf the browser didn't open, visit:\n\x1b]8;;${CLAUDE_LINK}\x07${CLAUDE_LINK}\x1b]8;;\x07\nPaste code here if prompted > `

it('shows the link of Claude without the unseen characters around it, and takes only its whole code', () => {
  expect(waitingIn('claude', CLAUDE)).toEqual({ link: CLAUDE_LINK, code: null, takesCode: true })
  expect([waitingIn('claude', CLAUDE.slice(0, 90)), waitingIn('claude', CLAUDE.replaceAll('claude.ai', 'claude.ai.example.org'))]).toEqual([null, null])
  expect([pastedCode('claude', ' ab-c#de_f '), pastedCode('claude', 'ab-c'), pastedCode('claude', 'ab-c#')]).toEqual(['ab-c#de_f', null, null])
  expect(problemIn('claude', "Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used")).toBe('Claude did not take this code. Start again and paste the new one.')
  expect(problemIn('claude', 'bash: claude: command not found')).toBe('Claude Code is not on that machine.')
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
  expect(pastedCode('gcloud', '  4/0Ab_cd-ef \n')).toBe('4/0Ab_cd-ef')
  expect([pastedCode('gcloud', '4/0A\nsecond'), pastedCode('gcloud', 'two words'), pastedCode('gcloud', ''), pastedCode('gcloud', 7)]).toEqual([null, null, null, null])
})

it('takes only what looks like the secret it asks for', () => {
  expect(secretFrom('deploy-slack', ' xoxb-1234567890-abc ')).toBe('xoxb-1234567890-abc')
  expect([secretFrom('deploy-slack', 'xoxp-1234567890-abc'), secretFrom('deploy-slack', 'xoxb-1234567890\nx'), secretFrom('demo-backoffice', 'short')]).toEqual([null, null, null])
  expect(OWN_SECRETS['demo-backoffice'].replaces).toBe(false)
})

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import type { SignInView } from './signIn'

// Made-up gh, gcloud and claude, first on the PATH: they print what the real ones print and note what they got.
const root = mkdtempSync(path.join(tmpdir(), 'sign-in-'))
const bin = path.join(root, 'bin')
const home = path.join(root, 'home')
mkdirSync(bin)
mkdirSync(home)
const program = (name: string, script: string) => {
  writeFileSync(path.join(bin, name), `#!/bin/bash\necho "$(basename "$0") $*" >> "${root}/ran"\n${script}`)
  chmodSync(path.join(bin, name), 0o755)
}
program('gh', `[ "$2" = login ] || exit 0\necho "! First copy your one-time code: ABCD-1234" >&2\nuntil [ -e "${root}/allowed" ]; do sleep 0.1; done\n`)
program('gcloud', `echo "Go to: https://accounts.google.com/o/oauth2/auth?x=1" >&2\nprintf 'enter the verification code provided in your browser: '\nread -r code\n[ "$code" = 4/good ] || { echo "ERROR: (invalid_grant) $code" >&2; exit 1; }\n`)
// Like the real one it goes on waiting when its input ends.
program('claude', `if [ "$2" = status ]; then [ -e "${root}/claude-in" ] && echo '{ "loggedIn": true }' || echo '{ "loggedIn": false }'; exit 0; fi
echo $$ > "${root}/claude-pid"
printf "If the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?z-1\\a\\nPaste code here if prompted > "
read -r code || exec sleep 60
[ "$code" = good#state ] || { echo "Couldn't log in: That code wasn't accepted."; exit 1; }
[ -e "${root}/claude-locked" ] || touch "${root}/claude-in"
`)
vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
vi.stubEnv('HOME', home)
vi.stubEnv('PATH', `${bin}:${process.env.PATH}`)
const { signInRoute } = await import('../../server/signIn.ts')
const { SAVE_SECRET_SCRIPT, saveOwnSecret } = await import('../../server/ownSecret.ts')

const post = (where: string, body: Record<string, unknown>) => signInRoute('POST', new URL(`http://x${where}`), async () => body) as Promise<SignInView>
const look = (kind: string) => signInRoute('GET', new URL(`http://x/sign-in?machine=app&kind=${kind}`), async () => ({})) as Promise<SignInView>
const until = (kind: string, state: SignInView['state']) => vi.waitFor(async () => {
  const view = await look(kind)
  expect(view.state).toBe(state)
  return view
}, 10_000)
const ran = () => readFileSync(path.join(root, 'ran'), 'utf8')

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

it('GitHub: shows the code, goes on by itself once it is allowed, and starts once for two clicks', async () => {
  await Promise.all([post('/sign-in', { machine: 'app', kind: 'github' }), post('/sign-in', { machine: 'app', kind: 'github' })])
  expect(await until('github', 'waiting')).toMatchObject({ link: 'https://github.com/login/device', code: 'ABCD-1234' })
  writeFileSync(path.join(root, 'allowed'), '')
  expect(await until('github', 'done')).toEqual({ state: 'done', link: null, code: null, takesCode: false, problem: null })
  expect(ran().match(/gh auth login/g)).toHaveLength(1)
  expect(ran()).toContain('gh auth login --web --hostname github.com --scopes workflow')
})

it('Google: the pasted code reaches the program on its input, never in a command, an answer or a file', async () => {
  await post('/sign-in', { machine: 'app', kind: 'gcloud' })
  expect(await until('gcloud', 'waiting')).toMatchObject({ takesCode: true, link: 'https://accounts.google.com/o/oauth2/auth?x=1' })
  await expect(post('/sign-in/code', { machine: 'app', kind: 'gcloud', code: '4/good\nrm' })).rejects.toThrow('Paste the whole code')
  expect(JSON.stringify(await post('/sign-in/code', { machine: 'app', kind: 'gcloud', code: '4/good' }))).not.toContain('4/good')
  await until('gcloud', 'done')
  expect(ran()).not.toContain('4/good')
  expect(existsSync(path.join(root, 'data'))).toBe(false)
})

it('a wrong code says so without repeating it, and a new try starts anew', async () => {
  await post('/sign-in', { machine: 'app', kind: 'gcloud' })
  await until('gcloud', 'waiting')
  await post('/sign-in/code', { machine: 'app', kind: 'gcloud', code: '4/wrong' })
  expect((await until('gcloud', 'failed')).problem).toBe('Google did not take this code. Start again and paste the new one.')
  await expect(post('/sign-in/code', { machine: 'app', kind: 'gcloud', code: '4/good' })).rejects.toThrow('Start again')
  await post('/sign-in', { machine: 'app', kind: 'gcloud' })
  await until('gcloud', 'waiting')
  await post('/sign-in/stop', { machine: 'app', kind: 'gcloud' })
  expect((await look('gcloud')).state).toBe('none')
})

const claudeTry = async (code: string, state: SignInView['state']) => {
  await post('/sign-in', { machine: 'app', kind: 'claude' })
  expect(await until('claude', 'waiting')).toMatchObject({ takesCode: true, link: 'https://claude.ai/oauth/authorize?z-1' })
  await post('/sign-in/code', { machine: 'app', kind: 'claude', code })
  return until('claude', state)
}

it('Claude: takes its code, and is done only when the login is really there', async () => {
  expect((await claudeTry('bad#state', 'failed')).problem).toBe('Claude did not take this code. Start again and paste the new one.')
  writeFileSync(path.join(root, 'claude-locked'), '')
  expect((await claudeTry('good#state', 'failed')).problem).toBe('The sign-in did not work. Start again.')
  rmSync(path.join(root, 'claude-locked'))
  expect((await claudeTry('good#state', 'done')).problem).toBeNull()
  expect(ran()).not.toContain('good#state')
}, 30_000)

it('Claude: closing the sheet ends the program that waits', async () => {
  await post('/sign-in', { machine: 'app', kind: 'claude' })
  await until('claude', 'waiting')
  const pid = Number(readFileSync(path.join(root, 'claude-pid'), 'utf8'))
  expect(process.kill(pid, 0)).toBe(true)
  await post('/sign-in/stop', { machine: 'app', kind: 'claude' })
  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 10_000)
}, 20_000)

it('a request chooses only between the fixed sign-ins', async () => {
  const before = ran()
  await expect(post('/sign-in', { machine: 'app', kind: 'gh auth token' })).rejects.toThrow('Unknown sign-in')
  await expect(post('/sign-in', { machine: 'dev-vm', kind: 'gcloud' })).rejects.toThrow('Only the computer the app runs on')
  await expect(post('/sign-in', { machine: 'x; ls', kind: 'github' })).rejects.toThrow('not in Settings')
  expect(ran()).toBe(before)
})

const save = (input: object) => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify(input)}\n${SAVE_SECRET_SCRIPT}`, env: { ...process.env, HOME: home } })
  return { out, answer: JSON.parse(out.split('\n@@RESULT@@')[1]) as unknown }
}
const folder = path.join(home, '.pr-review')

it('a typed secret goes into its own file, readable only by you, and the answer does not hold it', () => {
  const { out, answer } = save({ file: 'slack-reporter-token', replaces: true, value: 'xoxb-first' })
  expect([answer, out.includes('xoxb')]).toEqual([{ ok: true, there: false }, false])
  save({ file: 'slack-reporter-token', replaces: true, value: 'xoxb-second' })
  expect(readFileSync(path.join(folder, 'slack-reporter-token'), 'utf8')).toBe('xoxb-second\n')
  expect(statSync(path.join(folder, 'slack-reporter-token')).mode & 0o777).toBe(0o600)
  expect(readdirSync(folder)).toEqual(['slack-reporter-token'])
})

it('a demo Backoffice token that is there is never replaced', () => {
  writeFileSync(path.join(folder, 'demo-backoffice-token'), 'mine')
  expect(save({ file: 'demo-backoffice-token', replaces: false, value: 'other' }).answer).toEqual({ ok: false, there: true })
  expect(readFileSync(path.join(folder, 'demo-backoffice-token'), 'utf8')).toBe('mine')
})

it('refuses what is no such secret, without repeating it', async () => {
  await expect(saveOwnSecret({ kind: 'deploy-slack', machine: 'dev-vm', value: 'hunter2' })).rejects.toThrow(/^This is not a Slack bot token/)
  await expect(saveOwnSecret({ kind: '../../.zshrc', machine: 'dev-vm', value: 'x' })).rejects.toThrow('Unknown secret')
})

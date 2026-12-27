import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPUTER_SCRIPT } from '../../../server/setup.ts'

// Runs the script as the machine does, in a home of its own whose login shell finds only these programs.
const checked = (programs: Record<string, string>) => {
  const home = mkdtempSync(path.join(tmpdir(), 'setup-'))
  const bin = path.join(home, 'bin')
  mkdirSync(bin)
  for (const [name, body] of Object.entries(programs)) {
    writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`)
    chmodSync(path.join(bin, name), 0o755)
  }
  writeFileSync(path.join(home, '.profile'), `export PATH="${bin}:/usr/bin:/bin"\n`)
  const ran = spawnSync(process.execPath, ['-e', `const INPUT = { repo: 'anchor-g/mono' };${COMPUTER_SCRIPT}`], { encoding: 'utf8', env: { HOME: home, PATH: '/usr/bin:/bin' } })
  return JSON.parse(ran.stdout.split('@@RESULT@@')[1]) as { gh: unknown; claude: unknown }
}
const GH = `case "$*" in
  "auth token") echo made-up-token;;
  "api user") echo '{"login":"dana-dev","name":"Dana Developer"}';;
  "api repos/anchor-g/mono") [ -z "$CLOSED" ] && echo '{"full_name":"anchor-g/mono"}';;
  *) exit 1;;
esac`

describe('the check of the machine', () => {
  it('finds both signed in, and never returns the token or the account', () => {
    const found = checked({ gh: GH, claude: `echo '{"loggedIn":true,"email":"dana@example.com"}'` })
    expect(found).toMatchObject({ gh: { installed: true, signedIn: true, login: 'dana-dev', name: 'Dana Developer', canRead: true }, claude: { installed: true, signedIn: true } })
    expect(JSON.stringify(found)).not.toMatch(/made-up-token|example\.com/)
  })
  it('tells signed out from an account that cannot read the repo', () => {
    expect(checked({ gh: 'exit 1', claude: `echo '{"loggedIn": false}'; exit 1` })).toMatchObject({ gh: { installed: true, signedIn: false }, claude: { installed: true, signedIn: false } })
    expect(checked({ gh: `CLOSED=1\n${GH}` })).toMatchObject({ gh: { signedIn: true, login: 'dana-dev', canRead: false }, claude: { installed: false } })
  })
})

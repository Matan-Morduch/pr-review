import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// It starts many small programs, which takes seconds on a busy machine.
describe('installer/check.sh', { timeout: 30_000 }, () => {
  const check = (programs: Record<string, string>, env: Record<string, string> = {}, remote = '') => {
    const bin = mkdtempSync(path.join(tmpdir(), 'tools-'))
    const all: Record<string, string> = { uname: 'echo Linux', git: '', npm: '', node: 'echo 22.12.0', gh: '', env: 'while [ "$1" = -u ]; do unset "$2"; shift 2; done; "$@"', ...programs }
    for (const [name, text] of Object.entries(all)) if (text !== 'missing') writeFileSync(path.join(bin, name), `#!/bin/bash\n${text}\n`, { mode: 0o755 })
    try {
      return String(execFileSync('/bin/bash', ['installer/check.sh', 'all', remote || 'this Mac', remote], { env: { PATH: bin, ...env } }))
    } catch (error) {
      return String((error as { stdout: Buffer }).stdout)
    } finally {
      rmSync(bin, { recursive: true })
    }
  }

  it.each([
    [{}, {}, '✓ Git, Node 22 and the GitHub login are here'],
    [{ git: 'missing' }, {}, 'Git is missing on this Mac'],
    [{ node: 'missing' }, {}, 'Node is missing on this Mac'],
    [{ node: 'echo 20.19.0' }, {}, 'is version 20.19.0. The app needs 22.12 or newer'],
    [{ gh: 'missing' }, {}, 'gh auth login'],
    [{ gh: '[ "$1" != auth ]' }, {}, 'You are not signed in to GitHub'],
    [{ gh: '[ -n "$GH_TOKEN" ]' }, { GH_TOKEN: 'x' }, 'only a token in your terminal settings'],
    [{ gh: '[ "$1" = auth ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }' }, {}, 'cannot read anchor-g/mono'],
  ])('%j %j', (programs, env, text) => {
    expect(check(programs as Record<string, string>, env as Record<string, string>)).toContain(text)
  })

  it('gives the command for another machine with ssh in front', () => {
    expect(check({ gh: '[ "$1" != auth ]' }, {}, 'dev-vm')).toContain('ssh -t dev-vm gh auth login')
  })
})

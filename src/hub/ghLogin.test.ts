import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GH_LOGGED_IN, LOAD_SCRIPT } from '../../server/vm.ts'

// A fake gh: `auth status` and `auth token` exit as the machine would.
const fakeGh = (status: number, token: number) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'fake-gh-'))
  writeFileSync(path.join(folder, 'gh'), `#!/bin/bash\nif [ "$2" = status ]; then echo "X Failed to log in to github.com account (default)"; exit ${status}; fi\nif [ "$2" = token ]; then echo secret-token; exit ${token}; fi\nexit 1\n`)
  chmodSync(path.join(folder, 'gh'), 0o755)
  return folder
}
const passes = (command: string, folder: string) => {
  try {
    return execFileSync('bash', ['--noprofile', '--norc', '-c', command], { encoding: 'utf8', env: { PATH: `${folder}:/usr/bin:/bin` } })
  } catch {
    return null
  }
}

describe('the machine check of the gh login', () => {
  it('passes when the active account works, though another stored account cannot be read', () => {
    const mac = fakeGh(1, 0)
    expect(passes('gh auth status', mac)).toBeNull()
    expect(passes(GH_LOGGED_IN, mac)).toBe('')
  })

  it('fails when gh has no login at all', () => {
    expect(passes(GH_LOGGED_IN, fakeGh(1, 1))).toBeNull()
  })

  it('is the check the machine runs, and it never asks gh auth status', () => {
    expect(LOAD_SCRIPT).toContain(JSON.stringify(GH_LOGGED_IN))
    expect(LOAD_SCRIPT).not.toContain('gh auth status')
  })
})

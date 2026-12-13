import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { spawnSsh } from '../../server/sshGate.ts'

const before = process.env.PATH
let folder = ''

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'ssh-pipe-'))
  writeFileSync(path.join(folder, 'ssh'), '#!/bin/bash\nexec 0<&-\necho "Connection timed out" >&2\nexit 255\n')
  chmodSync(path.join(folder, 'ssh'), 0o755)
  process.env.PATH = `${folder}:${before}`
})
afterEach(() => {
  process.env.PATH = before
  rmSync(folder, { recursive: true })
})

it('an ssh that ends while the app still writes to it only fails that call', async () => {
  const child = spawnSsh(['down-host', 'true'], 'down-host', { stdio: ['pipe', 'pipe', 'pipe'] })
  const closed = new Promise((resolve) => child.on('close', resolve))
  child.stdin.end('x'.repeat(5_000_000))
  expect(await closed).toBe(255)
  await new Promise((resolve) => setTimeout(resolve, 50))
})

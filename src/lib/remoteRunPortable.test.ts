import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOOT_ID_COMMAND, followCommand } from '../../server/remoteRun.ts'

const shell = (script: string) => execFileSync('bash', ['-c', script], { encoding: 'utf8', timeout: 15_000 })

describe('following a run on any machine (Linux or macOS)', () => {
  it('prints the output from the given line, waits for the process and exits with its code', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'follow-'))
    const out = path.join(dir, 'run')
    writeFileSync(`${out}.jsonl`, 'one\ntwo\n')
    const script = [
      `out=${out}`,
      `( sleep 1; echo three >> "$out.jsonl"; echo 7 > "$out.exit" ) &`,
      followCommand(2, '$!'),
    ].join('\n')
    let printed = ''
    let code = 0
    try {
      printed = shell(script)
    } catch (error) {
      const failure = error as { status: number; stdout: string }
      printed = failure.stdout
      code = failure.status
    }
    expect(printed).toBe('two\nthree\n')
    expect(code).toBe(7)
  })

  it('reads a boot id on this machine, the same twice', () => {
    const first = shell(`echo "${BOOT_ID_COMMAND}"`).trim()
    expect(first).not.toBe('')
    expect(shell(`echo "${BOOT_ID_COMMAND}"`).trim()).toBe(first)
  })
})

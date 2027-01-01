import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MACOS = join(import.meta.dirname, '../macos')
const hasSwift = () => {
  if (process.platform !== 'darwin') return false
  try {
    execFileSync('/usr/bin/xcrun', ['--find', 'swiftc'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe('the Mac app’s “is unavailable” line', () => {
  it.runIf(hasSwift())(
    'goes away with the first answer, even while the reason is still looked up',
    () => {
      const folder = mkdtempSync(join(tmpdir(), 'server-watch-'))
      try {
        // Swift runs top-level code only from a file called main.swift.
        copyFileSync(join(MACOS, 'ServerWatchCheck.swift'), join(folder, 'main.swift'))
        execFileSync('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', '-o', join(folder, 'check'), join(MACOS, 'ServerWatch.swift'), join(folder, 'main.swift')], { stdio: 'pipe' })
        expect(execFileSync(join(folder, 'check'), { encoding: 'utf8' }).trim().split('\n')).toEqual([
          'one miss: no line',
          'two misses, reason still looked up: plain',
          'answers again, reason still looked up: no line',
          'reason found after it answered: no line',
          'down, reason found: the VPN is on',
          'up: no line',
          'a helper that hangs: given up',
          'a helper that works: hello',
          'a helper that is not there: nothing',
        ])
      } finally {
        rmSync(folder, { recursive: true, force: true })
      }
    },
    90_000,
  )

  it('never waits for a command in the app itself', () => {
    expect(readFileSync(join(MACOS, 'PRReview.swift'), 'utf8')).not.toContain('waitUntilExit')
  })
})

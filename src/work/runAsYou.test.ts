import { describe, expect, it } from 'vitest'
import { parseTaskReport } from './task'
import { taskRunPrompt } from './prompts'
import { commandRunOf, parseRunAsYou } from './runAsYou'

const asked = { cwd: '/home/m/pr-review-work/w-1/go', command: 'go run ./go-infra/lint/cmd/anchorlint -accept-rule testfiletwin', why: 'Baselines the 30 split files' }

describe('a command Claude leaves for Matan to run', () => {
  it('reads the folder, the command and why', () => {
    expect(parseRunAsYou(asked)).toEqual(asked)
  })

  it('needs an absolute folder and a command', () => {
    expect(parseRunAsYou({ ...asked, cwd: 'relative/go' })).toBeNull()
    expect(parseRunAsYou({ ...asked, cwd: '/home/m; rm -rf /' })).toBeNull()
    expect(parseRunAsYou({ ...asked, command: '   ' })).toBeNull()
    expect(parseRunAsYou(null)).toBeNull()
    expect(parseRunAsYou('go run')).toBeNull()
  })

  it('comes in the task report', () => {
    expect(parseTaskReport(JSON.stringify({ status: 'waiting', summary: 's', waitingFor: 'w', runAsYou: asked }))?.runAsYou).toEqual(asked)
    expect(parseTaskReport(JSON.stringify({ status: 'waiting', summary: 's', waitingFor: 'w' }))).not.toHaveProperty('runAsYou')
  })

  it('is asked for in the run prompt instead of a terminal', () => {
    expect(taskRunPrompt([{ id: 's1', title: 'Baseline', detail: '', asksFirst: false }], '')).toContain('"runAsYou"')
  })
})

describe('the run of that command', () => {
  const run = { cwd: asked.cwd, command: asked.command, status: 'done' as const, exitCode: 0, output: 'ok', at: '2026-12-13T10:00:00Z' }

  it('belongs to the command the report asks for now', () => {
    expect(commandRunOf({ report: { runAsYou: asked }, commandRun: run })).toEqual(run)
  })

  it('is forgotten once Claude asks for another command', () => {
    expect(commandRunOf({ report: { runAsYou: { ...asked, command: 'make lint' } }, commandRun: run })).toBeNull()
    expect(commandRunOf({ report: { runAsYou: asked }, commandRun: null })).toBeNull()
  })
})

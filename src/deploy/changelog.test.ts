import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { authorOf, parseDeploy, parseDryRun, stripAnsi } from './changelog'

const fixture = (name: string) => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')

describe('the output of yarn lifecycle deploy --dryRun', () => {
  it('lists every commit of the changelog, in its order, with author, ticket and PR', () => {
    const found = parseDryRun(fixture('dry-run-pending.txt'))
    expect(found.kind).toBe('pending')
    if (found.kind !== 'pending') return
    expect(found.commits).toHaveLength(12)
    expect(found.commits[0]).toEqual({
      sha: '6228c5ee90d3',
      email: '89902570+dana-dev@users.noreply.github.com',
      author: 'dana-dev',
      title: 'feat(prism): [ANCR-9769] spec 088 upcoming payouts: ingest and ungranted bi_analyst.future_payouts view',
      tickets: ['ANCR-9769'],
      pr: 15497,
    })
    expect(found.commits.at(-1)?.sha).toBe('891c129936ce')
  })

  it('keeps every ticket a commit names, and a commit without a ticket has none', () => {
    const found = parseDryRun(fixture('dry-run-pending.txt'))
    if (found.kind !== 'pending') throw new Error(found.kind)
    expect(found.commits.find((commit) => commit.sha === '2f7d08090a87')?.tickets).toEqual(['ANCR-9723', 'ANCR-9724', 'ANCR-9725'])
    expect(found.commits.find((commit) => commit.sha === 'f6cdc3d3bcb6')).toMatchObject({ tickets: [], pr: 15489, author: 'github-actions[bot]' })
  })

  it('reads nothing to deploy', () => {
    expect(parseDryRun(fixture('dry-run-nothing.txt'))).toEqual({ kind: 'nothing' })
  })

  it('reads a deploy freeze', () => {
    expect(parseDryRun(fixture('dry-run-frozen.txt'))).toEqual({ kind: 'frozen' })
  })

  it('says why it failed when the script crashed, from its last lines', () => {
    const found = parseDryRun(fixture('dry-run-crash.txt'))
    expect(found.kind).toBe('failed')
    if (found.kind === 'failed') expect(found.reason).toContain('ReferenceError: require is not defined')
  })

  it('reads the reason lifecycle gives for a failure', () => {
    const found = parseDryRun('Starting deploy!\n\ngit fetch mono...\nDeploy Failed! Reason: Error: fatal: unable to access remote\nDeploy Complete!\n')
    expect(found).toEqual({ kind: 'failed', reason: 'Error: fatal: unable to access remote' })
  })

  it('does not take a changelog without the dry run end for a dry run', () => {
    const cut = fixture('dry-run-pending.txt').split('***************')[0]
    expect(parseDryRun(cut).kind).toBe('failed')
  })

  it('reads colored output the same', () => {
    const colored = fixture('dry-run-pending.txt').replace('6228c5ee90d3', '\u001b[2m\u001b[31m6228c5ee90d3\u001b[22m\u001b[39m')
    const found = parseDryRun(colored)
    if (found.kind !== 'pending') throw new Error(found.kind)
    expect(found.commits[0].sha).toBe('6228c5ee90d3')
  })
})

describe('the output of yarn lifecycle deploy', () => {
  it('is deployed only when lifecycle points to #production-status', () => {
    expect(parseDeploy(fixture('deploy-done.txt'))).toEqual({ kind: 'deployed', warnings: [] })
  })

  it('keeps a failed prompt promote as a warning of a deploy that went out', () => {
    const text = fixture('deploy-done.txt').replace('Prompt promote dispatched.', 'Failed to dispatch prompt promote workflow: Error: 403\nRun it manually:\n  gh workflow run x')
    expect(parseDeploy(text)).toEqual({ kind: 'deployed', warnings: ['Failed to dispatch prompt promote workflow: Error: 403'] })
  })

  it('a refusal for a missing Slack token or gh is a failure, though lifecycle still prints Deploy Complete', () => {
    expect(parseDeploy('Starting deploy!\nSLACK_REPORTER_TOKEN is not set. Export it in your shell (e.g., ~/.zshrc) before running deploy.\nDeploy Complete!\n')).toEqual({
      kind: 'failed',
      reason: 'SLACK_REPORTER_TOKEN is not set. Export it in your shell (e.g., ~/.zshrc) before running deploy.',
    })
    expect(parseDeploy('Starting deploy!\nGitHub CLI (`gh`) is installed but not authenticated. Deploy uses it\nDeploy Complete!\n').kind).toBe('failed')
  })

  it('reads nothing to deploy and a freeze', () => {
    expect(parseDeploy(fixture('dry-run-nothing.txt'))).toEqual({ kind: 'nothing' })
    expect(parseDeploy(fixture('dry-run-frozen.txt'))).toEqual({ kind: 'frozen' })
  })

  it('a dry run is never read as a deploy', () => {
    expect(parseDeploy(fixture('dry-run-pending.txt')).kind).toBe('failed')
  })
})

describe('who wrote a commit', () => {
  it('is the GitHub login of a noreply address, else the name before the @', () => {
    expect(authorOf('39908600+you-dev@users.noreply.github.com')).toBe('you-dev')
    expect(authorOf('SamRivers@users.noreply.github.com')).toBe('SamRivers')
    expect(authorOf('lee@example.com')).toBe('lee')
    expect(authorOf('odd')).toBe('odd')
  })
})

describe('stripAnsi', () => {
  it('drops color codes and carriage returns', () => {
    expect(stripAnsi('\u001b[1;32mok\u001b[0m\r\n')).toBe('ok\n')
  })
})

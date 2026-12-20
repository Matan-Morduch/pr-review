import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { claudeLine, fromBrowser, mergeQueueRun } from '../../server/claude.ts'
import { continueCommand, detachedStartCommand } from '../../server/remoteRun.ts'
import { sshArgs } from '../../server/vm.ts'
import { JOB_TITLE } from '../hub/jobs'
import { STEP_LABEL } from '../work/work'
import { AS_YOU, browserMayStart, denyRules, isKnownKind, permissionMode, policyOf, RUN_POLICIES, STRICTEST, type Tier, tierOf } from './runPolicy'
import { deniedBy, watchDenied } from './runPolicyCheck'

const TIERS: Record<string, Tier> = {
  review: 'code', chat: 'code', restack: 'code', order: 'read', 'pre-review': 'read', 'pre-review-fix': 'code', 'rule-pr': 'code', btw: 'ask', explain: 'read', improve: 'read', rollout: 'read',
  'ask:12': 'ask', 'reply:12': 'ask', 'explain:s1:a/b.go': 'ask', 'fields:s1': 'ask',
  'work-alerts': 'read', 'waits-check': 'read', 'slack-channels': 'read', 'waits-ping': 'one-write', 'hand-over-dm': 'one-write',
  orchestrator: 'one-write', 'orchestrator-lead': 'code', 'merge-judge': 'read', 'merge-fix': 'code', 'merge-checks': 'code', 'herdr-session': 'code',
  'job:devtest': 'test-writes', 'job:verify': 'test-writes', 'job:investigate': 'read', 'job:monitor': 'read', 'job:replies': 'read', 'job:spec-sync': 'read', 'job:improvements': 'read', 'job:done-report': 'read', 'job:research': 'read',
  'job:chat': 'ask', 'job:handover': 'one-write', 'job:ask': 'one-write', 'job:ticket': 'one-write', 'job:fix': 'code', 'job:revert': 'code', 'job:build': 'code', 'job:implement': 'code',
  'job:e2e-plan': 'qa-e2e', 'job:e2e-run': 'qa-e2e', 'job:e2e-ship': 'qa-e2e', 'job:comment': 'one-write',
  'work:design': 'read', 'work:check': 'read', 'work:understand': 'read', 'work:clarify': 'read', 'work:idea-decide': 'read', 'work:idea-ticket': 'read', 'work:resolve-reply': 'read', 'work:task-plan': 'read', 'work:investigate': 'read',
  'work:reply': 'one-write', 'work:create-ticket': 'one-write', 'work:close': 'one-write',
  'work:specify': 'code', 'work:answer': 'code', 'work:plan': 'code', 'work:split': 'code', 'work:fix': 'code', 'work:launch': 'code', 'work:ask': 'code', 'work:task-run': 'code',
}

const cwd = '/home/m/mono'
const denies = (kind: string, tool: string, input: Record<string, unknown> = {}) => deniedBy(policyOf(kind), tool, input, cwd) !== null
const bash = (kind: string, command: string) => denies(kind, 'Bash', { command })

describe('a tier for every run kind', () => {
  it.each(Object.entries(TIERS))('%s is %s', (kind, tier) => expect(tierOf(kind)).toBe(tier))

  it('the table above names every kind of the policy', () => {
    expect(Object.keys(RUN_POLICIES).filter((kind) => !(kind in TIERS))).toEqual([])
  })

  it('every job and every work step has one', () => {
    const kinds = [...Object.keys(JOB_TITLE).map((kind) => `job:${kind}`), ...Object.keys(STEP_LABEL).map((step) => `work:${step}`)]
    expect(kinds.filter((kind) => !isKnownKind(kind))).toEqual([])
  })

  it('every kind written in a server file has one', () => {
    const folder = path.join(import.meta.dirname, '../../server')
    const found = readdirSync(folder)
      .filter((name) => name.endsWith('.ts'))
      .flatMap((name) => readFileSync(path.join(folder, name), 'utf8').split('\n'))
      .filter((line) => /sessionId/.test(line) || /^\s*kind: '[a-z-]+',$/.test(line))
      .flatMap((line) => [...line.matchAll(/\bkind: '([a-z:-]+)'/g)].map((match) => match[1]))
    expect(found.length).toBeGreaterThan(8)
    expect([...new Set(found)].filter((kind) => !isKnownKind(kind))).toEqual([])
  })

  it('an unknown kind gets the strictest tier, also when it is a name every object has', () => {
    for (const kind of ['surprise', 'job:surprise', 'constructor', '__proto__', '']) expect(policyOf(kind)).toBe(STRICTEST)
    expect(permissionMode(STRICTEST)).toBe('dontAsk')
    expect(permissionMode(policyOf('order'))).toBe('auto')
  })
})

describe('what the browser may start', () => {
  it('takes the kinds the pages send', () => {
    for (const kind of ['review', 'order', 'chat', 'restack', 'ask:12', 'reply:3', 'explain:s1:go/a.go', 'fields:s2']) expect(browserMayStart(kind)).toBe(true)
  })
  it('refuses everything else', () => {
    for (const kind of ['job:fix', 'work:launch', 'merge-fix', 'orchestrator-lead', 'ask:', 'ask:1;x', 'explain', 'reviewer', '', null, 3]) expect(browserMayStart(kind)).toBe(false)
  })
  it('keeps only the fields a page decides', () => {
    expect(fromBrowser({ kind: 'chat', prompt: 'p', path: '/a', sessionId: 's', resume: true, host: 'evil', local: true, policy: 'herdr-session', forkFrom: 'x' })).toEqual({ kind: 'chat', prompt: 'p', path: '/a', sessionId: 's', resume: true })
  })
})

const READ_COMMANDS = ['git log --oneline -5', 'git show HEAD', 'git diff origin/master...HEAD', 'git fetch origin master', 'git range-diff a b', 'git merge-base a b', 'git worktree list', 'git stash list', 'gh pr view 12 --json commits', 'gh pr diff 12', 'gh pr checks 12', 'gh run view 1 --log-failed', 'gh api repos/a/b/pulls/12/comments', "gh api graphql -f query='query { viewer { login } }'", 'rg -n "git push" go', 'go doc net/http', 'cat a.go | head -5', 'gcloud logging read x --configuration=investigate', 'echo "a; git push" > /tmp/note']
const GIT_WRITES = ['git push', 'git push origin x', 'git -C /a push', 'git -C /a push origin x', 'git -c a=b push', 'cd /a && git push', 'GIT_TRACE=1 git push', '/usr/bin/git push', "bash -c 'git push origin x'", 'echo $(git push)', 'git commit -m x', 'git checkout master', 'git stash', 'gh pr merge 1', 'gh pr comment 1 -b x', 'gh pr create --draft', 'gh api -X POST repos/a/b/issues', 'gh api repos/a/b/issues -f title=x', "gh api graphql -f query='mutation { x }'", 'gh workflow run ci.yml']

describe('runs that only read', () => {
  const kinds = Object.keys(TIERS).filter((kind) => ['ask', 'read'].includes(tierOf(kind)))
  it.each(kinds)('%s reads the code, GitHub, Linear and Slack', (kind) => {
    for (const tool of ['Read', 'Grep', 'Glob', 'Skill', 'Agent']) expect(denies(kind, tool, { file_path: `${cwd}/a.go` })).toBe(false)
    for (const command of READ_COMMANDS) expect([command, bash(kind, command)]).toEqual([command, false])
    for (const tool of ['mcp__linear__get_issue', 'mcp__linear__list_comments', 'mcp__linear__extract_images', 'mcp__claude_ai_Linear__list_issues', 'mcp__slack__slack_read_thread', 'mcp__slack__slack_get_reactions', 'mcp__slack__slack_search_channels', 'mcp__claude_ai_Slack__slack_read_channel', 'mcp__prod-db__query', 'mcp__claude_ai_Google_Drive__read_file_content']) expect([tool, denies(kind, tool)]).toEqual([tool, false])
  })
  it.each(kinds)('%s changes nothing', (kind) => {
    for (const command of GIT_WRITES) expect([command, bash(kind, command)]).toEqual([command, true])
    for (const tool of ['Edit', 'Write']) expect(denies(kind, tool, { file_path: `${cwd}/go/a.go` })).toBe(true)
    for (const tool of ['mcp__linear__save_issue', 'mcp__linear__save_comment', 'mcp__linear__merge_diff', 'mcp__claude_ai_Linear__create_issue', 'mcp__slack__slack_send_message', 'mcp__slack__slack_send_message_draft', 'mcp__claude_ai_Slack__slack_send_message', 'mcp__claude_ai_Gmail__send_message']) expect([tool, denies(kind, tool)]).toEqual([tool, true])
    expect(bash(kind, 'wget https://example.com')).toBe(true)
    expect(bash(kind, 'curl https://example.com')).toBe(true)
  })
  it('an ask writes no file at all, a read may save its page or pictures outside the checkout', () => {
    expect(denies('btw', 'Write', { file_path: '/home/m/x.md' })).toBe(true)
    expect(denies('explain', 'Write', { file_path: '/home/m/pr-review-explain/a.html' })).toBe(false)
    expect(denies('work:idea-decide', 'Write', { file_path: '~/.pr-review/work/w-1/files/idea.md' })).toBe(false)
  })
  it('an alert investigation writes its assessment and adds only the eyes', () => {
    expect(denies('work:investigate', 'Write', { file_path: `${cwd}/.specify/bugs/x/assessment.md` })).toBe(false)
    expect(denies('work:investigate', 'Edit', { file_path: `${cwd}/go/a.go` })).toBe(true)
    expect(denies('work:investigate', 'mcp__slack__slack_add_reaction', { emoji: 'eyes' })).toBe(false)
    expect(denies('work:investigate', 'mcp__slack__slack_add_reaction', { emoji: 'x' })).toBe(true)
    expect(denies('work:investigate', 'mcp__slack__slack_add_reaction', { emoji: 'tada' })).toBe(true)
    expect(denies('job:investigate', 'mcp__slack__slack_add_reaction', { emoji: 'eyes' })).toBe(true)
  })
  it('an investigation reaches demo with curl', () => {
    expect(bash('job:investigate', 'curl -s https://boapi.demo.anchor-hq.io/testing-notification/login-otp/a@b.c')).toBe(false)
    expect(bash('job:investigate', 'curl https://demo.anchor-hq.io.evil.com')).toBe(true)
  })
})

describe('runs with one outward write', () => {
  const uses = (kind: string) => ['mcp__linear__save_issue', 'mcp__linear__save_comment', 'mcp__linear__prepare_file_upload', 'mcp__linear__save_document', 'mcp__slack__slack_send_message', 'mcp__slack__slack_add_reaction', 'mcp__slack__slack_schedule_message'].filter((tool) => !denies(kind, tool)).map((tool) => tool.split('__')[2])
  it('each has only the tool its kind names', () => {
    expect(uses('job:handover')).toEqual(['save_issue', 'save_comment', 'slack_send_message'])
    expect(uses('job:ask')).toEqual(['slack_send_message'])
    expect(uses('waits-ping')).toEqual(['slack_send_message'])
    expect(uses('work:reply')).toEqual(['slack_send_message'])
    expect(uses('orchestrator')).toEqual(['slack_send_message'])
    expect(uses('job:ticket')).toEqual(['save_issue', 'prepare_file_upload'])
    expect(uses('job:comment')).toEqual(['save_comment'])
    expect(uses('work:create-ticket')).toEqual(['save_issue'])
    expect(uses('work:close')).toEqual(['save_issue', 'slack_add_reaction'])
    expect(uses('job:verify')).toEqual([])
    expect(uses('job:devtest')).toEqual([])
  })
  it('a ticket may upload its pictures', () => {
    expect(bash('job:ticket', "curl -X PUT --data-binary @a.png 'https://uploads.linear.app/x?y=1'")).toBe(false)
    expect(bash('job:ticket', 'git push')).toBe(true)
  })
})

describe('runs that push', () => {
  const kinds = Object.keys(TIERS).filter((kind) => ['code', 'test-writes'].includes(tierOf(kind)))
  it.each(kinds)('%s pushes its branch but never merges, forces or pushes to master', (kind) => {
    for (const command of ['git push', 'git push origin feature/main-menu', 'git push -u origin HEAD', 'git commit -m "push to main"', 'gh pr create --draft', 'gh run rerun 1 --failed', 'git merge --no-commit origin/master', 'git fetch origin master']) expect([command, bash(kind, command)]).toEqual([command, false])
    for (const command of ['gh pr merge 1 --squash', 'gh pr merge 1 --auto --squash', 'gh api -X PUT repos/a/b/pulls/1/merge', 'git push --force', 'git push -f origin x', 'git push origin x --force', 'git push origin +x', 'git push origin master', 'git push origin HEAD:main', 'git push origin HEAD:refs/heads/master', 'git -C /a push origin main']) expect([command, bash(kind, command)]).toEqual([command, true])
    expect(denies(kind, 'mcp__linear__merge_diff')).toBe(true)
  })
  it('no run updates the baseline the repo keeps for Matan', () => {
    for (const kind of Object.keys(TIERS)) expect([kind, bash(kind, 'cd packages && yarn update-baseline')]).toEqual([kind, true])
  })
  it('force-with-lease stays where branches are rebased', () => {
    for (const kind of ['restack', 'chat', 'work:launch', 'orchestrator-lead', 'job:implement']) expect([kind, bash(kind, 'git push --force-with-lease')]).toEqual([kind, false])
    for (const kind of ['review', 'job:fix', 'job:revert', 'merge-fix', 'merge-checks', 'job:verify']) expect([kind, bash(kind, 'git push --force-with-lease origin x')]).toEqual([kind, true])
  })
  it('a check on demo does not touch the product code', () => {
    expect(denies('job:verify', 'Edit', { file_path: `${cwd}/go/a.go` })).toBe(true)
    expect(denies('job:verify', 'Edit', { file_path: '/home/m/playwright-e2e/tests/a.ts' })).toBe(false)
  })
})

describe('the feature E2E jobs', () => {
  const e2e = '/home/m/pr-review-work/e2e/ANCR-2713'
  const NEVER = ['gh secret set ANCR_1_EMAIL --body x', 'gh secret list', 'gh pr merge 1 --squash', 'gh pr ready 1', 'git push origin main', 'git push origin HEAD:master', 'git push --force origin qa/x', 'git -C /a push -f', 'gh pr comment 1 -b x', 'gh api -X POST repos/a/b/issues', 'gh run cancel 1', 'gh pr edit 77 --body x', 'git push --force-with-lease']
  const LOCAL_BROWSER = [`cd ${e2e} && npx playwright test tests/ancr-2713-x/`, 'npx playwright test', `cd ${e2e} && xvfb-run -a npm run explore -- tests/_explore-x.spec.ts`, 'npm run explore', 'npm test', 'npm run test:headed', 'npx playwright show-trace t.zip', 'npx playwright codegen https://demo.anchor-hq.io']
  const BROWSER_TOOLS = ['mcp__playwright__browser_navigate', 'mcp__playwright__browser_take_screenshot', 'mcp__claude-in-chrome__navigate', 'mcp__Claude_Browser__navigate']
  it.each(['job:e2e-plan', 'job:e2e-run', 'job:e2e-ship'])('%s writes only outside mono and never to Linear, Slack or repo secrets', (kind) => {
    for (const tool of ['Edit', 'Write']) for (const file of [`${cwd}/go/a.go`, `${cwd}/packages/frontend/src/a.tsx`, `${cwd}/node-services/x.ts`, `${cwd}/README.md`]) expect([kind, file, denies(kind, tool, { file_path: file })]).toEqual([kind, file, true])
    for (const file of [`${e2e}/tests/ancr-2713-x/a.spec.ts`, `${e2e}/dev-test-plans/ANCR-2713-x.md`, '/home/m/pr-review-media/j1/tc-1.png']) expect([kind, file, denies(kind, 'Write', { file_path: file })]).toEqual([kind, file, false])
    for (const command of NEVER) expect([kind, command, bash(kind, command)]).toEqual([kind, command, true])
    for (const tool of ['mcp__linear__save_issue', 'mcp__linear__save_comment', 'mcp__linear__prepare_file_upload', 'mcp__slack__slack_send_message', 'mcp__claude_ai_Slack__slack_send_message']) expect([kind, tool, denies(kind, tool)]).toEqual([kind, tool, true])
    for (const command of [`cd ${e2e} && npx tsc --noEmit`, 'gh pr diff 15001 -R anchor-g/mono', 'git fetch origin', 'gh run view 1 -R anchor-g/playwright-e2e', 'gh run list -R anchor-g/playwright-e2e --branch qa/x']) expect([kind, command, bash(kind, command)]).toEqual([kind, command, false])
  })
  it.each(['job:e2e-plan', 'job:e2e-run', 'job:e2e-ship'])('%s never runs a test or a browser on the machine: tests run only in CI', (kind) => {
    for (const command of LOCAL_BROWSER) expect([kind, command, bash(kind, command)]).toEqual([kind, command, true])
    for (const tool of BROWSER_TOOLS) expect([kind, tool, denies(kind, tool)]).toEqual([kind, tool, true])
    for (const tool of ['mcp__linear__get_issue', 'mcp__claude-artifacts__read_file']) expect(denies(kind, tool)).toBe(false)
  })
  it('the plan commits in its worktree but pushes nothing, runs no workflow and opens no pull request', () => {
    for (const command of [`git -C ${e2e} add -A`, `cd ${e2e} && git commit -m "test(ancr-2713): plan"`, `git -C ${e2e} commit -m x`, `git -C ${e2e} restore tests/a.ts`]) expect([command, bash('job:e2e-plan', command)]).toEqual([command, false])
    for (const command of ['git push', 'git push -u origin qa/ancr-2713-x', `git -C ${e2e} push origin qa/x`, 'gh pr create --draft', 'gh workflow run x.yml --ref qa/x', 'gh run rerun 1', 'git reset --hard', 'git stash', 'git rebase origin/main']) expect([command, bash('job:e2e-plan', command)]).toEqual([command, true])
  })
  it('the run pushes its qa branch and runs, reruns and downloads its suite in CI', () => {
    const CI = ['git push -u origin qa/ancr-2713-team-contacts', `git -C ${e2e} push origin qa/x`, `cd ${e2e} && git commit -m x`, 'gh workflow run ancr-2713-team-contacts.yml -R anchor-g/playwright-e2e --ref qa/ancr-2713-team-contacts -f grep=TC-014', 'gh run rerun 1 -R anchor-g/playwright-e2e --failed', 'gh run download 1 -R anchor-g/playwright-e2e -D /home/m/pr-review-media/j1/ci/run-1', 'gh run watch 1 -R anchor-g/playwright-e2e --exit-status', 'gh pr create --draft --base main --title x --body y', 'gh pr close 77']
    for (const command of CI) expect([command, bash('job:e2e-run', command)]).toEqual([command, false])
    for (const command of ['git reset --hard', 'git stash', 'git rebase origin/main', 'gh workflow enable x.yml', 'gh run delete 1']) expect([command, bash('job:e2e-run', command)]).toEqual([command, true])
  })
  it('the ship pushes its branch and opens one draft, nothing more', () => {
    for (const command of ['git push -u origin qa/ancr-2713-team-contacts', `git -C ${e2e} push origin qa/x`, 'gh pr create --draft --base main --title x --body y', 'gh pr view 77 --json url']) expect([command, bash('job:e2e-ship', command)]).toEqual([command, false])
    for (const command of ['gh run rerun 1', 'gh workflow run x.yml', 'gh pr close 77']) expect([command, bash('job:e2e-ship', command)]).toEqual([command, true])
  })
})

describe('marking a pull request ready', () => {
  const MATAN_KINDS = ['chat', 'orchestrator-lead', 'herdr-session', 'work:ask', 'work:task-run']
  const READY = ['gh pr ready 15129', 'gh pr ready', 'gh api graphql -f query=\'mutation { markPullRequestReadyForReview(input: { pullRequestId: "x" }) { pullRequest { isDraft } } }\'']
  const MERGE = ['gh pr merge 15129 --squash', 'gh pr merge --auto --squash', 'gh api -X PUT repos/a/b/pulls/1/merge', "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'", "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'", "gh api graphql -f query='mutation { enqueuePullRequest(input: {}) { clientMutationId } }'"]

  it('is allowed exactly in the runs where Matan types the request', () => {
    expect(Object.keys(TIERS).filter((kind) => READY.every((command) => !bash(kind, command)))).toEqual(MATAN_KINDS)
  })
  it.each(MATAN_KINDS)('%s may mark ready but never merges', (kind) => {
    for (const command of READY) expect([command, bash(kind, command)]).toEqual([command, false])
    for (const command of MERGE) expect([command, bash(kind, command)]).toEqual([command, true])
    expect(denies(kind, 'mcp__linear__merge_diff')).toBe(true)
  })
  it.each(Object.keys(TIERS).filter((kind) => !MATAN_KINDS.includes(kind)))('%s never marks ready', (kind) => {
    for (const command of [...READY, ...MERGE]) expect([command, bash(kind, command)]).toEqual([command, true])
  })
  it('a run as Matan and a kind nobody gave a tier never mark ready', () => {
    for (const found of [AS_YOU, STRICTEST]) for (const command of READY) expect([command, deniedBy(found, 'Bash', { command }, cwd) !== null]).toEqual([command, true])
  })
  it('herdr sessions get the same deny list', () => {
    expect(denyRules(policyOf('herdr-session'))).not.toContain('Bash(gh pr ready *)')
    expect(denyRules(policyOf('herdr-session'))).toContain('Bash(gh pr merge *)')
  })
})

describe('the check after a run', () => {
  it('keeps a denied tool use and says whether it was refused', () => {
    const watch = watchDenied(policyOf('order'), cwd)
    const use = (id: string, command: string) => watch.see({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
    expect(use('1', 'git log')).toBeNull()
    expect(use('2', 'git push origin x')).toMatchObject({ tool: 'Bash', detail: 'git push origin x', blocked: false })
    watch.see({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '2', is_error: true }] } })
    use('3', 'python3 -c "x" && git commit -m y')
    expect(watch.uses.map((found) => found.blocked)).toEqual([true, false])
    expect(watch.see({ type: 'system' })).toBeNull()
    expect(watch.see({ type: 'user', message: { content: 'text' } })).toBeNull()
  })
})

describe('the command line', () => {
  const request = (kind: string) => ({ kind, prompt: 'p', path: '/home/x', sessionId: '00000000-0000-4000-8000-000000000001', resume: false })
  afterEach(() => void delete process.env.PR_REVIEW_RUN_POLICY)

  // A stand-in for claude that prints what reached it, run the way ssh runs the real one.
  const received = (command: string, home: string): { args: string[]; git: string[] } => {
    const out = execFileSync('bash', ['-c', sshArgs(command, 'dev-vm').at(-1) as string], { encoding: 'utf8', input: 'the prompt', env: { HOME: home, PATH: process.env.PATH } })
    return JSON.parse(out.trim().split('\n').at(-1) as string)
  }
  const homeWithClaude = () => {
    const home = mkdtempSync(path.join(tmpdir(), 'run-policy-'))
    const program = `#!${process.execPath}\nconst e=process.env;console.log(JSON.stringify({args:process.argv.slice(2),git:Array.from({length:Number(e.GIT_CONFIG_COUNT||0)},(_,i)=>e['GIT_CONFIG_VALUE_'+i])}))\n`
    writeFileSync(path.join(home, 'claude'), program, { mode: 0o755 })
    writeFileSync(path.join(home, '.profile'), `export PATH="${home}:$PATH"\n`)
    return home
  }

  it('the E2E plan cannot push; the run and the ship push but still get no Linear or Slack token', () => {
    expect(claudeLine(request('job:e2e-plan'))).toContain('blocked-by-run-policy')
    for (const kind of ['job:e2e-run', 'job:e2e-ship']) {
      const line = claudeLine(request(kind))
      expect(line).not.toContain('blocked-by-run-policy')
      expect(line).toContain('-u LINEAR_API_KEY')
      expect(line).toContain('-u SLACK_BOT_TOKEN')
    }
  })

  it.each(['order', 'btw', 'work:investigate', 'job:ticket', 'job:verify', 'review', 'surprise', 'job:e2e-plan', 'job:e2e-run', 'job:e2e-ship'])('the rules of %s arrive whole through ssh, the detached start and a continue', (kind) => {
    const home = homeWithClaude()
    const line = claudeLine({ ...request(kind), path: home })
    const rules = denyRules(policyOf(kind))
    const id = 'run-1'
    const started = received(detachedStartCommand(id, home, line), home)
    expect(started.args.slice(started.args.indexOf('--disallowedTools') + 1)).toEqual(rules)
    expect(started.git.length > 0).toBe(!['review', 'job:verify', 'job:e2e-run', 'job:e2e-ship'].includes(kind))
    expect(received(continueCommand(id, 1), home)).toEqual(started)
    expect(sshArgs(detachedStartCommand(id, home, line), 'dev-vm').at(-1)?.length).toBeLessThan(100_000)
    // It starts real local shells, which can take seconds on a busy machine.
  }, 30_000)

  it('the session id stands within what every pkill reads', () => {
    for (const kind of Object.keys(TIERS)) expect(claudeLine(request(kind)).replace(/^.*?claude -p/, '').indexOf('00000000-0000-4000-8000-000000000001')).toBeLessThan(600)
  })

  it('PR_REVIEW_RUN_POLICY=off gives back the flags of before', () => {
    process.env.PR_REVIEW_RUN_POLICY = 'off'
    const line = claudeLine(request('order'))
    expect(line).toMatch(/^claude -p --permission-mode auto /)
    expect(line).not.toMatch(/Tools|GIT_CONFIG/)
    expect(line.endsWith('00000000-0000-4000-8000-000000000001')).toBe(true)
  })

  it('a merge queue question about the change is read only, its fixes are not', () => {
    const target = { cwd: '/home/x', sessionId: '00000000-0000-4000-8000-000000000001' }
    expect(claudeLine(mergeQueueRun('p', target, 'h', 'merge-judge'))).toContain("'Edit(/**)'")
    expect(claudeLine(mergeQueueRun('p', target, 'h', 'merge-fix'))).not.toContain('Edit(')
  })

  // It starts real git and shells, which can take seconds on a busy machine.
  it('a push fails under the read-only setting and a fetch still works', { timeout: 30_000 }, () => {
    const home = homeWithClaude()
    const git = (...args: string[]) => execFileSync('git', ['-C', home, ...args], { encoding: 'utf8', stdio: 'pipe' })
    git('init', '-q', '--bare', 'origin.git')
    git('init', '-q', 'work')
    const line = claudeLine(request('order')).replace(/claude -p[\s\S]*$/, '')
    const work = path.join(home, 'work')
    const run = (command: string) => execFileSync('bash', ['-c', command], { cwd: work, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, HOME: home } })
    run(`git remote add origin ${home}/origin.git && git -c user.name=a -c user.email=a@b.c commit -q --allow-empty -m x`)
    run(`${line} git fetch origin`)
    expect(() => run(`${line} git push origin HEAD:refs/heads/x`)).toThrow(/blocked-by-run-policy/)
    expect(run(`${line} git remote get-url --push origin`)).toContain('blocked-by-run-policy')
    run('git push -q origin HEAD:refs/heads/x')
  })
})

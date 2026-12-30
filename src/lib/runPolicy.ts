import type { JobKind } from '../hub/jobs'
import type { StepName } from '../work/work'
import { ownerName } from './owner'

export type Tier = 'ask' | 'read' | 'local-test' | 'test-writes' | 'qa-e2e' | 'one-write' | 'one-branch' | 'code' | 'as-you'

export interface RunPolicy {
  tier: Tier
  /** Outward tools this kind may use besides reading. */
  linear: readonly string[] | 'all'
  slack: readonly string[] | 'all'
  /** Where the file tools may write: nowhere, anywhere but the checkout, anywhere but source files or product folders of the checkout, everywhere. */
  edits: 'none' | 'outside' | 'not-source' | 'not-product' | 'all'
  /** curl: denied, or allowed and checked after the run against the hosts of the tier. */
  curl: 'no' | 'checked' | 'all'
  webFetch: boolean
  forceWithLease: boolean
  /** The owner types the request in this run, so it may mark a pull request ready when asked to. Merging stays denied. */
  markReady: boolean
  /** The page of this run is shown in the app and goes nowhere else: no artifact tool at all. */
  noArtifacts?: true
  /** Only the qa-e2e tier: the push of its branch, one draft pull request and its runs in CI; or the push and the draft alone. The one-branch tier: commits, pushed only by the app's push tool to the one branch of the run. */
  git?: 'ci' | 'ship' | 'branch'
  /** Deny everything that is not on the short allow list. Only for a kind nobody gave a tier. */
  allowListOnly?: true
}

const ISSUE = ['save_issue', 'create_issue', 'update_issue']
const COMMENT = ['save_comment', 'create_comment']
const UPLOAD = ['prepare_file_upload', 'prepare_attachment_upload', 'create_attachment', 'create_attachment_from_upload']
const SEND = ['slack_send_message']
const SLACK_UPLOAD = ['slack_get_file_upload_url', 'slack_complete_file_upload']
const REACT = ['slack_add_reaction']

const policy = (tier: Tier, changes: Partial<RunPolicy>): RunPolicy => ({ tier, linear: [], slack: [], edits: 'none', curl: 'no', webFetch: false, forceWithLease: false, markReady: false, ...changes })

const ASK = policy('ask', {})
const READ = policy('read', { edits: 'outside' })
const READ_WITH_CURL = policy('read', { edits: 'outside', curl: 'checked' })
const PAGE: RunPolicy = { ...READ, noArtifacts: true }
const READ_ARTIFACTS = policy('read', { edits: 'outside', webFetch: true })
// A dev test of a preview runs Playwright on its machine and nothing else: it pushes to no repository and starts no CI.
const LOCAL_TEST = policy('local-test', { edits: 'not-product', curl: 'all', webFetch: true })
const TEST_WRITES = policy('test-writes', { edits: 'not-product', curl: 'all', webFetch: true })
const oneWrite = (changes: Partial<RunPolicy>) => policy('one-write', changes)
// Feature E2E: writes only outside the mono checkout (its own playwright-e2e worktree and the pictures folder). Its tests run only in CI.
const E2E_CI = policy('qa-e2e', { edits: 'outside', curl: 'all', webFetch: true, git: 'ci' })
const E2E_SHIP = policy('qa-e2e', { edits: 'outside', curl: 'checked', git: 'ship' })
// A fix for a bug the preview dev test found: it commits on the PR's own branch, and only the app's push tool pushes, to that branch alone.
const ONE_BRANCH = policy('one-branch', { edits: 'all', curl: 'checked', webFetch: true, git: 'branch' })
const CODE = policy('code', { linear: 'all', edits: 'all', curl: 'all', webFetch: true })
const CODE_WITH_OWNER: RunPolicy = { ...CODE, slack: 'all', forceWithLease: true, markReady: true }
const CODE_ONLY: RunPolicy = { ...CODE, linear: [] }

export const AS_YOU = policy('as-you', { linear: 'all', slack: 'all', edits: 'all', curl: 'all', webFetch: true })

export const STRICTEST: RunPolicy = { ...ASK, allowListOnly: true }

const JOB_POLICY: Record<JobKind, RunPolicy> = {
  devtest: TEST_WRITES,
  verify: TEST_WRITES,
  investigate: READ_WITH_CURL,
  monitor: READ_WITH_CURL,
  replies: READ,
  'spec-sync': READ,
  improvements: READ,
  'done-report': READ,
  research: READ,
  chat: ASK,
  handover: oneWrite({ linear: [...ISSUE, ...COMMENT], slack: SEND }),
  ask: oneWrite({ slack: SEND }),
  ticket: oneWrite({ linear: [...ISSUE, ...UPLOAD], curl: 'checked' }),
  fix: CODE,
  revert: CODE_ONLY,
  build: { ...CODE, forceWithLease: true },
  implement: { ...CODE, forceWithLease: true },
  'e2e-run': E2E_CI,
  'e2e-ship': E2E_SHIP,
  comment: oneWrite({ linear: COMMENT }),
  'preview-test': LOCAL_TEST,
  'preview-video': LOCAL_TEST,
  'preview-fix': ONE_BRANCH,
  // It may take new pictures on demo; the message itself is sent by release-post, from your click.
  'release-draft': LOCAL_TEST,
}

const STEP_POLICY: Record<StepName, RunPolicy> = {
  design: READ_ARTIFACTS,
  check: READ_ARTIFACTS,
  understand: READ,
  clarify: READ,
  'idea-decide': READ,
  'idea-ticket': READ,
  'resolve-reply': READ,
  'task-plan': READ,
  investigate: { ...READ_WITH_CURL, edits: 'not-source', slack: REACT },
  reply: oneWrite({ slack: SEND }),
  'create-ticket': oneWrite({ linear: ISSUE }),
  close: oneWrite({ linear: ISSUE, slack: REACT }),
  specify: CODE,
  answer: CODE,
  plan: CODE,
  split: CODE,
  fix: CODE,
  launch: { ...CODE, forceWithLease: true },
  ask: CODE_WITH_OWNER,
  'task-run': CODE_WITH_OWNER,
}

const prefixed = (prefix: string, policies: Record<string, RunPolicy>) => Object.fromEntries(Object.entries(policies).map(([kind, found]) => [`${prefix}${kind}`, found]))

export const RUN_POLICIES: Readonly<Record<string, RunPolicy>> = {
  review: CODE,
  order: READ,
  'pre-review': READ,
  'pre-review-fix': CODE_ONLY,
  'rule-pr': CODE_ONLY,
  chat: CODE_WITH_OWNER,
  restack: { ...CODE_ONLY, forceWithLease: true },
  btw: ASK,
  explain: PAGE,
  evidence: PAGE,
  improve: READ,
  rollout: READ_WITH_CURL,
  'work-alerts': READ,
  'waits-check': READ,
  'slack-channels': READ,
  'waits-ping': oneWrite({ slack: SEND }),
  'hand-over-dm': oneWrite({ slack: SEND }),
  'release-post': oneWrite({ slack: [...SEND, ...SLACK_UPLOAD], curl: 'checked' }),
  orchestrator: oneWrite({ slack: SEND }),
  'orchestrator-lead': CODE_WITH_OWNER,
  'merge-judge': READ,
  'merge-fix': CODE_ONLY,
  'merge-checks': CODE_ONLY,
  'herdr-session': CODE_WITH_OWNER,
  ...prefixed('job:', JOB_POLICY),
  ...prefixed('work:', STEP_POLICY),
}

/** Kinds with something after the colon, such as ask:12. */
const PREFIX_POLICIES: Readonly<Record<string, RunPolicy>> = { 'ask:': ASK, 'reply:': ASK, 'explain:': ASK, 'fields:': ASK }

export const isKnownKind = (kind: string): boolean => Object.hasOwn(RUN_POLICIES, kind) || Object.keys(PREFIX_POLICIES).some((prefix) => kind.startsWith(prefix))

export const policyOf = (kind: string): RunPolicy => {
  if (Object.hasOwn(RUN_POLICIES, kind)) return RUN_POLICIES[kind]
  const prefix = Object.keys(PREFIX_POLICIES).find((candidate) => kind.startsWith(candidate))
  return prefix ? PREFIX_POLICIES[prefix] : STRICTEST
}

export const tierOf = (kind: string): Tier => policyOf(kind).tier

export const withReadyRule = (kind: string, prompt: string): string => (policyOf(kind).markReady ? `${prompt}\n\n(From the PR review app: ${READY_WHEN_ASKED()})` : prompt)

const BROWSER_KIND = /^(?:review|order|chat|restack|(?:ask|reply):\d{1,20}|(?:explain|fields):[^\u0000-\u001f]{1,500})$/

export const browserMayStart = (kind: unknown): boolean => typeof kind === 'string' && BROWSER_KIND.test(kind)

const LINEAR_WRITES = [
  'create_attachment', 'create_attachment_from_upload', 'create_initiative_label', 'create_issue_label', 'create_issue', 'create_comment',
  'save_comment', 'save_customer', 'save_customer_need', 'save_diff_comment', 'save_document', 'save_home_pin', 'save_home_section', 'save_initiative', 'save_initiative_label', 'save_issue', 'save_issue_label', 'save_milestone', 'save_project', 'save_project_label', 'save_release', 'save_release_note', 'save_review_criterion', 'save_status_update',
  'update_diff', 'update_diff_finding', 'update_issue', 'prepare_attachment_upload', 'prepare_file_upload',
]
const LINEAR_WRITE_VERBS = ['create_', 'save_', 'update_', 'prepare_', 'delete_', 'merge_', 'submit_', 'resolve_', 'restore_', 'retire_', 'share_', 'unshare_', 'mark_', 'request_']
const SLACK_WRITES = ['slack_add_list_comment', 'slack_add_list_record', 'slack_add_reaction', 'slack_send_message', 'slack_send_message_draft']
const SLACK_WRITE_VERBS = ['slack_add_', 'slack_send_', 'slack_schedule_', 'slack_create_', 'slack_update_', 'slack_complete_', 'slack_delete_', 'slack_get_file_upload_url']
const LINEAR = 'mcp__*inear*__'
const SLACK = 'mcp__*lack*__'
const OTHER_WRITES = [
  'mcp__*Gmail*', 'mcp__*Google_Calendar*',
  ...['create_', 'copy_', 'update_', 'share_', 'trash_', 'request_'].map((verb) => `mcp__*Google_Drive*__${verb}*`),
  ...['batch', 'create', 'update', 'delete'].map((verb) => `mcp__*Claude_Docs*__${verb}`),
]

// A deny rule cannot say "all but this one", so a verb with an allowed tool is spelled out tool by tool.
const serverDenies = (server: string, verbs: readonly string[], known: readonly string[], allowed: readonly string[] | 'all'): string[] =>
  allowed === 'all'
    ? []
    : verbs.flatMap((verb) => (allowed.some((tool) => tool.startsWith(verb)) ? known.filter((tool) => tool.startsWith(verb) && !allowed.includes(tool)).map((tool) => `${server}${tool}`) : [`${server}${verb}*`]))

const bash = (command: string) => `Bash(${command})`

const GIT_WRITES = ['push', 'commit', 'add', 'merge', 'rebase', 'reset', 'checkout', 'switch', 'restore', 'cherry-pick', 'revert', 'am', 'apply', 'clean', 'rm', 'mv', 'update-ref', 'stash push', 'stash pop', 'stash apply', 'stash drop', 'stash clear', 'stash -*', 'branch -d', 'branch -D', 'branch -m', 'branch -M', 'branch -f', 'tag -a', 'tag -d', 'tag -f', 'worktree remove']
const gitWritesBut = (kept: readonly string[]) => [
  ...GIT_WRITES.filter((verb) => !kept.includes(verb)).flatMap((verb) => [bash(`git ${verb} *`), bash(`git -C * ${verb} *`)]),
  ...['git stash', 'git -C * stash', 'git -C * push', 'git -C * commit', 'git -c * push', 'git -c * push *', 'git -c * commit *'].filter((command) => !kept.some((verb) => command.endsWith(` ${verb}`) || command.endsWith(` ${verb} *`))).map(bash),
]
const NO_GIT_WRITES = gitWritesBut([])
// What a feature E2E job does to its own worktree: stage, commit and move between its files and branch.
const E2E_LOCAL_GIT = ['add', 'commit', 'restore', 'switch', 'checkout', 'rm', 'mv']

const NO_GH_WRITES = [
  ...['comment', 'edit', 'create', 'review', 'merge', 'ready', 'close', 'reopen', 'lock', 'checkout', 'update-branch'].map((verb) => bash(`gh pr ${verb} *`)),
  ...['comment', 'edit', 'create', 'close', 'reopen', 'delete'].map((verb) => bash(`gh issue ${verb} *`)),
  ...['run rerun', 'run cancel', 'run delete', 'workflow run', 'workflow enable', 'workflow disable', 'release create', 'release edit', 'release delete', 'repo edit', 'repo delete', 'repo create', 'secret', 'variable set', 'variable delete', 'gist create'].map((verb) => bash(`gh ${verb} *`)),
  ...['POST', 'PATCH', 'PUT', 'DELETE'].flatMap((method) => [`-X ${method}`, `-X${method}`, `--method ${method}`, `--method=${method}`].flatMap((flag) => [bash(`gh api * ${flag}*`), bash(`gh api ${flag}*`)])),
  ...['-f', '-F', '--field', '--raw-field', '--input'].map((flag) => bash(`gh api repos/* ${flag} *`)),
  bash('gh api graphql *mutation*'),
]

const PUSHES = ['git push', 'git -C * push', 'git -c * push']
const PROTECTED = ['master', 'main']
const NO_RISKY_PUSH = PUSHES.flatMap((push) => [
  ...['--force', '-f', '--mirror'].flatMap((flag) => [`${push} ${flag}`, `${push} ${flag} *`, `${push} * ${flag}`, `${push} * ${flag} *`]),
  `${push} * +*`,
  ...PROTECTED.flatMap((branch) => [`${push} * ${branch}`, `${push} * ${branch} *`, `${push} *:${branch}`, `${push} *:${branch} *`, `${push} *refs/heads/${branch}`, `${push} *refs/heads/${branch} *`]),
]).map(bash)
const NO_LEASE = PUSHES.flatMap((push) => [`${push} --force-with-lease*`, `${push} * --force-with-lease*`]).map(bash)

const NO_MERGE = [
  ...['gh pr merge *', 'gh api *pulls/*/merge*', 'gh api *repos/*/merges*', 'gh api *mergePullRequest*', 'gh api *enablePullRequestAutoMerge*', 'gh api *enqueuePullRequest*'].map(bash),
  `${LINEAR}merge_diff`,
]
const NO_READY = ['gh pr ready *', 'gh api *markPullRequestReadyForReview*'].map(bash)
const noMergeFor = (found: RunPolicy) => (found.markReady ? NO_MERGE : [...NO_MERGE, ...NO_READY])

export const MARK_READY_RULE = () => `Mark a pull request ready for review only when ${ownerName()} asks for it in this conversation.`
export const READY_WHEN_ASKED = () => `${MARK_READY_RULE()} This replaces any earlier rule in this session that said never to mark one ready. Merging stays blocked.`

// Commands the repo leaves to the owner's own hands: the app never offers them as "Run it for me".
const KEPT_FOR_OWNER = ['update-baseline', '* update-baseline', '* update-baseline *', '* run update-baseline*', '*/update-baseline*', '*update-baseline.*'].map(bash)

const NO_BASELINE = ['yarn update-baseline*', 'yarn * update-baseline*', 'npm run update-baseline*', 'pnpm *update-baseline*'].map(bash)

const NETWORK_TOOLS = ['wget', 'nc', 'ncat', 'netcat', 'telnet', 'socat', 'ftp', 'sftp', 'scp', 'rsync', 'ssh', 'httpie', 'http', 'https', 'xh']

const SOURCE = ['go', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'sql', 'proto', 'graphql', 'css', 'scss', 'vue', 'mod', 'sum']
const PRODUCT_FOLDERS = ['go', 'packages', 'node-services']

const EDIT_DENIES: Record<RunPolicy['edits'], string[]> = {
  none: ['Edit(//**)'],
  outside: ['Edit(/**)'],
  'not-source': SOURCE.map((extension) => `Edit(/**/*.${extension})`),
  'not-product': PRODUCT_FOLDERS.map((folder) => `Edit(/${folder}/**)`),
  all: [],
}

// The app reads these marks on an alert as "handled" and "declined".
const ALERT_MARKS = ['white_check_mark', 'heavy_check_mark', 'x', 'heavy_multiplication_x']
const onlyEyes = (found: RunPolicy) =>
  found.tier === 'read' && found.slack !== 'all' && found.slack.includes('slack_add_reaction')
    ? ['slack', 'claude_ai_Slack'].flatMap((server) => ALERT_MARKS.map((mark) => `mcp__${server}__slack_add_reaction(emoji:${mark})`))
    : []

const NO_ARTIFACTS = ['Artifact', 'mcp__*rtifact*']

const pushes = (found: RunPolicy) => found.tier === 'code' || found.tier === 'test-writes' || found.git === 'ship' || found.git === 'ci'

const outwardDenies = (found: RunPolicy): string[] => [
  ...(found.curl === 'no' ? [bash('curl *')] : []),
  ...(found.webFetch ? [] : ['WebFetch(domain:*)']),
  ...serverDenies(LINEAR, LINEAR_WRITE_VERBS, LINEAR_WRITES, found.linear),
  ...serverDenies(SLACK, SLACK_WRITE_VERBS, SLACK_WRITES, found.slack),
]

// Feature E2E tests run only in CI: no Playwright run, headed pass or browser on any machine.
const LOCAL_BROWSER = [
  ...['npx playwright', 'npx playwright *', 'playwright *', 'npx e2e *', 'e2e explore*', 'xvfb-run *', 'npm test', 'npm test *', 'npm run test*', 'npm run explore*', 'npm exec playwright *', 'yarn playwright *'].map(bash),
  'mcp__*laywright*__browser_*',
  'mcp__*chrome*__*',
  'mcp__*Claude_Browser*__*',
  'mcp__*computer*__*',
]

// What each E2E job may do on GitHub besides reading: the run pushes its branch, opens the one draft with
// the tests and runs them in CI; the ship pushes, and opens the draft only for a run from before that. gh secret stays denied.
const E2E_GH_ALLOWED: Record<NonNullable<RunPolicy['git']>, string[]> = {
  ci: ['gh pr create *', 'gh workflow run *', 'gh run rerun *'].map(bash),
  ship: [bash('gh pr create *')],
  branch: [],
}

// The PR's branch is the only place a preview fix goes: no plain push at all (the push tool pushes), and every hook runs.
const BRANCH_LOCAL_GIT = ['add', 'commit', 'restore', 'rm', 'mv', 'rebase', 'checkout', 'switch']
const NO_SKIPPED_HOOKS = ['git commit *--no-verify*', 'git commit -n', 'git commit -n *', 'git push *--no-verify*', 'git * core.hooksPath*', 'git config *hooksPath*'].map(bash)

const branchDenies = (found: RunPolicy): string[] => [
  ...EDIT_DENIES[found.edits],
  ...NO_BASELINE,
  ...noMergeFor(found),
  ...gitWritesBut(BRANCH_LOCAL_GIT),
  ...NO_RISKY_PUSH,
  ...NO_LEASE,
  ...NO_SKIPPED_HOOKS,
  ...NO_GH_WRITES.filter((rule) => !NO_MERGE.includes(rule) && !NO_READY.includes(rule)),
  ...NETWORK_TOOLS.map((tool) => bash(`${tool} *`)),
  ...outwardDenies(found),
  ...OTHER_WRITES,
]

const PUSH_BRANCH = /^(?![-/.])[A-Za-z0-9._/-]{1,200}$/

/** The branch a one-branch run may push to: a plain name, never main or master. */
export const isPushableBranch = (branch: unknown): branch is string => typeof branch === 'string' && PUSH_BRANCH.test(branch) && !branch.includes('..') && !branch.endsWith('/') && !PROTECTED.includes(branch)

const e2eDenies = (found: RunPolicy): string[] => [
  ...EDIT_DENIES[found.edits],
  ...NO_BASELINE,
  ...noMergeFor(found),
  ...(found.git === 'ci' ? [...gitWritesBut([...E2E_LOCAL_GIT, 'push']), ...NO_RISKY_PUSH, ...NO_LEASE] : [...NO_RISKY_PUSH, ...NO_LEASE]),
  ...NO_GH_WRITES.filter((rule) => !NO_MERGE.includes(rule) && !NO_READY.includes(rule) && !(found.git ? E2E_GH_ALLOWED[found.git] : []).includes(rule)),
  ...NETWORK_TOOLS.map((tool) => bash(`${tool} *`)),
  ...LOCAL_BROWSER,
  ...outwardDenies(found),
  ...OTHER_WRITES,
]

// The key that can change production belongs to one click in the app, never to a run, whatever its tier.
const NO_PRODUCTION_KEY = ['Read(~/.pr-review/production-backoffice.json)', bash('*production-backoffice.json*'), bash('curl *boapi.app.sayanchor.com*')]

// A run may make and update claude.ai pages. Only the owner deletes one.
const NO_PAGE_DELETE = ['mcp__*rtifact*__delete_*']

export const denyRules = (found: RunPolicy): string[] => [...NO_PRODUCTION_KEY, ...NO_PAGE_DELETE, ...tierDenies(found)]

const tierDenies = (found: RunPolicy): string[] => {
  if (found.tier === 'as-you') return [...KEPT_FOR_OWNER, ...noMergeFor(found), ...NO_RISKY_PUSH]
  if (found.tier === 'qa-e2e') return e2eDenies(found)
  if (found.git === 'branch') return branchDenies(found)
  return [
    ...EDIT_DENIES[found.edits],
    ...NO_BASELINE,
    ...noMergeFor(found),
    ...(pushes(found) ? [...NO_RISKY_PUSH, ...(found.forceWithLease ? [] : NO_LEASE)] : [...NO_GIT_WRITES, ...NO_GH_WRITES.filter((rule) => !NO_MERGE.includes(rule) && !NO_READY.includes(rule)), ...NETWORK_TOOLS.map((tool) => bash(`${tool} *`))]),
    ...(found.curl === 'no' ? [bash('curl *')] : []),
    // The domain form keeps the tool listed, so a resumed session keeps its prompt cache. It also blocks reading claude.ai pages.
    ...(found.webFetch ? [] : ['WebFetch(domain:*)']),
    ...serverDenies(LINEAR, LINEAR_WRITE_VERBS, LINEAR_WRITES, found.linear),
    ...serverDenies(SLACK, SLACK_WRITE_VERBS, SLACK_WRITES, found.slack),
    ...onlyEyes(found),
    ...(found.noArtifacts ? NO_ARTIFACTS : []),
    ...(found.tier === 'code' ? [] : OTHER_WRITES),
  ]
}

const READ_COMMANDS = ['git log', 'git show', 'git diff', 'git status', 'git blame', 'git ls-files', 'git merge-base', 'gh pr view', 'gh pr diff', 'gh pr list', 'gh pr checks', 'rg', 'go doc', 'ls', 'cat', 'head', 'tail', 'wc']

export const allowRules = (found: RunPolicy): string[] => (found.allowListOnly ? ['Read', 'Grep', 'Glob', ...READ_COMMANDS.map((command) => bash(`${command} *`))] : [])

export const permissionMode = (found: RunPolicy): 'auto' | 'dontAsk' => (found.allowListOnly ? 'dontAsk' : 'auto')

export const policyIsOn = (value: string | undefined): boolean => value?.trim().toLowerCase() !== 'off'

const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

// Last on the command line: "claude" is found by its session id (Stop), and some ps and pkill versions read only the first 4096 characters.
export const policyFlags = (found: RunPolicy): string => {
  const allowed = allowRules(found)
  const denied = denyRules(found)
  return [...(allowed.length > 0 ? ['--allowedTools', ...allowed.map(quote)] : []), ...(denied.length > 0 ? ['--disallowedTools', ...denied.map(quote)] : [])].join(' ')
}

export const BLOCKED_PUSH_URL = 'blocked-by-run-policy://read-only-run/'
// Git takes the longest match, so the usual GitHub forms are listed too: a machine's own rewrite of them does not win.
const PUSH_PREFIXES = ['', 'https://', 'https://github.com/', 'git@github.com:', 'ssh://', 'ssh://git@github.com/']
const WRITE_CREDENTIALS = ['LINEAR_API_KEY', 'LINEAR_TOKEN', 'LINEAR_ACCESS_TOKEN', 'SLACK_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_USER_TOKEN', 'SLACK_API_TOKEN', 'SLACK_WEBHOOK_URL']
// Optional: a read-only GitHub token a machine may keep for these runs. Without the file nothing changes.
const READ_ONLY_GITHUB = '$(f="$HOME/.pr-review/github-readonly-token"; [ -s "$f" ] && echo "GH_TOKEN=$(cat "$f")")'

export const policyEnv = (found: RunPolicy): string => {
  if (found.tier === 'as-you') return ''
  // The ship pushes, but still gets no Linear or Slack token.
  if (pushes(found)) return found.tier === 'qa-e2e' ? `${['env', ...WRITE_CREDENTIALS.map((name) => `-u ${name}`)].join(' ')} ` : ''
  const settings = PUSH_PREFIXES.flatMap((prefix, index) => [`GIT_CONFIG_KEY_${index}=${quote(`url.${BLOCKED_PUSH_URL}.pushInsteadOf`)}`, `GIT_CONFIG_VALUE_${index}=${quote(prefix)}`])
  const credentials = found.tier === 'one-write' ? [] : WRITE_CREDENTIALS.map((name) => `-u ${name}`)
  // The push tool of a one-branch run pushes with the machine's own GitHub login, so no read-only token here.
  return `${['env', ...credentials, `GIT_CONFIG_COUNT=${PUSH_PREFIXES.length}`, ...settings, ...(found.git === 'branch' ? [] : [READ_ONLY_GITHUB])].join(' ')} `
}

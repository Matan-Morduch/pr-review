// Reads what `yarn lifecycle deploy` (anchor-deployment, scripts/lifecycle.js) prints. Its exit code says nothing:
// a refusal or a failure is printed, and the script still ends with "Deploy Complete!".

export interface PendingCommit {
  sha: string
  email: string
  author: string
  title: string
  tickets: string[]
  pr: number | null
}

export type DryRun = { kind: 'pending'; commits: PendingCommit[] } | { kind: 'nothing' } | { kind: 'frozen' } | { kind: 'failed'; reason: string }
export type DeployResult = { kind: 'deployed'; warnings: string[] } | { kind: 'nothing' } | { kind: 'frozen' } | { kind: 'failed'; reason: string }

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export const stripAnsi = (text: string) => text.replace(ANSI, '').replace(/\r/g, '')

const COMMIT_LINE = /^([0-9a-f]{12}) (\S+@\S+) (.+)$/
const TICKET = /\bANCR-\d+\b/gi
const PR_AT_END = /\s*\(#(\d+)\)\s*$/

const NOTHING = 'No changes to deploy'
const FROZEN = 'Deploy is frozen'
const DRY_END = 'Dry run, stopping here...'
const DEPLOYED = 'See the #production-status Slack channel'
const REFUSALS = [/^Deploy Failed! Reason: (.+)$/m, /^(SLACK_REPORTER_TOKEN is not set\..*)$/m, /^(GitHub CLI \(`gh`\).*)$/m]
const PROMOTE_FAILED = /^(Failed to dispatch prompt promote workflow:.*)$/m

export const authorOf = (email: string): string => {
  const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(email)
  return noreply ? noreply[1] : email.split('@')[0]
}

const commitOf = (line: string): PendingCommit | null => {
  const found = COMMIT_LINE.exec(line.trim())
  if (!found) return null
  const [, sha, email, message] = found
  const pr = PR_AT_END.exec(message)
  return {
    sha,
    email,
    author: authorOf(email),
    title: message.replace(PR_AT_END, '').trim(),
    tickets: [...new Set((message.match(TICKET) ?? []).map((ticket) => ticket.toUpperCase()))],
    pr: pr ? Number(pr[1]) : null,
  }
}

const changelogOf = (text: string): PendingCommit[] => {
  const start = text.indexOf('Changelog:')
  const end = text.indexOf('***************', start)
  if (start === -1) return []
  return text
    .slice(start, end === -1 ? undefined : end)
    .split('\n')
    .flatMap((line) => commitOf(line) ?? [])
}

const lastLines = (text: string): string => {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^(info Visit|Done in|Deploy Complete!|\$ |yarn run v|error Command failed)/.test(line) && !line.startsWith('at '))
  const error = lines.findLast((line) => /(Error|error|fatal|refused|denied)/.test(line))
  return (error ?? lines.at(-1) ?? 'It gave no reason').slice(0, 400)
}

const refusalOf = (text: string): string | null => {
  for (const pattern of REFUSALS) {
    const found = pattern.exec(text)
    if (found) return found[1].trim()
  }
  return null
}

export const parseDryRun = (raw: string): DryRun => {
  const text = stripAnsi(raw)
  const refused = refusalOf(text)
  if (refused) return { kind: 'failed', reason: refused }
  if (text.includes(FROZEN)) return { kind: 'frozen' }
  if (text.includes(NOTHING)) return { kind: 'nothing' }
  if (!text.includes(DRY_END)) return { kind: 'failed', reason: lastLines(text) }
  return { kind: 'pending', commits: changelogOf(text) }
}

export const parseDeploy = (raw: string): DeployResult => {
  const text = stripAnsi(raw)
  if (text.includes(DEPLOYED)) {
    const warning = PROMOTE_FAILED.exec(text)
    return { kind: 'deployed', warnings: warning ? [warning[1].trim()] : [] }
  }
  const refused = refusalOf(text)
  if (refused) return { kind: 'failed', reason: refused }
  if (text.includes(FROZEN)) return { kind: 'frozen' }
  if (text.includes(NOTHING)) return { kind: 'nothing' }
  return { kind: 'failed', reason: text.includes(DRY_END) ? 'It only checked, and deployed nothing. Try again.' : lastLines(text) }
}

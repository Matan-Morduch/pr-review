import { sliceWord } from './prTitle'
const fileOf = (path: string): string => path.trim().split('/').filter(Boolean).at(-1) ?? path

const SHELL_WORDS: [RegExp, string][] = [
  [/^git\s+(-C\s+\S+\s+)?(status|log|diff|show|blame|branch|rev-parse|ls-files|merge-base|remote|fetch|reflog)\b/, 'Looking at the git history'],
  [/^git\s+(-C\s+\S+\s+)?(add|commit|stash)\b/, 'Committing its changes'],
  [/^git\s+(-C\s+\S+\s+)?push\b/, 'Pushing the branch'],
  [/^git\s+(-C\s+\S+\s+)?(merge|rebase|cherry-pick|pull)\b/, 'Bringing the branch up to date'],
  [/^git\s+(-C\s+\S+\s+)?(checkout|switch|worktree|clone|reset)\b/, 'Preparing its folder'],
  [/^gh\s+pr\s+(create|edit|ready)\b/, 'Writing the pull request'],
  [/^gh\s+(run|workflow)\b|^gh\s+pr\s+checks\b/, 'Looking at the checks on GitHub'],
  [/^gh\b/, 'Reading from GitHub'],
  [/^(npx\s+(vitest|jest|playwright)|go\s+test|gotestsum|pytest|bazel\s+test|(npm|pnpm|yarn)\s+(run\s+)?(test|e2e)\S*)(\s|$)/, 'Running the tests'],
  [/^(npx\s+(tsc|eslint|prettier|biome)|go\s+(vet|fmt)|gofmt|golangci-lint|make\s+lint|(npm|pnpm|yarn)\s+run\s+(lint|typecheck))\b/, 'Checking the code'],
  [/^(go\s+(build|generate|run|mod)|bazel|make|docker|npx\s+vite\s+build|(npm|pnpm|yarn)\s+(run\s+build|ci|install|i))\b/, 'Building the code'],
  [/^(rg|grep|find|fd|ls|tree|wc)\b/, 'Searching the code'],
  [/^(cat|head|tail|sed\s+-n|less|jq|awk)\b/, 'Reading files'],
  [/^(sed|tee|mv|cp|rm|mkdir|touch|patch)\b/, 'Changing files'],
  [/^(kubectl|gcloud|stern)\b/, 'Checking the environment'],
  [/^(psql|mysql|sqlite3)\b/, 'Reading the database'],
  [/^(curl|wget|http)\b/, 'Calling a web address'],
  [/^(node|python3?|deno|bun|tsx|npx|bash|sh)\b/, 'Running a script'],
  [/^herdr\b/, 'Looking after its other work'],
]

const BEFORE_THE_COMMAND = /^(?:(?:cd|export|set|source|sleep|echo|true|mkdir\s+-p)\b[^&;|\n]*(?:&&|;|\n)\s*|[A-Z_][A-Z0-9_]*=\S*\s+|timeout\s+\S+\s+|time\s+|sudo\s+|env\s+)/

const shellWords = (command: string): string => {
  let rest = command.trim()
  for (let next = rest.replace(BEFORE_THE_COMMAND, ''); next !== rest; next = rest.replace(BEFORE_THE_COMMAND, '')) rest = next.trim()
  return SHELL_WORDS.find(([pattern]) => pattern.test(rest))?.[1] ?? 'Running a command'
}

const named = (verb: string, detail: string, without: string) => (detail ? `${verb} ${fileOf(detail)}` : without)

const serviceOf = (tool: string): string => {
  const service = tool.split('__')[1]?.replace(/^(claude_ai|plugin)_/, '').replace(/[_-]+/g, ' ').trim()
  return service ? `${service.charAt(0).toUpperCase()}${service.slice(1)}` : 'another tool'
}

export const plainTool = (line: string): string => {
  const [tool, ...rest] = line.trim().split(' ')
  const detail = rest.join(' ').trim()
  if (tool.startsWith('mcp__')) return `Using ${serviceOf(tool)}`
  switch (tool) {
    case 'Bash':
    case 'BashOutput':
      return shellWords(detail)
    case 'Read':
      return named('Reading', detail, 'Reading a file')
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return named('Changing', detail, 'Changing a file')
    case 'Write':
      return named('Writing', detail, 'Writing a file')
    case 'Grep':
    case 'Glob':
      return 'Searching the code'
    case 'Task':
    case 'Agent':
      return 'Giving a part of the work to a helper'
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'Updating its list of steps'
    case 'WebFetch':
    case 'WebSearch':
      return 'Reading the web'
    case 'Skill':
      return 'Following a skill'
    case 'ToolSearch':
      return 'Looking for a tool'
    default:
      return tool ? 'Working' : ''
  }
}

const START_OF_LINE = /(^|\n)[ \t]*(```(?:json)?[ \t]*\n?)?[ \t]*$/

export const splitHanded = (answer: string): { text: string; handed: unknown } => {
  const trimmed = answer.trimEnd()
  const fenced = trimmed.endsWith('```')
  const body = fenced ? trimmed.slice(0, -3).trimEnd() : trimmed
  if (!body.endsWith('}')) return { text: answer, handed: null }
  for (let start = body.lastIndexOf('{'); start >= 0; start = start === 0 ? -1 : body.lastIndexOf('{', start - 1)) {
    const before = START_OF_LINE.exec(body.slice(0, start))
    if (!before || fenced !== Boolean(before[2])) continue
    const json = body.slice(start)
    const text = body.slice(0, before.index).trim()
    if (fenced && text !== '' && json.includes('\n')) return { text: answer, handed: null }
    try {
      return { text, handed: JSON.parse(json) as unknown }
    } catch {
      continue
    }
  }
  return { text: answer, handed: null }
}

const LABEL: Record<string, string> = { prUrl: 'Pull request', dependsOn: 'After', parent: 'Under', why: 'Why', id: 'Id', cwd: 'Folder', sure: 'Sure', calledBy: 'Called by' }

const labelOf = (key: string): string => {
  if (LABEL[key]) return LABEL[key]
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

const simple = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : value === true ? 'yes' : value === false ? 'no' : null

const inline = (text: string): string => text.replace(/\s*\n\s*/g, ' ')

const MAX_DEPTH = 4

const wordLines = (value: unknown, depth: number): string[] => {
  const pad = '  '.repeat(depth)
  if (depth >= MAX_DEPTH || typeof value !== 'object' || value === null) return []
  if (Array.isArray(value))
    return value.flatMap((entry: unknown) => {
      const text = simple(entry)
      if (text !== null) return text ? [`${pad}- ${inline(text)}`] : []
      const [first, ...others] = wordLines(entry, 0)
      return first ? [`${pad}- ${first.slice(2)}`, ...others.map((line) => `${pad}  ${line}`)] : []
    })
  return Object.entries(value).flatMap(([key, entry]) => {
    const text = simple(entry)
    if (text !== null) return text ? [`${pad}- **${labelOf(key)}:** ${inline(text)}`] : []
    const inner = wordLines(entry, depth + 1)
    return inner.length > 0 ? [`${pad}- **${labelOf(key)}:**`, ...inner] : []
  })
}

export const jsonWords = (value: unknown): string => wordLines(value, 0).join('\n')

export const plainAnswer = (answer: string): string => {
  const { text, handed } = splitHanded(answer)
  return handed === null ? answer : text || jsonWords(handed) || 'Nothing to report.'
}

export const withoutMarks = (text: string): string => text.replace(/^\[step:[^\]]+\][ \t]*/gm, '').replace(/^\[slice:([^\]]+)\][ \t]*/gm, (_mark, slice: string) => `${sliceWord(slice)}: `)

const MARK = /^\[(?:step|slice):([^\]]+)\][ \t]*/

export const activityWords = (event: { t: string; text: string }): string => {
  if (event.t === 'tool') return plainTool(event.text)
  const lines = splitHanded(event.text).text.split('\n').map((line) => line.replace(MARK, '').trim())
  return lines.findLast((line) => line !== '') ?? 'Writing its answer'
}

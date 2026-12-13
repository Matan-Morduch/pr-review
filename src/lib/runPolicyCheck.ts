import { denyRules, type RunPolicy } from './runPolicy'

export interface DeniedUse {
  tool: string
  detail: string
  rule: string
  /** True when Claude Code refused it; false means it went through. */
  blocked: boolean
}

const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
const glob = (pattern: string) => new RegExp(`^${pattern.split('*').map(escape).join('[\\s\\S]*')}$`)

const withoutHeredocs = (command: string) => command.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, '$3')

/** The single commands of a shell line; quotes are respected, and $(...) and (...) count as commands of their own. */
const segments = (command: string): string[] => {
  const found: string[] = []
  let current = ''
  let quote = ''
  const end = () => {
    if (current.trim()) found.push(current.trim())
    current = ''
  }
  const text = withoutHeredocs(command)
  for (let at = 0; at < text.length; at++) {
    const char = text[at]
    if (char === '\\' && quote !== "'") current += char + (text[++at] ?? '')
    else if (quote) {
      if (quote === '"' && char === '$' && text[at + 1] === '(') {
        const close = text.indexOf(')', at)
        if (close > at) found.push(...segments(text.slice(at + 2, close)))
      }
      if (char === quote) quote = ''
      current += char
    } else if (char === "'" || char === '"') {
      quote = char
      current += char
    } else if (';|&\n()`'.includes(char)) {
      // 2>&1 and &> are redirections, not a new command.
      if (char === '&' && (text[at - 1] === '>' || text[at + 1] === '>')) current += char
      else end()
    } else current += char
  }
  end()
  return found
}

const LEADING = /^(?:(?:[A-Za-z_]\w*=(?:'[^']*'|"[^"]*"|[^\s'"]*)|env|timeout(?:\s+-\S+)*\s+[\d.]+[smhd]?|time|nice|nohup|command|builtin|exec|sudo|then|do|else|if|while|!|\{|\$)\s+)+/
const SHELL = /^(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\s+(['"])([\s\S]*)\1/

/** Every form of a command the rules are tried on: as written, and with the path of the program and git's -C and -c taken off. */
const commandForms = (command: string): string[] =>
  segments(command).flatMap((segment) => {
    const bare = segment.replace(LEADING, '').replace(/^(?:\/[\w.-]+)+\/(?=[\w.-]+(?:\s|$))/, '')
    const inner = SHELL.exec(bare)
    const git = bare.replace(/^git(?:\s+(?:-C|-c)\s+(?:'[^']*'|"[^"]*"|\S+)|\s+--no-pager)+/, 'git')
    return [...new Set([bare, git]), ...(inner ? commandForms(inner[2]) : [])]
  })

const commandMatches = (pattern: string, form: string) => {
  if (glob(pattern).test(form)) return true
  return pattern.endsWith(' *') && pattern.indexOf('*') === pattern.length - 1 && form === pattern.slice(0, -2)
}

const absolute = (file: string, cwd: string) => {
  const parts: string[] = []
  for (const part of (file.startsWith('/') ? file : `${cwd}/${file}`).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}

const pathMatches = (pattern: string, file: string, cwd: string) => {
  if (file.startsWith('~')) return pattern === '//**'
  const target = absolute(file, cwd)
  if (pattern.startsWith('//')) return glob(pattern.slice(1).replaceAll('**', '*')).test(target)
  if (!target.startsWith(`${cwd}/`)) return false
  return glob(pattern.replace('/**/*', '/*').replaceAll('**', '*')).test(target.slice(cwd.length))
}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const str = (value: unknown) => (typeof value === 'string' ? value : '')

const ruleMatches = (rule: string, tool: string, input: Record<string, unknown>, cwd: string): boolean => {
  const [, name, specifier] = /^([^(]+)(?:\(([\s\S]*)\))?$/.exec(rule) ?? []
  if (!name) return false
  if (name === 'Edit') return EDIT_TOOLS.has(tool) && pathMatches(specifier ?? '//**', str(input.file_path) || str(input.notebook_path), cwd)
  if (!glob(name).test(tool)) return false
  if (specifier === undefined) return true
  if (tool === 'Bash') return commandForms(str(input.command)).some((form) => commandMatches(specifier, form))
  if (tool === 'WebFetch') return specifier === 'domain:*'
  const [parameter, value] = specifier.split(':')
  return str(input[parameter]) === value
}

const HOSTS = [/(^|\.)github\.com$/, /(^|\.)githubusercontent\.com$/, /(^|\.)linear\.app$/, /(^|\.)slack\.com$/, /(^|\.)demo\.anchor-hq\.io$/, /^localhost$/, /^127\.0\.0\.1$/]
const UPLOAD_HOSTS = [...HOSTS, /^storage\.googleapis\.com$/]

const strangeHost = (found: RunPolicy, command: string): string | null => {
  const allowed = found.linear !== 'all' && found.linear.includes('prepare_file_upload') ? UPLOAD_HOSTS : HOSTS
  for (const form of commandForms(command)) {
    if (!/^curl\s/.test(form)) continue
    for (const [, host] of form.matchAll(/https?:\/\/(?:[^\s/@'"]*@)?([A-Za-z0-9.-]+)/g)) if (!allowed.some((known) => known.test(host.toLowerCase()))) return host
  }
  return null
}

/** The rule of the tier that a tool use breaks, or null. */
export const deniedBy = (found: RunPolicy, tool: string, input: Record<string, unknown>, cwd: string): string | null => {
  const rule = denyRules(found).find((candidate) => ruleMatches(candidate, tool, input, cwd))
  if (rule) return rule
  if (found.curl === 'checked' && tool === 'Bash') {
    const host = strangeHost(found, str(input.command))
    if (host) return `curl to ${host}, which is not a host of this tier`
  }
  if (found.tier === 'read' && /slack_add_reaction$/.test(tool) && str(input.emoji).replaceAll(':', '') !== 'eyes') return 'only the eyes reaction'
  return null
}

interface StreamPart {
  type?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
  tool_use_id?: string
  is_error?: boolean
}

const MAX_DENIED = 20

/** Follows the stream of one run. A use counts as refused once its result comes back as an error. */
export const watchDenied = (found: RunPolicy, cwd: string) => {
  const byId = new Map<string, DeniedUse>()
  const uses: DeniedUse[] = []
  return {
    uses,
    see: (message: { type?: string; message?: { content?: unknown } }): DeniedUse | null => {
      const parts = Array.isArray(message.message?.content) ? (message.message.content as StreamPart[]) : []
      let changed: DeniedUse | null = null
      for (const part of parts) {
        if (message.type === 'assistant' && part.type === 'tool_use' && part.name) {
          const input = part.input ?? {}
          const rule = deniedBy(found, part.name, input, cwd)
          if (!rule || uses.length >= MAX_DENIED) continue
          const use: DeniedUse = { tool: part.name, detail: (str(input.command) || str(input.file_path) || str(input.url) || str(input.emoji)).replace(/\s+/g, ' ').slice(0, 200), rule, blocked: false }
          uses.push(use)
          if (part.id) byId.set(part.id, use)
          changed = use
        }
        if (message.type === 'user' && part.type === 'tool_result' && part.is_error === true) {
          const use = byId.get(part.tool_use_id ?? '')
          if (use) {
            use.blocked = true
            changed = use
          }
        }
      }
      return changed
    },
  }
}

const SESSION_LINE = /^\s*\[session\]\s*(\{.*\})\s*$/
const BARE_SESSION_MARK = /^\s*\[session\]\s*$/
const HERDR_JSON = /\{"error":\{.*\}$/
const HERDR_TIMEOUT = /^spawnSync \S*herdr ETIMEDOUT$/

const herdrMessage = (json: string) => {
  try {
    const message = (JSON.parse(json) as { error?: { message?: unknown } }).error?.message
    return typeof message === 'string' ? message : null
  } catch {
    return null
  }
}

export const sessionProblem = (error: string) => {
  if (HERDR_TIMEOUT.test(error.trim())) return 'the machine did not answer in time'
  const json = error.match(HERDR_JSON)?.[0]
  const message = json ? herdrMessage(json) : null
  return message === null ? error : `${error.slice(0, error.length - (json?.length ?? 0))}${message}`
}

const sessionSummary = (json: string) => {
  try {
    const { name, machine, branch, base } = JSON.parse(json) as Record<string, unknown>
    if (typeof name !== 'string' || typeof machine !== 'string' || typeof branch !== 'string') return null
    return `→ Starts another Claude, **${name}**, on ${machine}: branch \`${branch}\`${typeof base === 'string' && base ? ` from \`${base}\`` : ''}`
  } catch {
    return null
  }
}

export const readableSessionLines = (text: string) =>
  text
    .split('\n')
    .filter((line) => !BARE_SESSION_MARK.test(line))
    .map((line) => {
      const json = line.match(SESSION_LINE)?.[1]
      return (json && sessionSummary(json)) ?? sessionProblem(line)
    })
    .join('\n')

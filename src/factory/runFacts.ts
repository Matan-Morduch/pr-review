export interface RunUsage {
  cost: number
  context: number | null
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

// The last answer's input is the whole conversation, so it says how full the session is.
export const usageOf = (before: RunUsage, message: Record<string, any>): RunUsage => {
  if (message.type === 'result') return { ...before, cost: Math.max(before.cost, count(message.total_cost_usd)) }
  const usage = message.type === 'assistant' ? message.message?.usage : null
  if (!usage) return before
  const context = count(usage.input_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens)
  return context > 0 ? { ...before, context } : before
}

const DOUBLE_WITHIN_MS = 10 * 60 * 1000

export const createDoubleCheck = (withinMs = DOUBLE_WITHIN_MS) => {
  const recent = new Map<string, number>()
  return (key: string, kind: string, prompt: string, now: number): boolean => {
    for (const [known, at] of recent) if (now - at > withinMs) recent.delete(known)
    const same = `${key}\u0000${kind}\u0000${prompt}`
    const double = recent.has(same)
    recent.set(same, now)
    return double
  }
}

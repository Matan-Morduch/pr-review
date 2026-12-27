// What `claude mcp list` says about one connection: "claude.ai Linear: https://… - ✔ Connected".
export type ToolState = 'connected' | 'login' | 'failed' | 'missing'

export interface ClaudeTools {
  linear: ToolState
  slack: ToolState
}

const LINE = /^(.+?): .* - (.+)$/
const stateOf = (said: string): ToolState => (/needs auth|not authenticated/i.test(said) ? 'login' : /^\W*connected/i.test(said) ? 'connected' : 'failed')
const BEST: ToolState[] = ['connected', 'login', 'failed', 'missing']

const stateIn = (listing: string, tool: string): ToolState => {
  const found = listing.split('\n').flatMap((line) => {
    const [, name = '', said = ''] = LINE.exec(line.trim()) ?? []
    return name.toLowerCase().includes(tool) ? [stateOf(said)] : []
  })
  return BEST.find((state) => found.includes(state)) ?? 'missing'
}

// Only the two states leave this function: a line can hold an address or a command with a key in it.
export const readClaudeTools = (listing: string): ClaudeTools => ({ linear: stateIn(listing, 'linear'), slack: stateIn(listing, 'slack') })

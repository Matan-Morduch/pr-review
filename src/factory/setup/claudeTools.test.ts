import { describe, expect, it } from 'vitest'
import { readClaudeTools } from './claudeTools'

const list = (...lines: string[]) => ['Checking MCP server health…', '', ...lines].join('\n')

describe('readClaudeTools', () => {
  it('reads what is connected, whatever the mark in front of it', () => {
    expect(readClaudeTools(list('claude.ai Linear: https://mcp.linear.app/mcp - ✔ Connected', 'slack: npx -y slack-mcp --key x - y - ✓ Connected'))).toEqual({ linear: 'connected', slack: 'connected' })
  })
  it('tells a missing sign-in from a server that does not start', () => {
    expect(readClaudeTools(list('linear: https://mcp.linear.app/mcp (HTTP) - ! Needs authentication', 'plugin:slack:slack: https://mcp.slack.com/mcp (HTTP) - ✗ Failed to connect'))).toEqual({ linear: 'login', slack: 'failed' })
  })
  it('one working connection is enough', () => {
    expect(readClaudeTools(list('slack-old: npx slack - ✗ Failed to connect', 'claude.ai Slack: https://mcp.slack.com/mcp - ✔ Connected')).slack).toBe('connected')
  })
  it('looks at the name, not at the address', () => {
    expect(readClaudeTools(list('notes: https://example.com/linear - ✔ Connected')).linear).toBe('missing')
  })
  it('an empty list has none', () => {
    expect(readClaudeTools('No MCP servers configured. Use `claude mcp add` to add a server.')).toEqual({ linear: 'missing', slack: 'missing' })
  })
})

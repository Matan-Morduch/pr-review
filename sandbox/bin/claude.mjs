import { appendFileSync, mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { changed } from './changes.mjs'
import { plugin } from './plugins.mjs'
import { answerTo, push } from './made-up.mjs'
import { log, readJson, setupFake, stdin } from './lib.mjs'

// answers.json: [{ match: "regex on the prompt", host: "only on this machine", text: "final answer", make: "order" | "place" | "review", push: {number, name, files}, tools: [{name, input} or {text}], delayMs, fail, opens, files, writes: {path, text} }] (opens, files, writes and $1: see changes.mjs)
const args = process.argv.slice(2)
if (args[0] === 'plugin') process.exit(plugin(args.slice(1)))
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: setupFake().claudeSignedOut !== true }))
  process.exit(0)
}
if (args[0] === 'auth' && args[1] === 'login') {
  const link = 'https://claude.ai/oauth/authorize?z-made-up'
  process.stdout.write(`Opening browser to sign in…\nIf the browser didn't open, visit:\n\x1b]8;;${link}\x07${link}\x1b]8;;\x07\nPaste code here if prompted > `)
  const code = await new Promise((resolve) => process.stdin.once('data', (chunk) => resolve(String(chunk).trim())))
  if (code !== 'made-up#state') {
    console.log("Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt.")
    process.exit(1)
  }
  process.exit(0)
}
if (args[0] === 'mcp' && args[1] === 'list') {
  const { tools = [], toolsMs = 300 } = setupFake()
  await new Promise((resolve) => setTimeout(resolve, toolsMs))
  console.log(tools.length > 0 ? ['Checking MCP server health…', '', ...tools].join('\n') : 'No MCP servers configured. Use `claude mcp add` to add a server.')
  process.exit(0)
}
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
if (!args.includes('-p')) {
  console.log(args[0] === '--version' ? '0.0.0 (sandbox)' : '')
  process.exit(0)
}
const prompt = stdin()
const sessionId = option('--session-id') ?? option('--resume') ?? 'sandbox'
const found = readJson('answers.json', []).find((entry) => (!entry.host || entry.host === process.env.PR_REVIEW_SANDBOX_HOST) && new RegExp(entry.match, 's').test(prompt))
const reply = found ?? { text: 'Sandbox Claude: nothing is set up for this question, so this is a made-up answer.' }
log({ to: 'claude', cwd: process.cwd(), ...(process.env.ANCHOR_E2E_DIR ? { e2eDir: process.env.ANCHOR_E2E_DIR } : {}), sessionId, args: args.filter((arg) => arg !== '-p'), prompt: prompt.slice(0, 20000), matched: found?.match ?? null })

// The folder as the shell names it: on a Mac /tmp is /private/tmp, and the seed names the session by /tmp.
const here = process.env.PWD && path.isAbsolute(process.env.PWD) && realpathSync(process.env.PWD) === process.cwd() ? process.env.PWD : process.cwd()
const folder = path.join(process.env.HOME, '.claude', 'projects', here.replace(/[^A-Za-z0-9]/g, '-'))
mkdirSync(folder, { recursive: true })
const keep = (entry) => appendFileSync(path.join(folder, `${sessionId}.jsonl`), `${JSON.stringify({ sessionId, cwd: here, timestamp: new Date().toISOString(), ...entry })}\n`)
const say = (message) => console.log(JSON.stringify(message))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

keep({ type: 'user', message: { role: 'user', content: prompt } })
say({ type: 'system', subtype: 'init', session_id: sessionId })
for (const tool of reply.tools ?? []) {
  await wait(reply.stepMs ?? 50)
  const message = { role: 'assistant', content: [tool.text ? { type: 'text', text: tool.text } : { type: 'tool_use', id: `t-${Math.random().toString(36).slice(2)}`, name: tool.name, input: tool.input ?? {} }] }
  say({ type: 'assistant', message })
  keep({ type: 'assistant', message })
}
await wait(reply.delayMs ?? 200)
const text = answerTo(changed(reply, prompt), prompt)
push(reply.push)
const usage = { input_tokens: 40_000, cache_read_input_tokens: 6_000, cache_creation_input_tokens: 0, output_tokens: 800 }
say({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }], usage } })
keep({ type: 'assistant', message: { role: 'assistant', model: option('--model'), content: [{ type: 'text', text }], usage } })
say({ type: 'result', subtype: reply.fail ? 'error' : 'success', is_error: Boolean(reply.fail), result: text, session_id: sessionId, total_cost_usd: reply.cost ?? 0.12, model_usage_since_last_result: { [option('--model') ?? 'claude']: { costUSD: reply.cost ?? 0.12 } }, usage, duration_ms: reply.delayMs ?? 200 })
process.exit(reply.fail ? 1 : 0)

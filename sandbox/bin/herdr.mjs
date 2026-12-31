import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { host, log, readJson, root } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const answer = (result) => console.log(JSON.stringify({ result }))
const state = readJson('herdr.json', {})
const agents = (state[host] ??= [])
const save = () => writeFileSync(path.join(root, 'herdr.json'), JSON.stringify(state, null, 1))
const [area, action, name] = args

if (area === 'status') console.log('status: running')
else if (area === 'agent' && action === 'list') answer({ agents })
else if (area === 'pane' && action === 'list') answer({ panes: [{ pane_id: `p-${option('--workspace') ?? '1'}`, workspace_id: option('--workspace') ?? '1' }] })
else if (area === 'pane' && action === 'read') console.log(agents.find((agent) => agent.pane_id === name)?.screen ?? 'auto mode on')
else if (area === 'pane' && action === 'process-info') answer({ process_info: { shell_pid: 1, foreground_processes: [] } })
else {
  log({ to: 'herdr', args })
  if (area === 'worktree' && action === 'create') {
    const target = option('--path')
    if (target) execFileSync('git', ['-C', option('--cwd'), 'worktree', 'add', '-B', option('--branch'), target, option('--base')], { stdio: 'ignore' })
    answer({ workspace: { workspace_id: `ws-${option('--label') ?? Date.now()}` } })
  } else if (area === 'agent' && action === 'start') {
    const label = (option('--pane') ?? '').replace(/^p-ws-/, '')
    agents.push({ name, agent: 'claude', agent_status: 'working', pane_id: option('--pane'), workspace_label: label, started_at: new Date().toISOString() })
    save()
    answer({ agent: { name } })
  } else if (area === 'agent' && (action === 'send-keys' || action === 'prompt')) {
    const agent = agents.find((entry) => entry.name === name)
    if (agent) agent.agent_status = action === 'prompt' ? 'working' : 'idle'
    save()
    answer({})
  } else answer({})
}

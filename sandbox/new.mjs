// A copy as the installer leaves it: no data yet, one clone on this machine, and a dev VM that can be added. Usage: node sandbox/new.mjs <sandbox folder>
// setup-fake.json says what is missing on a machine, by host: { "local": { "claudeSignedOut": true, "ghSignedOut": true, "ghCannotRead": true, "tools": ["claude.ai Slack: https://mcp.slack.com/mcp - ✔ Connected"], "toolsMs": 3000 } }
import { symlinkSync } from 'node:fs'
import path from 'node:path'
import { addedFile, DAY, HOUR, machineClones, newSandbox, REPO, sha } from './parts.mjs'

const { root, ago, save } = newSandbox(process.argv[2])
const pr = (number, title, head) => ({ repo: REPO, number, title, state: 'OPEN', base: 'master', head, sha: sha(`${REPO}#${number}`), createdAt: ago(2 * DAY), updatedAt: ago(3 * HOUR), files: [addedFile(`services/billing/part${number}.go`, ['package billing', '', 'var ready = true'])], checks: 'SUCCESS' })
save('world.json', {
  viewer: 'dana-dev',
  viewerName: 'Dana Developer',
  people: [],
  tickets: [{ id: 'ANCR-9501', title: 'Invoice list filter', state: 'In Progress', assignee: 'Dana Developer', createdAt: ago(4 * DAY), prs: [`${REPO}#14910`] }],
  prs: [pr(14910, 'Invoice list filter [ANCR-9501]', 'invoice-filter')],
})
save('setup-fake.json', { local: { tools: ['claude.ai Linear: https://mcp.linear.app/mcp - ✔ Connected', 'claude.ai Slack: https://mcp.slack.com/mcp - ! Needs authentication'] } })
machineClones(root, ['invoice-filter'], ['local', 'dev-vm'])
// The host `local` is the machine the server runs on, so both have one home.
symlinkSync('local', path.join(root, 'home', 'server'))

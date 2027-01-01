import { isOwnSecret, OWN_SECRETS, secretFrom } from '../src/lib/ownSecrets.ts'
import { allMachines } from './machines.ts'
import { HttpError } from './store.ts'
import { runRemoteNode } from './vm.ts'

const TIMEOUT_MS = 40_000

// The value comes on stdin with this script, never in a command. It is written once and never read back.
export const SAVE_SECRET_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const folder = path.join(os.homedir(), '.pr-review')
const file = path.join(folder, INPUT.file)
const temp = file + '.' + process.pid + '.tmp'
let result = { ok: false, there: false }
try {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!INPUT.replaces && fs.existsSync(file) && fs.statSync(file).size > 0) result = { ok: false, there: true }
  else {
    fs.writeFileSync(temp, INPUT.value + '\n', { mode: 0o600, flag: 'wx' })
    fs.renameSync(temp, file)
    result = { ok: true, there: false }
  }
} catch {}
try { fs.rmSync(temp, { force: true }) } catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
`

/** Puts a secret you typed into its own file on one machine. No answer, error or log holds it. */
export const saveOwnSecret = async (body: Record<string, unknown>): Promise<{ ok: true }> => {
  if (!isOwnSecret(body.kind)) throw new HttpError(400, 'Unknown secret')
  const { file, replaces, wrong } = OWN_SECRETS[body.kind]
  const value = secretFrom(body.kind, body.value)
  if (!value) throw new HttpError(400, wrong)
  const machine = (await allMachines()).find((one) => one.id === body.machine || one.name === body.machine)
  if (!machine) throw new HttpError(404, 'This machine is not in Settings › Connections')
  // The reason of a failure could repeat what was sent, so it is not passed on.
  const saved = await runRemoteNode<{ ok: boolean; there: boolean }>(SAVE_SECRET_SCRIPT, { file, replaces, value }, machine.host, TIMEOUT_MS).catch(() => null)
  if (saved?.there) throw new HttpError(409, `${machine.name} has one already, and the app does not replace it`)
  if (!saved?.ok) throw new HttpError(502, `It could not be saved on ${machine.name}. Check that the machine answers, then try again.`)
  return { ok: true }
}

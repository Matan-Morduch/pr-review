// What the first setup needs from the "own copy" work on machines (server/vm.ts, server/machines.ts) until that is merged.
// Then: `machineName` is the name of the default machine, `foundRepo` is `repoRoot`, and the page sends Change to PUT /api/machines/repo-folder (REPO_FOLDER_PATH in src/factory/setup/ComputerStep.tsx).
import { HttpError } from './store.ts'
import { repoRoot, runRemoteNode, SSH_HOST } from './vm.ts'

let chosen: string | null = null

export const machineName = (): string => process.env.PR_REVIEW_MACHINE_NAME ?? SSH_HOST

export const foundRepo = async (repo: string): Promise<string | null> => chosen ?? (await repoRoot(repo, SSH_HOST)).root

const IS_CLONE = String.raw`
const os = require('os'), path = require('path')
const { execFileSync } = require('child_process')
const folder = path.resolve(os.homedir(), INPUT.folder.replace(/^~(?=\/|$)/, os.homedir()))
let origin = ''
try { origin = execFileSync('git', ['-C', folder, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ folder, isClone: origin.toLowerCase().replace(/\.git$/, '').endsWith(INPUT.repo.toLowerCase()) }))
`

export const chooseRepoFolder = async (repo: string, folder: unknown): Promise<{ folder: string | null }> => {
  if (folder === null) return { folder: (chosen = null) }
  if (typeof folder !== 'string' || folder.trim() === '') throw new HttpError(400, 'Type the folder of the code')
  const found = await runRemoteNode<{ folder: string; isClone: boolean }>(IS_CLONE, { repo, folder: folder.trim() }, SSH_HOST)
  if (!found.isClone) throw new HttpError(400, `${folder.trim()} is not a clone of ${repo}`)
  return { folder: (chosen = found.folder) }
}

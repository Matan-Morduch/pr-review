import type { SignInKind } from '../../lib/signIn.ts'
import { LOCAL_HOST } from '../../lib/sshCommand.ts'

// Where this copy of the app runs, and what its default machine has.
export interface AppPlace {
  // 'mac' and 'vm': the app and the default machine are the same computer. 'apart': the app runs on another one, `appOn`.
  kind: 'mac' | 'vm' | 'apart'
  machine: string
  appOn: string
}

export interface ComputerFacts {
  gh: { installed: boolean; signedIn: boolean; login: string | null; name: string | null; canRead: boolean }
  claude: { installed: boolean; signedIn: boolean }
  repo: string
  // Where the app found the code. When the chosen folder does not hold it, that is another one.
  repoFolder: string | null
  chosenFolder: string | null
  home: string
  // Spec Kit's bug skills that are not there yet.
  missingSkills: string[]
}

const THIS_MAC = 'This Mac'

export const placeOfApp = ({ host, name, appOn }: { host: string; name: string; appOn: string }): AppPlace => {
  if (host !== LOCAL_HOST) return { kind: 'apart', machine: name, appOn }
  return { kind: name === THIS_MAC ? 'mac' : 'vm', machine: name, appOn: name }
}

// You sit at your Mac: what must be typed on another machine goes there over ssh, in the same kind of shell the app uses.
export const typedAt = (place: AppPlace, command: string): string => (place.kind === 'mac' ? command : `ssh -t ${place.machine} "bash -lc '${command}'"`)

export const shortFolder = (folder: string, home: string): string => (home && folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder)

export interface Fix {
  text: string
  command: string | null
  // Solved by signing in on the page.
  signIn?: SignInKind
}

export interface ComputerRow {
  id: 'github' | 'claude' | 'repo' | 'place'
  name: string
  text: string
  fix: Fix | null
  // What Continue waits for.
  waits: string
}

const on = (place: AppPlace) => (place.kind === 'mac' ? 'this Mac' : place.machine)

const githubFix = ({ gh, repo }: ComputerFacts, place: AppPlace): Fix | null => {
  if (!gh.installed) return { text: `The GitHub command line tool (gh) is not on ${on(place)}. Install it with this, then check again.`, command: typedAt(place, place.kind === 'mac' ? 'brew install gh' : 'sudo apt install gh') }
  if (!gh.signedIn) return { text: `GitHub is not signed in on ${on(place)}.`, command: null, signIn: 'github' }
  if (!gh.login) return { text: 'GitHub did not accept the sign-in, or it does not answer. Sign in again.', command: null, signIn: 'github' }
  if (!gh.canRead) return { text: `${gh.login} cannot read ${repo}. Ask the owner of the repo for access, or sign in with another account.`, command: null, signIn: 'github' }
  return null
}

const claudeFix = ({ claude }: ComputerFacts, place: AppPlace): Fix | null => {
  if (!claude.installed) return { text: `Claude Code is not on ${on(place)}. Install it with this, run claude once to sign in, then check again.`, command: typedAt(place, 'curl -fsSL https://claude.ai/install.sh | bash') }
  return claude.signedIn ? null : { text: `Claude Code is not signed in on ${on(place)}. Run this in a terminal, sign in, then check again.`, command: typedAt(place, 'claude') }
}

const wrongFolder = ({ chosenFolder, repoFolder, home }: ComputerFacts): string | null => (chosenFolder && chosenFolder.replace(/^~(?=\/)/, home) !== repoFolder ? chosenFolder : null)

const repoFix = (facts: ComputerFacts, place: AppPlace): Fix | null => {
  const { repo, repoFolder } = facts
  const wrong = wrongFolder(facts)
  if (wrong) return { text: `${shortFolder(wrong, facts.home)} is not a clone of ${repo}. Press Change and type the right folder, or leave it empty to let the app look for it.`, command: null }
  return repoFolder ? null : { text: `The app did not find ${repo} on ${on(place)}. Do you have it already? Press Change and type its folder. If not, this gets it.`, command: typedAt(place, `gh repo clone ${repo} ~/${repo.split('/')[1]}`) }
}

const placeText = (place: AppPlace): string => {
  if (place.kind === 'mac') return 'This Mac. Work pauses while it sleeps and goes on when it wakes.'
  if (place.kind === 'vm') return `${place.machine}, day and night. Your Mac can sleep.`
  return `The app runs on ${place.appOn}, and Claude works on ${place.machine}. Your Mac can sleep.`
}

export const computerRows = (facts: ComputerFacts, place: AppPlace): ComputerRow[] => [
  { id: 'github', name: 'GitHub', text: facts.gh.canRead && facts.gh.login ? `Signed in as ${facts.gh.login}. Can read ${facts.repo}.` : 'Your pull requests, reviews and merges.', fix: githubFix(facts, place), waits: 'GitHub is ready' },
  { id: 'claude', name: 'Claude Code', text: claudeFix(facts, place) ? 'Reviews use your own Claude account and plan.' : 'Signed in with your own account. Reviews use your plan.', fix: claudeFix(facts, place), waits: 'Claude Code is signed in' },
  { id: 'repo', name: 'Repo folder', text: facts.repoFolder && !wrongFolder(facts) ? `${shortFolder(facts.repoFolder, facts.home)} · Claude works in its own copies, never in this folder.` : 'The code Claude reads and works on.', fix: repoFix(facts, place), waits: 'the repo folder is found' },
  { id: 'place', name: 'Runs on', text: placeText(place), fix: null, waits: '' },
]

export type SkillsState = 'there' | 'missing' | 'failed'

const SKILLS_NOTE: Record<SkillsState, (place: AppPlace) => string> = {
  there: () => 'Claude uses them for every bug it fixes.',
  missing: (place) => `When you go on, the app adds them to ~/.claude/skills on ${on(place)}. It changes nothing that is there.`,
  failed: (place) => `They belong in ~/.claude/skills on ${on(place)}.`,
}
export const bugSkillsText = (state: SkillsState, place: AppPlace): string => `Spec Kit’s three steps for a bug: assess, fix, test. ${SKILLS_NOTE[state](place)}`

export const waitingFor = (rows: readonly ComputerRow[]): string | null => {
  const open = rows.filter((row) => row.fix)
  return open.length === 0 ? null : open.length === 1 ? `Continue opens once ${open[0].waits}` : `Continue opens once these ${open.length} things are ready`
}

export const headline = (rows: readonly ComputerRow[], place: AppPlace): string => {
  const open = rows.filter((row) => row.fix).length
  const checked = `The app checked ${on(place)}.`
  if (open > 0) return `${checked} ${open === 1 ? 'One thing needs' : `${open} things need`} you.`
  return `${checked} Everything it needs is ${place.kind === 'mac' ? 'here' : 'there'}.`
}

export const firstName = (name: string | null): string | null => name?.trim().split(/\s+/)[0] || null

export interface SleepCase {
  id: 'mac-mac' | 'mac-vm' | 'vm'
  name: string
  text: string
  says: string
  isGood: boolean
}

export const SLEEP: SleepCase[] = [
  { id: 'mac-mac', name: 'App on the Mac, Claude on the Mac', text: 'Everything pauses.', says: 'Pauses', isGood: false },
  { id: 'mac-vm', name: 'App on the Mac, Claude on a VM', text: 'The run in progress finishes. The next one waits for the Mac.', says: 'Partly', isGood: false },
  { id: 'vm', name: 'App on a VM', text: 'Everything goes on: reviews, new orders and merges.', says: 'Goes on', isGood: true },
]

export const sleepCaseOf = (place: AppPlace, otherMachines: number): SleepCase['id'] => (place.kind !== 'mac' ? 'vm' : otherMachines > 0 ? 'mac-vm' : 'mac-mac')

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript-api'
import { expect, it, vi } from 'vitest'

// It reads every source file, which is slow on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

// Nobody who uses the app needs a terminal: what has to be done is a button or a text box on the page.
// Every text in src and server that a person could read is searched for words that send them to one.
const root = path.resolve(import.meta.dirname, '..')
const SENDS_AWAY = [
  /\bterminals?\b/i,
  /\bcommand line\b/i,
  /\b(copy|paste|type) (this|the) command\b|\bcopy command\b/i,
  /\brun (this|it) (in|there)\b/i,
  /\brun:? ?`?(gh|gcloud|claude|git|npm|npx|yarn|zsh|bash|ssh|brew|herdr|cd|sudo|make|node|curl|\.\/)[ `]/i,
  /\b(gh|gcloud|claude) auth login\b/i,
  /claude --resume|herdr agent attach|\btype \/mcp\b/i,
]
// A text that is a command, also one put together in code: `ssh ${host} ${command}`, or `./install move` in the middle of a sentence.
const A_COMMAND = /^\W?(ssh|scp|rsync|cat|gh|gcloud|claude|git|npm|npx|yarn|brew|sudo|apt|curl|herdr|zsh|bash|make|chmod|mkdir|cp|mv|rm|umask) (?!(is|not|a|cannot|timed|installed)\b|\w+ fails)(?=[-~./$"'…\w])|(^|\s)\.\/[a-z][\w-]*( [a-z]|$)/

// Every exception with its reason. An entry that fits nothing any more fails too, so the list stays short.
const TO_CLAUDE = 'words for Claude, which runs the command itself'
const INSTALLS = 'puts a program or the code on your computer, once, before the app can work there'
const CLAUDE_LOGIN = 'claude auth login reads the code only from a keyboard, as far as its documentation says'
const RUNS_IT = 'the app runs it itself'
const ALLOWED: { file: string; text: RegExp; why: string }[] = [
  { file: 'src/factory/review/preReview.ts', text: /First run `git status`/, why: TO_CLAUDE },
  { file: 'src/hub/featureE2e.ts', text: /never run gh secret|gh run list|CI lane:/i, why: TO_CLAUDE },
  { file: 'src/hub/mergeDecision.ts', text: /Stop only when the resolution/, why: TO_CLAUDE },
  { file: 'src/hub/mergeDecisions.ts', text: /run `git add` for every resolved file/, why: TO_CLAUDE },
  { file: 'src/hub/orchestrator.ts', text: /never ask … to use a terminal/, why: 'forbids Claude to send you to a terminal' },
  { file: 'src/hub/prompts.ts', text: /Run `git (rebase|fetch)/, why: TO_CLAUDE },
  { file: 'src/review/prompts.ts', text: /`git (diff|status)/, why: TO_CLAUDE },
  { file: 'src/work/prompts.ts', text: /not your terminal/, why: TO_CLAUDE },
  { file: 'src/work/runAsYou.ts', text: /never ask … to use a terminal/, why: 'forbids Claude to send you to a terminal' },
  { file: 'src/factory/setup/computer.ts', text: /Claude Code is not signed in on …\. Run this in a terminal|Claude Code is not on …\. Install it with this, run claude once/, why: CLAUDE_LOGIN },
  { file: 'server/vm.ts', text: /Run claude on that machine/, why: CLAUDE_LOGIN },
  { file: 'src/factory/setup/computer.ts', text: /The GitHub command line tool \(gh\) is not on|^(ssh -t …|brew install gh$|sudo apt install gh$|curl -fsSL https:\/\/claude\.ai\/install\.sh|gh repo clone …)/, why: INSTALLS },
  { file: 'src/factory/setup/MachinesStep.tsx', text: /^\.\/install move$/, why: 'the app cannot move itself: it stops here and starts there, and only the installer outside of it can bring it back when that fails' },
  { file: 'src/factory/setup/MachinesStep.tsx', text: /^ssh …$/, why: 'the address of a machine' },
  { file: 'src/factory/settings/Machines.tsx', text: /^ssh …$/, why: 'the address of a machine' },
  { file: 'src/factory/shell/commands.ts', text: /^ssh investigations load$/, why: 'words the search finds the page by' },
  { file: 'src/lib/runPolicy.ts', text: /^(git|gh|yarn|npm|npx) /, why: 'rules for what Claude may run' },
  { file: 'src/lib/runPolicyCheck.ts', text: /^curl to …/, why: 'rules for what Claude may run' },
  { file: 'server/signIn.ts', text: /^gh auth login|^if \[ -x .*gcloud auth login/, why: RUNS_IT },
]

const sources = (folder: string): string[] =>
  readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : []
  })

const withoutComments = (text: string) => text.replace(/^\s*\/\/.*$/gm, '')

const textsOf = (file: string): string[] => {
  const source = ts.createSourceFile(file, readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) found.push(node.text)
    // The holes of a template stay as an ellipsis, so words on both sides are read together.
    else if (ts.isTemplateExpression(node)) found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('…'))
    ts.forEachChild(node, visit)
  }
  visit(source)
  // One word is a name in the code, not a sentence.
  return found.map(withoutComments).filter((text) => /\S\s+\S/.test(text))
}

const linesThatSendAway = (text: string) => text.split('\n').filter((line) => SENDS_AWAY.some((pattern) => pattern.test(line)))
// The server runs commands itself, so there only the words count. In src a command is there to be read by somebody.
const linesOf = (file: string, text: string) => text.split('\n').filter((line) => linesThatSendAway(line).length > 0 || (file.startsWith('src/') && A_COMMAND.test(line.trim())))

it('no text of the app sends a person to a terminal', () => {
  const used = new Set<number>()
  const wrong = [...sources('src'), ...sources('server')].flatMap((file) =>
    textsOf(file).flatMap((text) =>
      linesOf(file, text).flatMap((line) => {
        const at = ALLOWED.findIndex((entry) => entry.file === file && entry.text.test(line))
        if (at < 0) return [`${file}: ${line.trim().slice(0, 200)}`]
        used.add(at)
        return []
      }),
    ),
  )
  expect(wrong).toEqual([])
  expect(ALLOWED.filter((_entry, at) => !used.has(at)).map((entry) => `${entry.file} ${entry.text}`)).toEqual([])
})

it('finds the sentences it is there for', () => {
  const old = ['See where it stopped in its terminal.', 'Run gh auth login on that machine.', 'Copy the command', 'Run: cd /x && yarn install', 'Run this in a terminal, type /mcp', 'On homebox, run: herdr agent attach s12']
  expect(old.filter((text) => linesThatSendAway(text).length === 0)).toEqual([])
  expect(['Claude wants to run this command:', 'Run it', 'Start the run again'].flatMap(linesThatSendAway)).toEqual([])
})

it('finds a command that is put together in code', () => {
  const built = ['cat …', 'ssh … …', '… | ssh … …\nssh dev-vm …', 'umask 077; mkdir -p … && cat > …', './install move', 'To move it: ./install move', 'brew install gh']
  expect(built.filter((text) => linesOf('src/x.ts', text).length === 0)).toEqual([])
  expect(['git fetch fails in …', 'yarn is installed', 'make a ticket', 'gh cannot push to …'].flatMap((text) => linesOf('src/x.ts', text))).toEqual([])
})

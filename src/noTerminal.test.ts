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

// Every exception with its reason. An entry that fits nothing any more fails too, so the list stays short.
const TO_CLAUDE = 'words for Claude, which runs the command itself'
const SIGN_IN = 'signing in is not on the page yet'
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
  { file: 'src/components/VmBanner.tsx', text: /gcloud auth login|in a terminal|Copy command/, why: SIGN_IN },
  { file: 'src/factory/setup/ConnectStep.tsx', text: /type \/mcp/, why: SIGN_IN },
  { file: 'src/factory/setup/computer.ts', text: /gh auth login|in a terminal|run claude once/, why: SIGN_IN },
  { file: 'server/machines.ts', text: /gcloud auth login/, why: SIGN_IN },
  { file: 'server/store.ts', text: /gh auth login/, why: SIGN_IN },
  { file: 'server/vm.ts', text: /gh auth login|Run claude on that machine/, why: SIGN_IN },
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

it('no text of the app sends a person to a terminal', () => {
  const used = new Set<number>()
  const wrong = [...sources('src'), ...sources('server')].flatMap((file) =>
    textsOf(file).flatMap((text) =>
      linesThatSendAway(text).flatMap((line) => {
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

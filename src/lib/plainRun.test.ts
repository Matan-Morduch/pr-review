import { describe, expect, it } from 'vitest'
import { activityWords, jsonWords, plainAnswer, plainTool, splitHanded, withoutMarks } from './plainRun'

describe('what Claude is doing, in words', () => {
  it('names a shell command by what it does, past the folder change and settings before it', () => {
    expect(plainTool('Bash cd /home/me/wt/7 && git diff origin/master...HEAD --stat')).toBe('Looking at the git history')
    expect(plainTool('Bash CI=1 timeout 300 npx vitest run src/a.test.ts 2>&1 | tail -5')).toBe('Running the tests')
    expect(plainTool('Bash git -C /repo push origin HEAD')).toBe('Pushing the branch')
    expect(plainTool('Bash gh pr create --draft --title x')).toBe('Writing the pull request')
    expect(plainTool('Bash rg -n "returnInvoice" services')).toBe('Searching the code')
    expect(plainTool('Bash ./scripts/odd-thing --now')).toBe('Running a command')
    expect(plainTool('Bash cd /a')).toBe('Running a command')
  })

  it('names the other tools, with the file where there is one', () => {
    expect(plainTool('Read /home/me/wt/7/services/billing/return.go')).toBe('Reading return.go')
    expect(plainTool('Edit services/billing/return.go')).toBe('Changing return.go')
    expect(plainTool('mcp__linear__save_issue')).toBe('Using Linear')
    expect(plainTool('mcp__claude_ai_Google_Drive__search_files x')).toBe('Using Google Drive')
    expect(plainTool('SomethingNew {"a":1}')).toBe('Working')
  })

  it('shows the last words of a message, never its closing JSON or a marker', () => {
    expect(activityWords({ t: 'text', text: 'Found it.\n[step:cause] The fee rounds twice\n' })).toBe('The fee rounds twice')
    expect(activityWords({ t: 'text', text: 'All green.\n{"fixed": true}' })).toBe('All green.')
    expect(activityWords({ t: 'text', text: '{"fixed": true}' })).toBe('Writing its answer')
    expect(activityWords({ t: 'tool', text: 'Grep fee' })).toBe('Searching the code')
  })
})

describe('an answer that ends with JSON for the app', () => {
  it('splits it off, also nested, fenced on one line, or alone', () => {
    expect(splitHanded('Done.\n{"replies": [{"id": 1, "text": "Wrapped {it}"}]}')).toEqual({ text: 'Done.', handed: { replies: [{ id: 1, text: 'Wrapped {it}' }] } })
    expect(splitHanded('Done.\n```json\n{"a": 1}\n```')).toEqual({ text: 'Done.', handed: { a: 1 } })
    expect(splitHanded('{\n  "a": {\n    "b": 1\n  }\n}')).toEqual({ text: '', handed: { a: { b: 1 } } })
  })

  it('leaves text, code and a JSON example alone', () => {
    for (const text of ['No JSON here.', 'func a() {\n  return\n}', 'Use this config:\n```json\n{\n  "a": 1\n}\n```', 'The set {"a": 1}', 'Broken\n{"a": }']) expect(splitHanded(text)).toEqual({ text, handed: null })
  })

  it('loses the progress markers, and keeps which slice a line is about', () => {
    expect(withoutMarks('[step:cause] It rounds\n[slice:S1] pr 7')).toBe('It rounds\nPart 1: pr 7')
  })

  it('reads as a list of words', () => {
    expect(jsonWords({ area: 'backend', sure: true, prUrl: '', moved: ['SHOP-2 -> Done'], replies: [{ id: 1, status: 'done', text: 'Wrapped\nit' }], empty: [] })).toBe(
      ['- **Area:** backend', '- **Sure:** yes', '- **Moved:**', '  - SHOP-2 -> Done', '- **Replies:**', '  - **Id:** 1', '    - **Status:** done', '    - **Text:** Wrapped it'].join('\n'),
    )
    expect(plainAnswer('Done.\n{"a": 1}')).toBe('Done.')
    expect(plainAnswer('{"notDone": "the flag"}')).toBe('- **Not done:** the flag')
    expect(plainAnswer('{}')).toBe('Nothing to report.')
  })
})

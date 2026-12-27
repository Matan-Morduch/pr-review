import { caseLineRule } from './previewTest'
import { untrusted } from '../lib/untrusted'
import { ownerName } from '../lib/owner'

export interface PromptParts {
  limits: string
  shape: string
  writing: string
  media: (dir: string) => string
}

const ENDING = (shape: string) => `Finish with one line of JSON and nothing after it:\n${shape}`

// The dev test answer, plus the case each bug belongs to and whether the preview could be reached at all.
// A failed case says whether it is a bug or a setup problem.
export const previewShape = (devtestShape: string): string =>
  devtestShape
    .replace('"bugs": [{"title"', '"reachable": true | false, "bugs": [{"case": "TC-002, the case that found it", "title"')
    .replace('"passed": true, "note"', '"passed": true, "kind": "for a failure only: \\"bug\\", or \\"setup\\" when the environment kept you from testing it", "note"')

const SETUP_RULE =
  'A case you could not test because of the environment, not because of the product, is a setup problem, never a bug: no Backoffice token on this machine, a feature flag the demo script could not open, a login that failed, demo down, or a backend change this pull request needs that is not on demo yet. Write "[case-setup:TC-001] what is missing, one line" for it, and in "cases" give it "passed": false, "kind": "setup" and a note that says what is missing and what would fix it; leave it out of "bugs". Never call a setup problem a product bug.'

// Only local Playwright: the preview is tested from this machine, and nothing goes to CI.
const localRule = (input: Record<string, string>): string =>
  [
    `Run Playwright locally on this machine only, never in CI: no lane, no workflow run, no push to playwright-e2e and no pull request there, whatever the skill says about CI. Work in your own worktree of playwright-e2e at ~/pr-review-work/preview/pr-${input.number}, made once from origin/main of a playwright-e2e clone on this machine (\`cd <clone> && git fetch origin && git worktree add --detach <dir> origin/main\`; git writes such as commit and push are blocked for this run) and reused on a retest; it needs no branch of its own.`,
    `Run it with the env BASE_URL=${input.url} and API_URL unset, so the frontend is the preview and the backend is demo. playwright.config.ts and tests/helpers/auth.ts on main read BASE_URL.`,
    'Write every spec so it follows BASE_URL: sign in through tests/helpers/auth and navigate with relative paths, never with a hardcoded demo URL.',
    'When the preview does not load at all from here, stop: answer "reachable": false and say so in "setup".',
  ].join(' ')

export const previewTestPrompt = (ticket: string, input: Record<string, string>, parts: PromptParts): string =>
  [
    `Dev test pull request #${input.number} (${input.pr}, branch ${input.branch}, head commit ${input.sha}) of ticket ${input.prTicket || ticket} on its own preview, with the dev-test skill. ${ownerName()} reads the code after this test, so say plainly what works and what does not.`,
    [
      'These rules replace what the skill says:',
      `- The target is the preview ${input.url}, not demo. Only the frontend comes from the preview; the backend is demo's (leave API_URL unset), so demo accounts and the demo script work as usual.`,
      `- The scope is only what THIS pull request changes: read it with \`gh pr diff ${input.number}\` and its description. Pull requests are often stacked ("F1 of 12"); each one is tested on its own preview, so do not test what other pull requests of the stack change.`,
      `- Read the Linear ticket ${input.prTicket || ticket} and what it asks for. Each requirement that this pull request is meant to deliver gets a case of its own; one that is missing or works differently is a bug. A requirement that another pull request of the ticket delivers is not tested here.`,
      '- No plan approval gate: start right away. The case list you write is the plan.',
      '- The first case, TC-001, is always: find the feature flag this pull request checks in its diff, and make sure it is ON for the demo business the test creates or uses (the demo script: flag-status, then open-flag for that one vendor). When the diff has no flag, TC-001 says so and passes; when the demo script cannot open it (no Backoffice token, a flag with no record), TC-001 is a setup problem.',
    ].join('\n'),
    caseLineRule(input.only || input.also ? '; keep the ids given below for those cases' : ''),
    SETUP_RULE,
    ...(input.only && input.reason === 'setup'
      ? [`This is a retest of cases that could not be tested because of a setup problem; ${ownerName()} fixed what was missing. Run only these cases again, reusing your specs from before in the same worktree, and list in the case lines exactly these:\n${input.only}`]
      : input.only
      ? [`This is a retest after a fix was pushed and the preview now runs ${input.sha}. Run only these cases again, the fixed ones and the passing ones on the same screens, reusing your specs from before in the same worktree:\n${input.only}\nOf the passing ones, run only those on the same screen as a fixed one; list in the case lines exactly the ones you run.`]
      : []),
    ...(input.also && !input.only ? [`${ownerName()} added these cases to the list; test them too, with these ids:\n${input.also}`] : []),
    ...(input.skip ? [`${ownerName()} removed these cases from the list; do not test them: ${input.skip}`] : []),
    localRule(input),
    'Study every failure: reproduce it by hand before calling it a product bug. A failure caused by your own test is not a bug: fix the test and run it again.',
    `Do not fix the product code, do not create Linear tickets and do not write in Slack: ${ownerName()} decides per bug in the app, and a fix goes to this pull request from there.`,
    parts.media(input.mediaDir ?? '~/pr-review-media/run'),
    `Every case, passed or failed, gets at least one screenshot of the final state of the screen that proves it, so ${ownerName()} sees each change was built right: the tooltip or menu open, the disabled control visible, the new text on screen. Take it of the full page, or of the element when that shows it better. Its file name starts with its case id in lower case, such as tc-002-badge-tooltip.png, and you list it in "media" of that case with a one-line caption of what it shows. A failed case also keeps its video and the pictures of its bug.`,
    `The pictures come from your local Playwright output (the screenshots, videos and traces in test-results): copy the ones that show each case and each bug into ${input.mediaDir ?? '~/pr-review-media/run'}; the app takes that folder from this machine when you finish.`,
    `The app shows your JSON as the list, so before the JSON write at most three short lines. Every case of your list appears in "cases", and every bug names its case in "case". ${parts.writing}`,
    parts.limits,
    ENDING(previewShape(parts.shape)),
  ].join('\n\n')

// Two videos of a finished test. It goes on in the session of that test, which knows the accounts, the screens and the selectors.
export const previewVideoPrompt = (ticket: string, input: Record<string, string>, parts: Pick<PromptParts, 'limits'>): string => {
  const dir = input.mediaDir ?? '~/pr-review-media/run'
  return [
    `Record two short videos of pull request #${input.number} (${input.pr}, "${input.title}", head commit ${input.sha}, ticket ${input.prTicket || ticket}) on its preview ${input.url}. A voice reads your text over them. ${ownerName()} watches them before reading the code, so they must show the whole change as a user sees it. This is not a new test: do not write a case list or a test report.`,
    `Its test on the preview is finished. The cases:\n${input.cases ?? ''}`,
    [
      'The two videos:',
      `1. ${dir}/flag-on.mp4, kind "new": the feature with its flag ON. Walk the whole flow in the order a real user meets it, and show everything new this pull request adds, on every screen it changes: each new button, menu item, window, message and state. Do the real actions and show their result. When the flow has two sides, such as the provider and the client, show both.`,
      `2. ${dir}/flag-off.mp4, kind "off": the same account, the same screens and the same data with the flag OFF. Show that nothing new appears and that what was there before still works: open the same menus and do one or two of the old actions. Say on each screen what must not be there and that it is not.`,
      `When the diff (\`gh pr diff ${input.number}\`) reads no feature flag, make only the first and say so in "note".`,
    ].join('\n'),
    [
      'How to record:',
      `- Work in the worktree of the test, ~/pr-review-work/preview/pr-${input.number} (make it as the test does when it is gone: a detached worktree of playwright-e2e from origin/main). Write one Playwright spec for each video and run it locally, with BASE_URL=${input.url} and API_URL unset, one worker, no retries, and a test timeout of 10 minutes. Never in CI.`,
      `- The recorder is ${input.videoTool ?? '~/.pr-review/preview-video.cjs'}. Load it with require (or createRequire): const { tell, setFlag } = require('…').`,
      "- await tell({ page, out, title, subtitle, flag, beats }) records one video. title: a few words on what the video shows. subtitle: the pull request number. beats: a list of { say, do, page }. say is the sentence the voice reads and the caption shows, at most 220 characters. do is an async function that gets { page, click, type, to, wait, zoom }: click(locator) and type(locator, text) move a visible pointer there first, to(locator) only points, zoom(locator, 1.5) moves the camera closer and zoom() moves it back. page in a beat is another page, for the other side of the flow. A beat lasts as long as its sentence, so do not add waits for the voice.",
      '- Use test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 }), and the same for each context you open yourself, so the text is sharp.',
      '- Sign in, close banners and make the data before you call tell: only the feature itself is on the video. Start each video on the screen where the feature lives.',
      "- The flag: const flag = await setFlag(page.context(), 'FLAG_KEY', true or false) before you sign in, on every context you use, and pass it to tell. It changes only what this browser is told, so nobody else on demo sees it; never open or close the flag itself for the videos. It works for a flag the frontend reads. A flag of the backend that the feature needs stays open for the test vendor as the test left it.",
      '- Check with expect inside the beats what each sentence claims, also what must NOT be there. A sentence that is not true on the screen must stop the recording. Watch for errors on the page too.',
      '- Use the accounts of the test. Give people and businesses on screen names that read well.',
    ].join('\n'),
    'The spoken text: plain short English for a person who does not know the code, one idea in each sentence, what the user does and what they see. No case ids, component names, flag keys or selectors. Eight to sixteen beats, 60 to 150 seconds for the first video, 40 to 90 for the second. The first sentence says what the feature is for.',
    `Look at your own videos before you finish: take a few frames of each (ffmpeg -ss … -frames:v 1, into your worktree, not into ${dir}) and read them. Record again when a screen is still loading, a window covers what you talk about, or a sentence and the picture do not match. Leave only the finished .mp4 files in ${dir}.`,
    'When something is broken, above all in the second video, do not hide it: say it in "problem" of that video in one plain sentence, and show it. Do not fix product code, create tickets or write in Slack.',
    ...(input.voice === 'no' ? ['The voice could not be installed on this machine, so the videos have captions only. Say so in "note".'] : []),
    parts.limits,
    ENDING('{"videos": [{"kind": "new" | "off", "file": "flag-on.mp4", "title": "what it shows, one line", "seconds": 90, "problem": "what is broken in it, one sentence, or empty"}], "note": "only what the reader must know, such as no flag in this pull request, or why a video is missing; or empty"}'),
  ].join('\n\n')
}

export const previewFixPrompt = (ticket: string, input: Record<string, string>, parts: Pick<PromptParts, 'limits'>): string =>
  [
    `Fix one bug that the dev test found on the preview of pull request #${input.number} (${input.pr}). ${ownerName()} clicked "Fix it in this PR" for case ${input.case}: ${input.title}`,
    untrusted('the dev test report of this bug', input.bug ?? ''),
    [
      `Work on the pull request's own branch ${input.branch}, never on a new branch and never in another checkout:`,
      `1. \`git fetch origin ${input.branch}\`, then make or reuse your own worktree at ~/pr-review-work/preview-fix/pr-${input.number}, detached at origin/${input.branch} (\`git worktree add --detach <dir> origin/${input.branch}\`; when it exists, check it is clean and move it to origin/${input.branch}). Never touch the worktree or checkout another session works in.`,
      `2. Follow the repository rules (AGENTS.md, RULES.md and the AGENTS.md of the area): a failing test first, then the fix, then run the affected tests with broad patterns, and lint.`,
      `3. One commit for this bug, in the repository's format \`{type}({package}): [${input.prTicket || ticket}] summary\`. Never pass --no-verify or skip a hook; when a hook fails, fix the cause.`,
      `4. Push only with \`node ${input.pushTool}\`. It pushes your HEAD to ${input.branch} as a fast-forward and nothing else; plain git push is blocked for this run. When it says the branch moved, rebase on origin/${input.branch} and run it again.`,
    ].join('\n'),
    'No new pull request, no Linear ticket, no Slack message. Never merge and never mark the pull request ready.',
    parts.limits,
    ENDING('{"pushed": true | false, "commit": "the full sha of your commit on the branch", "summary": "what was wrong and what you changed, two plain sentences", "tested": "what you ran", "worktree": "absolute path"}'),
  ].join('\n\n')

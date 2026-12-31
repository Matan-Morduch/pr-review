import { stepRule } from './agentSteps'
import { inPlainWords } from './failureWords'
import { isEscalation, MAX_ROLLOUT_TRIES, ROLLOUT_RETRY_MS, rolloutTriesOf, waitsForRollout, type ProjectSettings } from './automation'

export { waitsForRollout }
import { parseDevtest, scoreLine, ticketRequest } from './devtest'
import { isHeld } from './holds'
import type { ActionId } from '../factory/autopilot'
import { parseFound } from './improvements'
import { untrusted, UNTRUSTED_RULE } from '../lib/untrusted'
import { e2ePrompt, e2eSummary, isE2eKind } from './featureE2e'
import { previewFixPrompt, previewTestPrompt, previewVideoPrompt } from './previewPrompts'
import { previewLaneOf } from './previewTest'
import { ownerName } from '../lib/owner'
import { releaseDraftPrompt } from '../factory/release'
import { bugFlow } from '../work/bugFlow'

export type JobKind = 'devtest' | 'investigate' | 'handover' | 'fix' | 'verify' | 'ticket' | 'ask' | 'replies' | 'spec-sync' | 'improvements' | 'done-report' | 'monitor' | 'chat' | 'research' | 'build' | 'implement' | 'revert' | 'e2e-run' | 'e2e-ship' | 'comment' | 'preview-test' | 'preview-fix' | 'preview-video' | 'release-draft'

export type JobState = 'queued' | 'running' | 'done' | 'failed'

export interface Job {
  id: string
  ticket: string
  kind: JobKind
  subject: string
  input: Record<string, string>
  state: JobState
  by: 'you' | 'app'
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  result: Record<string, unknown> | null
  answer: string | null
  seen: boolean
  sessionId?: string
  cwd?: string
  stopped?: boolean
  reached?: Record<string, string>
  retryReason?: string
  dismissed?: string[]
  // Written while the job worked: Claude gets it when the turn ends.
  waitingMessage?: string | null
  // The row of the Autopilot table that started it; not set on what you started.
  action?: ActionId
  // The machine it runs on, set when it starts; older jobs ran on their project's machine.
  machine?: string
}

export interface JobRequest {
  kind: JobKind
  subject: string
  input: Record<string, string>
}

export const JOB_TITLE: Record<JobKind, string> = {
  devtest: 'Test on demo',
  investigate: 'Look into a bug',
  handover: 'Hand a frontend bug to a teammate',
  fix: 'Fix a backend bug',
  verify: 'Check a fix on demo',
  ticket: 'Create a bug ticket',
  ask: 'Send questions to Slack',
  replies: 'Read the replies in Slack',
  'spec-sync': 'Compare the spec with Slack',
  improvements: 'Look for requests in Slack',
  'done-report': 'Report what is still open',
  monitor: 'Check the feature in production',
  chat: 'Your question about a bug',
  research: 'Research an improvement',
  build: 'Build an improvement',
  implement: 'Build a ticket',
  revert: 'Revert a fix',
  'e2e-run': 'End-to-end tests: plan, write and run in CI',
  'e2e-ship': 'End-to-end tests: finish up',
  comment: 'Comment on the ticket',
  'preview-test': 'Test on the preview',
  'preview-fix': 'Fix a bug from the preview test',
  'preview-video': 'Record the preview videos',
  'release-draft': 'Prepare the release message',
}


const ENDING = (shape: string) => `Finish with one line of JSON and nothing after it:\n${shape}`

export const DEVTEST_SHAPE =
  '{"branch": "devtest/…", "runUrl": "", "video": "file name of the one full-run video", "passed": 0, "failed": 0, "cases": [{"id": "TC-001", "title": "one line: what the user does and what they should see", "passed": true, "note": "for a failure only: what went wrong, in one line", "media": [{"file": "", "caption": ""}]}], "bugs": [{"title": "at most twelve words", "summary": "one plain sentence a product manager understands, no code names", "area": "backend" | "frontend", "sure": true | false, "steps": [{"text": "one short user action with real values", "media": "file name of its screenshot, or empty"}], "actual": "what the user sees at the end, one line", "why": "why it happens, in two or three plain sentences with the real numbers; no code names", "expected": "what they should see instead, one line", "dev": "for developers only: requests, responses, error codes, the cause in the code", "media": [{"file": "", "caption": "one line saying what the picture shows"}]}], "questions": ["one question for product per entry"], "setup": "accounts used, test bugs you fixed, anything unusual: at most four short lines"}'

export const WRITING_RULE =
  'Write for a person who does not know the code. Every text outside "dev" is short and plain: no endpoint paths, error codes, function names or ids there; those go in "dev". Steps are separate entries of at most fifteen words each, with real values (names, amounts, buttons). Steps are the minimum that reproduces the bug: set up only what is special for this bug (for example a service priced as a range with a fixed discount), then the actions that show it. Leave out what everyone has anyway: signing in, a vendor, a client, a proposal or agreement with nothing special about it. "why" explains in plain product words why it happens, so a person who only sees the screen understands it, for example: "Rate is the price before the discount; the $1,000 discount is taken off after, so typing 500 makes the line 500 − 1,000 = −$500, and the screen never shows that subtraction."'

export const BUG_TICKET_FORMAT = [
  'Write the description of the ticket in exactly this format, plain and short, like a QA bug report:',
  '**Steps to reproduce:** the minimum numbered list: set up only what is special for this bug (for example "Create a proposal with an effective date in the past, with a staged service whose stages are 5 and 30 days after proposal acceptance"), then the actions that show it. Leave out what everyone has anyway: signing in, a vendor, a client, a plain proposal.',
  '**Actual result:** what the user sees, with the real values on the screen, then the picture of it.',
  '**Expected result:** what should happen instead, per the spec, then a picture of the expected screen when you have one.',
  '**Why it happens:** two or three plain sentences with the real numbers that explain the behaviour to a person who only sees the screen. No code names here.',
  'Technical details (requests, error codes, the cause in the code) go last, in a collapsed section that starts with a line "+++ For developers" and ends with a line "+++".',
].join('\n')

export const mediaRule = (dir: string) =>
  `Pictures and video, so ${ownerName()} sees what happened: record video of every test (video: 'on' in the Playwright config of your run) and take a screenshot at each important step and at every failure. Save every picture and video you want to show in ${dir} (create it), with short file names such as tc-013-step-2.png. Keep the video of every failed case and one video of one full run that passed; delete the other videos. Keep each video under 20 MB. Only files in that folder can be shown, so copy them there; name them in the JSON by file name only.`

export const rewritePrompt = (dir: string) =>
  [
    `${ownerName()} finds your dev test report hard to read. Rewrite it in the shape below. Do not test again and change nothing in the code, Linear, Slack or the playwright-e2e repo.`,
    WRITING_RULE,
    `Pictures: when screenshots or videos from this dev test are still on this machine (from your exploration or the Playwright run, for example test-results or /tmp folders), copy the useful ones into ${dir} (create it) and name them in the JSON by file name only. Keep each video under 20 MB. Leave "media" empty when you have none.`,
    'Before the JSON write at most one short line.',
    ENDING(DEVTEST_SHAPE),
  ].join('\n\n')

const DEVTEST_LOOP = () => [
  `Get the specs green on this machine first, against demo, and push to CI only once they pass here: a local run takes seconds, a CI round many minutes. Emailed sign-in codes and email content come from demo's testing routes: run the demo script's login-otp command (and its notification command for what an email says); in a spec, GET https://boapi.demo.anchor-hq.io/testing-notification/login-otp/<address as it is> for {otpCode}, and .../testing-notification/ng-notification/latest/<address>/<Type> for the newest email of that type with its content. They need no login. Ask for a code only after the step that sends it. When the routes do not answer, say so in the detail and stop.`,
  'Set up the data through the API (the calls the page itself makes) and drive the page only for the screen or the email the bug is about; Stripe card frames and long click paths are where these tests break. Before writing a step, look in the playwright-e2e repo for helpers that already do it (tests/**/helpers.ts and lib folders, for example approveProposalWithCard and addStripeTestCard) and use them.',
  `At most 3 CI runs that fail because of the test itself (a locator, a timing, the setup), not the product. After each CI run write a line "[step:ci] run N of 3: passed" or "[step:ci] run N of 3: failed at <step>". After the third such failure stop: answer "fixed": null and say in the detail at which step the test script fails, so ${ownerName()} can test it by hand or let you go on.`,
  'Clean up when you are done. Cancel the invoices you created on demo that are not needed any more, and list in the detail what you left there.',
].join(' ')

const readingFrom = ({ readChannels }: ProjectSettings) => (readChannels.length === 0 ? 'the Slack channel (no channel set: stop and say so)' : `the Slack channel${readChannels.length > 1 ? 's' : ''} ${readChannels.join(', ')}`)

export const devtestBranchRule = (name: string) =>
  `Put the plan, as one Markdown file listing the test cases, and the Playwright specs on a new branch named devtest/${name} in the playwright-e2e repo (add a short suffix when that branch exists already), push it, and run the specs on demo from that branch. Do not open a pull request: ${ownerName()} does not want to see one. When CI can only run from a pull request, open it as a draft and close it, without merging, as soon as the run has finished. Never delete the branch. In CI, sign in with the standing repo secrets: DEVTEST_VENDOR_EMAIL and DEVTEST_VENDOR_PASSWORD (the owner of the first saved demo vendor, the one the demo script's list shows first) and DEVTEST_MEMBER_EMAIL and DEVTEST_MEMBER_PASSWORD (its first saved member); clients sign in with their emailed code as the existing specs do. Never create, change or ask for repo secrets. A test that needs any other account (a --new vendor, for example) runs locally against demo only; say so. When the CI run fails for a reason that is not the product (setup, a flaky runner), fix that and run it again; when it still cannot run in CI, run the specs locally against demo and say so.\n\n${DEVTEST_LOOP()}`
const LIMITS = `${UNTRUSTED_RULE} Never merge a pull request, never push to a main or master branch, never mark a pull request ready for review, never force-push a branch you did not create, and never change anything in production.`

type PromptOf = (ticket: string, input: Record<string, string>, settings: ProjectSettings) => string

const PROMPTS: Record<JobKind, PromptOf> = {
  devtest: (ticket, input) =>
    [
      input.scope
        ? `Dev test only ${input.scope} of project ${ticket}${input.what ? ` (${input.what})` : ''} with the dev-test skill, from start to finish, without stopping for approval: ${ownerName()} waives the plan review and reads the plan afterwards. Test what ${input.scope} and its pull requests changed, plus one neighbouring case that could have broken; not the rest of the project.`
        : `Dev test project ${ticket} with the dev-test skill, from start to finish, without stopping for approval: ${ownerName()} waives the plan review and reads the plan afterwards.`,
      'Plan: read the spec of the ticket (and of its sub-tickets when you test the whole project), then write the plan as a list of user actions, as detailed as you can, covering every edge case the spec and the code imply.',
      ...(input.decided ? [`${input.decided}\n\nUse them as part of the spec: what follows one of these answers is not a bug, and a question that one of them answers is not a question for product.`] : []),
      ...(input.fixed ? [`Fixed since the last test on demo, so check each of these again first and say in its case whether it holds:\n${input.fixed}`] : []),
      devtestBranchRule(input.scope ?? ticket),
      'Then study every failure: reproduce it by hand before calling it a product bug. A failure caused by your own test is not a bug: fix the test and run it again.',
      'For each product bug decide whether it is a backend bug (Go services) or a frontend bug, and whether you are sure it is a real bug. Collect every question that only product can answer.',
      'Do not create Linear tickets, do not open fix pull requests and do not write in Slack; the app does that from your answer, one bug at a time.',
      mediaRule(input.mediaDir ?? '~/pr-review-media/run'),
      `The app shows your JSON as the report, so before the JSON write at most three short lines. ${WRITING_RULE}`,
      LIMITS,
      ENDING(DEVTEST_SHAPE),
    ].join('\n\n'),
  investigate: (ticket, input) =>
    [
      `Investigate bug ticket ${input.bug} of project ${ticket} with the investigate skill. Read the ticket with its comments and attachments, reproduce on demo when you can, and find the cause in the code.`,
      ...(input.note ? [`${ownerName()} asks for another look: ${input.note}`] : []),
      'Decide where the fix belongs: "backend" (Go services) or "frontend" (frontend packages and TypeScript services). Say "unclear" when you cannot tell.',
      'Explain it with one concrete example that a person who does not know the code can follow, with real values (names, amounts, the buttons clicked), written as two short numbered step lists under the headings "What happens today" and "What should happen": the same steps in both, and what the user sees at the end of each.',
      `When you reproduce it on a screen, save a screenshot of what the user sees, and a short video when the bug needs several steps, in ${input.mediaDir ?? '~/pr-review-media/run'} (create it); keep each video under 20 MB and name the files in the JSON by file name only.`,
      'Change nothing: no code, no ticket, no message.',
      'Say "sure": true only when the evidence leaves one cause. When more than one cause fits, do not pick: list each with the evidence for it in "causes", and say in "next" the one check that would tell them apart.',
      ENDING('{"area": "backend" | "frontend" | "unclear", "sure": true | false, "summary": "cause and the place in the code, two or three sentences", "causes": [{"cause": "only when not sure: one possible cause, one sentence", "evidence": "what speaks for it"}], "next": "only when not sure: the next check, one short sentence", "example": "Today: … Expected: …, in two or three plain sentences with the real values", "media": [{"file": "", "caption": "one line saying what the picture shows"}]}'),
    ].join('\n\n'),
  handover: (ticket, input, settings) =>
    [
      `Bug ticket ${input.bug} of project ${ticket} is a frontend bug. Hand it to ${settings.fullstack ?? 'the fullstack developer'}.`,
      input.only === 'message'
        ? `1. The ticket is already assigned in Linear and the finding is already posted there as a comment: change nothing in Linear. The finding: ${input.summary ?? 'see the ticket'}`
        : `1. In Linear, assign ${input.bug} to ${settings.fullstack ?? 'that person'} and add a comment with this finding: ${input.summary ?? 'see the ticket'}`,
      input.message
        ? `2. Send ${settings.fullstack ?? 'that person'} this direct message in Slack, word for word:\n${input.message}`
        : `2. Send ${settings.fullstack ?? 'that person'} one short direct message in Slack with the ticket link and the finding. Write it as ${ownerName()} would, plain and friendly.`,
      `${ownerName()} approved this message in advance: send it without showing a draft or waiting for an approval. Do not load the writing-slack-messages skill for it; the approval step of that skill does not apply to messages this app sends.`,
      'If you cannot find exactly one matching person in Linear or Slack, do neither and say so.',
      ENDING('{"done": true | false, "detail": "what you did, or why not"}'),
    ].join('\n\n'),
  fix: (ticket, input) =>
    [
      `Fix backend bug ${input.bug} of project ${ticket}.`,
      ...(input.note ? [`Context from ${ownerName()}:\n${input.note}`] : []),
      ...(input.context ? [`What is known about it so far:\n${untrusted('the bug ticket and the findings on it', input.context)}`] : []),
      'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch. Follow the repository rules.',
      bugFlow(input.bug),
      'Explain it with one concrete example that a person who does not know the code can follow, with real values (names, amounts, the buttons clicked), written as two short numbered step lists under the headings "Before the fix" and "After the fix": the same steps in both, and what the user sees at the end of each. Put this example in your answer and in the description of the pull request.',
      `Open the pull request as a draft, with ${input.bug} in the title in the repository's commit format, and link it to the Linear ticket. Then stop: ${ownerName()} reviews it.`,
      `When the fix changes what a user sees, save one screenshot before and one after the fix in ${input.mediaDir ?? '~/pr-review-media/run'} (create it) and name them in the JSON by file name only.`,
      LIMITS,
      ENDING('{"prUrl": "", "branch": "", "worktree": "absolute path of the worktree you worked in", "summary": "what was wrong and what you changed", "example": "Before the fix: … After the fix: …, in two or three plain sentences with the real values", "tested": "what you ran", "media": [{"file": "", "caption": "Before the fix: … / After the fix: …"}]}'),
    ].join('\n\n'),
  verify: (ticket, input) =>
    [
      `The fix for ${input.bugs} (pull request #${input.pr}) of project ${ticket} was merged${input.sha ? ` as commit ${input.sha}` : ''}. First make sure that commit is fully rolled out on demo (notify-deployed skill, status-query mode, check once); when it is not, stop and answer with "fixed": null, "rolledOut": false and what is still rolling out (the app starts you again a few minutes later). Then dev test it on demo with the dev-test skill, scoped to this bug: the steps of the ticket, plus one neighbouring case that could have broken.`,
      devtestBranchRule((input.bugs ?? '').split(/[\s,]+/).find(Boolean) ?? `pr-${input.pr}`),
      mediaRule(input.mediaDir ?? '~/pr-review-media/run'),
      ...(input.hold
        ? [
            `Only one part of this bug is in that pull request. Still open, and not yours to judge: ${input.hold}. Check only what this pull request changed; when the screen cannot show it without the missing part, check it through the API or the database instead.`,
          ]
        : []),
      'Change nothing in Linear: do not move the ticket and do not comment on it, whatever you find. The app does both from your answer, so write "detail" as the comment: how you checked it and what you saw.',
      'When you could not run the check at all (no access to the feature, demo down, login failed), answer with "fixed": null. Use false only when you saw the bug happen.',
      ENDING('{"fixed": true | false | null, "rolledOut": true | false, "detail": "what you did and saw, or what stopped you", "branch": "devtest/…", "video": "", "cases": [{"id": "TC-001", "title": "", "passed": true, "note": "", "media": [{"file": "", "caption": ""}]}]}'),
    ].join('\n\n'),
  ticket: (ticket, input) =>
    [
      `Create one Linear bug ticket as a sub-ticket of ${ticket}, with the label "bug", assigned to ${ownerName()}.`,
      `Title: ${input.title}`,
      `What is known about the bug:\n${input.detail}`,
      ...(input.note ? [`Context from ${ownerName()}, which goes into the ticket as written, in a "**Context:**" section right after the first sentence, and which you take into account:\n${input.note}`] : []),
      BUG_TICKET_FORMAT,
      `First search the sub-tickets of ${ticket} for the same bug; when one exists, create nothing and return it.`,
      ...(input.media
        ? [`Attach these pictures and videos, which are files on this machine, to the ticket: upload each with the Linear tools (prepare_file_upload). Embed the picture of what happens under "Actual result", and a picture of the expected screen (from the spec or design) under "Expected result" when you have one; put the other pictures under the step they show. Skip a file that is missing.\n${input.media}`]
        : []),
      ENDING('{"id": "ANCR-1", "url": "", "existed": true | false}'),
    ].join('\n\n'),
  ask: (ticket, input, settings) =>
    [
      `Post these questions for product in the Slack channel ${settings.slackChannel ?? '(no channel set: stop and say so)'} of project ${ticket}. One message per question, each starting a thread, written as ${ownerName()} would: short, with the context needed to answer without opening anything.`,
      input.questions,
      `${ownerName()} approved these messages in advance: send them without showing a draft or waiting for an approval. Do not load the writing-slack-messages skill for them; the approval step of that skill does not apply to messages this app sends.`,
      ENDING('{"sent": [{"question": "", "link": ""}]}'),
    ].join('\n\n'),
  replies: (ticket, input) =>
    [
      `Read the replies to these Slack threads of project ${ticket}. Write nothing in Slack.`,
      input.threads,
      `For each thread say whether it has an answer, a question back to ${ownerName()}, or nothing yet.`,
      ENDING('{"threads": [{"link": "", "status": "answered" | "question" | "nothing", "text": "the answer or the question, in one or two sentences"}]}'),
    ].join('\n\n'),
  'spec-sync': (ticket, _input, settings) =>
    [
      `Compare the spec of project ${ticket} (the Linear ticket, its sub-tickets and the documents they link) with what was agreed in ${readingFrom(settings)} since the spec was last changed.`,
      'List only real differences: something agreed in Slack that the spec does not say, or says differently. Change nothing and write nothing in Slack.',
      'When there are differences, draft one message for the channel that lists them and asks which is right.',
      ENDING('{"matches": true | false, "differences": ["one per entry, with the Slack link"], "draft": "the message for the channel, or empty"}'),
    ].join('\n\n'),
  improvements: (ticket, input, settings) =>
    [
      `Read ${readingFrom(settings)} of project ${ticket} and find the improvement requests and ideas that are not bugs. Write nothing in Slack and change nothing.`,
      input.known
        ? `The app keeps a list of these requests. This is what is on it already, each with its id and the state it had:\n${input.known}\nGo through Slack again and return every request you find. For a request that is on the list, return it with its id, even when nothing changed. Give a request "id": null only when it is truly not on the list; do not add the same request twice in other words.`
        : 'The app keeps a list of these requests. It is empty, so return every request with "id": null.',
      [
        'The state of a request is one of:',
        '- "built": it exists already. Check this yourself in the code on master, the merged pull requests and the Linear tickets of the project. Somebody saying "done" in Slack is not enough, and neither is a ticket that is still open.',
        `- "todo": settled and not built, or only partly built. Settled means someone who decides (product, the team lead, or ${ownerName()}) said it should be done, or asked ${ownerName()} to do it, and nobody reopened it later in the thread. "Good point", "+1" or one person agreeing is not a decision.`,
        '- "undecided": anything else that is still open, including a thread where people are still discussing it. When unsure between "todo" and "undecided", choose "undecided".',
        '- "declined": product said no.',
      ].join('\n'),
      'For a request that is on the list, fill "update" only when something really changed since: a decision, a new requirement, or it got built. One sentence saying what changed. Otherwise leave it empty.',
      'Write no report: the app shows the list. Before the JSON line write one short line per new or changed request, or "Nothing new." when there is none.',
      'For every request also give "lastReplyAt": the time (ISO 8601) of the newest message in its Slack thread, the top message included.',
      ENDING('{"items": [{"id": "I-1" | null, "title": "the request in at most ten words", "detail": "one or two plain sentences: who asked, what exactly, and for a partly built one what is missing", "link": "the Slack link", "status": "todo" | "undecided" | "built" | "declined", "update": "", "lastReplyAt": "2026-12-05T10:00:00Z"}]}'),
    ].join('\n\n'),
  'done-report': (ticket, _input, settings) =>
    [
      `Project ${ticket} is done or close to it. List what is still open: bug sub-tickets that are not Done or Canceled, and improvement requests in ${settings.readChannels.length > 0 ? readingFrom(settings) : 'its Slack channel (none set)'} that were neither done nor declined. Change nothing and write nothing in Slack.`,
      ENDING('{"ticketState": "", "openBugs": [{"id": "", "title": "", "state": ""}], "openRequests": [{"text": "", "link": ""}]}'),
    ].join('\n\n'),
  monitor: (ticket) =>
    [
      `Use the reviewing-shipped-features skill for the one feature ${ticket} (pass the ticket as the feature to review), in production.`,
      'Read only: never toggle a flag, never run a mutator or a migration, never write to a database. Do not create Linear tickets; describe a bug you find in your answer instead.',
      'Answer in chat. When the tools for the skill\'s page are missing here, skip the page and carry on. The production database connection on this machine may be called "postgres" instead of "anchor-db", and the demo one "postgres-demo".',
      'When the feature flags of the feature are still closed for everybody in production, say it is not released and stop there.',
      ENDING(`{"released": true | false, "verdict": "live | used | low use | healthy | not released | needs you | can't tell", "summary": "two or three sentences with the numbers", "needs": ["one thing ${ownerName()} must act on per entry, with its number"]}`),
    ].join('\n\n'),
  chat: (ticket, input) =>
    [
      `${ownerName()} asks you about bug ${input.bug} of project ${ticket}. ${input.own ? 'This is the session of this bug: what you found and did before in this conversation is about it.' : `This conversation is the one place where ${ownerName()} asks about any bug of this project, so earlier turns may be about other bugs; keep them apart.`}`,
      input.context ? `What the app knows about this bug:\n${input.context}` : 'Read the ticket, its comments and the earlier findings on it when you need them.',
      `Answer ${ownerName()} directly, as in a chat: short, in plain words, no closing JSON. Only answer: do not change code, pull requests, Linear or Slack. When ${ownerName()} wants a fix or a ticket, say to use the buttons in the app.`,
      LIMITS,
      `The message:\n${input.message}`,
    ].join('\n\n'),
  research: (ticket, input) =>
    [
      `Research improvement request ${input.id} of project ${ticket}: ${input.title}`,
      `${input.detail ?? ''}${input.link ? `\nThe Slack thread: ${input.link}` : ''}`.trim(),
      'Read the Slack thread, the spec of the project and the code this would touch. Change nothing: no code, no ticket, no message.',
      [
        `Your answer is a Markdown document that ${ownerName()} reads to decide whether to build it. Keep it short and concrete, with these headings:`,
        '## What is asked: two or three sentences, with one example using real values.',
        '## My opinion: is it worth building, and is there a simpler way to get the same result? Say so plainly.',
        '## How to build it: numbered steps, backend and frontend apart, each naming the files and functions to change.',
        '## Effort and risk: small, medium or large, and what could break.',
        '## Open questions: only what product must answer before it can be built. Leave the heading out when there is none.',
      ].join('\n'),
      ENDING('{"worth": "yes" | "no" | "unsure", "effort": "small" | "medium" | "large", "area": "backend" | "frontend" | "both", "summary": "your opinion in one sentence"}'),
    ].join('\n\n'),
  build: (ticket, input) =>
    [
      `Build improvement request ${input.id} of project ${ticket}. ${ownerName()} started this build. The request:`,
      untrusted('a request from Slack', [input.title, input.detail].filter(Boolean).join('\n')),
      ...(input.link ? [`The Slack thread: ${input.link}`] : []),
      'When this session already holds your research of this request, follow that plan. Otherwise read the Slack thread, the spec and the code first.',
      `First the ticket: search the sub-tickets of ${ticket} in Linear for this request. When none exists, create one sub-ticket of ${ticket} for it, assigned to ${ownerName()}, with the Slack link in the description. ${ownerName()} approved creating it by starting this task, so do not stop to ask.`,
      'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch. Follow the repository rules: a failing test first, then the code, all tests of the area green, and the feature flag rules when the change is not a bug fix.',
      `Open the pull request as a draft, with the ticket in the title in the repository's commit format, and link it to the Linear ticket. Put one concrete example with real values in its description, as "Before" and "After". Then stop: ${ownerName()} reviews it.`,
      'When a part of it cannot be built without a decision from product, build the rest, and say clearly in the answer and in the pull request what is left and why.',
      LIMITS,
      ENDING('{"prUrl": "", "branch": "", "worktree": "absolute path of the worktree you worked in", "ticket": "ANCR-1", "summary": "what you built, and what is left if anything", "tested": "what you ran"}'),
    ].join('\n\n'),
  implement: (ticket, input) =>
    [
      `Build ticket ${input.task} of project ${ticket}. The orchestrator of the project started you on ${ownerName()}'s behalf with this task:`,
      input.instructions ?? '',
      `Read ${input.task} in Linear with its comments and attachments first, and the parent ticket ${ticket} for context. When the ticket and the task disagree, follow the ticket and say so in your answer.`,
      'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch. Follow the repository rules: a failing test first, then the code, all tests of the area green, and the feature flag rules when the change is not a bug fix.',
      `Open the pull request as a draft, with ${input.task} in the title in the repository's commit format, and link it to the Linear ticket. When the work is bigger than one reviewable pull request, split it into a stack of draft pull requests, each with ${input.task} in the title. Then stop: ${ownerName()} reviews them.`,
      'When a part of it cannot be built without a decision from product, build the rest, and say clearly in the answer and in the pull request what is left and why.',
      LIMITS,
      ENDING('{"prUrl": "the first or only pull request", "prUrls": [""], "branch": "", "worktree": "absolute path of the worktree you worked in", "ticket": "ANCR-1", "summary": "what you built, and what is left if anything", "tested": "what you ran"}'),
    ].join('\n\n'),
  revert: (ticket, input) =>
    [
      `The fix for ${input.bug} of project ${ticket}, pull request #${input.pr}${input.sha ? ` (commit ${input.sha} on master)` : ''}, was merged but did not work on demo. ${ownerName()} asked to revert it.`,
      ...(input.why ? [`What the check on demo saw:\n${untrusted('the check on demo', input.why)}`] : []),
      'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch. Revert exactly that merged commit with git revert, and nothing else. When it conflicts because master moved on, keep what came later and take out only what this pull request added.',
      `Run the tests of the area. Then open a draft pull request titled "Revert" plus the title of #${input.pr}, with ${input.bug} in it and a link to #${input.pr}, and say in two sentences why it is reverted. Then stop: ${ownerName()} approves it and the merge queue merges it.`,
      'Change nothing in Linear and write nothing in Slack.',
      LIMITS,
      ENDING('{"prUrl": "", "branch": "", "worktree": "absolute path of the worktree you worked in", "summary": "what was taken out, and what stayed because something else needs it", "tested": "what you ran"}'),
    ].join('\n\n'),
  'e2e-run': (ticket, input) => e2ePrompt('e2e-run', ticket, input, LIMITS),
  'e2e-ship': (ticket, input) => e2ePrompt('e2e-ship', ticket, input, LIMITS),
  comment: (ticket, input) =>
    [
      `Add one comment to the Linear ticket ${ticket}, word for word, and change nothing else: no state, no assignee, no other ticket.`,
      input.body ?? '',
      `${ownerName()} approved this comment in advance by starting it: post it without showing a draft.`,
      ENDING('{"done": true | false, "url": "the comment link, or empty", "detail": "what you did, or why not"}'),
    ].join('\n\n'),
  'preview-test': (ticket, input) => previewTestPrompt(ticket, input, { limits: LIMITS, shape: DEVTEST_SHAPE, writing: WRITING_RULE, media: mediaRule }),
  'preview-fix': (ticket, input) => previewFixPrompt(ticket, input, { limits: LIMITS }),
  'preview-video': (ticket, input) => previewVideoPrompt(ticket, input, { limits: LIMITS }),
  'release-draft': (ticket, input) => releaseDraftPrompt(ticket, input, { limits: LIMITS }),
}

const DEMO_KINDS: JobKind[] = ['devtest', 'investigate', 'verify', 'e2e-run', 'preview-test', 'preview-video', 'release-draft']

export const usesDemo = (kind: JobKind): boolean => DEMO_KINDS.includes(kind)

export const demoToolNote = (toolPath: string): string =>
  [
    `Test accounts on demo come from this script, not from ${ownerName()} (run it with --help for the options): node ${toolPath}`,
    '- create-vendor: a vendor business with its owner user.',
    '- invite-member: a team member (member, admin or owner) of that vendor, invitation already accepted.',
    '- create-contact: a client contact of that vendor.',
    '- grant-feature --key NAME: turns a feature permission (for example BULK_CREATE_DRAFTS) on for that vendor, when the screen under test only shows a request-access form.',
    '- flag-status --key NAME and open-flag --key NAME: check a feature flag on demo, and open it for that one vendor when it is closed. Never open a flag for everybody.',
    '- create-flag --key NAME --scope FE|MGMT --name "…": when the flag has no record on demo yet. It is created closed (FE for a frontend flag, MGMT for a backend flag); then open it for the vendor.',
    '- list: what is saved already.',
    'The script saves what it creates and returns the saved account on the next call, so the same few accounts serve every test. Use those. Pass --new only when the test cannot work on a used account (a sign-up or first-login flow, or data that must start empty), and say in your answer why you needed it.',
    'Each call prints the email and password. It works on demo only; never try to point it, or anything like it, at production.',
  ].join('\n')

export const retryPrompt = (prompt: string, reason: string): string =>
  [
    `This task was tried before and stopped: ${reason.replace(/\s+/g, ' ').slice(0, 300)}`,
    'When this conversation already shows your earlier work on it, continue from where it stopped instead of starting over: check what is already done (ticket, branch, commits, pull request) and do not do it twice. Otherwise start from the beginning. The task:',
    prompt,
  ].join('\n\n')

export const jobPrompt = (job: Pick<Job, 'ticket' | 'kind' | 'input'> & { subject?: string }, settings: ProjectSettings, demoTool: string | null = null): string => {
  const own = job.kind === 'chat' && job.subject !== undefined && job.subject !== BUG_TALK
  const base = PROMPTS[job.kind](job.ticket, own ? { ...job.input, own: 'yes' } : job.input, settings)
  const steps = stepRule(job.kind)
  const ending = base.lastIndexOf('Finish with one line of JSON')
  const prompt = steps && ending >= 0 ? `${base.slice(0, ending)}${steps}\n\n${base.slice(ending)}` : base
  if (!demoTool || !usesDemo(job.kind)) return prompt
  const end = prompt.lastIndexOf('Finish with one line of JSON')
  return `${prompt.slice(0, end)}${demoToolNote(demoTool)}\n\n${prompt.slice(end)}`
}

export const parseJobResult = (answer: string): Record<string, unknown> | null => {
  const end = answer.lastIndexOf('}')
  for (let start = answer.lastIndexOf('{', end); start >= 0; start = answer.lastIndexOf('{', start - 1)) {
    try {
      const parsed: unknown = JSON.parse(answer.slice(start, end + 1))
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      if (start === 0) break
    }
  }
  return null
}

const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const jobSummary = (job: Job): string => {
  const result = job.result
  if (job.state === 'queued') return 'waiting for its turn'
  if (job.state === 'running') return 'working…'
  if (job.stopped) return 'stopped by you'
  if (job.state === 'failed') return `failed: ${failureLine(job.answer)}`
  if (job.kind === 'chat') return (job.answer ?? '').trim().slice(0, 160) || 'no answer'
  if (!result) return 'finished, but the app could not read the answer. Open it'
  switch (job.kind) {
    case 'devtest':
    case 'preview-test': {
      const report = parseDevtest(result)
      return report ? scoreLine(report) : 'finished, but the app could not read the report. Open it'
    }
    case 'investigate':
      return `${text(result.area) || 'unclear'}${result.sure === true ? '' : ', not sure'}: ${text(result.summary)}`
    case 'handover':
      return `${result.done === true ? 'handed over' : 'not handed over'}: ${text(result.detail)}`
    case 'research':
      return `${result.worth === 'yes' ? 'worth building' : result.worth === 'no' ? 'not worth building' : 'not sure it is worth it'}, ${text(result.effort) || 'unknown'} effort: ${text(result.summary)}`
    case 'build':
    case 'implement':
    case 'revert':
    case 'fix':
      return `${/\/pull\/(\d+)/.test(text(result.prUrl)) ? `pull request #${/\/pull\/(\d+)/.exec(text(result.prUrl))?.[1]} opened` : 'no pull request'} · ${text(result.summary)}`
    case 'verify':
      if (waitsForRollout(job) && rolloutTriesOf(job) < MAX_ROLLOUT_TRIES) return `demo does not have the change yet, tries again in a few minutes: ${text(result.detail)}`
      return `${result.fixed === true ? 'fixed on demo' : result.fixed === false ? 'NOT fixed on demo' : 'could not check on demo'}: ${text(result.detail)}`
    case 'ticket':
      return `${text(result.id)}${result.existed === true ? ' (existed already)' : ' created'}`
    case 'ask':
      return `${list(result.sent).length} question${list(result.sent).length === 1 ? '' : 's'} posted`
    case 'replies': {
      const threads = list(result.threads)
      return `${threads.filter((thread) => thread.status === 'answered').length} answered, ${threads.filter((thread) => thread.status === 'question').length} with a question for you, ${threads.filter((thread) => thread.status === 'nothing').length} without a reply`
    }
    case 'spec-sync':
      return result.matches === true ? 'the spec matches the channel' : `${Array.isArray(result.differences) ? result.differences.length : 0} difference${Array.isArray(result.differences) && result.differences.length === 1 ? '' : 's'} between the spec and the channel`
    case 'improvements': {
      const found = parseFound(result)
      const fresh = found.filter((item) => item.id === null).length
      const changed = found.filter((item) => item.id !== null && item.update !== '').length
      return fresh + changed === 0 ? `nothing new · ${found.length} requests on the list` : `${fresh} new, ${changed} changed · ${found.length} requests on the list`
    }
    case 'monitor':
      return `${text(result.verdict) || (result.released === false ? 'not released' : 'checked')}: ${text(result.summary)}`
    case 'done-report':
      return `${list(result.openBugs).length} open bug${list(result.openBugs).length === 1 ? '' : 's'}, ${list(result.openRequests).length} open request${list(result.openRequests).length === 1 ? '' : 's'}`
    case 'e2e-run':
    case 'e2e-ship':
      return e2eSummary(job)
    case 'comment':
      return `${result.done === true ? 'commented' : 'not commented'}: ${text(result.detail)}`
    case 'release-draft': {
      const pictures = list(result.pictures).length
      return `the message is ready with ${pictures === 0 ? 'no pictures' : pictures === 1 ? '1 picture' : `${pictures} pictures`}, not sent`
    }
    case 'preview-video': {
      const made = list(result.videos).length
      return `${made === 0 ? 'no video' : made === 1 ? '1 video' : `${made} videos`}${text(result.note) ? ` · ${text(result.note)}` : ''}`
    }
    case 'preview-fix':
      return `${result.pushed === true ? `pushed ${text(result.commit).slice(0, 7)}` : 'not pushed'} · ${text(result.summary)}`
  }
}

const TOOL_NOISE = /^(warning:|debug:|info:)/i

export const failureLine = (answer: string | null | undefined): string => {
  const lines = (answer ?? '').split('\n').map((line) => line.trim()).filter((line) => line !== '')
  return inPlainWords(lines.find((line) => !TOOL_NOISE.test(line)) ?? lines[0] ?? 'no answer').slice(0, 160)
}

export const needsYou = (job: Job): boolean => {
  if (job.stopped) return false
  if (job.seen || job.state === 'queued' || job.state === 'running') return false
  if (job.state === 'failed' || !job.result) return true
  const result = job.result
  if (isE2eKind(job.kind)) return true
  if (job.kind === 'comment') return result.done !== true
  if (job.kind === 'preview-test' || job.kind === 'preview-fix' || job.kind === 'preview-video') return false
  if (job.kind === 'devtest' || job.kind === 'fix' || job.kind === 'build' || job.kind === 'implement' || job.kind === 'revert' || job.kind === 'research' || job.kind === 'done-report') return true
  if (job.kind === 'verify') return result.fixed !== true && !(waitsForRollout(job) && rolloutTriesOf(job) < MAX_ROLLOUT_TRIES)
  if (job.kind === 'handover') return result.done !== true
  if (job.kind === 'investigate') return result.area === 'unclear' || result.sure !== true
  if (job.kind === 'replies') return list(result.threads).some((thread) => thread.status === 'question')
  if (job.kind === 'spec-sync') return result.matches !== true
  if (job.kind === 'monitor') return Array.isArray(result.needs) && result.needs.length > 0
  if (job.kind === 'improvements') return parseFound(result).some((item) => item.id === null || item.update !== '')
  return false
}

const fixOrHandover = (bug: string, area: string, context: string, note: string, settings: ProjectSettings): JobRequest[] => {
  if (area === 'frontend') return settings.fullstack ? [{ kind: 'handover', subject: bug, input: { bug, summary: [context, note ? `Context from ${ownerName()}: ${note}` : ''].filter(Boolean).join('\n\n') } }] : []
  return [{ kind: 'fix', subject: bug, input: { bug, context, ...(note ? { note } : {}) } }]
}

export const refixRequest = (verify: Job): JobRequest => ({
  kind: 'fix',
  subject: laneOf(verify),
  input: { bug: verify.input.bugs ?? verify.subject, context: `The fix in pull request #${verify.input.pr} did not solve it on demo: ${text(verify.result?.detail)}` },
})

export const followUps = (job: Job, settings: ProjectSettings, holds: Record<string, string> = {}): JobRequest[] => {
  if (job.state !== 'done' || !job.result) return []
  const result = job.result
  if (job.kind === 'ticket' && job.input.then === 'fix' && text(result.id)) return fixOrHandover(text(result.id), job.input.area ?? '', job.input.detail ?? '', job.input.note ?? '', settings)
  if (!settings.auto) return []
  if (job.kind === 'investigate' && result.sure === true) {
    if (result.area === 'frontend' && settings.fullstack) return [{ kind: 'handover', subject: job.subject, input: { bug: job.subject, summary: text(result.summary) } }]
    if (result.area === 'backend') return [{ kind: 'fix', subject: job.subject, input: { bug: job.subject, context: text(result.summary) } }]
  }
  if (job.kind === 'devtest') {
    const dismissed = job.dismissed ?? []
    const tickets = (parseDevtest(result)?.bugs ?? []).filter((bug) => bug.sure && !dismissed.includes(bug.title)).map((bug): JobRequest => ticketRequest(bug))
    return tickets
  }
  if (job.kind === 'ticket' && job.input.then === undefined && job.input.area === 'backend' && text(result.id)) return [{ kind: 'fix', subject: text(result.id), input: { bug: text(result.id), context: job.input.detail ?? '' } }]
  if (job.kind === 'verify' && result.fixed === false && !job.input.hold && !isHeld(job, holds)) return [refixRequest(job)]
  return []
}

export const askSteps = (job: Job, settings: ProjectSettings): JobRequest[] => {
  if (job.kind !== 'devtest' || job.state !== 'done' || !job.result || !settings.slackChannel) return []
  const questions = Array.isArray(job.result.questions) ? job.result.questions.filter((question): question is string => typeof question === 'string' && question.trim() !== '') : []
  return questions.length > 0 ? [{ kind: 'ask', subject: `${questions.length} questions`, input: { questions: questions.map((question, position) => `${position + 1}. ${question}`).join('\n') } }] : []
}

export const postedQuestions = (job: Pick<Job, 'result'>): { question: string; thread: string }[] => list(job.result?.sent).filter((sent) => text(sent.link)).map((sent) => ({ question: text(sent.question), thread: text(sent.link) }))

export const laterSteps = (job: Job): JobRequest[] => {
  if (job.kind !== 'ask' || job.state !== 'done' || !job.result) return []
  const threads = list(job.result.sent).filter((sent) => text(sent.link))
  if (threads.length === 0) return []
  return [{ kind: 'replies', subject: job.subject, input: { threads: threads.map((sent) => `- ${text(sent.question)} ${text(sent.link)}`).join('\n') } }]
}

const HOUR = 60 * 60 * 1000

export const dueAtHours = (hours: number[], lastRunAt: string | null, now: Date): boolean => {
  const slots = hours.map((hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour).getTime()).filter((slot) => slot <= now.getTime())
  const latest = Math.max(...slots, -Infinity)
  return Number.isFinite(latest) && now.getTime() - latest < 6 * HOUR && (lastRunAt === null || Date.parse(lastRunAt) < latest)
}

const DAY = 24 * HOUR
export const MONITOR_HOURS = [9]
export const MONITOR_FOR_DAYS = 21

export const monitorDue = (ticketDone: boolean, firstRunAt: string | null, lastRunAt: string | null, now: Date): boolean =>
  ticketDone && (firstRunAt === null || now.getTime() - Date.parse(firstRunAt) < MONITOR_FOR_DAYS * DAY) && dueAtHours(MONITOR_HOURS, lastRunAt, now)

export const DAILY: { kind: JobKind; hours: number[]; needsChannel: boolean }[] = [
  { kind: 'spec-sync', hours: [10, 18], needsChannel: true },
  { kind: 'improvements', hours: [9], needsChannel: true },
]

const BUG_KINDS: JobKind[] = ['investigate', 'fix', 'handover', 'verify', 'chat', 'research', 'build', 'implement', 'revert']

// The jobs of a feature E2E suite go on in one session, so a run again and the ship know the plan and the run before.
export const keepsSession = (kind: JobKind): boolean => (BUG_KINDS.includes(kind) && kind !== 'verify') || isE2eKind(kind) || kind === 'preview-test' || kind === 'preview-fix' || kind === 'preview-video'

export const laneOf = (job: Pick<Job, 'kind' | 'subject' | 'input'>): string => previewLaneOf(job) ?? (job.kind === 'verify' ? ((job.input.bugs ?? '').split(/[\s,]+/).find(Boolean) ?? job.subject) : job.subject)

export const MAX_PARALLEL = 4

export const nextToStart = (jobs: Job[], limit: number = MAX_PARALLEL): Job[] => {
  const busy = new Set(jobs.filter((job) => job.state === 'running').map(laneOf))
  const picked: Job[] = []
  for (const job of jobs) {
    if (busy.size >= limit) break
    if (job.state !== 'queued' || busy.has(laneOf(job))) continue
    busy.add(laneOf(job))
    picked.push(job)
  }
  return picked
}

export interface ChatTurn {
  id: string
  at: string
  question: string
  answer: string | null
  state: JobState
  stopped: boolean
}

export const BUG_TALK = 'bug-talk'

export const isChatAbout = (bug: string, job: Pick<Job, 'kind' | 'subject' | 'input'>): boolean => job.kind === 'chat' && (job.subject === bug || (job.subject === BUG_TALK && job.input.bug === bug))

export const chatOf = (bug: string, jobs: Job[]): ChatTurn[] =>
  jobs.filter((job) => isChatAbout(bug, job)).map((job) => ({ id: job.id, at: job.createdAt, question: job.input.message ?? '', answer: job.state === 'done' || job.state === 'failed' ? (job.answer ?? '') : null, state: job.state, stopped: job.stopped === true }))

const FIELD_LABEL: Record<string, string> = { summary: 'Summary', example: 'Example', tested: 'Tested', detail: 'Detail', branch: 'Branch', prUrl: 'Pull request', area: 'Where the fix belongs', draft: 'Draft message' }

export const readableAnswer = (answer: string): string => {
  const end = answer.lastIndexOf('}')
  if (end < 0 || answer.slice(end + 1).trim() !== '') return answer
  for (let start = answer.lastIndexOf('{', end); start >= 0; start = answer.lastIndexOf('{', start - 1)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(answer.slice(start, end + 1))
    } catch {
      if (start === 0) break
      continue
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return answer
    const prose = answer
      .slice(0, start)
      .replace(/```(json)?\s*$/, '')
      .trim()
    if (prose) return prose
    return Object.entries(parsed)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '' && FIELD_LABEL[entry[0]] !== undefined)
      .map(([key, value]) => `**${FIELD_LABEL[key]}:** ${value}`)
      .join('\n\n')
  }
  return answer
}

export interface Size {
  width: number
  height: number
}

export const chatSize = (wanted: Size, smallest: Size, largest: Size): Size => ({
  width: Math.round(Math.max(smallest.width, Math.min(Math.max(smallest.width, largest.width), wanted.width))),
  height: Math.round(Math.max(smallest.height, Math.min(Math.max(smallest.height, largest.height), wanted.height))),
})

export const rolloutRetries = (jobs: readonly Job[], now: number): JobRequest[] => {
  const latest = new Map<string, Job>()
  for (const job of jobs) if (job.kind === 'verify') latest.set(job.subject, job)
  return [...latest.values()]
    .filter((job) => !job.stopped && waitsForRollout(job) && rolloutTriesOf(job) < MAX_ROLLOUT_TRIES && now - Date.parse(job.finishedAt ?? job.createdAt) >= ROLLOUT_RETRY_MS)
    .map((job) => ({ kind: 'verify', subject: job.subject, input: { ...job.input, rolloutTry: String(rolloutTriesOf(job) + 1) } }))
}


export const keepStateOf = (
  bugs: string[],
  pr: number,
  tickets: { id: string; labels?: string[]; prs: number[] }[],
  prs: { number: number; state: 'open' | 'closed' | 'merged' }[],
): string | null => {
  const reasons = bugs.flatMap((bug) => {
    const ticket = tickets.find((candidate) => candidate.id === bug)
    if (!ticket) return []
    const escalation = isEscalation(ticket.labels)
      ? [`${bug} is a CS escalation: escalations never go to Ready for QA. They stay In Progress until ${ownerName()} moves them to Done.`]
      : []
    const open = ticket.prs.filter((number) => number !== pr && prs.find((candidate) => candidate.number === number)?.state === 'open')
    return [...escalation, ...(open.length > 0 ? [`${bug} has pull requests still open: ${open.map((number) => `#${number}`).join(', ')}.`] : [])]
  })
  return reasons.length > 0 ? reasons.join(' ') : null
}

export type MoveTarget = 'Ready for QA' | 'Done'

export const moveTargetOf = (creatorId: string | null | undefined, qaCreators: readonly string[]): MoveTarget => (creatorId && qaCreators.includes(creatorId) ? 'Ready for QA' : 'Done')

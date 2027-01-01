# PR Review: rules for agents

Read `README.md` for what the tool is. This file holds the rules an agent must follow when changing it.

## Where the app runs, and how a change reaches it

Since 2 Dec 2026 the app the user reviews in does **not** run from this folder.

- **homebox** (the user's Linux machine, on Tailscale) runs it 24/7: the built app, as the systemd user service `pr-review`, from `~/pr-review`, listening only on the Tailscale address (`http://homebox:5199`). All review data lives there, in `~/pr-review/data`. It is backed up daily to `~/backups/pr-review` on homebox.
- **This folder on the Mac is the workbench.** Editing a file here changes nothing for the user. There is no `data/` here; never copy the real data back to run against it.
- **A change reaches the user only through `scripts/deploy.sh`.** It typechecks, runs the tests, copies the code (never `data/`), builds on homebox and restarts the service: about 5 seconds in which the app does not answer.

**Rules:**

1. Before a deploy, `python3 scripts/pending-runs.py` must print exactly `CLEAR`. `deploy.sh` checks this itself and refuses otherwise. It prints `CLEAR` while runs on a machine (dev-vm) are in progress: those are detached from the app, keep working through a restart and are followed again afterwards, so a deploy may go out at any time (the user asked for this on 3 Dec 2026). Only a run marked "(lost by a restart)" (the feedback review, which runs on homebox itself) blocks a deploy.
2. Never stop, kill or restart the service or the user's runs for any other reason.
3. One pull request, one deploy: finish your topic before you merge, so the app restarts once for it. Deploy right after your merge (see "Several Claude sessions work on this app at once") and say in one line that you did.
4. To try something, run `scripts/sandbox.sh`: made-up data on port 5298 with GitHub, Linear, ssh, gh, claude and herdr all faked, so every button may be clicked (see "the sandbox" in `README.md`). Never point a second server at real review data: the merge queue timer would run twice.
5. homebox reaches dev-vm with a service account (`pr-review-tunnel`, key in `~/.config/pr-review/` on homebox, never in this folder) and its own ssh key (`~/.ssh/id_ed25519_pr_review`). Do not copy, print or move either.

Server files are `vite.config.ts`, everything under `server/`, and every `src/` file a server file imports (find them with `grep -rhno "from '\.\./src/[^']*'" server | sort -u` and follow their imports). They only matter for what a change can break; all files deploy the same way.

## Copies made with ./install

Teammates run their own copies, made with `./install` (`installer/`, see "Install your own copy" in `README.md`). Matan's copy on homebox is not one of them and never gets `PR_REVIEW_INSTALLED`.

1. Never run `./install`, `launchctl` or `systemctl` on Matan's machines to test the installer. The tests in `src/install/` use a temporary home and stand-ins for every program that reaches the computer; a new program the installer calls gets a stand-in there first.
2. `installer/worker.mjs` is sent to a VM as text, so it imports nothing but Node's own modules. `installer/` runs before `npm ci`, so it has no dependencies at all.
3. A service must let children live through a restart: `KillMode=process` in the systemd unit, `AbandonProcessGroup` in the LaunchAgent. Runs of Claude on the app's own machine are its children.
4. An update runs new code on data that older code wrote, on machines we cannot look at. Read old shapes.

## Several Claude sessions work on this app at once

**Applies to:** every session, since 9 Dec 2026. Two to four sessions may be changing this app at the same time.

**The rules:**

The code is on GitHub, private: `Matan-Morduch/pr-review`. Pull requests exist only so several sessions can work at once without stepping on each other. Matan does not review them and there is no CI: you open your pull request as a normal one (not a draft), merge it yourself and deploy right after.

1. **Never edit in the main checkout** (`~/Desktop/Projects/pr-review`). It only pulls and deploys. Make your own worktree and branch from the latest main first:
   `git -C ~/Desktop/Projects/pr-review fetch origin && git -C ~/Desktop/Projects/pr-review worktree add ~/Desktop/Projects/pr-review-wt/<topic> -b <topic> origin/main`, then `npm ci` in it.
2. **Keep each change small and self-contained**: one topic per branch and per pull request. Before you start, look at what others are doing: `gh pr list -R Matan-Morduch/pr-review` and `git -C ~/Desktop/Projects/pr-review worktree list`.
3. **Shared hot files** change often and conflict easily: `server/api.ts`, `src/api.ts`, `server/work.ts`, `src/hub/jobs.ts`, `src/styles.css`, `src/factory/settings/SettingsPage.tsx`. Make the smallest edit there; put new UI in its own component file and new server logic in its own module.
4. **To ship, all in one go:** rebase on `origin/main`, run `npx tsc -b` (then `git checkout tsconfig.tsbuildinfo`) and `npx vitest run`, push your branch, open a normal pull request (`gh pr create -R Matan-Morduch/pr-review`), and merge it yourself straight away (`gh pr merge <n> -R Matan-Morduch/pr-review --squash --delete-branch`). The description says in plain words what changed, how you checked it, and anything risky (data shape changes); it is the record of the change. Never push to main directly: always through your pull request. If the merge fails because main moved, rebase, push your branch again (force-push only your own branch) and merge.
   A session started inside the Anchor mono folder gets mono's hook that forces `--draft` on `gh pr create`. That rule is mono's, not this app's: create it as asked, then `gh pr ready <n>` and merge.
5. **Deploy right after every merge**, without asking: in the main checkout `git pull --ff-only && ./scripts/deploy.sh`. `deploy.sh` refuses to run outside the main checkout, off `main`, when main is not exactly `origin/main`, with uncommitted changes, or while another deploy runs; if it refuses because another deploy runs or main moved, pull and run it again. Tell Matan in one line which pull requests the deploy shipped.
6. **Never undo another session's change** to make yours pass. If their change breaks yours, or yours needs theirs changed, stop and tell the user.
7. **Data on homebox is shared by everyone.** Never hand-edit `~/pr-review/data` while the app runs unless the user asked for that exact repair, and back the file up first.
8. Tell Matan at the start which topic you took, and at the end the pull request link and that it is merged and deployed.

## One way to name a ticket

A project is the parent ticket; a sub-ticket never looks like a project. A ticket without a parent is its own project, and "No project" is only for what names no ticket at all. Where a ticket or PR belongs is decided only by `placesOf` in `src/factory/projectOf.ts` (in a page: `usePlaces()`), and shown with `ProjectPath` or `NamedTicket` from `src/factory/ui/ProjectPath.tsx`: the name first, the id small, "project › sub-ticket". Never show a bare id where the name is known, and never work out a project in another place. For a ticket that no tracked project lists, `server/ticketFamilies.ts` asks Linear for its parents, at most once an hour per ticket.

## A reload must not cost the user anything they built up

**Applies to:** every change, because almost every change ends with the user pressing ⌘R, and edits to `src/App.tsx` can remount the page on their own.

**Why:** the user reviews in the running app while the agent changes it. Anything kept only in React state or a ref is wiped by ⌘R, by a page change between PRs, and by an app restart. On 27 Nov 2026 a routine change plus ⌘R wiped the step history (⌥⌘← / ⌥⌘→) in the middle of a review.

**The rule:**

1. Before telling the user to reload, ask: what does the page hold right now that is not saved? If the answer is not "nothing", save it first (see 2) or say so plainly in the same message.
2. State the user builds up by working is saved as they go, keyed by PR (and by review round where it belongs to one), in `localStorage` or on the server. Never only in `useState` / `useRef`. Already saved this way, keep it so:
   - viewed lines (server), comments, questions and review rounds (server)
   - step history of the drill-in and step navigation (`pr-review.step-history`)
   - jump history of the drill-in inside the Files view, per PR (`pr-review.files-history`)
   - every box with Ask now and Request a change, the note for a stopped merge and the reason to prepare a review again, with their half-written text (`pr-review.drafts`, see `src/lib/drafts.ts`; `pr-review.console-drafts` is read once and moved here); a box closes only on Esc, Cancel or after it was sent
   - what kind of ordering run is in progress, per run id: a repair or "place new lines" (`pr-review.order-modes`, see `src/review/orderCheck.ts`)
   - which walkthrough you look at, From the code or From the tests, per PR (`pr-review.walkthrough-kind`); both pages (server, `data/explain/` and `data/evidence/`)
   - last tab per PR (`pr-review.last-tab`), current step, Steps or Files, and the view of the Claude tab (URL); old tab names still open, see `src/factory/prPlace.ts`
   - failed runs whose log you opened (`pr-review.seen-runs`): they are no longer the state of the PR
   - your place in the first setup and what you skipped there (URL and server, `data/setup.json`); the practice review, per browser tab (`pr-review.setup-practice` in `sessionStorage`)
   - full screen on or off, per browser tab (`pr-review.full-screen` in `sessionStorage`)
   - width of the comment and question boxes in full screen (`pr-review.comment-width`)
   - context lines hidden by hand, per PR and file (`pr-review.hidden-context`)
   - the half-written message to Claude on a project, per project (`pr-review.orchestrator-drafts`); the conversation itself, and how many messages ago it got the full rules (`rules`) (server, `data/orchestrators.json`)
   - the priority of each project (server, `data/priorities.json`) and on which machines something is not at its usual CPU share (server, `data/cpu-groups.json`)
   - a project's settings, bug tickets seen, rollouts, jobs and activity (server, `data/automation.json`, `data/jobs.json`)
   - whether "2 more" of the strip on a PR page is open, per browser tab (`pr-review.strip-open` in `sessionStorage`)
   - PRs where the builder-files notice was dismissed (`pr-review.skip-dismissed`); the skip rules themselves and the PRs they were applied to (server, `data/skip-review.json`)
   - the answers to How much may Claude do by itself? in a create sheet, per kind, until the item is made (`pr-review.setup-answers`); your usual answers and the table (server, `data/autopilot.json`)
   - Open in production: the choice, picked flags, channel, changed text and pictures, per feature (`pr-review.item-view` through `useKept`); what was opened and sent (server, `data/item-releases.json`); the draft and its pictures (server, `data/jobs.json`, `data/media/`)
   - work items: the ask bar draft per item (`pr-review.work-drafts`), half-written own answers per question (`pr-review.work-answers`); notes, links, files, answers the conversation and the machine that could read the design (`designOn`) and the parts added in the chat that are not needed (`droppedParts`) and what you answered on the page to a part that waited (`partAnswers`) (server, `data/work/`)
   - sessions that were asked for and wait for room on a machine, or open right now: the whole request, since when, why, and the machine that was asked last (`waiting` of the work item; `noRoom` and `noRoomSince` of its `launch` for a part whose session is not written yet) (server, `data/work/`)
   - bugs and questions of the test on demo: what you answered, skipped or asked, and what Claude on the project settled in the chat, with its pull request (server, `data/devtest-questions.json`)
   - New: what you wrote until you start (`pr-review.new-sheet`), and whether Options is open (`pr-review.new-options`)
   - a half-edited table of Autopilot, per project (`pr-review.autopilot-drafts`); what you pinned (server, with a copy in `pr-review.favorites`)
   - a half-edited Linear ticket draft per work item (`pr-review.ticket-edits`), dropped when Claude drafts again
   - Activity: the open run, the view and the filter of the log (URL); a half-written message to a run or to a Claude in a session of its own (`pr-review.drafts`); the first task of a session that asked whether it may trust its folder (on its machine, `~/pr-review-work/first-words/`, removed once sent); messages that wait for a run to end (server, `waitingMessage` of a job in `data/jobs.json`, `data/run-messages.json` for a PR)
   - Work: the project it is filtered on (URL, `in=`), the choice of the Show menu (URL, `filter=`), which projects are open (`pr-review.work-open`), also under Pull requests and Tickets (`pr-review.lists-open`); a half-written answer in a row (`pr-review.inbox-answers`)
   - Settings › Review › How Claude prepares a review: the half-edited rules (`pr-review.drafts`); the owner's version of the rules, the extra rule and the corrections left out (server, `data/order-rules.json`); the rules each order was sent (server, `data/order-rules-sent/`); the pull request typed under Try on a pull request (`pr-review.drafts`) and the last try (server, `data/order-try.json`)
   - a preview dev test: its list, removed and added lines, Not a bug marks and fixes, what a pushed fix waits for before its retest (`retest`), the job and commit of its videos, and which ready PRs were looked at for a test by itself (`seen`, `autoSince`) (server, `data/preview-tests.json`); the half-written Also test… text (`pr-review.drafts`)
   - the versions of the team's Claude skills per machine, the last check and the last change (server, `data/team-skills.json`)
   - the machines whose Claude sessions are unfolded on Settings › Connections (`pr-review.machine-sessions-open`)
   - the flows opened on Settings › How to use (`pr-review.how-to-use-open`)
   - the message of the deploy sheet (`pr-review.deploy-message`); the typed confirmation and `--force` are never kept, on purpose
   - the machine and folder chosen in the Deploy setup until its check passes (`pr-review.deploy-setup`); the setup itself (server, `data/deploy.json`)
   - the sidebar of the places hidden or shown (`pr-review.side-hidden`), its width (`pr-review.width.side`), the projects opened or closed in it, unfolded merged PRs and Show all (`pr-review.side-projects`; `pr-review.pinned-open` is read once), its filter (`pr-review.side-filter` in `sessionStorage`); filters, notes, half-written texts and what you folded or opened on an item page (`pr-review.item-view`)
   - collapsed side panel, text sizes, the parts of Settings opened with Show (this browser, `pr-review.settings-more`); shortcuts, click keys and what folds in a review (server, `data/settings.json`, with a copy of the shortcuts in `pr-review.settings`); archived projects (server, `data/archived-projects.json`); the Slack channels watched for alerts and escalations (server, `data/alert-channels.json`)
3. New navigation or working state (a new kind of history, a selection, a filter, an open panel, a half-written text) gets the same treatment in the change that adds it.
4. Known gaps, fix when touching them: the edit box of an existing comment, undo stack of viewed marks, scroll position per tab, the transcript cache of the console.
5. When a change alters the shape of something saved, read the old shape too. Do not drop the user's saved state because the format moved.

## Checking a change in a browser

**Applies to:** every time an agent opens the running app (`http://homebox:5199`). To check your own work use the sandbox instead (`scripts/sandbox.sh`): there every button may be clicked, and the rules below do not apply.

**Why:** every PR the running app shows is one the user is really reviewing, and the review data under `data/` is their real work. A test browser that can write, or a window that pops up over their screen, disturbs that work.

**The rule:**

1. Headless only. Never open a visible browser window on the user's PRs.
2. Every test script blocks all requests to `/api/**` that are not `GET`, before the first page load:

   ```js
   await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()))
   ```

3. Do not click controls that change a review, even with writes blocked: Send review, Generate or regenerate the order, viewed marks, approve, merge, close PR, anything that starts a Claude run. Opening menus, tabs and panels is fine.
4. Do not write to any `data/*.review.json` to test something, and do not start a Claude run on a PR to test something. Test logic with Vitest and made-up data (fakes) instead.

## Every button answers the click at once

**Applies to:** every button, link-button or control that does something when clicked, in every change. Added 13 Dec 2026, because a slow button made the user click twice and the work ran twice.

**The rule:**

1. A click must show something at once, before the server answers. Every `<button>` gets a pressed look for free (`src/components/actionButton.css`, loaded in `src/main.tsx`). Do not override it with `:active` styles that remove it.
2. **A button that starts server work is an `ActionButton`** (`src/components/ActionButton.tsx`), never a bare `<button>`. Its `onClick` must **return the promise** of that work (`onClick={() => act(...)}`, not `onClick={() => void act(...)}`). While the promise runs the button shows a spinner, gets `aria-busy` and ignores more clicks; `busyText` replaces its label if you want words like "Sending…". A callback prop that ends in server work returns `unknown` (or the promise), never `void`, so the promise reaches the button.
3. A form that sends on submit keeps a `sending` state that is set before the request and disables its submit button until the answer comes.
4. `installClickGuard` (`src/lib/clickGuard.ts`, installed in `src/main.tsx`) swallows the second click of a double click on every button, and every click on a button that is `aria-busy`. A button meant to be clicked fast again and again (previous / next, back / forward) carries `data-repeat`.
5. Test the logic in `src/lib/actionGate.test.ts` and `src/lib/clickGuard.test.ts`; check a new button headless with non-GET `/api` calls blocked (see "Checking a change in a browser").

## Type index (drill-in), Go and TypeScript

Drill-in ("go to declaration") asks a real type checker first and falls back to text matching.

- `tools/typeindex/main.go`: standard-library Go program. Run in a Go module root with package folders, then `--`, then the files to report on. Prints every name used in those files with where it is declared (and the receiver type for methods), plus `impls`: which interface method each method in those files satisfies. It also checks the packages that declare those interfaces, to report the calls made through them.
- `tools/typeindex/ts.cjs`: the same answer for `.ts`/`.tsx`/`.mts`/`.cts` files, with the TypeScript compiler API. It groups the changed files by their nearest `tsconfig.json` and builds one program per group from the changed files and what they import, never the whole repository. Declarations in `node_modules` and locals are left out, like the Go standard library. It uses the repository's own `typescript` when it has a compiler API (6.x or older); otherwise the app's `typescript-api` package (TypeScript 6, the app's own `typescript` 7 has no such API) is sent once to `~/pr-review-tools/typeindex/typescript-<version>/` on that machine.
- `server/typeindex.ts`: copies both programs to the PR's machine (`~/pr-review-tools/typeindex/`, rebuilt when the source changes), runs them side by side in the PR's checkout only when the checkout is at the PR head commit, and caches the merged answer in `data/typeindex/` per checkout, commit, file list, tool sources and languages. `indexed` lists the files a checker really covered; the others keep text matching.
- `src/review/typeIndex.ts`: the app asks once per commit, in the background, when a review order exists. Until the answer is there, or when it fails, `src/review/receiver.ts` and `narrowTargets` (text matching) decide.
- It never writes into the checkout and never runs git commands that change it. Keep it that way: the user's Claude sessions work in the same checkout.

## Long-lived connections

A browser allows about 6 connections to the app at once, shared by every open tab and window. A run stream (`useRunStream` in `src/review/useClaudeRun.ts`) holds one for as long as it is open. On 2 Dec 2026 three open PR tabs held all six, and a fourth tab could not load at all. So: a stream closes while its tab is hidden and reopens when it is shown (the server sends the whole run again on connect), and a stream is opened only while something needs it. Do not add a connection that stays open per tab without the same care.

**One stream says what changed; pages do not poll.** A page that shows server data uses `useTopic(topics, refetch)` (or `watchTopics` outside React, both in `src/lib/stream/useTopic.ts`), never its own `setInterval`. It fetches at once, again when a topic moves, every 5 minutes to be safe, and at `downMs` only while the stream is down. With HTTPS (or localhost) one visible tab holds the stream for all tabs through `navigator.locks`; over plain http every visible tab has its own, and gives it up while its page holds two run streams. Run streams go through `useRunStream`, which counts them.

Data written with `writeJson` announces itself: the file name is the topic (`topicsOfFile` in `src/lib/topics.ts`). Data written any other way needs `bump('topic')`. What the app must ask for elsewhere (GitHub, a machine) is asked by a timer on the server (`server/watchers.ts`), which bumps when the answer changed. A `GET` must never change the data it reads, or the page wakes itself for ever. Check with `node e2e/stream.mjs`.
What `readJson` returns is shared by every reader until the file changes (`server/keptJson.ts`), because parsing the files for each request kept the app busy. Copy it, never change it in place; tests and the sandbox freeze it, so a change there throws.

**A PR page's GitHub data is kept on the server** (`server/githubCache.ts`, wired in `server/prGithub.ts`). Only a page that holds nothing of the PR yet asks `/api/pr` and `/api/conversation` with `kept=1` and gets the kept answer at once (never one unchecked for over 2 minutes); every other request, and every decision on the server (`loadPr`), checks GitHub first. A light GraphQL query (head sha, updatedAt, state, checks, review decision, comment counts) checks kept answers behind the page, and the `pr-github-watch` timer every 15 s while somebody looks; a PR whose answer moved is reloaded and announced as `github-pr:<repo>#<n>`, which the PR page reloads on.

## Jobs and Autopilot

`server/jobs.ts`, `server/automation.ts` and the hand-off in `server/orchestrator.ts` start Claude runs that write for real: Linear tickets and states, Slack messages, branches and draft pull requests, a merge of the dev test plan PR in `playwright-e2e`. Outside the sandbox never start a job, turn on a project's Autopilot, or send a hand-off to test something (`POST /api/jobs`, `PUT /api/automation/settings` with `auto: true`, `POST /api/orchestrator/handoff`). The decisions are pure functions in `src/hub/jobs.ts`, `src/hub/automation.ts` and `src/hub/orchestrator.ts`; test those with made-up data. Read-only jobs (`done-report`, `investigate`, `spec-sync`, `improvements`, `replies`) may be run when the user asks. Every timer goes through `registerTimer` in `server/timers.ts` (see "Timers").

Every job prompt forbids merging, marking a PR ready and touching production. Keep that sentence when changing a prompt.

**Autopilot decides what starts by itself.** Each project has a switch and a table of actions, each By itself, Ask me or Never (`data/autopilot.json`). The levels on the screen (Off, Ask me first, Recommended, Custom) are names for such tables (`src/factory/autopilotLevels.ts`), and the choice for all projects is copied into the projects that follow it. Never replace a saved table that fits no level: it is Custom. One pure function says run, ask or skip: `decide` in `src/factory/autopilot.ts`. What it could do now is read from the state by `candidatesOf` in `src/factory/autopilotWork.ts`, and `server/autopilotRun.ts` does it. So a new automatic step is a new candidate with a row in the table and a manual button beside it, never an extra `if (settings.auto)`. A click is answered once: `POST /api/proposals/act` carries a key. Messages and new tickets made by itself go through the send queue (10 minutes, and only in the hours messages may go to other people). A check on demo writes nothing in Linear: the app moves the ticket and comments from its answer, so the move has an Undo. Preparing the next review (`server/prepareNext.ts`) starts a real order run: outside the sandbox never start one to test it.

## Work items (Start work)

`server/work.ts` starts Claude runs that can write for real: worktrees and branches on a machine, Spec Kit files, herdr agents, draft PRs, a Linear ticket (`create-ticket`) and a Slack reply (`reply`). Outside the sandbox never run a step to test it (`POST /api/work/step`, `POST /api/work/investigate`, `POST /api/work/alerts`); test the parsers and `applyResult` with made-up answers, as `src/work/*.test.ts` do. `create-ticket` and `reply` run only after the user confirmed in the page; keep the second confirmation.

## Deploy to production

`server/deploy.ts` runs `yarn lifecycle deploy` on the deploy machine: a real deploy posts to Slack, pushes `anchor-deployment` and dispatches a workflow. Outside the sandbox never call `POST /api/deploy/run`, never click Deploy, and never run lifecycle without `--dryRun` to test something; test with the fake lifecycle (`sandbox/bin/yarn.mjs`, `src/deploy/deployRemote.test.ts`). A dry run (`POST /api/deploy/refresh`, the `deploy-dry-run` timer) moves the checkout for about a minute and resets it, so it runs only one at a time. Keep the checks in `DEPLOY_SCRIPT` (branch, clean checkout, nothing unpushed, no lifecycle by hand, freeze) before lifecycle starts, and never add freeze or unfreeze buttons unless Matan asks. The setup on the Deploy page (`SETUP_SCRIPT`) only reads, fetches and clones into a new folder; it never runs lifecycle.

## Machines

A PR's Claude sessions and checkout live on one machine, kept in `data/machines.json` (`server/machines.ts`). Server code that talks to a machine for a PR must take the host from `hostOfPr(ref)`, never from `SSH_HOST` directly and never from the browser: a run request's `host` is set by the server. A host must match `SSH_TARGET` in `server/vm.ts` before it reaches `ssh` (it must not be able to start with `-`). The host `local` is this machine without ssh; a message names a host with `hostLabel`, and a command shown to a person comes from `src/lib/sshCommand.ts`. Code that gives a PR its first session (`target` in its review file) calls `pinPrMachine(ref)` first: the checkout was found on the machine the PR has without a session, and that machine must stay its own once the session exists (on 20 Dec 2026 a stale saved machine sent every order of #15405 to homebox while its checkout was on dev-vm). A session in a build session's own checkout (`pr-review-work/sessions/<name>`) always counts as on that build machine (`prMachineOf` in `src/work/builtOn.ts`).

When a machine does not answer, its work waits and new work starts elsewhere (`usableMachine`). "Move to another machine" (`server/moves.ts`) takes each branch as it is on GitHub, gives it a fresh session and only then changes where it belongs; what was not pushed is redone there (`redo` on the work item, `src/work/redo.ts`), and the page says so. It works only while the old machine is down. Never push unfinished work early, not even to a hidden ref: the user decided against it. Old sessions that went on there are stopped when it answers again.

**CPU by priority** (`server/cpuGroups.ts`, timer `cpu-share`) moves running processes of real projects into groups, or slows them on a Mac. Outside the sandbox never change a priority to test something: test the rules in `src/hub/cpuGroups.test.ts` and `src/hub/cpuShare.test.ts`, and on a machine only with processes you started yourself. It does nothing in the sandbox or a test. It must never move herdr, tmux, a login or a process of no project, and never free a process it did not slow.

## The owner's name

Every teammate has an own copy, so no text says "Matan". Use `ownerName()`, `ownerFullName()` and `branchPrefix()` from `src/lib/owner.ts`, and no "he" or "his" for the owner. The name can arrive after the start, so a text with the name is a function (`SAFETY()`), never a constant. Text that is saved and read back (`<ask-…>`, "… adds:", "… reviews the plan before the build") must be recognised with any name, "Matan" included. `src/lib/ownerWords.test.ts` checks the first and the function rule. In tests the owner is Matan (`src/lib/ownerForTests.ts`); in the sandbox too.

## Run tiers

Every Claude run has a tier (`src/lib/runPolicy.ts`): what it may write is enforced with deny rules on the command line, not only asked for in the prompt. A new run kind, job or work step needs an entry there and in the table of `src/lib/runPolicy.test.ts`; a kind without one gets the strictest tier and will not be able to do its job. When a prompt starts to need a new tool, change its policy in the same change. The tier and the host are decided on the server, never taken from the browser. Text other people wrote goes into a prompt only through `untrusted` (`src/lib/untrusted.ts`).

## Review less: tags, folds, the pre-review

- A step folds only when Claude tagged it `mechanical` **and** `src/factory/mechanical.ts` proves it. The proof is conservative: any doubt is "not proven" with a reason, never a guess. When you widen it, first add the tricky case that must stay open to `src/factory/mechanical.test.ts`. Paths from Settings › Review › Always open are open whatever the proof says.
- `server/reviewSteps.ts` judges the steps and keeps the proofs per order and commit (`data/step-proofs/`). If GitHub, the machine or the `git grep` does not answer, every step stays open.
- `server/preReview.ts` starts real Claude runs on PRs of projects with Autopilot on, and a fix turn that pushes to your branch. Never start one to test it (`POST /api/pre-review/run`); test the rules in `src/factory/review/preReview.test.ts`. It must never hold a PR back for ever: each new reason to wait needs its way out there.
- After a preview test with every line green the timer `preview-tests` starts a real recording (`preview-video`): it signs in on demo and makes data there. Never start one to test it; the sandbox flow is `node e2e/factory/run.mjs --kept preview-devtest`. The videos must never hold Merge back.
- `server/autoPreview.ts` starts a real preview test of a ready frontend PR by itself, through the Autopilot row `preview-test`. Never start one to test it; the rules are in `src/hub/autoPreview.test.ts`, the whole way in the sandbox is `node e2e/factory/run.mjs --kept auto-preview`. It looks at GitHub only in the pass, never in a GET. The same rule holds: it must never hold a PR back for ever (`HOLD_MS`).
- `POST /api/rule-proposals` with `yes` starts a run that opens a pull request. The requests that count as the same are decided in `src/factory/review/repeatRequests.ts`.

## Keyboard shortcuts

Every shortcut must be changeable in Settings. See "Keyboard shortcuts" in `README.md`.

## Merge queue

`server/mergeQueue.ts` merges real PRs and marks drafts ready by itself. Outside the sandbox never queue, cancel or trigger a merge to test it (`POST` / `DELETE /api/merge-queue`), never call `POST /api/merge-queue/commit-past-hook` (it pushes a merge commit made without the repository's hooks to a real branch), and never call `POST /api/pr/close` (it closes a real PR); test the rules in `src/hub/mergeDecision.test.ts`, `src/hub/mergeDecisions.test.ts` and `src/hub/mergeHookScript.test.ts` with made-up facts and throwaway repositories. Committing past a hook is only ever the app's act on the user's click: never let a Claude run skip a hook.

## Sessions that wait for room

Every Claude session of a build goes through one line, `server/waitingSessions.ts`: it is saved with its work item before any machine is asked, and `decideWaiting` in `src/work/waiting.ts` says who starts now and who waits for what. Never open a session past it, and never in a second place.

- **The order:** High projects get the next free place first, then Normal, then Low (`readPriorities`); within a level the oldest wait. A running session is never stopped to make room.
- **High and Normal** move to the freest machine that has room. **Low** waits on its own machine and never moves by itself; after 2 hours (`MAX_LOW_WAIT_MS`) it starts there whatever the processor says. Too little memory or disk and a machine that does not answer hold every session, and the page says that this is why.
- **Never twice:** the claim (`opening`) is saved before the machine is asked. One that a restart cut off is looked for after 5 minutes on that same machine only; one whose machine stopped answering (`unsure`) waits for that machine, and only your click starts it elsewhere.
- **The timer** is `next-slices`: first who waits, then the next parts. It starts nothing while Autopilot is paused. A waiting session is the end of a start you or the table already allowed, so it has no row of its own there. **Start here now** and **Start on …** (`POST /api/item/start-session`) are your clicks and work while it is paused. Work that is closed, or whose project is archived, keeps its waiting sessions but starts none.
- `POST /api/item/start-session` opens a real session: outside the sandbox never call it to test. The sandbox flow is `node e2e/factory/run.mjs --kept waits-for-room`.

## Timers

Every repeating server task is registered with `registerTimer` in `server/timers.ts`, never with its own `setInterval`. Timers start only when the app serves: never in a build or under Vitest. With `PR_REVIEW_SANDBOX` or `PR_REVIEW_DATA_DIR` set only timers marked `harmless` run; mark a timer `harmless` only when it never reaches GitHub, Linear, Claude or a machine. `PR_REVIEW_TIMERS=off` stops all of them. `GET /api/timers` lists them with the last and next tick.

## Demo test data (`demo-tools/anchor-demo.mjs`)

- Creates test vendors, team members and client contacts on the DEMO environment only. Its hosts are fixed in the file; never add an option, variable or host that could point it at production.
- The app copies it to `~/.pr-review/` on the project's machine before a job that works on demo (dev test, investigate, check on demo) and tells Claude about it in the prompt.
- It saves what it creates in `~/.pr-review/demo-accounts.json` on that machine (mode 0600) and returns the saved account on the next call; `--new` forces a fresh one. Never copy that file elsewhere or print its passwords.
- Running it with `--new`, or on a machine with nothing saved, creates real accounts on demo. Do that only when a test needs one.

## Bug jobs: one session per bug

- Jobs of different bugs run side by side (`MAX_PARALLEL` per project); two jobs of the same bug never overlap, because they resume the same Claude session (`sessions` in `data/jobs.json`, saved only after a job finished well).
- Every bug is fixed with the same Spec Kit bug flow: a bug ticket under a project (`bugFlow` in `src/work/bugFlow.ts`) and a bug from New or an alert (`src/work/prompts.ts`). Change them together, and keep the words for a machine without the skills. `POST /api/machines/bug-skills` and `POST /api/setup/bug-skills` write in `~/.claude/skills` of a real machine: outside the sandbox never call them to test something.
- When a fix job returns a pull request and its worktree, that session becomes the PR's review session (`onFixOpenedPr` in `server/api.ts`), unless the PR already has one.
- `grant-feature`, `flag-status` and `open-flag` use the user's demo Backoffice token from `~/.pr-review/demo-backoffice-token` on that machine. Never print, copy or move that file, never send the token to any host but the demo Backoffice, and keep the commands limited to vendors the script created. `open-flag` only adds a business override for such a vendor: it must never open a flag for everybody or close one. `create-flag` creates a missing flag, always closed, scope `FE` or `MGMT` only, and refuses an existing key (the Backoffice route would replace it).
- `server/production.ts` is the only code that reaches production Backoffice, with the user's own key from `~/.pr-review/production-backoffice.json` on the server (0600, never in `data/`). Its host is fixed in the file. It may read flags and set one existing flag to open, only from the click in the Open in production sheet: never by itself, never from a timer, Autopilot or a Claude run, and it never closes, creates or deletes a flag. Never print, copy or move that file, never send the key to a page or a log, and keep `NO_PRODUCTION_KEY` in `src/lib/runPolicy.ts` on every tier. Tests and the sandbox use the made-up production of `server/sandbox/production.ts`.
- The preview dev test's **Backoffice token** check (`TOKEN_SCRIPT` in `server/previewTests.ts`) only stats that file and checks it is readable; it never opens it. Keep it so. A missing one is typed on the card and written there by `server/ownSecret.ts`, which never replaces or reads that file. Never put a typed secret or a sign-in code (`server/signIn.ts`) in `data/`, an event, a log, an error or a command.

## A bug with more than one part

- A bug can carry a hold ("another part is still open", `holds` in `data/automation.json`). While it is set, the check on demo tests only the merged part, never moves the ticket, and the card waits with the teammates once that check passed. Once the hold is released the app checks on demo again, and then the ticket may move.

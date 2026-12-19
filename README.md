# pr-review

Local PR review tool with line-level "viewed" tracking.

## Purpose

GitHub lets you mark a whole file as viewed. This marks single lines or ranges, folds them away,
and keeps them folded across pushes as long as the line and its neighbours did not change.

## Usage

The app runs on **homebox** (a Linux machine on Tailscale), all day, as the systemd user service `pr-review`: open `http://homebox:5199` from any device on the tailnet, or the Mac app (`macos/install-app.sh` builds it). It listens only on the Tailscale address. The review data lives on homebox in `~/pr-review/data` and is copied every night to `~/backups/pr-review` (14 days kept). `scripts/deploy.sh` also takes a copy before every deploy (`predeploy-<time>.tar.gz`, last 20 kept) and runs `scripts/data-check.mjs` before and after: it fails when a data file is gone, no longer parses, or there are fewer PR reviews.

```bash
./scripts/deploy.sh                # check, copy the code to homebox, build there, restart the app (about 5 s)
ssh matan@homebox systemctl --user status pr-review
ssh matan@homebox journalctl --user -u pr-review -n 50
```

This folder on the Mac is the workbench; changing a file here does nothing until a deploy. To try a change locally without touching real data:

```bash
npm ci
scripts/sandbox.sh      # port 5298, see "Trying a change safely: the sandbox"
```

The machine that runs the app needs the `gh` CLI logged in (`gh auth login`); the server reads the token with `gh auth token`. homebox reaches dev-vm through Google's tunnel with a service account, so no `gcloud auth login` is needed for the app.

### HTTPS on the tailnet

Plain `http://homebox:5199` works, but a browser gives it at most 6 connections and no shared lock between tabs. `scripts/https.sh` puts the same app on `https://homebox.<tailnet>.ts.net` with `tailscale serve`. Run it once on homebox; it says what it will do and asks first:

```bash
ssh -t matan@homebox 'cd ~/pr-review && scripts/https.sh'         # status: look only, off: undo
```

- Once per tailnet: turn on MagicDNS and "HTTPS Certificates" at https://login.tailscale.com/admin/dns. Certificates are public, so the machine's and the tailnet's names appear in a public log. The app stays reachable only from the tailnet.
- `tailscale serve` hands requests only to 127.0.0.1, so the app also listens there when its own address is another one (`server/loopback.ts`).
- The service needs `.ts.net` in `PR_REVIEW_ALLOWED_HOSTS` (it has it).
- The old address keeps working. A page opened there offers "Move this browser there" in the notifications, which carries the settings and drafts of that browser over.
- The Mac app: `PR_REVIEW_SERVER_URL=https://homebox.<tailnet>.ts.net ./macos/install-app.sh`.
- `node e2e/https.mjs` checks the app behind a local HTTPS and HTTP/2 proxy.

Shortcuts, the clicks of the key map and the feature flag are saved on the server (`data/settings.json`) and shared by every browser. Text sizes, drafts, step history and open panels stay in the browser and belong to the address the app is opened at. They were carried over once from the old `127.0.0.1:5199` to `homebox:5199` (`data/local-state.json`, the script in `index.html`).

Enter a PR as `123` (default repo), `owner/repo#123`, or a GitHub PR URL.

- Click a line's number gutter: mark that line viewed.
- Drag over the gutter: mark the range.
- Click a striped "N viewed lines" bar: show them again; click or drag their gutter to un-view.
- "Mark hunk viewed" (hover a hunk header) and "Mark file viewed" for bigger steps.
- Fold-up / fold-down arrows in the blue cells show 20 more lines of the file above or below a hunk.
- Cmd/Ctrl+Z or the toast's Undo reverts the last change.
- When every added/removed line of a file is viewed, the rest of the file is marked viewed too.
- The "Viewed" checkbox in a file header marks or unmarks the whole file.
- A PR has three tabs. **Changes**: the diff, as Files or as Review steps. **Claude**: the session, the review cycles and the ordering history. **GitHub**: description, comments, reviews with inline threads, commits; read-only.

## Hub, projects and stacks

Opening the app without a PR shows the **Hub**: your projects. A project is one parent ticket; add it by typing the ticket id (`ANCR-1234`). It collects your PRs that are linked in Linear to that ticket or to any sub-ticket, plus PRs whose title carries one of those ticket ids. PRs by other people are left out.

- **Linear access** (Settings → Linear access): paste a personal Linear API key. It is checked, then stored only in `data/config.json` (owner-readable) and never sent to the browser again. Without a key a project shows only PRs matched by the ticket id in the title, and no sub-tickets.
- **Project page** (`?project=ANCR-1234`): every PR sits under the PR it is based on, with its status, size and one action. The side panel lists what can be reviewed in parallel, and the PRs that are behind their parent.
  A merged parent keeps its children: when a PR merges and its branch is deleted, GitHub moves the child PRs to the base of the merged PR. The tree still shows them under the merged PR (GitHub records the old base). "Behind" and Restack use the open PR the child is based on now.
- **Drawer**: the button at the far top-left of every screen opens a tree of project → tickets → PRs. Circles are PRs with your review status; squares are tickets with their Linear status.
- **Inside a PR**: a breadcrumb back to the hub and project, a line showing where the PR sits in its stack, and one bar that says what state it is in with the one button that fits it.

PR status:

| Status | When |
|---|---|
| Merged / Closed | from GitHub |
| Approved by you | you pressed Approve; stored with the commit and a hash of the diff |
| Changed since approval | the head moved and the diff is no longer the one you approved (a pure restack keeps the approval) |
| With Claude | a review is sent, or answered and not yet continued |
| In review | you viewed lines, wrote comments or generated an order |
| Ready to start | untouched, and its parent is approved or merged (or it is based on a branch outside the project) |
| Waiting on parent | untouched, and its parent is not approved yet — it can still be opened |

Approval is local to this tool; it does not touch GitHub.

**Restack.** When a parent got new commits, the project page offers "Restack N PRs…". It lists the branches in order and, after you confirm, asks Claude to rebase each onto its updated parent, test and push with `--force-with-lease`, stopping at the first conflict it cannot resolve safely. The run uses the Claude session of the PR the stack is rebased onto, so that PR needs a session picked first.

Projects are stored in `data/projects.json`.

## Review with Claude

Claude Code runs on the machine of the PR over ssh (see "Machines"; `dev-vm` unless you chose another, its host can be changed with `PR_REVIEW_SSH_HOST`), headless, in auto permission mode with the limits of its tier (see "What a run may do").

1. The bar under the title holds the one main action. **Order the review** takes the one free session in this PR's own folder by itself (`src/review/sessionPick.ts`). Two sessions, two folders, a session running in a terminal, or none: the bar says "Needs a session" with the reason, and you choose from the session chip at the top right. The chip shows the machine, free or busy, and how full the context is.
2. Claude splits the lines you have not viewed into small steps ordered as a call tree (one root per endpoint with its route and its part of the acceptance test, every caller before what it calls; one function plus its tests per step). The Steps list on the left is that call tree. Lines it misses land in an "Unsorted" step. Without an order the files show in their own order, and you can read and comment at once.

   The rules live in `skills/review-order/SKILL.md` — edit that file to change how the order is made. It is sent with every order request and copied to `~/.claude/skills/review-order/` on the VM, so `/review-order` also works in a terminal session there.
3. Walk the steps with `j` / `k`, or **Viewed, next step**. Write about a line (blue `+` on hover, or `c` / `q`) or about the whole step. Every box has the same two buttons: **Ask** (an answer now, nothing changes) and **Add to review** (a request for the next send).
4. **Send review**: Claude gets every comment, makes the requested changes, answers the questions, pushes, and replies per comment. Each reply shows inline under its comment (and under **Review cycles**) with a status: Done, Partly done, Not done, Answered or Claude asks.

   How Claude replies is defined in `skills/review-reply/SKILL.md` — "Done." for an implemented request, a short reason when it did not do it, only the answer for a question. Edit that file to change the reply style; it is sent with every review.
5. Reply in a thread with the same two buttons. Answering a question from Claude is **Add to review** too. When an answer proposes a change you see "Claude suggests … Add to review"; nothing is added by itself.
6. The next order starts by itself after a send that pushed and asked nothing, and when commits land, also with the page closed: the new lines get a place in the steps you are reading (`server/afterReview.ts`, `server/placeOrder.ts`). Each one is an event with **Undo**. **Reorder…** does it by hand: new lines only, everything, in a fresh session, or keep the first order.

While Claude orders, the sidebar shows a timer and a progress bar estimated from earlier runs (median for this PR, else all PRs, else 6 minutes). Reorder… can take a reason, which is sent to Claude and stored. Every ordering run is recorded in `data/order-log.json` (when, PR, cycle, reason, duration, input size, steps produced, unsorted lines, tool calls, settings, failures) and listed under **Claude → Ordering history**.

**Claude → Conversation** shows the whole Claude session, read from its session file on its machine: your messages, Claude's answers, tool calls (grouped, click to open) and the run in progress. Requests the app sends are folded to one line such as "Order request · cycle 2". The box at the bottom has the same two buttons, Ask and Add to review. The view shows the last 300 entries, with a button for earlier ones, and re-reads on Refresh, on window focus and when a run ends.

**Ask on a PR with no session.** A question on a line or a step, a follow-up, or a message in the Claude tab starts a session for the PR first and then goes out. The thread says "Starting a session on <machine>…". A PR of a project whose lead has a session gets a fork of the lead; otherwise it goes to the machine set for its project, or else to the least busy ready machine (`server/prSession.ts`). When that fails, for example because no machine answers, the box keeps your text and says what failed, with **Retry**. A box clears only once the app took the message (`src/lib/sendDraft.ts`).

**Ask while Claude is busy.** A copy of the session answers, in the same thread. The copy changes nothing. Questions wait for each other, so a follow-up knows the earlier answer, and the session itself learns them with your next message to it (`server/btw.ts`). Elsewhere in the app a message that starts with `/btw` does the same.

**Stop an answer.** While Claude, or a copy of it, answers a question on a line or a comment, or the question waits its turn, **Stop** sits next to "Claude is answering…". It stops the run the way every Stop in the app does (`stopRun` in `server/claude.ts`; a copy's run through `POST /api/btw/stop`). Your message stays, marked *Stopped*, and the box works again. A message of yours that nothing answered (stopped, or never answered) offers **Remove** on a line's question thread; an answered one does not. Removing the only message of a question removes the question (`withoutUnanswered` in `src/review/answers.ts`).

**Plain words.** Pages never print Claude's commands or JSON: `src/lib/plainRun.ts` turns them into words (hover for the exact command). Use it wherever a page shows what a run does.

**Notes for improving the tool.** The ⋯ of the box under a step has "Note for the tool": a note about the review itself (wrong order, step too big or small, confusing description, missing feature). They are never sent to Claude with the review. Claude → Review cycles → **Tool feedback** lists them and writes one report file, `data/feedback/<owner>__<repo>__<number>.md`, holding the notes, every ordering run, each cycle's steps, the comments with their replies, and the questions asked on lines. Give that file to an agent in this folder to improve the skill files.

**A review waits when the branch is busy.** Send review first checks the PR's checkout on its machine: a merge, rebase, cherry-pick or revert in progress, or tracked files with uncommitted changes, means someone else is working there. Then nothing is sent; the review is marked "waiting", the comments stay as written, and the app server checks again every 2 minutes, also with no tab open (`server/heldReviews.ts`), and sends by itself once the checkout is free. Claude runs the same check and answers `{"blocked": "..."}` instead of replies if it finds the checkout busy, which puts the review back into the same waiting state. A review sent after a wait tells Claude to look at what changed since the comments were written: requests that still fit are done, and one that no longer fits gets a `question` reply instead of a guess. The bar has Check now, Send anyway and Stop waiting.

**Walkthrough page.** Claude explains the whole PR on one page: open it from the PR's ⋯ menu. Nothing is generated until you click **Generate**. That runs the Anchor repo's `explain-diff` skill (`.claude/skills/explain-diff/SKILL.md` in the PR's checkout) with Claude on the PR's machine, in a fresh session of its own so the review session stays clean, read-only. Claude writes one self-contained HTML page to `~/pr-review-explain/` there; the app copies it to `data/explain/<owner>__<repo>__<number>.html` and shows it inside a sandboxed frame with no network access. It says at which commit the page was generated and offers **Generate again** when the PR has moved. It needs a checkout of the PR's branch and creates the worktree if there is none. On a PR with no session, Generate first starts the PR's session the way a question does (`server/prSession.ts`: the build session's machine, a fork of the lead, the project's machine, else the least busy ready machine), so the header shows that session. When the app would ask which session instead, such as a build session still running in the PR's folder, the walkthrough runs on its own in that folder and the header says `Claude · writing the walkthrough on <machine>`.

**Improving the tool.** **Improve the tool** in the drawer opens a page (`?improve=1`) with all notes grouped by PR and a **Run feedback review** button. That starts one Claude conversation on the machine that runs the app (homebox), inside the app's folder there (`~/pr-review`), with the notes, each session's report, this README and the three skill files inlined, and asks for ideas only: top changes, exact rule edits, short specs for app changes, and notes it did not act on. Follow-up messages continue the same conversation, and when you tell it to implement something it edits the rule files and the app in that folder, following `CLAUDE.md`. **Known gap since the move to homebox:** the next `scripts/deploy.sh` overwrites what it changed there, so use it for ideas only until that is solved. A conversation that began on dev-vm is handed over with its messages on the next message. "New conversation" starts over. Notes written after the last review are marked "new". **History:** once a note is dealt with, "Done" on the note, or "Move reviewed to history" for every note the last review already read, moves it to the History section at the bottom of the notes (folded by default). The Notes list and the feedback review hold only notes that are not in History; "Back to notes" brings one back. The conversation and the History marks are kept in `data/improve.json`; the notes themselves are not changed.

Conversations in the diff (comment threads, `?` question threads, Explain boxes) collapse to one line with the chevron on each. The ⋯ menu, or `c`, collapses or shows all of them. Threads marked Done collapse on their own once the next cycle starts. A thread whose line has since changed is not shown in the step view (it no longer belongs to any step); it appears at the top of its file in the Files view and stays under Review cycles.

Do not drive the same session from a terminal while the app is running it.

Review state is saved in `data/<owner>__<repo>__<number>.review.json`.

## Settings

Gear button, top right: Integrations, Machines, Skip review, Feature flags, Key map, Text size.

**Feature flags** are experiments and off by default. There is one now, the first below. The rest of the list is always on.

- **Types: approve last** — applied when the order is generated (adds `skills/review-order/types-first.md` to the rules). A changed data type (a value of the domain) gets its own step after the code that uses it, holding its declaration and its plumbing such as constructors and `Clone`, with an on-demand field table (what each field is for, which steps set and read it). Handlers, repositories and fakes get no such step: their declaration and constructor sit with their first method.
- **Drill-in links** — functions, methods and types declared in the PR become links in the code; a Back chip returns you. In Go, struct fields declared in the PR are links too (`i.PastAgreements` jumps to the field line); this needs the type index, so it appears once the type checker has answered.
  - ⌘-click: go to the step that declares the name. On the declaration itself (nowhere further to go) it lists the uses instead, like an IDE. A dot before the name picks the method, no dot picks the plain function; a chooser appears only when several declarations still match.
  - Go, once the type checker answered: only names it can resolve are links, including names declared in files the PR does not change. Those open a **peek**: the unchanged lines in a popover (Esc closes), without leaving the step.
  - Interfaces (Go, like GoLand): the type checker finds, across the whole Go module, the types whose method sets satisfy an interface (value or pointer receivers), also in packages the PR does not change. ⌘-click on an interface name or an interface method at its declaration lists the implementations (one jumps straight there); ⌘-click on a type or method that implements an interface goes up to the interface, or its method (several: a list, the larger interface first). ⌘-click on a call through an interface offers the interface method and its implementations. A type or method that satisfies an interface is marked `← implements Iface` / `← implements Iface.Method`, and an interface `← implemented by A, B`. ⌥-click on an implementing method also lists the calls made through that interface method. Implementations outside the diff open a peek. The search reads only the packages whose method names could match (`tools/typeindex/main.go`, `crossImpls`); on mono a warm index takes 2–5 s. TypeScript: a class that `implements` an interface goes up to it the same way (implementations of a TypeScript interface are found only in the changed files).
  - Files view (Go, needs the type checker; works without a review order): the same clicks jump inside the Files view and flash the line, or open a peek. ⌥⌘← / ⌥⌘→ go back and forward through those jumps (saved per PR in `pr-review.files-history`).
  - ⌥-click: find uses in the changed lines. One use jumps straight to the line and flashes it; several open a list, production code first and tests last. Works on the declaration itself too. Matching is by name, so same-named methods of different types are listed together, and callers in unchanged files are not found.
- **Key map** — the step-history shortcut and both clicks above can be changed; picking a click the other action uses swaps the two.

### As a Mac app

```bash
./macos/install-app.sh   # builds ~/Applications/Software Factory.app (and removes the older PR Review.app); run again if the project folder moves or macos/PRReview.swift changes
```

A small native app (`macos/PRReview.swift`, WebKit window) with its own Dock entry and icon. The icon is `public/favicon.svg`, the same mark as the browser tab: a factory whose chimney is a git branch, above a conveyor of diff blocks. It is not a browser, so no browser shortcut collides with the tool.

- It stays in the menu bar when its window is closed, with the number of things blocked on you; the Dock badge shows the same number. The menu lists the first five; a click opens one. ⌘Q stops it.
- It is the only place notifications come from: when something new is blocked on you and you are not looking at it, outside quiet hours, once per subject in 10 minutes, several in one. A click opens the item. It asks `GET /api/notifications` every 30 seconds; what to tell is decided on the server (`src/factory/notify.ts`). Switch and quiet hours: Settings › General.
- ⌘N opens New….
- Opens the server on homebox (`PR_REVIEW_SERVER_URL` at install time changes the address). Only with a local address (`http://127.0.0.1:…`) it starts a server on this Mac when none runs; log in `~/Library/Application Support/pr-review/server.log`.
- Links to GitHub open in your default browser.
- Menu: Reload (⌘R), Open in Browser (⇧⌘O), zoom (⌘+ / ⌘- / ⌘0). Right-click → Inspect Element for dev tools.
- With a local server macOS may ask to allow access to the Desktop folder, where the project lives; after a rebuild it may ask again.

## Look and pages

Colours, fonts and buttons follow the design system from the redesign canvas (dark, Apple-style: background `#1c1c1e`, accent `#0071e3`), set once as CSS variables at the top of `src/styles.css`. The drawer (top-left button) lists Start work, Investigations, Today, Pull requests, Merge queue, Agents at work, Projects (the hub) and Improve the tool above the project tree.

- **Hub** (the home page, `?`): opens with **Needs you** (the same list as Today), then the projects with **Add project**. Projects whose PRs are all merged or closed fold into one line ("1 finished project … Show"); whether they are shown is kept in this browser. **Start work** is the one primary button.
- **Today** (`?today=1`): what needs you (see "The Inbox rule" below), what is on its way to master, what Claude is running, what is ready to review, and how many PRs merged today.
- **Merge queue** (`?merge=1`): the queue grouped by project, with each PR's state, **Open pull request** and **Take out of the queue** (asks once more).

## Start work: tickets, ideas, alerts and tasks

`?start=1` (the **Start work** button on the hub, or the drawer) is where new work begins. Four kinds share one full page (`?new=ticket|idea|alert|task`) with any number of links, a large notes editor and screenshots or files (paste a screenshot into the notes). Notes and links are kept in the browser until you start.

Each work item (`?work=<id>`) has one Claude conversation for its whole life, in its own git worktree (`~/pr-review-work/<id>`, branch `matan/<ticket>-work`, or `matan/<kind>-…` without a ticket) on its machine. The chat on the right of every step talks to that same Claude; notes, links and files you add later are sent with your next message or step. Unsent text (the chat, own answers to questions) is kept in `localStorage` (`pr-review.work-drafts`, `pr-review.work-answers`, `pr-review.new-work`).

- **Ticket:** Understand (Claude reads the ticket, the Slack threads and the design; the design canvas is read on the team-account machine, its boards are saved with the work and shown next to each part of the flow; a claude.ai design linked in the ticket's description is added to the work's links when it is created, so it is read too. The design is read first: Understand, Specify, Plan and Split wait for a read while a canvas link is unread, also one added later, and a guided feature reads a link you add at once. A read after Understand reads the ticket again, so "What Claude understood" names the boards; a read after the spec stops the planning steps and the Next card says "The design was read after the spec — update the spec" with **Update the spec** (Claude updates the spec, and the plan if there is one, to the boards) or **Keep them as they are** (`staleAfterDesign` in `src/work/work.ts`). The boards are copied to the machine of every herdr session the app opens, at the same path) → Specify and Clarify (Spec Kit; each question has up to three options and **My own answer**, passed word for word; Claude asks only what the ticket leaves open or contradicts, never what it answers even where today's code differs, and quotes the ticket lines it checked) → Plan (with the mandatory audits) → Split (tasks into slices with lanes and dependencies) → Build (herdr sessions, subagents, or the whole feature as stacked PRs; slices end as draft PRs) → Review → Ship → Verify. An open audit blocks Build until you answer it or let Claude write the tasks again (`src/work/buildGate.ts`). Plan and Split are the **Plan** phase of the phase bar; **Build** starts only with the build itself. After the split a guided run stops at **Review**, a step of its own on the item page: four parts, Spec (spec.md), Design (the saved boards), Tasks (plan.md and tasks.md) and Work split (work-split.md and the slices), read in a full-screen review (**Open full screen** on the card, or **Review the plan** on the Next card; the part and the focused row are in the address, `review=` and `row=`, so a reload keeps them, and Esc goes back). Each document is split into rows (heading, paragraph, list item, table row, code block, design board, slice; `src/work/planBlocks.ts`), and **+** beside a row (or c on the focused row) opens a thread like a line comment in a PR: **Ask Claude** asks a copy (fork) of the lead's session, which answers in the thread from the spec, boards, ticket and code, changes nothing and is never seen by the lead (the side questions of `server/btw.ts`); follow-ups carry the thread, and **Make this a change request** turns an answer into a comment. **Add review comment** keeps a pending comment until **Send review** (for the whole plan, or one part), which sends the lead one message with each comment, its part, file and quoted row, queued while the lead is busy. A sent comment shows Sent, the lead is working, then Addressed with the lead's reply; you Resolve or Reopen it. Threads find their row again by its words; a row that changed or went shows the thread as *Outdated* with the words it had (`src/work/planThreads.ts`, `planThreads` on the work). Each part has **Looks good** (it asks once when the part still has open threads); questions never hold anything. A part whose document changes after you marked it or sent comments on it shows *Changed since you looked*, lights up the rows that changed, and must be marked again. Approve waits for every comment to be sent or deleted. Keys, all changeable in Settings: ] and [ for the next and previous part, j and k for rows, n for the next open thread. Once all four look good, **Approve and build** approves and starts the build; Build stays closed until then. Marks and the approval are kept on the work with fingerprints of the documents (`planReview` and `planPrints`; `src/work/planReview.ts`, `server/planReview.ts`). A build that started before reviews existed goes on; its page offers **Review the plan**, and once you open that review no new slice starts until you approve (running ones go on). A build started with an approval never waits again, as its lead edits tasks.md while it builds. A build in herdr sessions moves to Review by itself once every slice has a pull request (`server/buildReview.ts`). When a slice opens its draft PR, the slices that wait on it are next: the Autopilot row **Start the next slices** decides (Ask me by default: an ask in the Inbox, "S1 opened its draft PR — start S2, S6 and S8?" with **Start**; By itself: they start without a click; Never: only your Build button). The project's switch does not stop it, the daily cap does (`server/nextSlices.ts`, `src/factory/nextSlicesAsk.ts`). **Slices at once** on the project page (2, 3, 5, or **As many as fit**: as many as the machines have room for under their CPU limits, the default for a new build) can be changed while it builds; a slice with an open session and no pull request holds a slot, and the app starts only as many slices as there are free slots. A slice the lead held back, or one no session was ever opened for, is started again by the app. Each waiting slice says why: which PRs it needs, the slots used and by whom, no room on a machine, or Autopilot's daily limit (`readyWait` in `src/factory/itemFeature.ts`). A resumed session's cost counts only what that run added (`countToday` in `src/factory/autopilotRecord.ts`).
- **Check the whole feature on demo, or not:** once every PR of a feature is merged, Verify asks for the dev test of the whole feature (**Run…**). **Skip the demo check** beside it asks once, with an optional reason, and the feature goes to Close: Verify shows as skipped on the phase bar (dashed grey, the reason in its tooltip), not as passed, and the History keeps the skip and why. A PR merged after the skip brings the check back. To decide before Verify, the feature's ⋯ menu has **Check the whole feature on demo: On / Off** (On by default). The plan step asks Claude for a suggestion with a reason ("Off: backend refactor, no behavior change"); an Off suggestion shows as a card to Keep it on or Turn it off, and changes nothing until you choose. With Off, a merged PR does not wait in Verify, and once all are merged the feature goes to Close by itself; the History says why. Off also keeps Autopilot's **Check the whole feature on demo** row from starting it for that feature; nothing else skips a check without you. Kept in `data/items.json` (`featureChecks`, `skippedChecks`, `skipNotes`; `src/factory/featureCheck.ts`). A bug's **Skip the dev test** is unchanged.
- **Idea:** a conversation with an "idea so far" page Claude keeps up to date; **Draft the ticket**, edit it, then **Create in Linear** (asks once more). It then continues as a ticket.
- **Task:** work that already exists. Claude finds or creates its ticket, writes a plan, and asks before anything that writes outside the machine.
- **Alert:** the app reads #rnd-escalations and #production every hour: the last day, plus the older ones still on the list (on the machine chosen for investigations in Settings → Machines). An alert that has an investigation already opens that one, also when you paste its link on the New page. **Investigate** starts a read-only investigation there with the Spec Kit bug flow's assessment; then fix (failing test first, draft PR), make a ticket, start an idea, or close. A drafted reply is posted in the thread only after **Send in the thread** and a second confirmation.
- **Reading design canvases:** Claude's canvas tools are off when it runs non-interactively, so design reads and the spec check run with `CLAUDE_CODE_ARTIFACT=1` (`claudeEnvPrefix` in `server/claude.ts`). On anchor-mac the team sign-in for ssh sessions comes from `~/.claude-team-token` (made by `~/setup-pr-review.sh` at its keyboard; `~/.bash_profile` exports it), and `gh` keeps its token in a file (`--insecure-storage`), because the macOS Keychain is locked over ssh. anchor-mac also runs `herdr server` as a login item (`~/Library/LaunchAgents/com.pr-review.herdr.plist`).
- **Spec vs design vs Slack:** for a ticket with a design canvas and a spec, the team-account machine compares them every morning at 08:00 (Israel time) and on **Check now**. It writes nothing.
- **Where it goes:** once Claude had its first look at a bug, task or idea that has no ticket, its page asks **Put it under <project>?**, **New project…** or **Leave on its own**. The guess is the project a named ticket is (or is a sub-ticket of), in the title, notes, links, finding or conversation, else a clearly close name (`guessPlace` in `src/factory/place.ts`). Put under keeps `project` on the work item: it shows in that project's drawer and items, and its lead gets one short message. Leave on its own keeps `alone`, and the question does not come back. ⋯ › **Move to project…** changes it later (`POST /api/work/place`, `server/place.ts`).
- **Future ideas:** a tab on the Improve page (`?improve=1&tab=ideas`), kept in `data/future-ideas.json`.

Data: one file per work item in `data/work/<id>.json`, files and saved design boards in `data/work/<id>/`, the alert list in `data/work-alerts.json`, the day of the last daily check in `data/work-check.json`. Code: `server/work.ts`, `src/work/`.

## Parameters

- `PR_REVIEW_DEFAULT_REPO` — repo used for a bare PR number. Default `anchor-g/mono`.

## Data

Viewed state is saved per PR in `data/<owner>__<repo>__<number>.json` (git-ignored).

## Development

```bash
npm test
npm run typecheck
```

## Keyboard shortcuts

Every shortcut is declared once, in `src/lib/shortcuts.ts` (`SHORTCUTS`), with a title, a group and default keys. Settings → Key map lists all of them and lets you change, turn off or reset each one; the choice is saved on the server and shared by every browser.

Rule for new shortcuts: add an entry to `SHORTCUTS` and test the key press with `keyPressed('<id>', event)` from `src/lib/settings.ts`. Never compare `event.key` or `event.code` in a handler. Show the keys in tooltips with `keyHint('<id>')` or `keyLabel('<id>')`, so the text follows the user's choice. A shortcut without ⌘, ⌃ or ⌥ is ignored while typing in a text box.

Not changeable, on purpose: Esc to close a dialog, menu, find bar or comment box, and ↵ / ⇧↵ inside the find box.

**A step shows the whole function.** The order rules ask for every step's function from signature to closing brace, with all of its direct tests. The lines still to review are the step's `ranges`; the rest (unchanged lines, lines you already viewed) are its `context`. The app weaves both into the normal file view, in file order: lines to review look as always, the others are dimmed with a grey bar and a gutter that cannot be marked. Lines outside the diff are read from the file at the PR head, and a file the PR does not change shows as its own file card ("unchanged"). Comments, `?` questions, Explain and both drill-in clicks work on every line. Progress, "Mark viewed & next" and the file's Viewed box count only the lines to review. A comment on a line outside the diff is kept on its line number at that commit: it shows in the step that holds the line and under Review cycles, not in the Files view. Drill-in to a declaration that is already viewed goes to the step that shows it; when no step does, it opens the Files view on that line.

**Order check.** When an order arrives the app checks it: lines left unsorted, a constructor in a small step of its own, a test builder file split over steps, a step that holds only tests and shows no function, one title on several steps, a `— plumbing` step under 40 lines, a step over 250 lines that declares more than three names, a root step with no way in (`calledBy` empty). Up to 10 unsorted lines are placed by the app itself, each into the step that holds the nearest line of the same file; no Claude run is spent on them. With findings left it asks Claude once, in the same session, to repair exactly those, and replaces the order with the answer. The sidebar says so with the step count before and after, and Ordering history lists the findings (hover) for the order and what was left after the repair. When a repair moved the step count by more than its findings, the sidebar offers **Keep first order**, which puts back the order from before the repair (kept in this browser for the last 8 repairs).

**Where a root step plugs in.** A step nothing in the PR calls shows one muted line under its title, without opening the details: the first entry of its `calledBy`, the user action, endpoint and caller that reach it, or the later caller on a stacked branch.

An ssh connection that cannot be opened when a run starts (nothing reached dev-vm) is retried for 15 minutes, first after 10 seconds and then with growing pauses; the run stays "running" and its stream says it waits for the connection. Claude starts by itself once dev-vm answers. Stop ends the wait.

**What a run may do.** Every run kind has a tier (`src/lib/runPolicy.ts`), turned into Claude Code deny rules on the command line: *Ask* (no file writes), *Read and check* (no edits in the checkout, no git, GitHub, Linear or Slack writes; an alert investigation may add the eyes reaction), *Writes to test only* (its own test branch and demo), *One outward write* (only the tool the kind names) and *Writes code* (no merge, no mark ready, no push to master, no force push; `--force-with-lease` only where branches are rebased). An unknown kind may only read. Runs that do not push also get a git setting that makes every push fail, and no Linear or Slack token from the environment. After each run the app compares the tools it used with its tier: a use the tier denies is kept on the run (`denied`, with `blocked` when Claude Code refused it) and logged. `PR_REVIEW_RUN_POLICY=off` in the service's environment goes back to the plain `--permission-mode auto` without limits.

What this is not: a hard network or system block. Deny rules match the command Claude writes, so a script that opens a connection or pushes by itself is not stopped by them. `curl` is denied for runs that do not need it; investigations, the production check, the rollout watch and the bug ticket (picture upload) keep it, and a call to a host outside GitHub, Linear, Slack and demo is only flagged afterwards. Web search stays open. A real allowlist needs a proxy or firewall on the machines. A machine can hold a read-only GitHub token in `~/.pr-review/github-readonly-token` (mode 0600); runs that do not push then use it for `gh`.

**A lost connection does not lose the answer.** On dev-vm, Claude runs detached from the ssh connection and writes its output to `~/pr-review-runs/<run id>.jsonl` (files older than 7 days are removed when a run starts). The server only follows that file. When the connection drops (noticed within about a minute), the run stays "running", the stream says the connection was lost, and the server tries for up to 2 hours, first after 10 seconds and then with growing pauses (up to 5 minutes), to follow the file again from the line where it stopped. Claude keeps working on dev-vm meanwhile; once the connection is back the rest of the output arrives and the run ends as usual, including what follows it (the next review order). The commands are in `server/remoteRun.ts`. Runs on the app's own machine (the feedback review) are not detached. The same file covers a restart of the app server: the run is kept in `data/runs/` with what has to happen after it (the step after a review, saving an explanation page), and a server that starts while a run of a stopped server is still marked running follows the file again from the first line and finishes the run as usual.

**Context lines in a step fold away.** Lines a step shows only for context (seen in an earlier cycle, or not changed by the PR) cannot be marked. They fold together with the lines around them: a run of such lines is folded once the markable line before it and the one after it are viewed. Clicking the line numbers of a context line hides its run at once, also in a block with nothing to mark; clicking the fold shows the block again. Hidden runs are remembered per PR and file.

**Wider comments in full screen.** In full screen, the comment and question boxes under a line have a handle on their right edge. Drag it right to widen all of them, up to the right edge of the code block, and back left down to the normal width (780px). Double-click resets. The width is remembered.

**Link colour tells where a name is declared.** A drill-in link has a blue underline when its declaration is part of the current review: in a step of this cycle's order, or, in the Files view, on a line the PR adds. It has a grey underline when the declaration is outside it: already reviewed in an earlier cycle, or code the PR does not change.

**The Inbox rule.** One function, `inboxOf` in `src/factory/inbox.ts`, decides what is blocked on you and what is new for you. `server/inbox.ts` collects the facts and answers `GET /api/inbox`. Every count (tab title, Desk, Today, hub, bell) is the number of its blocked rows, and the badges of single pages are parts of that list, so never count again elsewhere. Clear, snooze and mute live in `data/inbox.json`; a source that cannot be read is a row of its own.

**A done item leaves.** `isItemDone` in `src/factory/itemDone.ts` is the one test of "this item is over" (closed with any outcome, Not a bug included, archived, or its ticket finished in Linear). What is left of such an item (a wait that ran out, an open question, an Autopilot ask) leaves the Inbox and its count; a report of a run you can still read stays as news, and Reopened stays. The sidebar leaves done items out of Blocked on you and Active (a pin keeps them), and ⌘K lists them as closed. Closing or archiving an item also ends its wait, so nobody pings for it.

**Notification center.** Problems that do not stop the review are not drawn over the page. A small bell sits in the bottom-left corner of every page, only while there is something to tell, with the number of things blocked on you (the same number as everywhere else) and the colour of the worst one. It lists those first, then the other notices. Clicking it opens the list; Esc or a click outside closes it. A notice disappears by itself when its cause is gone. New kinds of notices are added with `setNotice` / `clearNotice` from `src/lib/notices.ts`. With the drawer open the bell sits beside it. Two of the notices:

- **Not connected to dev-vm.** Every page checks the connection (`GET /api/vm/status`, one `ssh dev-vm true`) when it opens, when the window gets focus, every minute, and every 10 seconds while it is down. For an expired gcloud login the notice names the command to run (`~/.local/bin/vm-login`) and can copy it; otherwise it shows what ssh said.
- **The list of PRs could not be refreshed.** The hub keeps the PRs as last loaded and tries again every 15 seconds.

**New commits that change nothing left to review.** When the PR moves to a new commit but every line still to review is already in the standing order (for example the base branch was merged in), the order is kept and stamped with the new commit, without a Claude run and without the "New commits landed" notice. The notice shows only when there are lines the order does not hold.

**Status "Ordering".** While an order run is in progress for a PR (first order, regenerate, the order after a review, or a repair pass), the hub, project page and drawer show it as "Ordering" instead of "In review". Pages learn it from the event stream (see below), and ask `GET /api/runs/ordering` which PRs are being ordered. A saved status filter that shows "In review" also shows "Ordering". In the PR's sidebar, a repair pass says "Claude is fixing the order" and why, so it is not mistaken for a restart.

**The hub survives a failed refresh.** When a refresh cannot reach GitHub, the hub, project page and drawer keep the PRs they showed before and each project says "Could not refresh, showing the PRs as last loaded" with the reason. The next try comes when the browser reports it is online again, on window focus, and every 2 minutes.

**An order is finished by the server, tab or no tab.** When an order run ends, the app server reads the current PR, writes the steps into the open cycle, runs the order check, and when the check finds problems starts the repair pass itself and applies that too (`server/afterOrder.ts`). This covers every order: the first one, Regenerate, Place new lines, and the order after a review. A tab that is open waits up to 25 seconds for the server and then shows what it saved; only if the server did not do it (an answer it could not read, a server restart from before this existed) does the tab apply the answer itself, as before. Failed runs are still reported by the tab.

**Machines (Settings → Machines).** Claude sessions and PR checkouts can live on more than one machine. The list starts with `dev-vm`; add others by a name and what you type after `ssh` (a host from your ssh config, or `user@host`). For each machine the section shows whether it is ready (reachable, Linux or macOS, a clone of the repo in the home folder, `~/repos` or `~/code`, Claude Code installed and signed in, `gh` logged in) and how busy it is (free memory, free disk, CPU, Claude processes running). The least busy ready machine is marked. Each added machine has an **Order** (Normal, or **Use last**: work goes there only when every other machine is full or down) and a **CPU limit %**: no new work is placed or started on a machine at or above it, and machines without one stop taking new work at 90% (**Edit** on its row changes both; old machines load with Normal and no limit; `src/hub/machineSettings.ts`). The least busy machine is the one with the lowest bar, the fuller of CPU and memory (`recommendMachine` in `src/hub/machinePick.ts`). The machine bars on a build show the limit as a tick. A session that does not open on its machine is tried once more on the next freest one before you are asked (`openPlaced` in `src/work/sessions.ts`).

**Check VPN (Settings → Machines → Edit).** Any machine, the default one included, can have **Check VPN** with a **host:port to test** (prefilled `10.105.0.50:5432`, the production database that a Mac reaches only through OpenVPN Connect). Off by default. Every minute the `vpn-watch` timer has that machine open a plain TCP connection to the address (3 s, nothing sent) and keeps up or down with the time it changed in `data/vpn-checks.json`; a machine that does not answer over ssh keeps its last state (`server/vpn.ts`, `src/hub/vpn.ts`). Activity → Machines shows **VPN ok** or **VPN down · since HH:MM** next to the name, with "Connect the VPN (OpenVPN Connect) on <machine>"; the Inbox has one card per machine while it is down ("<machine> can't reach the database: VPN down"), gone when it is back. Work that reads the database skips a machine whose VPN is down and goes to the least busy other machine that answers and whose VPN is fine: the jobs Investigate a bug, Dev test, Dev test a fix on demo and Check the feature in production, and a new alert investigation (`needsDatabase`). The job keeps the machine it ran on (`machine` on the job), so its session, transcript and pictures are read there. With no such machine it runs where it was meant to, and the event log says why. A job or work step that fails while its machine's VPN is down shows "VPN down on <machine>" as its reason.

- **A project gets its machine when you add it** on the hub: the picker next to the ticket field starts on `dev-vm` and offers the least busy one. Every PR of the project uses that machine. A project's machine cannot be changed afterwards. Projects added before this existed use `dev-vm`.
- **A PR outside a project asks once.** Before the first session, the sidebar shows "Where should Claude work on this PR?" with the same picker, `dev-vm` preselected, and **Start on …**. Until a session is picked, "Change machine" brings the picker back; once the PR has a session the machine is fixed.
- **One machine can be the team-account machine** (tick "Logged in to the team Claude account" when adding it; today that is `anchor-mac`). It reads team design canvases and investigates alerts (see Start work). Without one, those steps run on the project's machine and the page says so.
- The choice is kept on the app server in `data/machines.json` (`server/machines.ts`). Every run, checkout check, session list, transcript, type index and explanation of a PR goes to its machine. A run remembers its machine, so it is followed again on the right one after a server restart.
- A machine that does not answer gets its own notice in the notification center, only while a project or PR uses it.
- **Activity → Machines lists each machine's Claude sessions.** The chevron on a machine row unfolds them (folded by default; which machines are unfolded is kept in this browser, `pr-review.machine-sessions-open`). The load check (`LOAD_SCRIPT` in `server/vm.ts`) reads every `claude` process from `ps`, and for each its session file `~/.claude/sessions/<pid>.json` (id, folder, busy or idle, last change), else the id from `--session-id` / `--resume` on its command line and its folder from `/proc/<pid>/cwd` or `lsof`; the command line itself never leaves the machine. The server matches each session to the app's records (`server/machineSessions.ts`, pure parts in `src/factory/activity/knownSessions.ts` and `machineSessions.ts`): by session id first (a run going on now, a job, an orchestrator, a work item's lead or design reader, a PR session), then by folder on that machine (a work item's worktree, a slice's build session, a PR session's own worktree), then by the folders the app makes (`pr-review-worktrees/<repo>-<n>`, `pr-review-work/sessions/<ticket>-…`, `pr-review-work/<id>`). A matched row says what it is and opens its PR, project or work item; anything else is "Outside the app" with its folder and is not a link. App sessions come first, running before idle. A session named with `/rename` shows that name: as the title of a session outside the app (with a small "outside the app" tag), under the title of an app session. The name is the last `custom-title` line of its transcript (`~/.claude/projects/<folder>/<id>.jsonl`, found with one `grep`, so no transcript is read whole and only the name leaves the machine), else the session file's name when you gave it. **Copy resume command** beside each session with a known id copies `cd <folder> && claude --resume <id>`: `claude --resume` finds a session only from the folder it started in.
- Linux and macOS both work.

**Orchestrator (project page).** Every project has one Claude session for the whole project, with its console at the top of the project page. It runs on the project's machine, in the main clone of the repo. With every message the app gives it the current state: the tickets and each PR with its state, review status, branches and whether it has a session. It plans and answers and does not change code; when code work is needed it says which PR's session should do it and with what message. It runs on Opus 5.5. The conversation is kept in `data/orchestrators.json`; the half-written message and whether the panel is folded are kept in the browser (`pr-review.orchestrator-drafts`, `pr-review.orchestrator-open`). "New conversation" starts a new session. Code: `server/orchestrator.ts`, prompt and rules in `src/hub/orchestrator.ts`.

**Bug mark.** A ticket with a "bug" label in Linear is a bug: the drawer shows a red "bug" chip on it, and the project tree shows the chip on every PR linked to such a ticket. Linear is the only place to set it. Sub-tickets of sub-tickets count too.

**Bugs and automation (project page).** Under the orchestrator, one panel per project:

- **Bug tickets** under the project, read from Linear every 30 minutes by the app server, tab or no tab (`server/automation.ts`). Open ones are listed with state, assignee, who created them and their PRs; done and cancelled ones are folded. A bug that appears after the first check is "new" and gets a notice until you press Seen. **Check Linear now** reads at once.
- **Settings of the project:** the fullstack developer who gets frontend bugs, the Slack channel, and **Autopilot**: a switch, and a table that says for each action whether it runs By itself, Asks me first, or Never runs. New projects start with the switch on: reading and checking on demo run by themselves, every write asks. A project from before the table keeps doing what it did. Making a project or a bug asks **How hands-off?** in the same sheet: a few rows of the table (projects: the whole-feature dev test, new bugs, checks on demo, fix PRs; bugs: the fix PR and its check on demo), each at Ask me unless you pick otherwise or press **Use my usual** (your last answers per kind); a ticket inside a tracked project follows that project's table, and a task has nothing to ask. The answers are rows of the table, kept as chosen (`chosen` in `data/autopilot.json`; answers for a project or bug without a table yet wait in `setups`). The whole-feature dev test is Ask me for every project that never chose it, and such a project shows a one-time question on its page (`src/factory/autopilotSetup.ts`). One daily cap (60 runs Autopilot started) and one budget ($40) hold for all projects; reaching either pauses Autopilot until midnight, and Pause all stops everything new at once. The table is in `data/autopilot.json`, questions to you in `data/proposals.json`, messages that wait 10 minutes and for your work hours in `data/send-queue.json`.
- **Jobs.** A job is one Claude run on the project's machine, in the main clone of the repo, with a fixed task and a JSON answer the app reads (`server/jobs.ts`; tasks, prompts and what follows what in `src/hub/jobs.ts`). Up to four jobs of a project run side by side, but never two of the same bug, because they share one Claude session; the chat on a bug ticket is in that session too. Each has a button, and with Autopilot on the app starts them itself, or asks first, as the table says:
  - **Ready for dev testing**: writes a detailed plan of user actions from the spec with the `dev-test` skill, puts it in a pull request in `playwright-e2e`, runs the tests on demo, and answers with the bugs (backend or frontend, sure or not) and the questions for product. Automatic once for a feature whose PRs are all merged and whose plan has no slice left without a PR (`wholeFeatureDone` in `src/factory/itemFeature.ts`); not for a feature you closed, put on hold or that waits for a person; one feature at a time, and a check that failed or that you stopped is not started again until a new PR of the feature is merged.
  - **Investigate** (per bug): finds the cause and says backend, frontend or unclear. Changes nothing. Automatic for an open bug without a PR in Failed QA, Triage, To Do or Backlog.
  - **Fix** (per bug): new worktree and branch, failing test, fix, **draft** pull request. Automatic after an investigation that is sure it is a backend bug.
  - **Hand over**: assigns a frontend bug to the project's fullstack developer in Linear and sends them a Slack message. Automatic after an investigation that is sure it is a frontend bug, when a developer is set.
  - **Create a bug ticket**: for a dev test bug Claude is sure about; then the fix, when it is a backend bug.
  - **Check a fix on demo**: once a merged bug fix is on demo, repeats the bug's steps there. When the bug is gone the app moves the ticket to Ready for QA (someone who QAs opened it) or Done, with Undo. When it is still there the fix row drops to Ask me and you choose: Fix again (up to 3 tries) or Revert.
  - **Send questions to Slack / Read the replies**, **Compare spec with Slack** (10:00 and 18:00), **Improvement requests** (09:00), **What is still open**.
  - A finished job that needs you (failed, not sure, not fixed, a dev test report, a new fix PR, a question back to you, a difference between spec and channel) gets a notice. With Autopilot off, a finished job shows the next steps as buttons instead of taking them.
  - **Watch** on a running job opens its run over the page you are on; closing it leaves you where you were. On top it says the phase (a dev test: Plan, Playwright on demo, Report, read from the `[step:…]` lines the job writes), how long it runs, when it last did something ("looks stuck" after 15 minutes of silence, `src/factory/activity/runStatus.ts`) and Claude's latest line; the tool calls are folded below. **Stop** sits next to Watch (Next card, timeline, Activity, the run itself), asks once inline and keeps the transcript; a dev test you stopped shows as stopped on the Next card with Retry and Run….
- **Another part is still open.** A bug can carry a hold. While it is set, a check on demo that fails starts no new fix and the ticket does not move. When you end the hold the app checks on demo again, as the Autopilot table allows.
- **Rollout watch.** With Autopilot on, a merged PR of a bug ticket is watched until it is on demo. The merge queue starts the watch right after its own merge; a merge made elsewhere is found by the 30-minute Linear check. The app asks Claude (the `notify-deployed` skill, one check) after 8 minutes, then every 10 minutes for two hours, then every 30 minutes, and stops a day after the merge. There is no cheaper reliable signal for the Go services: only the frontend has a public `/status` page, and GitHub's "demo" deployments are for one other service.
- **Activity** lists what the app did for the project by itself.

No job is ever started to test the app: they write to Linear, Slack and GitHub for real.

**The orchestrator hands work to PR sessions.** When its answer ends with `<send-to-pr number="123">…</send-to-pr>`, the panel shows that message with **Send to #123**; the app starts a turn in that PR's Claude session with it and shows the answer, with **Give the answer to the orchestrator**. With Autopilot on, both happen without a click, at most three hops per message of yours. The PR needs a session and must not be busy.

**The hub asks GitHub only for what changed.** The first load of a project searches every ticket; after that a refresh asks for your PRs updated since the last one (one query) and loads everything again every 6 hours or when the project's tickets change. A refresh went from about 15 seconds to about 1.

**PR actions.** The bar under the PR's title has one main button for the state the PR is in: for your own PR that is ready it is **Approve and merge when ready**, with **Approve only** behind its arrow. The ⋯ menu holds everything, also what the bar does not offer now. **Close PR** there closes your own open PR on GitHub without merging, keeps the branch, and takes the PR out of the merge queue; it asks for a second click first (`POST /api/pr/close`, `closePr` in `server/mergeQueue.ts`).

**Merge when ready.** **Approve and merge when ready**, or **Merge when ready** on a PR you approved, puts the PR into the merge queue (`data/merge-queue.json`); the app server works the queue every minute, also with no tab open (`server/mergeQueue.ts`, rules in `src/hub/mergeDecision.ts`). Only your own PRs, and only one approved at its current commit, can be queued. For each queued PR, in this order:

1. Not approved any more: it waits for you. Its added and removed lines differ from what was approved: Claude compares the two, and only a change of logic waits for you. A base branch merged in that leaves those lines the same still counts as approved.
2. Its base branch is the branch of another open PR: it waits for that PR to merge (GitHub then moves it to the next base).
3. Conflicts with the base, or behind it: the PR's Claude session is asked to merge the base in and push, and resolves every conflict that leaves the PR's logic unchanged. When one needs a decision about behaviour, Claude stops and so does the merge, with a notice. At most two such fixes per PR.
4. Still a draft: it is marked ready for review, which starts the full CI.
5. Checks running: it waits. Checks failed: Claude works on them, at most three times, then the merge stops. GitHub wants a review: it waits for you.
6. GitHub reports it clean: squash merge into the PR's own base branch, pinned to the commit that was checked.

The bar shows the current reason while it waits, with **Stop merging**. A stopped merge and anything that waits for you appear in the notification center.

**Full screen in the Files view.** The Files view of the Changes tab has full screen too: the button next to the Files / Review switch, or the full screen shortcuts (F, ⌥F; Esc leaves). It hides the top bar, the PR header and the tabs, and keeps the file list, which still hides and shows with the side panel shortcut (⌘D). With the list hidden, the full screen button sits under the "show sidebar" button at the left edge.

**An answer waits for the fresh PR.** A PR tab first shows the copy it remembered and loads the current PR behind it. A finished Claude run is applied only once the current PR is loaded. For a review order the page also reads the commit the order was made for from the order history and loads the PR again if it still shows another commit. Until the review state is loaded, the sidebar says "Loading…" instead of offering a new session.

**Skip review (Settings → Skip review).** Two rules mark lines viewed for you when a PR loads, so they fold away, do not count in the progress and are not put into a review order. They are saved on the app server (`data/skip-review.json`), because the server also orders changes by itself after a review.

- **Import lines**, on by default: the changed import lines of Go, TypeScript/JavaScript and Python files (`src/lib/imports.ts`). Un-viewing one lasts until the next load. Turning the rule off stops new marks; lines already saved as viewed stay viewed.
- **Builder files**, off by default: every changed line of a code file named `builder`, `*-builder`, `*_builder`, `*-builders` (same with `.`), or of any code file in a folder named like that. Test files of a builder (`*-builder_test.go`) are not builder files. A PR that has no review order yet gets the rule at once. A PR that already has an order is not changed: it shows a notice with the files and line counts that would be marked, with **Apply to this PR** (marks them, can be undone like any mark, and the PR follows the rule from then on, also in later cycles) and **Not for this PR**.

**Builder check.** With "skip builder files" on, builders are never shown, whatever is in them. The one thing the app checks on every PR it loads is that a builder is used only in tests. It says nothing when that holds. When an added line of production code (a file that is neither a test, test support code, nor a builder) uses a name a builder file declares, the notification center shows where. For Go it uses the type checker when a session exists, so it also catches builders the PR does not change; without it, only builders the PR declares are known. Test support code is recognised by name: `_test.go`, `.test.` / `.spec.` files, and folders or files named test, testing, testutil, testkit, testdata, fake, mock, driver, fixture, orchestrator, e2e. A builder file is one whose own name ends in `-builder` (also `_builder`, `.builder`; not the plural, `app-routes-builders.go` is production wiring); or that sits in a folder named exactly `builders`. A folder like `app-payment-builders/` does not make a file a builder: those hold production wiring. Rules and tests: `src/lib/builderCheck.ts`.

**The session is still busy.** When an order cannot start because the machine says the session id is already in use (an earlier run of it is still alive, often one whose answer was lost), the sidebar says so and offers **Try again** and **Order in a new session**. The new session does not remember the earlier conversation.

**New commits after an order.** The new lines get their place by themselves. After an Undo, or when Claude waits for your answer, the banner offers **Place the new lines** instead: the steps, their sequence and your comments stay, and Claude gets only the lines no step holds any more (new lines, and lines whose neighbours changed) with the list of standing steps; it adds them to a step or makes a new one. When no line is loose, nothing is sent. **Reorder everything** is the old behaviour. The step history (⌥⌘← / ⌥⌘→) is not renumbered when a step is inserted.

**A request that belongs to another PR.** When Claude's reply to a comment names another PR (`#13367`), the thread gets **Add to #13367's next review**. It writes the comment and Claude's reply into the open review of that PR, where it goes out with the next Send review, and leaves a "Carried to #13367" line in the thread here. It refuses while that PR's review is with Claude.

**The server finishes a review cycle, not the page.** When a review run ends, the app server parses Claude's answer, saves the replies and closes the cycle with the time Claude really ended. If Claude pushed, asked no question and lines are left to review, the server opens the next cycle and starts the order run itself. No tab has to be open; the page shows the result when you come back. (`server/afterReview.ts`; the page runs the same code from `src/review/afterReview.ts` when it is open, and the review file's revision check keeps the two from clashing.)

**No automatic order while Claude asks.** When a review cycle ends with a question from Claude and new commits, the app does not order the changes by itself: the answer usually changes the code again. It orders after the cycle that ends with no open question. "Generate order" in the sidebar still orders at once.

An ordering run that never reported back is marked "lost" in Ordering history after 30 minutes.

**What an order request carries besides the lines.** The branches of open PRs built on this one (from the project's stack), so Claude can name the future caller of code nothing calls yet, and the commit of the last sent review, so it can see what was removed since.

## Trying a change safely: the sandbox

`scripts/sandbox.sh` starts the app on port 5298 with made-up data. Nothing it does can leave the machine, so every button may be clicked.

- `server/sandbox/prepare.ts` runs first. It refuses a data folder outside the sandbox, drops every credential from the environment, replaces `fetch` with made-up GitHub and Linear answers (`answers.ts`, from `world.json`) and puts `sandbox/bin` first on the path.
- `sandbox/bin` holds the fakes: `ssh` runs the remote command on this machine in a made-up home per host, and `gh`, `claude` and `herdr` answer from files. `curl`, `scp` and the like refuse.
- `answers.json` in the sandbox folder says what Claude answers: a list of `{ "match": "regex on the prompt", "text": "…" }`.
- `outward.jsonl` lists everything the app tried to send out. Tests read it.
- Only harmless timers run. `POST /api/sandbox/tick?name=merge-queue` runs one timer now; it exists only in the sandbox.
- `node sandbox/from-data.mjs <copy of data> <folder>` makes a sandbox from a copy of real data instead.
- With `--real-reads`, and the app started with `PR_REVIEW_SANDBOX_REAL_READS=1` and `PR_REVIEW_SANDBOX_LINEAR_CONFIG=<a config.json with the key>`, that sandbox reads the real pull requests, diffs and tickets. Only a GET, or a GraphQL query without a mutation, reaches GitHub or Linear (`server/sandbox/realReads.ts`, tested in `src/lib/realReads.test.ts`); every other request gets a made-up answer and is told in the server's log as `faked write`. Answers are kept for ten minutes in `reads/`, because GitHub's hourly limit is shared with the live app.
- `scripts/sandbox.sh --scale` uses the large data set (`sandbox/scale.mjs`): 40 projects, stacks of 1 to 48 pull requests and about 230 Inbox rows, the same every time. Use it to see whether a page still works for a person with a full day.
- `node e2e/pages.mjs` opens every page headless, takes screenshots and fails on an error. `node e2e/layout.mjs` fails when text is squeezed or runs off the page. Both take `E2E_URL` for another port.
- `node e2e/ui/run.mjs [page...]` measures alignment, gaps, text sizes, contrast and touch areas of every page at desktop and phone width on the large data set. What only one area needs is in `e2e/ui/areas/`. Sizes and colours come from `src/ui/tokens.css`; `src/ui/tokens.test.ts` fails on a raw value (`docs/factory/UI-AUDIT.md`).
- `node e2e/speed.mjs` measures how long each page needs to show its content on the large data set, with GitHub and Linear answering after 300 ms (`PR_REVIEW_SANDBOX_DELAY_MS`). It fails above one second and lists every slow API answer; `--later` also measures after a minute, when the app reads GitHub and Linear again. Pages show the last reading at once (`shownHub` in `server/hub.ts`); whatever decides or writes asks `loadHub`, which waits.

## The event log

`data/events.jsonl` is one append-only file. The server adds a line whenever something happens: a run starts or ends (with its cost and how full the session is), a merge, a ticket move, a job, an Autopilot step.

- `events.note({...})` in `server/events.ts` writes an event. Who did it is worked out by itself (`server/actor.ts`): `you` for a click, `app` for a timer or the end of a run.
- An event with `undo` can be undone once with `POST /api/events/undo`. The undo checks first that nobody changed the ticket since.
- `GET /api/events` reads it, with `ticket`, `pr`, `types`, `by`, `since` and `limit`. Counting events (clicks, waits, runs) are left out unless asked for.
- `GET /api/events/measures` gives clicks per merged PR, the wait of things that need you, double runs and cost, for this week and last week.

## The event stream

The server tells the browser what changed, and the page fetches it. `GET /api/stream` sends the version of every topic on connect, then only "this topic is now at version n", at most every 200 ms.

- A topic is bumped where the data is written: `writeJson` maps the file to its topic (`topicsOfFile` in `src/lib/topics.ts`), so a new data file is a topic of its own without any work. Runs, events, timers and the list of PRs bump theirs with `bump('runs')` (`server/topics.ts`).
- What lives elsewhere (GitHub, Linear, the machines) is asked by timers in `server/watchers.ts`, only while a browser is connected.
- `GET /api/stream/connections` says how many are open.
- In the browser one visible tab holds the connection (`navigator.locks`) and passes the word on to the others (`BroadcastChannel`); hidden tabs hold none. Without HTTPS every visible tab has its own. The rules are in `src/lib/stream/client.ts`; pages use `useTopic`.
- Without the stream every page asks at its old pace. When it is back, it fetches once what changed meanwhile.
- `node e2e/stream.mjs` checks two tabs on a sandbox started with `PR_REVIEW_ALLOWED_HOSTS=homebox,.ts.net`.

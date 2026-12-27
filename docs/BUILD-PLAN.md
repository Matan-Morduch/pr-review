# PR Review: build plan for "Start work"

Written 2026-12-05. This is the list of everything to build so the app matches the redesign canvas
(https://claude.ai/artifact/EYi2Qt4Wr7k2QVhoYWv7st). It follows Spec Kit's shape: what and why
(spec), rules, then phases of small tasks. Each task says when it is done and how it is tested.

Tick a box only when its test passed on the real app.

## 1. What we are building (spec)

### Story 1: a ticket from product

Matan pastes a Linear ticket, with any links and their own notes. Claude reads the ticket, the design
canvas and the Slack threads. Matan reads the feature as a flow with the design's screens next to
each part, answers Claude's questions (or writes their own answer), sees the split into slices, and
starts agents for them.

- Screens: Start work, New work, Understand, Clarify, Split and launch.
- Example: ANCR-8052.

### Story 2: an idea with no ticket

Matan talks an idea through with Claude. When the idea is settled, Claude drafts a Linear ticket.
After Matan approves, it becomes Story 1.

- Screen: Idea.
- Example: turn integration tests into acceptance tests, keep the ones that must stay.

### Story 3: an alert or escalation

Alerts from #production and #rnd-escalations show on Start work. Pressing Investigate starts Claude
on anchor-mac (team account). It follows Spec Kit's bug flow: assess, fix, test.

- Screen: Investigate an alert.
- Nothing runs by itself. Automatic investigation is a future idea.

### Everywhere

- An ask bar on every step: talk to the same Claude that owns this work, ask or add context.
- Matan can add notes, links and files at any step.
- Spec vs design vs Slack check: once a day on anchor-mac, plus a Check now button.
- Improve the tool gets a Future ideas tab.

### Decisions already made

- anchor-mac (Tailscale name `anchor-mac`, 100.66.28.80) is logged in to the team Claude account.
  It reads team design canvases and runs alert investigations.
- dev-vm stays the default for ticket and idea work (personal account).
- Spec Kit's bug extension is installed only for Matan, outside the mono repo. (Changed on 27 Dec 2026: see 8.2 under Status.)
- No automatic investigation for now.
- A fix that changes behaviour still asks for a new approval.

## 2. Rules (the "constitution")

### Data is never lost

Today the app holds 243 MB in `~/pr-review/data` on homebox. There is no backup yet. All of
it must survive every phase:

- PR files: `anchor-g__mono__<n>.json` and `.review.json` (about 100 files)
- `automation.json`, `config.json` (Linear key), `improve.json`, `improvements.json`, `jobs.json`,
  `local-state.json`, `machines.json`, `merge-queue.json`, `orchestrators.json`, `order-log.json`,
  `projects.json`, `slack-channels.json`
- Folders: `explain/`, `feedback/`, `runs/` (87 files), `typeindex/` (99 files, 236 MB)

Rules:

- New features write **new files** (`work.json`, `work/<id>/…`). They never rewrite an existing
  file's shape.
- If an existing file must gain a field, the field is optional, and old files still load. A test
  proves it with a copy of today's real file.
- No file is deleted or renamed by code. A migration, if ever needed, keeps the old file as
  `<name>.pre-<date>.json`.
- Writes stay atomic (`writeJson` writes `.tmp` then renames). Keep using it.
- A backup is taken before every deploy (task 0.2). Deploy refuses without one.

### Safety rules that stay in force

- Never run Claude, Send review, Generate, restack, merge or close on Matan's live PRs to test.
- Never post to Slack or Linear without Matan's click. Drafts only.
- Never write to a PR's review data for testing. Use fakes in automated tests.
- Local tests use `PR_REVIEW_PORT=5298 PR_REVIEW_DATA_DIR=<scratch copy> npm run dev`.
- Browser tests are headless and block all non-GET `/api/**` calls on live data.
- Deploy only when `python3 scripts/pending-runs.py` prints CLEAR, and tell Matan.
- Secrets (Linear key, Slack token, DB strings, demo token, tunnel key, ssh private keys) are never
  printed, copied or sent to the browser.

### How every task is tested

1. A Vitest test with fakes (`src/**/*.test.ts`), written first and failing first.
2. `npm run typecheck` and `npm test` green.
3. A local run on a **copy** of today's data (task 0.3). The data check passes.
4. After deploy, a headless look at the real page (read-only).

## 3. Phases and tasks

### Phase 0: protect today's data (do first, before any feature)

- [x] **0.1 Backup script.** `scripts/backup-data.sh` on homebox copies `~/pr-review/data` to
  `~/pr-review-backups/<date-time>/` (rsync, hard links for unchanged files), keeps the last 14.
  - Done when: a backup exists and its file count and size match the source.
  - Test: run it, compare `find | wc -l` and `du -s` on both.
- [x] **0.2 Backup before deploy.** `scripts/deploy.sh` runs the backup first and stops if it fails.
  - Done when: a deploy leaves a fresh backup folder.
  - Test: run deploy with the backup step forced to fail; the deploy must stop.
- [x] **0.3 Data check.** `scripts/data-check.ts` loads every data file through the app's own readers
  and prints counts (PRs, review threads, jobs, projects, improvements, runs). Saves a snapshot.
  Compares with the last snapshot and fails if any count went down.
  - Done when: it runs green on today's data.
  - Test: delete one PR file from a scratch copy; the check must fail and name it.
- [x] **0.4 Restore drill.** Restore the latest backup into a scratch folder, start the app on port 5298
  against it, run the data check.
  - Done when: counts match the live app.
- [x] **0.5 Daily backup.** A homebox cron runs 0.1 every night.
- [ ] **0.6 Save the code.** When Desktop access is back, copy the scratch copy into
  `~/Desktop/Projects/pr-review` and commit (the deployed code is ahead of the Mac repo today).

### Phase 1: machines and accounts

- [x] **1.1 anchor-mac reachable.** Done 2026-12-05: Tailscale name `anchor-mac`, homebox
  `~/.ssh/config` has `Host anchor-mac`, homebox's pr-review public key is authorized there.
  - Test: `ssh anchor-mac whoami` from homebox prints `matanmorduch`.
- [x] **1.2 Claude on anchor-mac.** Find or install the `claude` CLI there. Matan signs in to the team
  account themselves.
  - Test: `ssh anchor-mac '<claude path> -p "say ok"'` answers. The account check shows the team org.
- [x] **1.3 Machine has an account.** `machines.json` entries get an optional `account`
  (`personal` / `team`). Old file without it still loads (defaults to personal).
  - Test: unit test with today's `machines.json` copy.
- [x] **1.4 Add anchor-mac in the app.** Through the existing `/api/machines` add flow, account `team`.
- [x] **1.5 Routing rule.** One pure function picks the machine: alerts and design reads go to the
  team machine, ticket and idea work to the project's machine (dev-vm by default). If anchor-mac
  is down, the screen says so and offers dev-vm, never silently switches.
  - Test: unit tests for each kind and for "team machine offline".

### Phase 2: work items and the New work page

- [x] **2.1 Work store.** New `data/work.json` (list) and `data/work/<id>/` (notes.md, links.json,
  files/, conversation.json, state.json). Kinds: ticket, idea, alert. Stages per kind.
  - Test: create, read, update with a fake data dir; old data folder untouched (data check).
- [x] **2.2 API.** `/api/work` list, create, update notes, add link, add file, set stage. Input checks
  at the boundary (id format, link URLs, file size limit).
  - Test: route tests with fakes, including bad ids and path traversal in file names.
- [x] **2.3 Start work page.** Three doors (ticket, idea, alert), tickets for you, alerts, in progress.
  Matches the Start board.
- [x] **2.4 New work page.** Kind switch, paste many links (each shows read / not read), big notes
  editor, screenshots and files, "What Claude will read", "Where it runs", Start reading.
  Notes save as you type and survive a reload.
  - Test: unit test for link kind detection (Linear, Slack, Sentry, canvas, PR, other); headless
    check on port 5298 that a typed note is still there after reload.
- [x] **2.5 Add context later.** The notes and links panel opens from every later step.

### Phase 3: reading a ticket and its design (Understand)

- [x] **3.1 Linear read.** Reuse `loadTickets` / the stored Linear key on the server. Ticket text,
  comments, attachments saved into the work folder.
- [x] **3.2 Design read on anchor-mac.** Claude on anchor-mac reads the canvas link (team account),
  saves each board as HTML plus a screenshot into the work folder, and records when it read it.
  The app shows the saved copy, so the personal account never needs access.
  - Test: fake runner returns two boards; files land in the right place. Real check on ANCR-8052's
    handoff canvas, read-only.
- [x] **3.3 Slack read.** Linked threads read by Claude (Slack MCP), saved as text.
- [x] **3.4 Understand page.** One-line summary, the flow in parts with the matching design frame
  next to each, highlights, edge-case matrix, filmstrip of frames. Built from Claude's output in a
  fixed JSON shape; bad output shows an error, not a broken page.
  - Test: parser tests with good, partial and broken output.

### Phase 4: the ask bar (one Claude per work item)

- [x] **4.1 One session per work item.** Store the Claude session id in `state.json`; every message
  resumes it on the work item's machine. History kept in `conversation.json`.
- [x] **4.2 Ask bar component.** Last exchange, input, History, Send. Same component on Understand,
  Clarify, Launch, Idea and alert pages.
- [x] **4.3 Notes reach Claude.** New notes or links added later are sent to the same session.
  - Test: fake runner records the prompts; a note added after start appears in the next prompt.

### Phase 5: Spec Kit (specify, clarify, plan, tasks)

- [x] **5.1 Worktree.** Work runs in a fresh mono worktree on the work item's machine, named after
  the ticket. Never in Matan's own checkout.
- [x] **5.2 Specify.** Run `/speckit-specify` in the right spec root (go/, packages/frontend, or
  node-services/*; cross-package goes to `features/<name>/`). Claude picks; Matan can change it.
- [x] **5.3 Clarify page.** Questions come from the clarify step, one card at a time: choices 1-3,
  option 4 "My own answer" with a text box, keys 1-4, "Ask in Linear" (draft only), evidence and
  the design frame. Answers are written back to spec.md by the same Claude.
  - Test: parser for clarify questions; an own answer is passed through word for word.
- [x] **5.4 Plan and tasks with audits.** Run plan and tasks. The 4 anchor hooks run
  (cross-spec, architecture-readiness, tasks-completeness, implementation-readiness). The page
  shows each audit as pass / needs you.
- [x] **5.5 Spec stays the truth.** The page always reads spec.md, tasks.md and work-split.md from
  the worktree, never a copy that can drift.

### Phase 6: split and launch (Launch)

- [x] **6.1 Slices.** Parse tasks.md / work-split.md into slices with lanes and dependencies.
  - Test: parser test with ANCR-8052's real files (copied as fixtures).
- [x] **6.2 Launch choice.** herdr panes or subagents; 2, 3 or 5 at a time; start the slices that
  have no open dependency. Builds on `server/orchestrator.ts`.
- [x] **6.3 Live status.** herdr agent states (idle, working, blocked, done) shown per slice;
  blocked slices bring a question to the ask bar.
  - Test: fake herdr output for each state.
- [x] **6.4 Never auto-merge.** Slices open draft PRs only. They then enter the normal review queue.

### Phase 7: ideas (Idea)

- [x] **7.1 Idea chat.** Chat on the left, "idea so far" page on the right that Claude keeps updated.
- [x] **7.2 Make a ticket.** Claude drafts the Linear ticket (team defaults from the
  `default-linear-tickets` skill). Created only after Matan clicks. Then the work item turns into a
  ticket item and goes to Understand.

### Phase 8: alerts (Investigate an alert)

- [x] **8.1 Alert list.** Read new messages from #production (`C02GWV1PHM0`) and #rnd-escalations
  (`C0601301CJV`) on Start work. Read-only; refresh on demand.
- [x] **8.2 Bug extension, only for Matan.** Install Spec Kit's `bug` extension commands as
  user-level skills on anchor-mac (`~/.claude/skills`), not in mono. Files go under the run's
  worktree `.specify/bugs/<slug>/`, which is not committed unless Matan says so.
- [x] **8.3 Investigate.** Button starts Claude on anchor-mac: investigate (read-only, the
  `investigate` skill), then `/speckit.bug.assess`. Page shows what happened, cause, how it checked,
  confidence.
- [x] **8.4 Next step.** Fix with the bug flow (fix + test, draft PR), make a ticket (draft), or start
  an idea. Each needs a click.
- [x] **8.5 Reply draft.** Drafted thread reply; Send needs a click and shows the exact text first.

### Phase 9: spec vs design vs Slack check

- [x] **9.1 The check.** On anchor-mac, Claude compares spec.md, the saved design boards (re-read
  fresh) and the project's Slack channel. Writes nothing to the spec; reports differences.
- [x] **9.2 Daily and on demand.** Runs every morning at 08:00 and from Check now. Result shown on
  Understand and as a Project tile.
  - Test: fake runner with "agree" and "differs" results; the pill shows each.

### Phase 10: Future ideas tab

- [x] **10.1 Tab.** Improve the tool gets tabs Ask Claude, Notes, Future ideas. Stored in a new
  `data/future-ideas.json`; `improve.json` untouched.
- [x] **10.2 Seed list.** 1 Investigate new alerts by itself (next). 2 Share Spec Kit's bug flow with
  the team. 3 Check spec and design when the design changes. 4 Run slice agents on anchor-mac too.
  5 Light theme screens.

### Phase 11: the redesign of existing pages

- [x] **11.1 Shell.** New sidebar (Start work, Today, Merge queue, Runs, Projects, Improve, Settings)
  using the design system tokens.
- [x] **11.2 Pages.** Today, Merge queue, Project, Review, Bugs, Improvements restyled to their boards.
  Behaviour unchanged.
  - Test: all existing tests stay green; data check before and after deploy shows the same counts.

## Status on 2026-12-05

Built, tested with fakes, deployed and checked read-only on the live app: everything ticked above.

- 0.1 and 0.5 already existed (`pr-review-backup.timer`, nightly at 03:30, 14 days). Deploys now add `predeploy-<time>.tar.gz` and run `scripts/data-check.mjs` before and after.
- 0.4 drill: the latest pre-deploy backup was unpacked into a scratch folder on homebox and passed the data check (108 files, 50 PR reviews), then removed.
- Remote helpers were run for real: worktree on anchor-mac (then removed), file copy, spec read and herdr list on dev-vm. The follow command was run on homebox, dev-vm and anchor-mac.

Not done, and why:

- 0.6: done. The Mac repo has the code (commits 6925e6d and 1ddc669); work continues there.
- 1.2: done. Team-account Claude and gh work over ssh on anchor-mac; it read ANCR-8052's handoff canvas (23 boards) with the app's own design prompt.
- 8.2: done. The three commands from github.com/github/spec-kit (extensions/bug v1.0.2) are personal skills on anchor-mac and dev-vm (~/.claude/skills/speckit-bug-*), not in mono. Since 27 Dec 2026 the app brings them (`skills/spec-kit`) and adds them to a machine that lacks them, and the fix of a bug ticket under a project uses them too.
- 11: done 2026-12-05 after Matan accepted the designs: design-system colours and fonts everywhere, blue primary buttons, navigation in the drawer, new Today and Merge queue pages. Layouts of the review, project, bugs and improvements pages are unchanged apart from colours.
- No step has been run for real on a ticket, idea or alert yet: the first real run is Matan's.

## 4. Order

Phase 0 first, always. Then 1 → 2 → 4 → 3 → 5 → 6 (Story 1 end to end), then 8 (alerts), 7 (ideas),
9, 10, 11. Each phase deploys on its own, after the data check passes on a copy of live data.

## 5. Open questions

- Where is the `claude` CLI on anchor-mac, and is it installed?
- Should alerts list every message or only Sentry/Aquaman posts?
- How many herdr agents can dev-vm run at once before it slows down?

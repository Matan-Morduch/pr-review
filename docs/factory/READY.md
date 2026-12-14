# Software Factory: ready to deploy

Built on 13 and 14 December 2026, in three rounds. Every step of "Order of work" in `redesign.html` is on main. Nothing was deployed, and the live app and its data were not touched.

**Everything below was tried only in a sandbox.** Claude, Slack, ssh and herdr were fakes there. GitHub and Linear were really read in round 2, but every write to them was faked. The first real run of each kind happens after your deploy, so please do the checks under "After the deploy".

## What changed in round 2

Round 2 used the app on your real data and on a made-up set of 40 projects. Your six points:

1. **Backups of unfinished work are gone.** Nothing is pushed before it is finished. Work on a machine that is down waits, or is redone elsewhere.
2. **The Inbox has one Project filter.** You can search it by name or id. It lists only projects with rows, the one with most blocked rows first.
3. **Project › sub-ticket, with names, everywhere.** Rows, PR pages, Activity, the log and Settings all show it.
4. **The sidebar shows your projects with their PR tree.** Pinned ones first (drag or ⌥↑/⌥↓), then those blocked on you, then active ones. There is a filter, 12 are shown, then "Show all". Projects that block you but that you never added are there too, marked "not tracked".
5. **The preview shows real code and tickets.** It reads GitHub and Linear with your existing logins, and fakes and logs every write. `src/lib/realReads.test.ts` runs the app's own writes and proves that none gets out.
6. **A merged PR reads as finished.** No order warnings, no reorder, no count of unread lines.

Also new, and worth knowing:

- **What round 1 had lost or made worse is back** (22 findings): the short answer of an alert, the PRs and the reporter of a bug, a note for Claude with any start, a list of alerts, and more. The table is in `COVERAGE.md`.
- **The PR page works on a phone.** The next action is at the bottom of the screen, and a tap picks a line.
- **All your open PRs are read**, not only the 100 newest. An older one can appear in the Inbox for the first time.
- **After a start the Inbox says when it is still reading.** Counts then read "7+".
- **Speed with 40 projects:** every page shows within a second (most in 0.3 s), and a tree of 49 PRs opens in 0.02 s. Not counted: the first page after a server start takes about 2 seconds or more, and single pages can take longer while homebox is very busy.

The bugs are in `BUGS.md`: nothing above cosmetic is open. Final screenshots are on homebox in `~/factory/shots/round2/`.

## Round 3: look

Round 3 changed how the app looks, not what it does. Every screen now follows one standard, based on Apple's design guidelines and the flow player.

- **One scale.** Spacing, text sizes, two weights, corner radii and colours live in `src/ui/tokens.css`. Before, there were 60 ways to write a text size and 174 ways to write a colour (`UI-AUDIT.md`). A test stops new raw values.
- **One set of components**: rows, groups, buttons, pills, segmented controls, sheets, menus, loading, empty and error states. Buttons are 28 high on the desktop, and everything answers on 44 px on a phone.
- **Columns.** In lists the marks, titles, times, numbers and buttons line up from row to row. Every page has one left edge.
- **Calmer.** One blue button per screen, no box inside a box, no headings in capitals.
- **Phone:** sheets come up from the bottom, choices stay on one line that scrolls sideways, and Settings has Done under your thumb.

What you will notice first:

- Text is a little smaller: 13 px instead of 14. Change it in Settings › This device › Everything; 110 % is close to the old size. Lines of a diff kept their height.
- "Merged" is green on the GitHub tab too, not purple.
- Inbox rows show the time and the effort in two short lines beside the button.
- In Settings, Done moved to the title line.
- A sheet that had no button now has Done.
- On a phone, a tap anywhere on a row with a link opens it.

Where the app differs from the flow player on purpose: Autopilot and ⋯ are beside the title of an item, because real header lines are too long; the step head on the PR page stays; Pause all in Activity is not blue; the sidebar keeps its arrows and status marks.

**Pictures**, on homebox: `~/factory/ui-shots/pairs/` has before and after side by side for 128 page views, on your real data (`copy`) and on 40 projects (`scale`). Open menus, sheets and states are in `ui-shots/after/`. In the Settings pictures "Not saved: Failed to fetch" comes from the camera script, which blocks every write.

**Measured, not guessed:** `node e2e/ui/run.mjs` opens every page and more than 80 states at both widths and checks edges, gaps, row heights, contrast, cut text and touch areas. It passes on both data sets.

**An independent review** compared old and new on 29 pages, what each click hits included. It found six faults that round 3 had made, for example Inbox buttons cut off in a narrow window, and text sizes that no longer reached Claude's replies. All are fixed, most with a test.

Small things left: when Autopilot is paused, Settings shows two blue buttons (Resume and Done); the find bar on a PR covers part of the state bar, as before; the old pages (`?old=1`) are wider than a phone.

## Deploy

On your Mac, in the main checkout:

```
git pull --ff-only && ./scripts/deploy.sh
```

It runs the type check and the tests on your Mac first, backs up the data, builds on homebox and restarts the app.

The app then opens on the Inbox. Old links lead to the new pages. `?old=1` in front of an old address still shows the old page, for example `http://homebox:5199/?old=1&project=ANCR-5737`.

## Know this before you deploy

These things happen without a click from you:

- **Pre-reviews can push to your PR branches.** For projects with Autopilot on, a fresh Claude session reads a PR once its checks are green. Its findings can go to the PR's own session as a fix, which pushes to that branch, at most twice. PRs that are ready today are left alone until their next commit.
- **Unfinished work is never pushed.** When a machine stops answering, its work waits until it is back. You can also move it: another machine takes what is on GitHub, and what was not pushed is redone.
- **Autopilot has a daily limit:** 60 runs and $40, counting only what it starts itself. At the limit it pauses and tells you in the Inbox. Both numbers are in Settings › General. If $40 is too low for your ten projects, raise it there.
- **Your projects keep what runs by itself today**, with two changes. Hand-overs, new tickets and comments wait 10 minutes first, and messages go out only in your work hours (Sunday to Thursday, 9:00 to 18:00). A new fix after a failed check on demo needs your click.
- **Every Claude run now has tool limits.** Read-only runs cannot push, merge or write to Linear and Slack.
- **The improvement scan runs once a day** instead of every 2 hours.

**Pause all** is in the sidebar, in Activity and in Settings. No new Claude run starts by itself while it is on. One thing goes on that uses no Claude: bringing closed features back. What you clicked goes on too: a build, a queued merge or a sent review.

**What to expect in the first hour**, judged from the copy of your data:

- ANCR-8876 and ANCR-8723 probably come back into Verify, because their last production check asked for something.
- One Claude run reads the alert channels, then one an hour, as today.
- PRs that are ready now are not pre-reviewed, and no old order starts again.
- The build of ANCR-9363 does not go on by itself, because it started before this version. Press Build on its page if you want it to.

## After the deploy: what to check

Do this in the first hour, in this order:

1. Open the Inbox. Is everything there that waits for you?
2. Order one PR. Are the tags logic, plumbing and mechanical sensible, and is a folded step really mechanical?
3. Send one small review. Claude must be able to edit, commit, push and reply.
4. Start one investigation. It must still reach the logs, the database, Linear and Slack.
5. Look at the log on homebox for denied tools and failures:

   ```
   journalctl --user -u pr-review --since today | grep -E "used a tool its tier denies|failed"
   ```

   Run one order, one review and one investigation first (steps 2 to 4), then search. No line with `used a tool its tier denies` should appear.

6. Build and install the Mac app: `./macos/install-app.sh` on your Mac. Nobody has built or run it yet. If it shows a wrong count, compare it with the Inbox.
7. Open Activity › Watching. Every timer should tick without an error. Look at "New bugs on closed features" in particular: its Linear question has only ever run against the fake.

If the tool limits break a real run, set `PR_REVIEW_RUN_POLICY=off` in the service and restart. Runs then start as they did before.

## Roll back

```
./scripts/rollback.sh
```

Run it from the main checkout on your Mac. It backs up the data, builds the version tagged `pre-software-factory` beside the running app, and switches over only when the build works. It asks before it starts.

- `git checkout pre-software-factory` followed by `deploy.sh` does **not** work: `deploy.sh` refuses everything except the newest main. That is why this script exists.
- You do not need to put old data back. The old version was tried on data the new version had written, and its pages opened.
- If you want the old data anyway: `DATA='~/pr-review-backups/data-pre-factory-20261213-2157.tar.gz' ./scripts/rollback.sh`. The newer data is kept beside it.
- The script was tried on a made-up machine, not on homebox.
- To go forward again, deploy as usual.

## Needs Matan

**To do once**

1. **HTTPS.** Without it each visible tab holds its own connection to the app, as today.
   - Turn on MagicDNS and HTTPS Certificates at https://login.tailscale.com/admin/dns. The names of your machine and tailnet then appear in a public list of certificates.
   - Run `ssh -t matan@homebox 'cd ~/pr-review && scripts/https.sh'`. It explains and asks first.
2. **Mac app.** Run `./macos/install-app.sh`, with `PR_REVIEW_SERVER_URL=https://homebox.<tailnet>.ts.net` in front once HTTPS is on. It replaces "PR Review.app" with "Software Factory.app", which lives in the menu bar. The code passed a type check on a Mac, but nobody has built or run it.

**To decide**

3. **Read-only GitHub token.** Read-only runs use your normal GitHub login, and only the tool rules stop them from writing. To make that a hard limit, put a read-only token in `~/.pr-review/github-readonly-token` on each machine.
4. **Network limits.** The design asks that read-only runs reach only GitHub, Linear, Slack and demo. The app denies the usual tools for other hosts and flags what slips through, but a script that opens its own connection gets past it. A real limit needs a proxy or firewall on the machines.
5. **Outside API paths.** Files on these paths never fold. The words used (external api, public api, webhooks) are a guess. Please check them in Settings › Review.
6. **The Mac app keeps the server busy.** It asks every 30 seconds, so your projects are read about once a minute even with no page open. Slower would also mean later notifications.
7. **The preview and your Linear key.** The `copy` preview reads the Linear key from the live `config.json` once at each start, because you asked for real reads with the existing tokens. It is not copied or printed. If you prefer a separate read-only key, set `PR_REVIEW_SANDBOX_LINEAR_CONFIG`.
8. **One thing a worker should not have done.** One worker read that key with a script of its own, for two read-only Linear questions. Nothing was changed, printed or stored.
9. **One check was refused, and not repeated.** Sending "close" for a real PR to the preview, to see it faked end to end, was stopped by the permission check. The test named under point 5 covers it instead.

## Known and not fixed

- Small cosmetic things are marked "cosmetic" in `BUGS.md`. On a phone, for example, pinned projects cannot be reordered by touch.
- A request such as "Order the review" that waits for you to pick a session is forgotten on a reload. Press it again.
- If a PR is reopened on GitHub, Order and Send can be refused for about two minutes.
- Two flow checks (`wrong`, and `rest` in `e2e/kept`) failed once or twice on a busy machine and passed on every later run.
- If you switch a project off in the few seconds a job is being prepared, that job still starts. You can stop it in Activity.
- If `config.json`, `projects.json` or `machines.json` is damaged, some pages show an error. The Inbox says which file it is.
- The hourly reading of alerts and of waiting threads does not count towards the daily limit.
- Files you picked in New… are lost on a reload.

## Different from the design

- There is no box for "do this now" on a PR's Claude tab. Add to review is the only way to ask for a change, as the design says. You may miss it.
- Generated code always stays open as "claimed mechanical", because nothing can run the generator to prove it.
- Herdr sessions do not move to another machine, only what they pushed does.
- For a bug inside a project, Claude still writes the hand-over message. You see the finding first, not the final text.
- An open audit takes a written answer instead of options to pick from.

## How it was checked

- **Flows:** one script per flow in `e2e/factory/`, all 15 passing against the preview, 195 scenes. Screenshots were compared with the flow player.
- **Features you have today:** `COVERAGE.md` compares each one with the version before the redesign, from its code and from its old pages beside the new ones on your real data.
- **By eye:** every page at desktop and phone width, on your real data and on 40 projects. On real data the write buttons were not clicked, only their dialogs were opened.
- **Not clicked in a browser:** "Read the claude.ai link on the team machine" and "Check on demo now".
- **Half an hour without a break** on your real data: 49 rounds over every page, 0 errors, no restart, empty log. A first run found a real error (#177), so it was repeated in full.
- **Again after round 3** (code of #211): 31 minutes on your real data: 49 rounds over every page, 0 errors, no restart. After that only one spacing rule in Settings and these documents changed. Every page still shows within a second with 40 projects (`e2e/speed.mjs`). All 15 flows, the 148 kept scenes, all unit tests and the Mac build passed.
- **Independent reviews**: two in round 1, one in round 2 (round 3 has its own, see above), of the code that acts by itself. They found and fixed real problems, among them jobs that could start twice, a flood of Claude runs at the first start, and Copy buttons that did nothing on plain http. The last one found no reason to hold the deploy.
- **On a Mac and on Linux:** type check, all unit tests and the build.

Run the flows yourself with `npx vite build && node e2e/factory/run.mjs`, or click around safely with `scripts/sandbox.sh`.

The preview on homebox (`factory-preview`, port 5299, only on homebox itself) runs main on the copied data: real reads, faked writes. To see it: `ssh -L 5299:127.0.0.1:5299 matan@homebox`, then http://127.0.0.1:5299. To remove it: `systemctl --user stop factory-preview`.

## What was built, PR by PR

**A safe place to build, and measures**

- #52 One timer guard: timers run only when the app serves, and only harmless ones on a scratch server
- #53 A sandbox: run the app on made-up data with every outward call faked
- #54 One event log on the server, with baseline measures and Undo for ticket moves
- #61 Helpers for the end-to-end flow checks

**Fixes that were due anyway**

- #55 A hold stops the new fix, and the merge queue starts the rollout watch
- #59 Bug chat uses the bug's own session, side questions chain, and two smaller Claude fixes
- #64 An open audit blocks Build, and a herdr build reaches Review
- #65 Run policy: a tier with enforced limits for every Claude run
- #70 Review step text, Review cycles and the bell fit the page
- #73 An ssh that ends early no longer stops the app
- #80 Plain words instead of raw JSON and shell commands
- #84 README and CLAUDE.md match the code again
- #85 README: text sizes stay in the browser

**HTTPS and live updates**

- #58 HTTPS on the tailnet: the script, and what the app needs for it
- #62 Event stream: topics with versions, and one stream that says what changed
- #72 Pages hear about changes from one event stream instead of polling

**Inbox rule, ids and the read model**

- #56 Stable item ids and the stack graph
- #69 The Inbox rule as one function, with GET /api/inbox
- #77 Every "needs you" count reads the Inbox rule
- #68 Read model: every feature, bug, task and idea as one item
- #71 Put back #64 to #67, which #68 reverted by mistake

**The PR page**

- #60 Held reviews retried by the server, and one function for a PR's state
- #74 The PR page: state bar, three tabs, session chip, split approve, Stop merging
- #87 Two verbs: one box with Ask and Add to review, side answers, suggestions
- #100 Careful session pick, orders by themselves with Undo, files at once without an order
- #107 The PR page gets the new bar: the way back, places and Cmd K

**Review less**

- #82 Step tags, and the proof that a step is mechanical
- #91 Proven mechanical steps fold, every step shows its tag
- #92 Pre-review: a fresh session reads a PR before you do
- #97 Daily check of a folded step, and a rule for requests made three times
- #105 How much you read: the weekly number, and the flow learn

**Autopilot**

- #63 Autopilot policy: the pure rules
- #76 Autopilot on the server: policy, proposals, send queue, limits, watchdog
- #95 Autopilot on the pages: the table, the Inbox rows, flows autopilot and bug

**The new pages**

- #57 New shell, first part: sidebar, ⌘K, pinned trees and the UI kit
- #67 New… sheet for features, bugs, tasks and ideas; fix work pages going blank in current Chrome
- #75 The Work page: items, projects, pull requests and tickets in one place
- #79 Activity: what the factory is doing
- #81 Activity: Pause all in the sidebar, the whole session of a run
- #83 The Inbox page: what is blocked on you, then what is new
- #88 Inbox on real data: better order on ties, healthy checks are news, short rows
- #101 The item page: one page for features, bugs, tasks and ideas
- #108 A build goes on by itself within limits, and shows the machines
- #113 Hand-over of an alert, questions that wait, and the rest of Close
- #117 Every scene of six flows, the actions nobody clicked, and the item page on a phone

**Settings and the Mac app**

- #66 Settings live on the server, shared by every device
- #78 The Settings page: one page, shared by every device
- #86 Settings: Autopilot, work hours, bugs without a feature, muted subjects
- #89 The Mac app in the menu bar, and one rule for what it tells

**When something goes wrong**

- #90 Unfinished work was backed up to GitHub. Removed again in round 2: nothing is pushed before it is finished
- #96 Move work off a machine that does not answer; resume a run that was cut off
- #102 A stack update that stops on a conflict says so, and Claude can resolve it
- #106 A later bug brings a closed feature back
- #109 The flow "When it goes wrong": read, undo, not sure, and the factory's measures
- #110 The Inbox tells when a run on a PR stopped

**Nothing you had is lost**

- #111 The item chat shows what the lead proposes, with its buttons
- #112 The item page keeps everything there was to read
- #114 A dev-test bug and a request have their whole page
- #115 The small controls of the old pages have a place
- #116 The Inbox keys follow the order of the Inbox
- #118 The whole answer of a job stays readable
- #119 The last buttons of the old pages
- #120 Coverage checked line by line, and a sub-ticket opens its project

**Retiring the old pages**

- #121 Retire the old pages: old addresses lead to the new places

**Independent reviews, the Mac and the rollback**

- #93 A waiting job starts once, and not after you stopped or switched it off
- #94 Held reviews, Pause all and late comments behave over a night and a weekend
- #98 No other web page can start work here; the projects are read once at a time
- #99 Pre-reviews leave the PRs you already have alone, and ask GitHub less
- #103 New commits are placed once, two at a time, and not for every old PR at the first start
- #104 The next slices of a build are asked for every half hour at most while nothing has room
- #122 Limits on those backups. Removed with them in round 2
- #123 Deploys from a Mac again, and a rollback that works
- #124 One broken data file no longer takes the Inbox and the jobs down
- #125 What the app starts by itself counts, and a reopened feature is not lost
- #126 No click is lost, sent twice or put on the wrong row

**Round 2**

- #128 The copy preview reads the real GitHub and Linear, and fakes every write
- #129 The machines of the copy preview have a clone
- #130 Proof that the app's own writes do not leave the preview
- #131 Sandbox: a large data set with 40 projects (--scale)
- #132 Unfinished work is never pushed: remove the backups
- #133 Names instead of ids: one Project filter in the Inbox, project › sub-ticket on every row and PR
- #134 A merged or closed PR reads as finished
- #135 Projects and their stacked PR tree in the sidebar
- #136 Names instead of ids on every page, and plain words for what Claude proposes
- #137 PR page: one progress, no false state, and a layout that fits a phone
- #138 Work, item pages, Activity and Settings are readable on real data
- #139 An address nothing opens leads to the Inbox
- #140 PR page: one button and one count for the steps, and a finished PR counts nothing
- #141 Every page within a second with 40 projects
- #142 Bugs and alerts: ask for the alert link, no fix for an unknown cause, counts that agree
- #143 ⌘K finds ideas, tasks, requests and bugs; sheet buttons stay in view
- #144 Inbox: keys keep their place, toasts say what happened, the row menu fits a phone
- #145 Snooze until… fits one screen, and the Log names the tickets it created
- #146 Autopilot log names the project and the reason; one word for Resume; Autopilot settings in ⌘K
- #147 Settings › Projects: a filter and a useful order at 40 projects
- #148 Sidebar: projects that block you but are not tracked, and one count of PRs everywhere
- #149 Bugs: Close moves a fixed bug where its check on demo said, and a lost machine in plain words
- #150 Tasks and chats say what really happens: a choice is a choice, a step line is not glued to your words
- #151 PR page: Start starts, and changes after an approval are walked from the bar
- #152 All your open PRs are read from GitHub, not only the 100 newest
- #153 Activity: what Claude wrote in a run reads as text, not as markdown
- #154 Bug, alert and task pages: what the old pages showed and the new ones lost
- #155 Bugs: a fix run that opened no PR says so; plain counts in the report and alert
- #156 Diff: line numbers of five digits keep apart
- #157 PR page on a phone: the next action sits under the thumb, and lines can be tapped
- #158 ⌘K puts the title that holds your words as typed first
- #159 Undo takes a PR out of the project again, and a tap closes the sidebar on a phone
- #160 Autopilot asks by the ticket's name, not its id
- #161 Bugs: waiting for an answer makes the bug quiet, as the wait sheet says
- #162 Closing a task or idea offers Done or Won't do, and a closed task asks for no new plan
- #163 Autopilot table: "ran 2 times by itself" instead of "2 by itself"
- #164 Alerts, tickets and what waits have a list again; the chat shows what Claude writes
- #165 PR page: what you pressed without a session goes on only when you choose one for it
- #166 Late answers do not undo newer ones: projects, pins, waits, fix runs and QA tickets
- #167 Item page: where each state and number comes from, names behind numbers, and it fits a phone
- #168 PR page on a phone: long states are whole, and a session you take away can be taken back
- #169 Text sizes reach the new pages; a run says what came of it
- #170 PR page on a phone, full screen: the head of a step fits in one block
- #171 Item page: sheet buttons wrap, finished tickets fold, a wait is always said
- #172 Work › Pull requests shows the Inbox's reading at once
- #173 New feature takes what you know and the design link; links of an item say what they are
- #174 Decision cards take keys and can be changed; COVERAGE compared with the old version
- #175 Requests: one button to turn it down; COVERAGE names the last PR
- #176 The Inbox says when it is still reading after a start
- #177 A file that a later commit deleted is not an error

**Round 3: look**

- #179 One scale for sizes, spacing and colours
- #180 Shared components follow one standard, and pages are measured
- #181 Diff line numbers are beside their code again
- #182 Stat cards keep their value on one line
- #183 The segmented control stays on one line and scrolls sideways
- #184 Section names in sheets look like section names, and chips in sheets have a shape
- #185 On a phone a row with a linked title answers to a touch anywhere on it
- #186 Activity: calm head, one view control, numbers in a column
- #187 The pull request page head and its Claude and GitHub tabs line up
- #188 Activity › Machines on a phone: buttons under the text
- #189 Sheets, menus, loading and errors look the same everywhere
- #190 Inbox rows share columns: time on one edge, buttons of one width
- #191 The pull request page in its rarer states lines up
- #192 Touch areas are measured at the phone width only
- #193 Steps, files and the lines of a PR are calm and line up
- #194 The item page lines up: one left edge, one rhythm, no box in a box
- #195 The sidebar and the top bars line up
- #196 Sheets and menus: second look
- #197 Settings line up: one gap scale, Done in the title, sections as chips on the phone
- #198 The sidebar's resize handle starts under the bar, and the phone caret is a real 44 px button
- #199 The bold part of an Inbox row is not cut
- #200 Names of steps are never cut, and files line up with their folder
- #201 Item page: second look at the details
- #202 UI check opens the waiting states it names
- #203 The head of a file on a phone has even gaps
- #204 The + button of a line is 44 px wide on a phone
- #205 Work lines up in columns, also on a phone
- #206 Drawn carets, and project names on two lines in the sidebar
- #207 Merge queue rows keep their width on a phone
- #208 Text sizes reach the replies and the chat, and the chat box stays in sight
- #209 Inbox and Settings fit a small window
- #210 Two sheets give the page its scrolling back, and the keys check is strict again
- #211 Notes in GitHub comments are readable, and the measuring goes on

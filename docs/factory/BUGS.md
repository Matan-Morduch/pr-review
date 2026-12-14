# Round 2 bug list

Found by walking the app with a real browser on `copy` (real data, real GitHub and Linear reads), `scale` (40 projects) and `seed`, at 1440x900 and 390x844. **Nothing above cosmetic is open.** Screenshots are on homebox: the final ones in `~/factory/shots/round2/`, the working ones named below under `/tmp`, on homebox or on anchor-mac.

## First walk, and what Matan reported

| # | Where | What is wrong | Steps / screenshot | Status |
|---|---|---|---|---|
| 1 | Preview | Code and tickets were made up ("filler line 3 of …") | any PR on `copy` | fixed #128 |
| 2 | Inbox | One chip per ticket id; unusable at 40 projects | `/?at=inbox`, copy0/inbox-desk.png | fixed #133 #136 |
| 3 | Inbox | Most rows have no project at all, although the PR names a ticket (#13569, #14860, …) | copy0/inbox-desk.png | fixed #133 #136 |
| 4 | Sidebar | Shows one pinned PR, no projects, no PR tree | copy0/inbox-desk.png | fixed #135 |
| 5 | PR page | Merged #14167 asks to place lines / reorder, "changed since…", orange dot | `/?pr=14167`, copy0/pr-merged-desk.png | fixed #134 |
| 6 | Work | "Next: you, review #14797", #14798 and #14800, although all three are merged | `/?at=work`, copy0/work-desk.png | fixed #134 |
| 7 | Inbox, Activity | "Merge stopped · #14166" with Try again / Resolve, but #14166 is closed as superseded | copy0/merging-desk.png | fixed #134 |
| 8 | Work, item page | Rows show 4 or more lines of raw run text; the timeline of an item is up to 110,000 characters on one page | copy0/work-desk.png, copy0/item-8723-desk.png | fixed #138 |
| 9 | Item page | ANCR-8723: "Next: you, review #14475" has a button "Open the bug" instead of opening the review | `/?item=feature:ANCR-8723` | fixed #138 #142 |
| 10 | Item page | The title breaks after half the width; the lead panel's head wraps to 3 lines | copy0/bug-desk.png, copy0/item-8723-desk.png | fixed #138 #167 |
| 11 | Item page, lists | PR rows repeat noise: "S1 feat(go): [ANCR-5737] S1 — … (1 of 7)", three lines each | copy0/item-5737-desk.png | fixed #138 |
| 12 | Item page | ANCR-7078 says "All 159 PRs merged … check the whole feature on demo" while its lead says #14727 is still open | `/?item=feature:ANCR-7078` | fixed #138 |
| 13 | Activity | Rows name only ids: "Improvement scan · ANCR-8052", "Check on demo · #14041" | copy0/activity-desk.png | fixed #133 #136 |
| 14 | Preview | Machines say "No clone of anchor-g/mono found" on `copy` because ssh is faked | copy0/machines-desk.png | fixed (from-data.mjs, copy-machines PR) |
| 15 | Machines | Text promises a backup to GitHub every 10 minutes | copy0/machines-desk.png | fixed #132 |
| 16 | PR page, phone | The title sits in a column 95 px wide, 12 lines tall, beside the session button; the page is 83 px too wide ("You read 88 of 81…" cut) | 390x844 `/?pr=14738`, copy0/phones.png | fixed #137 |
| 17 | Item page, phone | The page opens scrolled down into the lead's conversation instead of at the top | 390x844 `/?item=feature:ANCR-5737`, copy0/phones.png | fixed #138 |
| 18 | PR page | "1 / 7 · 2 done", "Step 1 of 7 · 0 requests", "You read 88 of 819", three different progress numbers; grey notes about the order repair above the steps mean nothing to a reader | `/?pr=14738`, copy0/pr-open-desk.png | fixed #137 |
| 19 | PR page | With the PR's machine down the Claude chip still says "Claude · homebox · free" | seed, `touch down/homebox`, `/?pr=14140`; /tmp/r2/no-backups/desk-pr.png, after: /tmp/r2/pr-walk/down-desk.png | fixed #137 |
| 20 | PR page | After a cycle in which Claude pushed nothing the bar says "No order · Claude has not ordered this PR yet" beside the steps, until the page is reloaded | seed #14738: order, comment, Send review, Read replies; /tmp/r2/pr-walk/w1.png | fixed #137 |
| 21 | PR page | "Viewed, next step" in the bar on the Claude, GitHub and Files views marks a step as viewed that you never saw (now "Back to the steps") | `/?pr=14738&tab=github`; /tmp/r2/pr-walk/d-Ordering-history.png | fixed #137 |
| 22 | PR page | "A builder is used in production code in 6 places" for a `…-contract-tester.go`, which is test code; the sentence is there twice | `/?pr=14738`; /tmp/r2/pr-walk/e1.png | fixed #137 |
| 23 | PR page, phone | No way to the list of steps or files: it is hidden below 1000 px; step name and file names cut to nothing; session panel and full screen button off the edge or over text | 390x844 `/?pr=14738`; /tmp/r2/pr-walk/p3.png (after) | fixed #137 |
| 24 | PR page | A message stays on screen when it is no longer true: "Approved, not in the merge queue" beside "Merging" | seed: Approve only, then Merge when ready; /tmp/r2/pr-walk/w-merge-when-ready-desk.png | fixed #137 |
| 25 | PR page | A failed first order offers "Reorder…" and shows raw words: "lost: the run ended without its answer reaching the app", "A section range has no file path." | `/?pr=14739`, `/?pr=14740`; /tmp/r2/pr-walk/s2.png | fixed #137 |
| 26 | PR page | Small: what a step does is cut to "S.", 5-digit line numbers run together, reasons in Reorder do not look like buttons, "1 tool calls", "0 requests", "All 1 steps viewed" | `/?pr=14738`, `/?pr=14878`; /tmp/r2/pr-walk/e5.png | fixed #137 |
| 101 | Sidebar | Projects that have blocked rows in the Inbox but are not tracked (ANCR-9070 "Void and unvoid bugs", 3 rows) are missing from the sidebar | copy, compare the Inbox filter with the sidebar | fixed #148 |
| 102 | Inbox, Work | Only the 100 newest open PRs are read from GitHub; older ones silently leave the Inbox | server/hub.ts, search `first: 100` | fixed #152 |
| 201 | Shell | An unknown address such as `/?at=autopilot` shows the old Hub page instead of the Inbox | `/?at=autopilot`, /tmp/r2/orch/autopilot-desk.png | fixed #139 |
| 202 | PR page | "Viewed, next step" is on the page twice at the same time, and the step progress too ("Step 1 of 7 · 2 viewed" and "1 / 7, 2 viewed") | `/?pr=14738`, /tmp/r2/orch/pr14738-desk.png | fixed #140 |
| 203 | PR page | Merged #14167: "You read 13 of 103 lines" beside "0/65 lines · 0 viewed", and a "Viewed, next step" button on a finished PR | `/?pr=14167`, /tmp/r2/orch/pr14167-desk.png | fixed #140 |
| 204 | Item page | ANCR-8723 says "Done" (the Linear state) in its head while the step is Verify and 2 bugs are open: say where the word comes from, or leave it out | `/?item=feature:ANCR-8723`, /tmp/r2/orch/f8723-desk.png | fixed #167 |
| 205 | Inbox, sidebar | The first page after a server start without a stored reading shows an unfinished list as if it were complete: "7 blocked on you" with closed #14166 as "Merge stopped", 15 seconds later 16 | copy, just after `preview.sh copy`, shots/round2/final-copy/inbox-desk.png | fixed #176 |
| 206 | PR page | Merged #14737 logs an error for each test file its order names and a later commit deleted | `/?pr=14737` on `copy`, found by the soak | fixed #177 |

## Inbox and Activity

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| I1 | Inbox, keys | After `e` (clear) or `s` (snooze) on the selected row the selection is gone, and the next `j` starts again at the top of the list | scale, `/?at=inbox`, j j j e j | fixed #144 |
| I2 | Inbox, phone | The ⋯ menu of a row opens to the left, off the screen: "here?", "our", "hours" | 390x844 scale, ⋯ on any row; /tmp/mi/ph.png (anchor-mac) | fixed #144 |
| I3 | Inbox | After a row action the toast says "Investigate: done", "Create 2 tickets: done", "Not now: done": false for work that only started or waits to be sent, and the server's own words ("Comes back tomorrow", "It was answered already") are thrown away | scale, Autopilot asks rows: Not now / Investigate | fixed #144 |
| I4 | Sandbox on a Mac | Flow `activity` fails at "The whole session": on macOS /tmp is /private/tmp, so the fake Claude kept its turns in another folder than the seeded session | `E2E_PORT=… node e2e/factory/run.mjs activity` on anchor-mac | fixed #144 |
| I5 | Inbox, Snooze until… | Every choice is a line with its own "Snooze" button under it; on a phone 7 choices fill two screens | 390x844, ⋯ › Snooze until…; /tmp/mi/ph.png | fixed #145 |
| I6 | Activity, Log (scale) | "Moved ANCR-7378 to Done" with only the id: its project ANCR-7347 is not one of the 40 projects of the scale data | scale `/?at=activity&view=log` | cosmetic (data) |
| I7 | Activity, Log | A ticket a job created reads only "Created ANCR-9402", not what it is about | scale, Autopilot asks › Create 2 tickets, then Log | fixed #145 |
| I8 | Inbox, phone, one project picked | Every row repeats the long project name, cut to "AWP \| Feature-Flag Cl… › Remove ST…" | copy 390x844 `/?at=inbox&in=ANCR-7420` | cosmetic, kept: every row names its project (GOAL2, kept/names.mjs) |
| I9 | Activity, run sheet | Claude's words shown as raw markdown in a code font ("**It does look like it works.**", "- All 7 …") | copy, Activity › Open a Check on demo run; /tmp/mi/copyrun-5.png | fixed #153 |
| I10 | Activity, scale data | "Dev test · the project", and runs with "104 tool calls" but "Nothing was kept of this run" | scale `/?at=activity` | cosmetic (made-up data in sandbox/scale.mjs) |
| I11 | Activity › Machines, copy preview | dev-vm, homebox and anchor-mac show the same CPU, memory, disk and "11 Claude sessions": the preview answers every machine from one host | copy 390x844 `/?at=activity&view=machines`; ~/factory/shots/round2/mac-inbox/copy/activity-machines-phone.png | cosmetic (preview only, orchestrator's from-data) |

## Bugs, alerts and the dev test

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| B1 | Alert item | An alert Claude could not find (no link) offers "Fix this cause" for the cause "Unknown: not investigated yet" | copy `/?item=work:w-e5e38cce5593`, `/?item=work:w-123ae9aec0f3`; /tmp/r2/mac-bug/c1/c-work-desk.png | fixed #142 |
| B2 | Alert item | Without a link the page only says "pick a way forward · Look deeper", though Claude said it needs the link; there was no way to add it from the Next line | same; after: /tmp/r2/mac-bug/f/fix-nolink-desk.png | fixed #142 |
| B3 | Alert item | An alert not looked into yet has no way to read it: no "Open the alert" | scale `/?item=bug:alert:…` "Vendor cannot sign in after the role change"; /tmp/r2/mac-bug/s1/a-look-desk.png | fixed #142 |
| B4 | Dev test report | "Score 12 / 14" above "Test cases (6)": two counts that disagree (a report may list only some cases) | scale `/?item=feature:ANCR-6287`; /tmp/r2/mac-bug/d/dt-report-desk.png | fixed #142 ("6 of 14 listed") |
| B5 | Bug item | Title repeats the ticket id: "ANCR-9078 ANCR-9078 Invoices won't sync to QBO" | copy `/?item=bug:ANCR-9078`; /tmp/r2/mac-bug/c1/c-decide-desk.png | fixed #142 |
| B6 | Bug item, Close sheet | A bug whose check on demo passed says "move ANCR-7552 on"; its Close… moved the ticket to Done, but Autopilot's move (and the bug flow) takes it to Ready for QA | scale `/?item=bug:ANCR-7552`, Close…; /tmp/r2/mac-bug/f/fix-close-sheet-desk.png | fixed #149 |
| B7 | Bug and alert items | A run that lost its machine says "failed: Claude on dev-vm exited with code 255 before finishing: client_loop: send disconnect: Broken pipe" | scale `/?item=bug:ANCR-7513`; /tmp/r2/mac-bug/s1/b-understand-stopped-desk.png | fixed #149 |
| B8 | Bug item, timeline | "#14350 is on demo · 22 minutes ago" under a check on demo of 2 days ago | scale `/?item=bug:ANCR-7405` | cosmetic: scale data only (a real rollout is not checked again once on demo) |
| B9 | Bug item | After "Fix again", a fix run that ended without a pull request left the Next line at "fix again (try 2 of 3)", so pressing it only ran the same fix again | scale `/?item=bug:ANCR-7405`, Fix again; /tmp/r2/mac-bug/b/fixagain-desk.png, after: b/nopr-desk.png | fixed #155 |
| B10 | Dev test report | Posting one question names the run "1 questions" | scale `/?item=feature:ANCR-6287`, Post questions to Slack… | fixed #155 |
| B11 | Alert item | "How Claude knows · what happened, the cause and 0 facts" | copy `/?item=work:w-e5e38cce5593` | fixed #155 |
| B12 | Item head | Head line breaks after "· in" and, at desktop, inside "dev-\nvm" | scale `/?item=bug:ANCR-7552`; s1/b-verify-move-desk.png | cosmetic, in the item head of `pages` (bug 10) |
| B13 | Bug item | "Wait for an answer…" says "The item stays quiet until somebody answers", but a bug that needs a decision kept "Next: you, decide" and only added the wait to the timeline | scale `/?item=bug:ANCR-7507`, ⋯ › Wait for an answer…; after: /tmp/r2/mac-bug/b/waiting-desk.png | fixed #161 |

## Ideas, tasks, New… and ⌘K

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| D1 | ⌘K | Finds only projects, PRs and commands: no idea, task, request or bug ("weekly digest", "lint baseline" → Nothing found) although the design says "Open any PR, ticket or item" | scale, ⌘K, type "weekly digest"; /tmp/r2/mac-idea/pal.png | fixed #143 |
| D2 | ⌘K | "help" lists unrelated projects; no way to the keyboard shortcuts by that word | ⌘K "help"; /tmp/r2/mac-idea/pal.png | fixed #143 |
| D3 | New… sheet | Feature with "Tickets for you": Start and Cancel are below the edge of the screen (desk and phone) | New… › Feature; /tmp/r2/mac-idea/c1/new-Feature-desk.png | fixed #143 |
| D4 | Idea, task page, phone | Opens scrolled down into the chat (same as bug 17) | 390x844 `/?item=work:w-2154e9b0c07c`; /tmp/r2/mac-idea/sheet3.png | fixed #138 (pages) |
| D5 | Task page (scale data) | Every task has the same plan, and "Find slow queries…" asks "May I delete the 14 flags…", the runbook task "Two services still use the old name": questions from another task | scale `/?item=work:w-71592298fa8c`; /tmp/r2/mac-idea/sheet2.png | cosmetic (scale data, sandbox/scale.mjs) |
| D6 | Task, chat | "Ask for a new plan" with a note shows one bubble "Read the links and plan Keep commits small" | scale task w-3e5ac295e8cf: fill the plan box, Ask for a new plan; /tmp/r2/mac-idea/c2/w-3e5ac295e8cf-5-wait_4000.png | fixed #150 |
| D7 | Task page | "Next: you, step 1 needs your yes" while step 5 is done and Claude asks a choice ("What should I do next?") | copy `/?item=work:w-fc42c12acde7`; /tmp/r2/mac-idea/copy1.png | fixed #150 |
| D8 | Task header | A task without a ticket starts its line with a stray "·" ("Task · homebox") | any task; /tmp/r2/mac-idea/sheet2.png | fixed #150 (cosmetic) |
| D9 | Close sheet | A task or an idea can be closed as "Not a bug"; a done task reads "Fixed" | scale task w-d7e6b10795dc › Close…; /tmp/r2/mac-idea/more-click.png | fixed #162 |
| D10 | Task page | An archived or finished task still offers "Change the plan… Ask for a new plan" | scale task w-259804344044 › ⋯ › Archive; /tmp/r2/mac-idea/more-click.png | fixed #162 |
| D11 | ⌘K | "payout day" lists two bugs "Payout estimate says yesterday" above the idea "Show a vendor their payout day on the invoice" | scale, New idea, then ⌘K "payout day"; /tmp/r2/mac-idea/c3/desk-3-found-new.png | fixed #158 |
| D12 | Lead chat | (not a bug) "btw: …" without the slash goes to the lead as a message; "/btw" and the Ask button are the side question, as documented | /tmp/r2/mac-idea/c3/desk-6-btw-sent.png | not a bug |

## Settings and Autopilot

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| S1 | Activity, sidebar | Pause all: "Resume" in Settings, "Start again" in Activity and the sidebar | scale, Pause all, `/?at=activity`; /tmp/r2/mac-settings/click/07-activity-paused-desk.png | fixed #146 |
| S2 | Settings › Projects | 45 projects in no order, no filter: finding one at 40 projects means scrolling | scale `/?at=settings&section=projects`; /tmp/r2/mac-settings/c3/01-projects-desk.png | fixed #147 |
| S3 | Activity › Log | Autopilot moves read "Moved ANCR-7378 to Done · ANCR-7378 · Autopilot": no project name, no reason why | scale `/?at=activity&view=log`; /tmp/r2/mac-settings/scale/a-log-desk.png | fixed #146 |
| S4 | Inbox, Budget reached | "Change the limits" opens Activity, where the limits cannot be changed | src/factory/inboxAutopilot.ts | fixed #146 |
| S5 | ⌘K | "autopilot", "pause", "work hours", "budget", "menu bar" find nothing: Settings › General is not in the palette | ⌘K on any page | fixed #146 |
| S6 | Activity | activity-04/05 flow (run transcript dialog) fail on origin/main too | `E2E_PORT=… node e2e/factory/run.mjs activity` | fixed #144 |
| S7 | Autopilot table | Row record "1 of 1 accepted, 2 by itself" does not say what was asked and what ran | scale, Settings › Projects › Autopilot of ANCR-6287; /tmp/r2/mac-settings/c3/03-ap-table-desk.png | fixed #163 |
| S8 | Settings, phone | Section tabs scroll sideways with no hint; Machines, Keyboard, This device are off the edge | 390 `/?at=settings`; /tmp/r2/mac-settings/sheet5.png | fixed on main (tabs wrap now, /tmp/r2/mac-settings/sheet9.png) |
| S9 | Inbox, Autopilot asks | "Investigate ANCR-7518", "Move ANCR-7415 to Ready for QA": only the id, while the name is known (Claude proposes rows use names) | scale `/?at=inbox`; /tmp/r2/mac-settings/c7/02-ap-asks-desk.png | fixed #160 |
| S10 | ~/factory/sbx.sh | `sbx.sh start` on a running port leaves the old server running (the pid file points at the exited sandbox.sh, not the process group), so a restart keeps serving the old server code while the client is rebuilt | start 5334 twice, `lsof -iTCP:5334` shows the first node | cosmetic (helper script of the build, not the app) |

## Item page: feature and stack

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| P1 | Item page, lead | "Lead · dev-vm · on Sep 13, 2026 old" | scale `/?item=feature:ANCR-5207`, sc/f5207-desk.png | fixed #167 |
| P2 | Item page | Stack says 36 (48) PRs, the sidebar 47 (49): the PRs that fix bugs were not mentioned | copy ANCR-8052, scale ANCR-5207 | fixed #167 |
| P3 | Stack | The ticket of a row was cut to a bare "…" | scale ANCR-5948, sc/f5948-desk.png | fixed #167 |
| P4 | Stack | "S8 sits on an old master" when its parent was merged | scale ANCR-5948 | fixed #167 |
| P5 | Stack | Update the stack could not start when the merged parent had no Claude session, although the PRs that move have one | scale ANCR-5948, Update the stack… | fixed #167 |
| P6 | Stack | PRs under a ticket came in a random order (S23, S26, S21); finished tickets came before the ones that need you | scale ANCR-5207 | fixed #167 |
| P7 | Stack | The Tickets switch did nothing in By stage | any feature, By stage | fixed #167 |
| P8 | Close sheet | A feature could be closed as "Fixed" or "Not a bug" | ANCR-5207, Close… | fixed #149 (other worker) |
| P9 | Timeline | "Sent your review of #13808" had no name; a failed run had the green mark of a finished one | scale ANCR-7018 | fixed #167 |
| P10 | Item page, phone | Show, Open, Read and Run took a line each; the checkbox of Wait stood above its text; "The lead" was one word wide | 390, ANCR-5207 | fixed #167 |
| P11 | Item page, lead | Raw JSON in the conversation: {"error":{"code":"agent_not_ready"… | copy ANCR-9363 | fixed #167 |
| P12 | Item page | Next named a bug only by its id | scale ANCR-5207 | fixed #167 |
| P13 | Item page | Archive or Close of a feature with an open bug did nothing you could see: at once "reopened by a new bug", also for a bug that was there before | scale ANCR-7066 Close…, wr/b.png | fixed #167 |
| P14 | Item page | Rename… on a feature with a ticket changed nothing: the name is the one of the ticket | scale ANCR-5948 | fixed #167 |
| P15 | Item page | Start a fresh lead gave no sign that it worked | scale ANCR-5948 | fixed #167 |
| P16 | Item page | With a wait open, Next showed something else and the page did not say that somebody is asked | scale ANCR-6287, w4/f6287-desk.png | fixed #171 |
| P17 | Sheets | Buttons cut off: "op waiting" on a wide screen, "ket + hand to Omer" and "more days" on a phone | scale ANCR-6777 Open the ping; ANCR-6228 Ticket… | fixed #171 |
| P18 | Stack | Up to 4 strips "Review side by side" pushed Update the stack down | scale ANCR-5427 | fixed #171 |
| P19 | Stack | 31 finished tickets, one row each, on a project where all is merged | copy ANCR-7078 | fixed #171 |
| P20 | Item page, phone | Open the conversation opened it below the screen | 390, ANCR-5688 | fixed #171 |
| P21 | Sidebar | On a project low in the list, Inbox and Work scrolled out of sight | scale ANCR-5360, w3/tree-desk.png | fixed #171 |
| P22 | Sessions sheet | For a project not started in the app (ANCR-8052) the lead you talk to is not in the list | copy ANCR-8052, ⋯ › Sessions | open, cosmetic |

## Work, sidebar and speed

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| W1 | All pages | Pages wait for GitHub, Linear and machines at 40 projects | `node e2e/speed.mjs --later` | fixed #141 |
| W2 | Work › Projects | Counts PRs differently from the sidebar (36 PRs, 35 merged, 46/47) | copy, ANCR-8052; shots/round2/scale/copy/projects-desk.png | fixed #148 |
| W3 | Work › Tickets for you | "Start" on a ticket that already is an item | copy, ANCR-9363 | fixed #148 |
| W4 | Work › Pull requests | Undo of "Add to a project" did nothing for up to 6 hours | scale, #14205 | fixed #159 |
| W5 | Sidebar, phone | A tap beside the open sidebar did not close it | 390x844, Places | fixed #159 |
| W6 | Work › Pull requests | 1350 ms after #152 (three pages of GitHub) | speed.mjs | fixed #172 |
| W7 | Flow `morning` scene 10 | Fails now and then, on main too | run.mjs morning | fixed #172 (test) |
| W8 | Sidebar, phone | Pinned projects cannot be put in another order by touch (drag and ⌥↑/⌥↓ need a mouse or keyboard) | 390x844 | cosmetic |
| W9 | Work, phone | The GitHub, Linear and Start buttons take a line of their own, so rows are tall | shots/round2/scale/scale/tickets-phone.png | cosmetic |

## PR page, desktop

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| R1 | PR page | 202: "Viewed, next step" and the step count are there twice | `/?pr=14738`, w/o14738-desk.png | fixed #140 |
| R2 | PR page | 203: a merged PR still counts what you read and offers "Viewed, next step" | `/?pr=14167`, w/m14167-desk.png | fixed #140 |
| R3 | Step header | After a drill-in the name of the step you land on is gone: the "← back" chip takes the whole line | 14738, ⌘ click PublishReturned, c/drill-Meta.png | fixed #140 |
| R4 | Order | "Order the review" without a session: you choose a session and must press Order again; "Checks running" hides that it waits for you | scale 13634, s/draftordered.png | fixed #140 |
| R5 | Steps | Every line viewed, but "No steps yet. Order the review splits what you have not read" and "0 changed lines left to read" | scale 13254, w/o13254-desk.png | fixed #140 |
| R6 | Step | A step of 1 line shows the counts of the whole file (+209 -10) beside "1/1 lines" | 13373, w/m13373-desk.png | fixed #140 |
| R7 | Claude tab | Read replies opens on "Tool feedback" and an empty cycle; the replies are below | scale 13680, s/rr.png | fixed #140 |
| R8 | Claude tab | A used session says "has no history yet. It starts with your first request"; the session name wraps | 13373 Claude tab, w/cl13373-desk.png | fixed #140 |
| R9 | ⋯ menu | An approved PR offers "Approve and merge when ready"; "Hide conversations (0)" does nothing | scale 13254, s/menu.png | fixed #140 |
| R10 | Bar | "Closed · closed without merging", "A teammate's PR" without the name, "0 s · 0 tool calls", order history "122:5 / 8" and "failed: lost: …" | 14166, 13858, 13373 | fixed #140 |
| R11 | Session | A teammate's PR: "Start on dev-vm" only picks the machine, then "New session" must be pressed too | scale 13858, v/b2.png | fixed #151 |
| R12 | Scale data | "New session" on a PR without a checkout: "fatal: couldn't find remote ref pull/13746/head". The made-up GitHub has no such refs | scale 13746, v/a3.png | fixed #151 |
| R13 | Bar | "Changed since approval": the button "Review changes" does nothing when the steps are already open | scale 13799, x/b2review.png | fixed #151 |
| R14 | Scale data | 26 of 84 steps of #13680 are nowhere, and the Inbox says "Replies to read" while the PR page does not (#13849) | scale, x/e1replies.png | fixed #151 |
| R15 | Session | The session panel stays open over the button of the bar after you chose | scale 13746, z/9new.png | fixed #151 |
| R16 | Diff | Five-digit line numbers still run together (rest of 26) | copy 14878, shots copy-huge-14878.png | fixed #156 |
| R17 | PR page | "24 proven mechanical folded" counts unread lines, the list says "31 lines" (all of them) | scale 13680, z/5fold.png | cosmetic |

## PR page, phone

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| F1 | State bar | It scrolled away: at the end of a step you had to scroll back up for "Viewed, next step"; the code started below the first screen | copy 14738, scroll down | fixed #157 |
| F2 | Code | No way to write on a line or to go to a declaration by touch: both need hover or ⌘ | any PR with a touch device | fixed #157 |
| F3 | Progress line | "You read 0 of 335 lines · 180 proven mechanical folded · …" did not wrap, so a real phone zoomed the whole page out | seed 14737 | fixed #157 |
| F4 | Comment box | Opened under the bottom of the screen; 96 px lost on its left; ⌘↵ shown on a phone | seed 14737, scene 04 | fixed #157 |
| F5 | Steps button | "Steps (10)" beside "1 / 6" | seed 14737 | fixed #157 |
| F6 | Ordering history | A table that runs off the screen | copy 14738, Claude, Ordering history | fixed #157 |
| F7 | File path, code peek, uses menu | The path's tooltip is 520 px too wide; the peek closes only with Esc; the menu opens off the left edge | copy 14738 step 2 | fixed #157 |
| F8 | State bar | Long states cut: "sam-platfor…", "fallback of the payment…" | scale 14004, 14102 | fixed #168 |
| F9 | Session panel | "Change" drops the session at once with no way back | scale 13373 | fixed #168 |
| F10 | Pre-review | Run one yourself on a started PR: the note vanishes when nothing is found, so you never see how it ended | scale 14012, ⋯, Run a pre-review | fixed #168 |
| F11 | Review cycles | File paths run off the card | scale 13373, Review cycles | fixed #168 |
| F12 | Ticket sheet | Title squeezed in half the width; "Open the board of ANCR-5374" | scale 13373, tap the sub-ticket | fixed #168 |
| F13 | Step comments | The ⋯ menu of the box runs off the right edge | scale 13373 | fixed #168 |
| F14 | Full screen | The details button of a step wraps to its own line | copy 14738 | fixed #170 |
| F15 | Top bar | "⌘K Open anything or…" is cut and names a key a phone does not have | every page | cosmetic, shell |
| F16 | Crumbs | With a long project and a long sub-ticket both names are cut after about 20 letters | copy 14140 | cosmetic |

## Compared with the old version

| # | Where | What was wrong | Steps, screenshot | Status |
|---|---|---|---|---|
| O1 | Alert item | The short answer (what is broken, for whom) was nowhere; only the technical cause | copy `/?item=work:w-16a5136d6680` against `/?old=1&work=w-16a5136d6680` | fixed #154 |
| O2 | Alert item | "Make it a ticket", Claude's own pick, was not offered; "Frontend" was shown for a data repair because every ticket pick was called frontend | same | fixed #154 |
| O3 | Alert not looked into | Posted when, and which channel, not shown | copy, any `bug:alert:…` | fixed #154 (and the link by mac-bug) |
| O4 | Bug item | Its pull requests (yours, closed ones, a teammate's), who has it and who reported it were gone | copy `/?item=bug:ANCR-8726`, `bug:ANCR-8924` | fixed #154 |
| O5 | Task item | While it waits for a choice: no "So far", no link to the PR, no "what was tested"; the choice stood under the whole plan | copy `/?item=work:w-fc42c12acde7` | fixed #154 |
| O6 | Bug, alert, task | No way to say something before Investigate, Fix, Draft a ticket, Go on or a choice | COVERAGE "no place" | fixed #154 (one optional line) |
| O7 | Request item | Raw `[step:code]` lines in the research | copy `task:imp:ANCR-8052:I-33` | fixed #154 |
| O8 | Work | 29 alerts among 139 items, without channel or age; no list of alerts or investigations | copy `/?at=work&filter=bug` | fixed #164 (filter Alerts) |
| O9 | Work › Tickets for you | 40 tickets in a flat list; sub-tickets apart from their parent | copy `/?at=work&view=tickets` | fixed #164 |
| O10 | Inbox › Later | Rows quiet because you wait for an answer were counted nowhere and could not be opened | copy: 3 rows of ANCR-9150 and ANCR-9078 | fixed #164 |
| O11 | Chat | While Claude works: one cut line, no time, not what it writes | seed, any message | fixed #164 |
| O12 | Run… sheet | No last run, no result, a running job could be started again | copy `feature:ANCR-8052` ⋯ Run… | fixed #164 |
| O13 | Request item | Build it, Not now only after the research | seed `task:imp:ANCR-5737:I-1` | fixed #164 |
| O14 | Bug not looked into | The ticket text was behind a click | seed `bug:ANCR-9112` | fixed #164 |
| O15 | Settings › This device | Text sizes of conversations, side panels and the bug pop-up changed nothing on the new pages | measured with a script | fixed #169 |
| O16 | Activity › Now | An ended run did not say what came of it | copy `/?at=activity` | fixed #169 |
| O17 | Work › This app | Opened scrolled down | copy `/?at=work&filter=this-app` | fixed #169 |
| O18 | Sidebar | A project that waits for an answer looked like any other | copy ANCR-9150 | fixed #169, #173 |
| O19 | New… › Feature | No place for notes, the design canvas or a Slack thread, so the design was never read; a text typed for another kind went along unseen | New… | fixed #173 |
| O20 | Item › Context | One link at a time, no Enter, no kind, no "not read yet"; notes only saved with a button | seed `work:w-aaaa00000d1e` | fixed #173 |
| O21 | Decision cards | Keys 1 to 9 did not pick an answer; the send button was only at the top of a long page | seed feature ANCR-9301 | fixed #174 |
| O22 | Decision cards | An answer Claude already had could not be changed any more | any feature with sent answers | fixed #174: answered › Change |

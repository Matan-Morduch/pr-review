# Progress

## Done
- #51 design merged (before this run).
- Step 0 safe build: #52 one timer guard (`server/timers.ts`), #53 sandbox (`scripts/sandbox.sh`, fakes, seed, page screenshots).
- Preview: systemd user unit `factory-preview` on 127.0.0.1:5299, from `wt/preview` (detached origin/main). `~/factory/preview.sh copy|seed` rebuilds and restarts it. `copy` = a scrubbed copy of the real data, `seed` = made-up data for the flow e2e.

- Step 3 event log + baseline measures: #54 (`server/events.ts`, `data/events.jsonl`, `/api/events`, `/api/events/measures`).
- #55 holds + rollout start at the merge (fix-now). #56 stable ids + stack graph (inbox-rule). #57 new shell frame: `?at=…`, `?item=…`, kit in `src/factory/ui/kit.tsx` (orchestrator).
- #58 HTTPS script (not run), #59 bug chat/side questions/console machine/alert duplicates, #60 held reviews retried + prState, #61 flow-test helpers (`e2e/factory/scene.mjs`, `run.mjs`), #62 event stream server, #63 Autopilot pure rules, #64 audit blocks Build, #65 run policy (worker finished), #66 settings on the server, #67 New… sheet + fix: work pages blank in Chrome 160 (an effect returned the promise of scrollIntoView).
- #69 + #77 Inbox rule and one count everywhere, #70 layout fixes, #71 repair of main, #72 pages use the event stream, #73 ssh end no longer stops the app, #74 PR page (state bar, tabs, split approve), #75 Work page (`e2e projects`), #76 Autopilot server, #79 Activity page, #78 Settings page, #80 plain words, #81 sidebar Pause all, #82 step tags + mechanical proof, #83 Inbox page (`e2e morning`), #84 README/CLAUDE.md. Flows green on main: activity, morning, navigate, projects.
- #87 two verbs, #88 Inbox order, #89 Mac app + notify rule, #90 WIP backups, #91 folds + tags, #92 pre-review, #95 Autopilot table (`e2e autopilot`, `bug`), #96 move work, #100 orders by themselves, #101 item page (`e2e feature, idea, task, stack, alert, devtest`, main steps only). Independent server review fixed #93 #94 #98 #99 #103 #104 and more.

## Helpers
- `~/factory/ship.sh "<title>" <body>`: rebase, tsc, vitest, push, PR, merge. `~/factory/sbx.sh start|stop <port>`: sandbox server from a worktree. `~/factory/BRIEF.md`: brief for workers.

## Decisions
- CLAUDE.md says deploy after every merge; GOAL.md forbids deploy.sh. GOAL wins: nothing is deployed.
- `PR_REVIEW_DATA_DIR` alone now also stops every outward timer (it used to stop only the daily check). The live app sets neither variable.
- Fake ssh runs the remote command locally in a made-up home per host, so the app's whole run pipeline is exercised.
- The flow e2e run on seeded data (the same 5299 unit, restarted with `seed`), because the flows' fictional ids clash with real ones.
- The preview listens on localhost only. From another machine: `ssh -L 5299:127.0.0.1:5299 homebox`.
- The event log (`data/events.jsonl`) is built together with the baseline measures, so counts go straight into it.

## In flight
- See "Workers" below.

## Workers
- FINISHED: run-policy, inbox-rule, event-stream, activity, fix-now, settings, autopilot, read-model (first part), server review.
- `read-model` resumed as `item-rest` (5309): what the item page lacks, full scenes of feature/idea/stack/alert/devtest + projects 6-14.
- `pr-page` (5305): new bar, files without an order, teammates' PRs, e2e review.
- `review-less` (5313): fold audit, make-a-rule, weekly number, e2e learn.
- `recovery` (5314): move work, stopped updates, reopen, measures, e2e wrong.
- orchestrator: `wt/retire`: redirect map `src/factory/shell/redirects.ts` (committed locally), old pages -> new; `?old=1` keeps an old page reachable.

## Next
- Review less (after pr-page); read model (after inbox-rule); Autopilot policy; event stream; new shell; settings; retire old pages; 15 flow e2e; READY.md.

## Working rules learned
- Never stop servers by name: `pkill -f "vite preview"` also matches the live app (an attempt was blocked before it ran; the live app was not touched).

## Needs Matan
- HTTPS on the tailnet: needs a one-time `tailscale serve` (or cert) on homebox for the live port. The code and the exact command will be in READY.md; it is not run from here because it changes the live app's address.

## Notes for READY.md
- #65 run policy: `PR_REVIEW_RUN_POLICY=off` + restart = old flags. Never tested against the real Claude CLI: after the deploy run one order, one investigation, one review, then search the log for `used a tool its tier denies`. Check CLI versions and MCP server names (rules match names with Linear/Slack) per machine. Optional read-only GitHub token at `~/.pr-review/github-readonly-token` on each machine. No hard network block: needs a proxy/firewall on the machines (Needs Matan).
- #58 HTTPS: needs Matan after the deploy: (1) MagicDNS + HTTPS Certificates on in the Tailscale admin (names become public in certificate logs); (2) `ssh -t matan@homebox 'cd ~/pr-review && scripts/https.sh'`; (3) on the Mac `PR_REVIEW_SERVER_URL=https://homebox.<tailnet>.ts.net ./macos/install-app.sh`. Script tested only against a fake `tailscale`. The live app will also listen on 127.0.0.1:5199.
- #68 reverted #64-#67 for a short time, #71 put them back (verified). `ship.sh` now refuses a branch that deletes files.
- Worker `event-stream` finished (#58, #62, #72).

- #73 fixes a crash of the live app: a machine that refuses ssh at once stopped the whole server (not deployed yet).
- Worker `fix-now` finished (#55, #59, #64, #70, #80, #84, #85). #86 settings: Autopilot parts. `inbox-real`: Inbox order on ties (orchestrator).

- First real start (review): nothing floods; pre-reviews, orders and next slices are bounded, follow Pause all. Every new `outward` timer must be checked for: flood at first start, endless retries, Pause all.
- Mac app polls every 30 s, so projects are read about once a minute even with no browser open (bounded; product decision for Matan).
- A corrupt `data/proposals.json` would make the Inbox answer 500 and stop the jobs timer (nothing is overwritten).
- Pause all does not stop what Matan clicked himself: a build, a queued merge, a sent review.
- Mac app: type-checked only, never built or run. `./macos/install-app.sh` replaces "PR Review.app" by "Software Factory.app".
- Never-fold words for external API routes are a guess (external api, public api, webhooks): check in Settings > Review.
- Workers FINISHED since: `review-less` (#82 #91 #92 #97 #105), `pr-page` (#60 #74 #87 #100 #107). Known: flow `activity` scene 10 fails since #96 (wording on Machines): `recovery` fixes it.
- READY notes: a pre-review fix turn pushes to the branch of Matan's own PR without a click, for projects with Autopilot on. Watch the first order (tags), pre-review, fix turn, rule run. `git grep` on the monorepo may take seconds per order. The Claude tab has no free "do this now" message any more (Add to review is the way). Mac path of the free-session check (`lsof`) never run on a Mac.
- All 15 flow scripts on main. `retire` branch pushed (redirects, all flows pass with it). Next: Coverage audit (worker `coverage`), then merge retire.
- 14 Dec: ALL workers finished (recovery #90 #96 #102 #106 #109 #110; item-rest #108 #113 #117; coverage #111 #112 #114-#116 #118-#120). `docs/factory/COVERAGE.md` on main: 92 ok, 2 unit-tested, 2 never clicked, 6 cut, 4 without a place (text before Fix/Draft/check; projects drawer on a PR; idea full screen; Tickets for you as a tree). Extra scenes in `e2e/kept` (`node e2e/factory/run.mjs --kept`).
- NEXT: merge `retire` (branch on origin, checked), second independent review of #105-#120 (new timers next-slices, handed-over, backups, reopened), all flows against the 5299 preview (seed), 30 min soak, READY.md, DONE.
- READY notes: first code run pushes a backup ref `refs/pr-review-wip/…` to the real mono repo (look for "was not backed up"); Linear query of the timer `reopened` only ran against the fake; "approve S3" wording; herdr sessions do not move between machines, only their files; a fix/hand-over of a project bug: Claude writes the DM text.
- retire merged. Now: final review round, flows on the preview, soak, READY.md.
- All 15 flows green against the 5299 preview at b877f18 (185 scenes); screenshots compared with the player by the orchestrator. Final reviewer (`review-final`, 5317) running; READY.md being written in wt/ready.
- FOUND: the suite fails on macOS (file names that differ only in case; backupScripts tests). Fixing in wt/mac-ok; also scripts/rollback.sh because deploy.sh refuses a tag. Test on the Mac: git archive HEAD | ssh anchor-mac into a temp folder (tsc, vitest, build).
- mac-ok merged: case clashes fixed (suite + build green on anchor-mac with `~/factory/mac-suite.sh`), `scripts/rollback.sh` (tested on a fake machine). Old version verified on data written by the new one. After the final reviewer's PRs: run mac-suite again on the final main.
- `wt/ready`: READY.md drafted (PR list placeholder @@PRS@@), from-data.mjs fix. No memory leak (flat with a capped heap). `~/factory/soak.sh 30` = final soak on the copy. LEFT: wait for the final reviewer, flows-preview.sh on final main, mac-suite.sh on final main, soak 30 min, fill PRs, merge READY, write DONE.
- Final reviewer finished (#122 #124 #125 #126): no reason to hold the deploy. All 15 flows green on the preview at f11744c; suite + build green on the Mac at f11744c. READY.md merged (docs + sandbox script only after that). LEFT: `~/factory/soak.sh 31` on final main (copy), then DONE.
- 14 Dec, DONE: soak on final main c0158d9: 31 min, 50 rounds, 0 errors, empty log, no restart. tsc + vitest green on main, 15 flows green on the preview, no open PRs. See `docs/factory/READY.md`.

## Round 2 (started 2026-12-14T10:20:15+00:00)

- Read everything (goals, code, sandbox). Homebox has room (12 cores, 55 GB free): workers run here.
- Plan: (A) real reads for `copy` first, because it shows the real problems; in parallel (B) remove WIP backups, (C) project names + sub-tickets + Inbox filter, (D) sidebar Projects tree, (E) `scale` seed, (F) merged PR reads as finished. Then walk every page on copy and scale with screenshots, BUGS.md, fixes, speed, soak, READY, DONE2.

- #128 merged: `copy` reads the real GitHub and Linear (`server/sandbox/realReads.ts`), every write faked and logged as "faked write"; proof in `src/lib/realReads.test.ts`. The Linear key is read in place from the live config.json at start (read only, never copied). `preview.sh copy|seed|scale`; `real.sh start <port>` for workers. Answers cached 10 min (shared GitHub limit).
- `~/factory/BUGS.md` started (15 bugs from the first walk on real data, screenshots /tmp/r2/copy0). `~/factory/walk.mjs` = screenshot walker. `~/factory/BRIEF2.md` = brief for round 2 workers.
- Workers running as subagents of this run (worktrees of the same name): no-backups 5321, names 5322, sidebar 5323, scale 5324, merged-pr 5325, pages 5326 (Work, item, Activity readable on real data). If this run dies: look at each worktree and `gh pr list --state all`, then continue the slice.
- NEXT for the orchestrator: machines on `copy` should not say "No clone found" (bug 14); then review merged work on the preview, walk copy + scale at both widths.
- #129 machines on `copy`. Worker `pr-walk` (5327) added: PR page on real data.
- DENIED (14 Dec): sending a close request for a real PR (#14738) to the `copy` preview, to prove end to end that it is faked. Not retried. Instead: a test runs the app's own write functions against a recording network. Write buttons are clicked only on `seed` and `scale`; on `copy` dialogs are opened and cancelled. NEEDS MATAN (optional): allow it, or click Close on a throwaway PR in the preview and look for "faked write" in `journalctl --user -u factory-preview`.
- #130 proof test of the app's own writes. #131 `scale` data set on main (`preview.sh scale`: 40 projects, 572 PRs, 233 Inbox rows). Waiting for the workers; `~/factory/wait-merge.sh` returns at the next merge.
- #132 backups of unfinished work removed (no-backups FINISHED). #133 names + one Inbox project filter.
- #134 merged or closed PR reads as finished.
- merged-pr FINISHED. #135 sidebar Projects tree.
- sidebar FINISHED (checked on scale by the orchestrator). Running: names, scale (speed), pages, pr-walk.
- names FINISHED (#133 #136). Follow-ups: bug 101 (sidebar), 102 (names).
- TELL MATAN: (a) the `names` worker ran a one-off script that read the Linear key directly from the live `~/pr-review/data/config.json` (two read-only Linear queries; key not printed or stored; nothing changed). That went around the agreed way. (b) The `copy` preview itself reads that same file once at each start, because GOAL2 asks for real reads "with the existing tokens"; it is never copied. If he prefers, a separate read-only key can be given with PR_REVIEW_SANDBOX_LINEAR_CONFIG.
- MATAN (14 Dec 11:14): reading the existing Linear key from the live config for real reads is fine. No separate key needed. Keep it read-only and never print or copy it.

### Run 3 (from 11:12): split wide
- Every worker's brief: `WALK.md`. Own bug files: `bugs/<worker>.md` (homebox; on the Mac `~/factory/bugs/`). Screenshots: `shots/round2/<worker>/`.
- Homebox subagents: `pages` (wt/pages, item page feature + stack), `scale` (wt/scale, speed, Work, sidebar, bugs 101 102), `phone` (wt/pr-walk, PR page phone; ships the pr-walk commits first), `prdesk` (wt/prdesk, PR page desktop), `oldnew` (comparison with the old version).
- anchor-mac: `claude -p` workers in remote worktrees (`mac-worker.sh`; not herdr panes, because this run is not inside herdr): `mac-inbox`, `mac-bug`, `mac-idea`, `mac-settings`. Reports: `logs/mac-*.txt`. They push `ship/<worker>-<n>`; `mac-shipper.sh` on homebox merges one by one (log `logs/mac-shipper.log`). They see `copy` through an ssh reverse tunnel to 5299 (`/tmp/mac-tunnel.pid`).
- `ship.sh` now has a lock: one merge at a time.
- Installed on the Mac: Playwright's test browser (user cache only). To remove at the end: `~/factory`, and that cache if wanted.
- After a restart: restart tunnel + shipper, look which workers still run (`ps` on the Mac), continue the rest.
- Merged in run 3: #137 #140 (PR page), #138 (Work, item pages), #139 (unknown address), #141 (speed on scale), #142 (bug), #143 (idea), #144 #145 (Inbox). Mac queue had a path bug in ship.sh, fixed 11:31.
- mac-inbox FINISHED. Merged up to #156.
- prdesk FINISHED (#140 #151 #156). Independent review `review2` running (5335, wt/review2). TODO before the end: repeat the exact steps of bug 24 on seed (Approve only, then Merge when ready); check "Open both".
- CHECKED: real PR #14738 was marked ready (11:07) and merged (11:22) by the LIVE app's merge queue (journal of pr-review), not by the build: no worker command on either machine addressed port 5199 or merged it.
- FINISHED: mac-bug, mac-settings. Merged up to #165.
- MATAN (14 Dec 11:58): he uses the live app (5199) for real work during the build. Real PRs being approved, merged or moved by the live app are his own actions: expected, do not flag them. Only flag something if a worker or the preview caused it.
- FINISHED: mac-idea, phone, review2 (nothing holds the deploy; #165 #166). Mac bug files and shots copied here. Still running: pages, scale, oldnew. THEN: all flows on the preview (seed), kept flows, bug 24 steps, speed on scale, mac-suite, soak 31 on copy, BUGS.md + READY.md PR, DONE2.
- All workers FINISHED. #176 (Inbox says when it is still reading; bug 205; bug 24 proven by a flow test). Final code = main after #176. Closing checks: flows on the preview (seed), mac-suite, kept, speed, walk of scale, soak 31 on copy; then BUGS.md + READY.md PR, DONE2.
- Final checks so far at 49e99f9: 15 flows PASS on the preview (195 scenes), Mac suite 2113 green + build, speed OK, scale walk looked at. Soak running (logs/soak2.log, 31 min). Docs ready in wt/orch branch round2-ready (fill @@SOAK@@, ship, then DONE2).
- First soak found an error on merged #14737 (order names deleted files): fixed #177. New 31 min soak started 12:52 on main after #177 (logs/soak2.log).
- ROUND 2 DONE. Final main = #178. Soak on `copy` at ce96d4c: 31 min, 49 rounds, 0 errors, no restart, empty log. 15 flows green on the preview at 49e99f9 (195 scenes), 138 kept scenes green; after that only #177 (a 404 is not logged, flow `review` rerun) and docs. vitest 2114 green, tsc green, Mac suite + build green at 49e99f9. No open PRs. Nothing deployed. Tunnel and Mac queue stopped. Left on the Mac: `~/factory` (worktrees, screenshots) and Playwright's browser cache; both can be deleted.

## Round 3 (started 2026-12-14T13:33:03+00:00)

- 13:35 started. Plan: (1) orchestrator alone in `wt/ui-tokens`: audit + tokens file + ratchet test + mechanical mapping of every old value to the nearest token; meanwhile "before" screenshots (copy + scale) into `ui-shots/before/`. (2) shared components (kit). (3) 8 area workers (homebox + anchor-mac). (4) closing checks: measured e2e/ui, flows, kept, Mac suite, soak 31, READY.md, DONE3.
- #179 tokens + mapping + ratchet (`src/ui/tokens.css`, `tokens.test.ts`, `baseline.json`). Second PR: kit + `e2e/ui` measuring (`node e2e/ui/run.mjs`). Before pictures: `ui-shots/before/{copy,scale}`; page lists `ui-pages-*.json`; `pair.sh` = before|after. `wt/before` = the code before round 3.
- Decisions: body text 13 (was 14); one palette instead of three; capitals in headings gone; diff lines keep their height (24 px); `.sf` phone breakpoint 760.
- Workers' brief: `WALK3.md`. homebox subagents: `uiwork` 5341, `uiitem` 5342, `uiprtop` 5343, `uiprdiff` 5344, `uisheets` 5345. anchor-mac (`mac-worker.sh`, queue `mac-shipper.sh`): `uishell`, `uiinbox`, `uiactivity`, `uisettings`.
- 14 Dec: #180 kit + e2e/ui merged. All nine workers started. Mac queue and tunnel run (pid /tmp/mac-tunnel.pid). After a restart of this run the homebox subagents are gone: look at their worktrees (`git status`, `git log origin/main..`) and start them again with the prompts' areas (WALK3.md). Mac reports: `logs/ui*.txt`.
- THEN (orchestrator): look at every page before|after, independent review of all round 3 PRs (behaviour unchanged), baseline tightened, e2e/ui on scale + copy, flows on 5299, kept, speed, mac-suite, soak 31, READY.md "Round 3: look", DONE3.
- FINISHED: `uiprtop` (#181 #187 #191 #192; #181 repaired two faults of #179: line numbers of the diff, capital first letter of PR titles), `uiactivity` (#182 #185 #186 #188), `uiinbox` (#190). Not seen in the PR page: state "closed", a real walkthrough page. CHECK at the end: no old `.cycle* .console* .conv* .tl-*` rules came back with #193.
- FINISHED: `uisheets` (#189 #196 #202), `uishell` (see logs/uishell.txt). Orchestrator: #199 (Inbox headline not cut). Still running: `uiwork`, `uiitem`, `uiprdiff`, `uisettings`. To check at the end: old ticket/media dialogs, Tab focus in sheets, title beside Autopilot on the item page wraps to 3 lines.
- FINISHED: `uiprdiff` (#193 #200 #203 #204), `uiitem` (#194 #201), `uisettings` (logs/uisettings.txt). Running: `uiwork`, and `uireview` (independent review, wt/uireview, 5346-5348). Decision kept: diff text 13 px on 24 px lines (`--text-diff`; was 14 on 24 before round 3), other code 12.
- Orchestrator: #206 (drawn carets, two-line project names). `uiwork` merged #205. Waiting: uiwork report, uireview.
- FINISHED: uiwork (#183 #205). Orchestrator fixes next: merging rows on the phone, Remove indent, week check on real data.
- e2e/ui on scale: all pages and states pass at both widths (#206). Waiting for uireview's PR(s), then closing checks.
- uireview FINISHED (#208 #209 #210: six regressions of round 3 fixed, scenes in e2e/kept/looks.mjs). e2e/ui on real data: 5 small faults in rare PR states left, being fixed in `ui-run`. THEN closing checks + READY (draft the section "Round 3: look").
- CLOSING CHECKS at b0e8e28 (#211): 15 flows PASS on 5299 (seed), Mac suite 2119 green + build. Running: soak 31 on copy (logs/soak3.log), kept, speed, e2e/ui on scale, final pictures. THEN READY.md "Round 3: look" (wt/ui-tokens), PR, DONE3.
- ROUND 3 DONE. Final main = #212 (37d5431). #179-#212. Closing checks on #211 (b0e8e28): 15 flows on 5299, 148 kept scenes, Mac suite 2119 + build, soak on `copy` 31 min / 49 rounds / 0 errors / no restart, speed under 1 s. e2e/ui passes on `scale` with the final code; on `copy` all pages passed, the PR pages on the last code. After #211 only one spacing rule and docs; vitest 2119 green. Before/after looked at: `ui-shots/pairs`. No open PRs, nothing deployed. Mac queue and tunnel stopped. Left on the Mac: `~/factory` and Playwright's browser cache.

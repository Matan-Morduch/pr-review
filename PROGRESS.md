# Progress

## Done
- #51 design merged (before this run).
- Step 0 safe build: #52 one timer guard (`server/timers.ts`), #53 sandbox (`scripts/sandbox.sh`, fakes, seed, page screenshots).
- Preview: systemd user unit `factory-preview` on 127.0.0.1:5299, from `wt/preview` (detached origin/main). `~/factory/preview.sh copy|seed` rebuilds and restarts it. `copy` = a scrubbed copy of the real data, `seed` = made-up data for the flow e2e.

- Step 3 event log + baseline measures: #54 (`server/events.ts`, `data/events.jsonl`, `/api/events`, `/api/events/measures`).
- #55 holds + rollout start at the merge (fix-now). #56 stable ids + stack graph (inbox-rule). #57 new shell frame: `?at=…`, `?item=…`, kit in `src/factory/ui/kit.tsx` (orchestrator).
- #58 HTTPS script (not run), #59 bug chat/side questions/console machine/alert duplicates, #60 held reviews retried + prState, #61 flow-test helpers (`e2e/factory/scene.mjs`, `run.mjs`), #62 event stream server, #63 Autopilot pure rules, #64 audit blocks Build, #65 run policy (worker finished), #66 settings on the server, #67 New… sheet + fix: work pages blank in Chrome 160 (an effect returned the promise of scrollIntoView).
- #69 + #77 Inbox rule and one count everywhere, #70 layout fixes, #71 repair of main, #72 pages use the event stream, #73 ssh end no longer stops the app, #74 PR page (state bar, tabs, split approve), #75 Work page (`e2e projects`), #76 Autopilot server, #79 Activity page, #78 Settings page, #80 plain words, #81 sidebar Pause all, #82 step tags + mechanical proof, #83 Inbox page (`e2e morning`), #84 README/CLAUDE.md. Flows green on main: activity, morning, navigate, projects.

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

## Workers (subagents; each has its worktree in wt/<name>; if a restart killed them, look at the worktree's commits and `gh pr list`, then start a new worker with the same task)
- `fix-now` (5302): the other "Fix now" items, README/CLAUDE.md refresh last.
- `inbox-rule` (5303): `src/factory/ids.ts`, `stackGraph.ts`, `inbox.ts`, `server/inbox.ts`, `/api/inbox`; one count everywhere.
- `pr-page` (5305): state bar, three tabs, split approve, two verbs, session pick, e2e/factory/review.mjs. Owns App.tsx.
- `event-stream` (5306): /api/stream, useTopic, HTTPS script (not run).
- `autopilot` (5307): policy table, proposals, send queue, cap/budget, watchdog, AutopilotTable.tsx.
- `read-model` (5309): items.ts, /api/items, /api/item, ItemPage, Close sheet, e2e feature/idea/task/stack/alert/devtest.
- `activity` (5310): Activity place + e2e/factory/activity.mjs.
- `recovery` (5314): WIP backup refs, machine down/move, stopped updates, reopen, measures, e2e wrong.
- FINISHED: run-policy, inbox-rule, event-stream, activity.
- `review-less` (5313): tags, mechanical proof, pre-review gate, fold audit, make-a-rule, weekly number, e2e learn.
- `settings` (5311): server settings, Settings place, Mac menu bar, e2e/factory/navigate.mjs.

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

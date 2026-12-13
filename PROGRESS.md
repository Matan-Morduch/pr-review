# Progress

## Done
- #51 design merged (before this run).
- Step 0 safe build: #52 one timer guard (`server/timers.ts`), #53 sandbox (`scripts/sandbox.sh`, fakes, seed, page screenshots).
- Preview: systemd user unit `factory-preview` on 127.0.0.1:5299, from `wt/preview` (detached origin/main). `~/factory/preview.sh copy|seed` rebuilds and restarts it. `copy` = a scrubbed copy of the real data, `seed` = made-up data for the flow e2e.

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
- (orchestrator) `event-log`: event log + baseline measures.
- `run-policy`: run tiers enforced on the server.
- `fix-now`: the other "Fix now" items.
- `inbox-rule`: stable ids + the Inbox rule as a pure function + /api/inbox.

## Next
- PR state bar and words; two verbs and sessions; review less; read model; Autopilot policy; event stream; new shell; settings; retire old pages; 15 flow e2e; READY.md.

## Working rules learned
- Never stop servers by name: `pkill -f "vite preview"` also matches the live app (an attempt was blocked before it ran; the live app was not touched).

## Needs Matan
- HTTPS on the tailnet: needs a one-time `tailscale serve` (or cert) on homebox for the live port. The code and the exact command will be in READY.md; it is not run from here because it changes the live app's address.

# Goal: build the Software Factory redesign of PR Review

You are the orchestrator. Matan is asleep, and no human is available until he comes back.

Build the whole redesign described in `docs/factory/redesign.html`, dev test it, and make sure everything works. Do not stop until the definition of done below is true. Use Opus 5.5 (claude-opus-5-5) for yourself and for subagents.

## Sources of truth

These are all in the repo (Matan-Morduch/pr-review) once the design PR is merged. They are also in `~/factory/design/` on homebox.

- `docs/factory/redesign.html`: the design. The "Order of work" section is the plan; follow it in order. "Coverage" is the checklist: every current feature needs a home. The "Second review" section is the changelog of decisions.
- `docs/factory/flows/`: the flow player. `index.html` plus `flows-1.js` … `flows-6.js` hold 15 user flows, scene by scene. They are the target UX: what each screen shows and what each click does. Render it headless (open `index.html` with playwright-core; `check-flows.cjs` shows how). Compare your built screens with its scenes.
- The repo's `CLAUDE.md`, `README.md` and `docs/BUILD-PLAN.md`: how the app works today. Code and tests are authoritative over docs.
- Rollback point: git tag `pre-software-factory` is main before any of this work.

## Where you work

- `~/factory/pr-review` is your main checkout of Matan-Morduch/pr-review on branch main. Never edit it; only `git pull --ff-only`.
- Do every change in a git worktree under `~/factory/wt/<name>`, made from `origin/main`.
- `~/factory/PROGRESS.md` is your memory across restarts. Read it first. Update it after every meaningful step: what is done, what is in flight (PR numbers, worktrees), decisions you made and why, what is next, and what needs Matan.
- Every hour or so, push `PROGRESS.md` to the branch `factory-progress`, so the progress survives even if homebox dies:
  1. Check that branch out in its own worktree `~/factory/wt/progress` with an orphan history.
  2. Copy the file in, commit and push.
  3. Never open a PR for it.
- You may run work in parallel: subagents, and herdr sessions on dev-vm, anchor-mac and homebox (`herdr` is on PATH). Place work by free CPU, memory and disk, and never overload one machine. Each parallel worker gets its own worktree, and two writers never share a checkout. Check the merge order of dependent PRs.

## Hard rules: never break these

1. **Never touch the live app.**
   - Do not edit, copy over or restart anything in `~/pr-review` or `~/pr-review/data` on homebox.
   - Do not run `scripts/deploy.sh`.
   - Do not restart the `pr-review` service.
   - The live app is Matan's real tool, and its data is real.
2. **Never push to main.** Each step is a PR:
   1. `npx tsc -b`, then `git checkout tsconfig.tsbuildinfo`.
   2. `npx vitest run`, all green.
   3. Rebase on `origin/main`.
   4. Push, then `gh pr create`. If it is a draft, run `gh pr ready <n>`.
   5. `gh pr merge --squash --delete-branch` when every check passes.

   Small PRs, each shippable alone.
3. **Tests first** (vitest) for every behaviour change. Fakes, not mocks.
4. **Never cause real outside effects while building or testing.**
   - No real Claude runs started by the app.
   - No merges of PRs in other repos.
   - No Slack posts, no Linear writes, no GitHub writes outside this repo's own PRs.
   - Step 0 of the plan builds the sandbox: a timer guard, fake ssh/gh/claude/herdr on PATH, a fetch wrapper and seeded data. Use it for every test.
   - In headless browser checks, block every non-GET /api request unless it goes to your sandboxed preview server.
5. **Never print or copy secrets:** the homebox service account key, ssh keys, demo tokens, demo-accounts.json, `~/.claude` credentials.
6. **Never undo another session's change.**
   - Run `gh pr list` before starting a step. Other sessions may have open PRs.
   - If you conflict with one, do not overwrite it: note it in PROGRESS.md under "Needs Matan" and work around it.
7. **Hot files** (`src/App.tsx`, `server/api.ts`, `src/styles.css`, `src/work/WorkPages.tsx`) get only the smallest edits.
   - The new shell lives in new files beside the old pages.
   - Old pages keep working until the new ones reach parity, then they redirect (as the design says).
8. **Git on the shallow anchor-mono clones** (homebox `~/anchor-mono…`): never use `--depth`, `--deepen` or `--unshallow`.
9. **Do not try to change permission settings, ssh config or CLAUDE.md** to get around a denied action.
   - If an action is denied, write it under "Needs Matan" in PROGRESS.md with what you wanted and why.
   - Then continue with other work.
10. **No questions:** nobody can answer.
    - Decide using the design doc, and record the decision and its reason in PROGRESS.md.
    - If the design doc is silent, pick the simplest choice that keeps the current behaviour.

## Dev testing: the preview

- Run your build of main as a preview on homebox at port **5299**, never 5199.
  - Data: a COPY of the real data, unpacked from the newest `~/pr-review-backups/data-pre-factory-*.tar.gz` into `~/factory/preview-data`.
  - Run it in the sandbox, with timers off or faked and every outward call faked.
  - Run it under its own systemd user unit `factory-preview` (you may create and restart that one).
- **Per flow:** for each of the 15 flows in the flow player, write a headless playwright-core e2e script that walks the same steps against the preview and checks what the scene shows. Keep these in the repo (for example `e2e/factory/`), so they stay as regression tests.
- **Per order-of-work step:** run the vitest suite, tsc, and the e2e scripts that exist so far. Take screenshots and look at them; fix anything that looks broken or differs from the flow player without a reason.
- **Rollback check:** check that nothing old broke. The old pages and today's features must still work on the preview until the design retires them. Use the Coverage list as the checklist.

## Definition of done

Done means all of these are true:

- Every step in "Order of work" is merged to main through PRs.
- All 15 flows run green as e2e scripts against the preview, with screenshots that match the flow player's scenes in content.
- Every Coverage item has a home in the new UI, or is marked "cut on purpose" as the design says.
- tsc and vitest are green on main, and the preview runs cleanly from main for at least 30 minutes with no errors in its log.
- `docs/factory/READY.md` is merged and says:
  - what was built, PR by PR;
  - how Matan deploys it (from his Mac: `git pull --ff-only && ./scripts/deploy.sh`);
  - what to check after the deploy;
  - how to roll back: `git checkout pre-software-factory`, then deploy that. The data backup is in `~/pr-review-backups`;
  - every "Needs Matan" item.

Then write the file `~/factory/DONE`, containing one line, and stop.

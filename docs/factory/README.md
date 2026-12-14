# Software Factory redesign

The design and plan for turning PR Review into a software factory, saved on 2026-12-13.

- `READY.md`: what was built, how to deploy it, what to check after, how to roll back, and what needs Matan.
- `COVERAGE.md`: every feature of the old pages and its new place.
- `redesign.html`: the full design, including places, the item model, the PR page, Autopilot, safety, the order of work, coverage and both review rounds. Open it in a browser.
- `flows/`: the flow player. Open `flows/index.html` in a browser to watch 15 user flows, scene by scene. `check-flows.cjs` renders every scene headless (paths inside it point at the original scratch folder; change `out` and the `goto` URL before use).
- `GOAL.md`: the brief for the orchestrator that builds it on homebox.
- `orchestrator/`: its loop script, prompt and systemd unit, as installed in `~/factory` on homebox.

Rollback point: the git tag `pre-software-factory` is main before this work.

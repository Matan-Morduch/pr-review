# Coverage: what the old pages could do, and where it is now

Checked on 14 Dec 2026 in the sandbox, on `main` together with the branch `retire` (old addresses lead to the new places, `?old=1` still shows an old page). The list is the section "Coverage: every feature has a place" of `redesign.html`, then everything usable that a walk over the old pages found and that section does not name.

**How to read it**
- Result: **ok** = seen working with real clicks. **test only** = built, and checked by a unit test, but not seen in the browser. **cut** = gone on purpose, as the design says. **missing** = no place.
- Checked: `flow x` is `node e2e/factory/run.mjs x`, `kept x` is `node e2e/factory/run.mjs --kept x` (things the flow player does not show), "by hand" is a headless browser with real clicks.
- **built** marks what had no place, or a broken one, before this check.
- A line of the design is split in two rows where one half was missing, so a group can have more rows than its number says.

## Review page (14)

| Feature | Where it is now | Checked | Result |
|---|---|---|---|
| Machine list with load | Session chip ▾ › Other session › Change machine | by hand | ok |
| Keep the first order | Reorder sheet, and "Keep first order" above the steps | by hand | ok |
| Ordering history | Claude › Ordering history | by hand | ok |
| Viewed marks undo | Toast, and ⌘Z | kept keys | ok |
| Step history back and forward | ‹ › in the step header, ⌥⌘← ⌥⌘→ | kept keys, by hand | ok |
| Full screen | One button, F | kept keys, by hand | ok |
| Reload the PR | ⋯ › Reload, ⌘K, R | kept keys | ok |
| Drill-in, uses, find | On the code; ⌘F ⌘G | by hand, kept keys | ok |
| Comment width | Settings › This device | by hand | ok |
| Builder files notice | One line above the steps | kept review | ok |
| Skip rules, Types: approve last | Settings › Review | kept review, flow projects | ok |
| Carry a request to another PR | Request ⋯ › Move to #… | kept review | ok |
| Note for the tool | Comment box ⋯ › Note for the tool | by hand | ok |
| Feedback report | Claude › Review cycles › Write feedback report | kept review | ok |
| Collapse all conversations | PR ⋯ › Hide conversations, C | kept keys, by hand | ok |

## Work items, bugs and jobs (19)

| Feature | Where it is now | Checked | Result |
|---|---|---|---|
| Dev test the project | Feature ⋯ › Run… | flow devtest | ok |
| Dev-test report: bugs, questions, cases, video | Dev test report on the feature | flow devtest | ok |
| Report: whole story of a bug, pictures, CI run, rewrite short, full answer (**built**) | Same report; click a bug | kept devtest | ok |
| Ask in Slack, thread becomes a Wait | Report › Post questions to Slack… | flow devtest | ok |
| Read the replies | Inbox, and "Product replied" on the item | flow devtest | ok |
| Spec check | ⋯ Run…, timeline, Activity › Watching › Compare now | by hand, kept read | ok |
| Spec check: the differences (**built**) | Item › Read › Spec check | kept read | ok |
| Improvement scan, Check Slack now | ⌘K (**built**), ⋯ Run… (**built**), Activity › Watching | kept small | ok |
| What is still open | ⋯ Run…, Close sheet | kept small, by hand | ok |
| Production check | ⋯ Run…, timeline | by hand | ok |
| Reading a finished job's whole answer (**built**) | Timeline › Read | kept small | ok |
| Research of a request | Request item; Download .md (**built**) | kept devtest | ok |
| Run all project jobs list | ⋯ Run… | by hand | ok |
| Hold for a bug with more than one part | ⋯ Hold… / End the hold | kept item-actions | ok |
| Merged-fix rollout list | Activity › Watching › Rollouts; for all at once (**built**) | kept bug, by hand | ok |
| Area tag | Settings › Projects › Edit; a tag in Work (**built**) | kept small | ok |
| Build mode, at most N | Always herdr, placed by load | as the design says | cut |
| Run it for me, and the lead's other proposals (**built**) | Under the answer in the chat; on a task, its own card | kept lead, flow task | ok |
| Alert → idea | Bug ⋯ › Turn into an idea | kept item-actions | ok |
| Close ticks: flag opened, data repair ran | Close sheet rows | `closeSheet.test.ts` | test only |
| Your context: notes, links, files | Item › Context; paste a screenshot (**built**) | by hand, kept bug | ok |
| Sessions list | ⋯ › Sessions | by hand, kept item-actions | ok |
| Copy for Linear | ⋯, and on each decision card (**built**) | kept rest; on a card the button was seen, its text not read back | ok |

## Projects and the stack tree (11)

| Feature | Where it is now | Checked | Result |
|---|---|---|---|
| Hub project cards | Work › Projects | flow projects | ok |
| Waiting on others, finished projects folded | Same groups in Work | flow projects | ok |
| Add a project by ticket with a machine | New… › Feature › I already work on it | flow projects | ok |
| Drawer rows with the PR tree, own order | Projects in the sidebar: pinned, blocked on you, active, each with ▸; a filter; drag or ⌥↑↓ for the pinned ones | flow navigate, flow projects, by hand | ok |
| Project PR tree | Item › Stack › Tree | flow projects | ok |
| Tickets between project and PRs | Tickets switch on the Stack | flow projects | ok |
| Status filter with counts | Chips on the Stack | flow projects | ok |
| Reviewable in parallel | "Review side by side", Open both | flow projects | ok |
| Restack dialog | Update the stack… | flow stack | ok |
| Pull requests page | Work › Pull requests, Add to a project… | flow projects, by hand | ok |
| herdr session waiting for you | Blocked on you in the Inbox | flow projects | ok |

## Projects, navigation and settings (17)

| Feature | Where it is now | Checked | Result |
|---|---|---|---|
| Group the stack by ticket | Tickets switch | flow projects | ok |
| Wait for an answer | ⋯ Wait…, with your own number of days and Change… (**built**) | kept small, kept item-actions | ok |
| Send the ping | Wait sheet | kept item-actions | ok |
| Copy the ping when there is no thread (**built**) | Wait sheet | kept small; the copied text was not read back | ok |
| Lead full screen | Chat › Expand | by hand | ok |
| Favourites order | Pinned: drag, ⌥↑↓ | flow navigate, by hand | ok |
| Agent console: retry, message | Activity › Open a run | flow activity | ok |
| Agent console: ask a copy on the side (**built**) | Run sheet › Ask | kept small | ok |
| Read alert channels now | ⌘K (**built**), Activity › Watching | kept small | ok |
| Linear key, Automatic to QA, dev-test mailbox | Settings › Integrations | flow projects, by hand | ok |
| Investigations machine | Settings › Machines | by hand | ok |
| Text sizes | Settings › This device | flow projects | ok |
| Tool notes | Work › This app | by hand | ok |
| Feedback review chat | Work › This app (a panel, not a task of its own) | by hand | ok |
| Future ideas order | Work › This app › Future ideas, Up and Down (not a drag in Ideas) | by hand | ok |
| Back when there are new replies | Inbox ⋯, and on the request (**built**) | kept devtest | ok |
| Muted subjects | Settings › Inbox | flow projects, by hand | ok |
| Machine down banner | Inbox and Activity › Machines, with Move to another machine | flow activity, flow wrong | ok |
| Old addresses | Redirects | `redirects.test.ts`, by hand | ok |

The seeded sandbox has a machine that stops answering, a stopped stack update and a reopened feature, so those parts of `recovery` were seen too (flow wrong).

## Cut on purpose, as the design says

| Feature | Instead |
|---|---|
| Focus mode (and ⇧⌘F) | The Inbox. The key still works on the old pages, and Settings says so |
| The bell | The Inbox. The app's own notices (secure address, machine login, updates on homebox, settings not saved) had no place: now on top of the Inbox (**built**, by hand) |
| The classic project page | The item page. ⋯ › Open the old page |
| "Not on your hub yet" | A ticket the app does not know offers Start it… and Track it… (**built**, kept small) |
| FixTracker as a panel | The bug's own page and timeline |

## Where the old pages went

| Old page | New place | Checked |
|---|---|---|
| Hub, Today, Desk, bell | Inbox | by hand |
| Project cards, Pull requests, Start work, Investigations, New… | Work | by hand, flow feature |
| Project page, work page | One item page | by hand |
| Merge queue, Agents at work, runs, rollouts | Activity | flow activity |
| Settings dialog, project settings | Settings | flow projects |
| Improve the tool, Future ideas | Work › This app | by hand |
| Favourites, drawer tree | Projects in the sidebar | flow projects |

`?new=` with a kind goes to Work and opens the New… sheet on that kind.

## What the design's list forgot

Found by walking the old pages control by control.

| Feature | Where it is now | Checked | Result |
|---|---|---|---|
| Lead: move a ticket, start an agent, comment, reply in Slack, Do all, Skip (**built**) | Chat, under the answer | kept lead, kept rest; the Slack reply only `leadAsks.test.ts` | ok, Slack reply test only |
| Lead: message for the session of a PR, its answer back to the lead (**built**) | Chat | kept lead | ok |
| Delete a waiting message, stop a question about a bug, New conversation (**built**) | Chat | kept lead, kept rest | ok |
| /btw typed in a box (**built**) | Chat | kept rest | ok |
| The ticket with its comments, in the app (**built**) | Item › Read › Ticket | kept read | ok |
| What Claude understood, design boards, spec.md, tasks.md, work-split.md (**built**) | Item › Read | kept read (tasks and split: the tabs only) | ok |
| Ask for a planning step again (**built**) | ⋯ Run… | kept read (questions) | ok |
| Alert: what to do, what happened, evidence (**built**) | Bug page | kept read | ok |
| Alert: send the reply without closing (**built**) | Bug page › Reply in the thread | kept read | ok |
| Rename a work item (**built**) | ⋯ Rename… | kept read | ok |
| Task: choose between ways Claude offers; notes that go with the approval (**built**) | Task page | kept read | ok |
| Read a claude.ai link on the team machine (**built**) | Context | not clicked | built, not seen in the browser |
| Page of a dev-test bug (it was empty, its buttons did nothing) (**built**) | Bug page | kept devtest | ok |
| Ticket with a note; Ticket + fix, Ticket + hand over (**built**) | Report and bug page | kept devtest (ticket with a note) | ok; the two longer ones shown, not clicked |
| Request: dev test only this one, put a refused one back (**built**) | Request item, Work › Archived | kept devtest | ok |
| Request: move its ticket after a passed test (**built**) | Request item | kept rest | ok |
| Investigate again (**built**) | Bug ⋯ | kept bug | ok |
| Fix a bug without looking first (**built**) | Bug ⋯ › Fix it now | not clicked | built, not seen in the browser |
| Check on demo now, without waiting for the rollout (**built**) | Bug's Next line | `items.test.ts` | test only |
| Sync now (**built**) | ⌘K › Read GitHub and Linear again now | kept small | ok |
| Snooze until any time (**built**) | Inbox ⋯ › Snooze until… | kept small, kept rest | ok |
| The projects drawer on a pull request (**built**) | ☰ or ⌘B on the bar of the PR, over the page | flow projects | ok |
| Star a pull request (**built**) | Pin on the bar of the PR | kept small | ok |
| A sub-ticket opened by its number (**built**) | Opens its project | kept small | ok |

### No place, and the design does not say so

| Feature | What to do instead |
|---|---|
| A text for Claude before "Fix", "Draft the ticket" or a check starts | Say it in the chat first |
| The idea alone in full screen | None. The chat can be widened, the idea page cannot |
| Tickets for you as a tree, with a filter | A flat list that names the parent |

## Keyboard

All 33 shortcuts are listed in Settings › Keyboard and each has a button to change it (kept keys checks every one is there, and changes one).

| Keys | Where | Checked | Result |
|---|---|---|---|
| J K, F, ⌥F, Esc, ← →, R, ⌥⌘← ⌥⌘→, ⌘Z, C, Q, ⌘D, ⌘F, ⌘↵ | Pull request | kept keys, kept rest | ok |
| ⇧⌘↵ Ask, ⌘G ⇧⌘G | Boxes, find bar | kept rest | ok |
| J K, E, S | Inbox | kept keys | ok |
| ⌘J, ⌥↓ ⌥↑ | Anywhere; now in the order of the Inbox (**fixed**) | kept keys | ok |
| ⌘K, ⌘N, ⌘[ ⌘] | Anywhere | kept keys | ok |
| ⌘B | Sidebar (**built**); the projects over the page on a pull request | kept keys, flow projects | ok |
| ⇧⌘F Focus mode | Old pages only | as the design says | cut |

⌘↵ and ⇧⌘↵ were fixed keys in the new chat and run sheet; they now follow Settings (**fixed**).

## The old pages

`node e2e/factory/run.mjs --kept old` opens 16 old addresses with `?old=1`, works in three of them and follows a link to the new places. Fixed on the way: the project page of a feature with a lead, and the kind switch of New work, dropped `?old=1` and so landed on the new page.

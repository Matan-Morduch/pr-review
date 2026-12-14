# Coverage: what the old pages could do, and where it is now

Checked on 14 Dec 2026 in the sandbox, on `main` together with the branch `retire` (old addresses lead to the new places, `?old=1` still shows an old page). The list is the section "Coverage: every feature has a place" of `redesign.html`, then everything usable that a walk over the old pages found and that section does not name.

## Round 2: compared with the version before the redesign

On 14 Dec the new pages were held against the tag `pre-software-factory`: the old code was read for defaults, rows and edge cases, and the old pages (still there behind `?old=1`) were opened beside the new ones on the same real data. The old tag itself was not started, because it has no sandbox. The column **Old version** says how each feature compares. "Same" rests on one of three things: the old and new page side by side on real data, the same component in both, or the flow named in Checked plus reading the old code. **O…** are the numbers in the bug list.

What was lost or worse, and is back:

| What | Where it is now | PR |
|---|---|---|
| The short answer of an alert: what is broken, for whom (O1) | On top of the alert's page | #154 |
| Make an alert a ticket, when Claude suggests it (O2) | Draft a ticket, first when it is Claude's pick. The area is said only when Claude named it | #154 |
| All pull requests of a bug, a teammate's too; who has it, who reported it (O4) | Bug page | #154 |
| What a waiting task did so far, its PR, what was tested (O5) | Above the plan | #154 |
| A text for Claude before Investigate, Fix, Draft a ticket, Go on or a choice (O6) | "Add a note for Claude…" under the Next line. One click as before, the note goes along | #154 |
| A list of alerts and investigations, with channel and age (O3, O8) | Work › Alerts; what people escalated comes first | #154 #164 |
| Tickets for you under their parent (O9) | Same list, grouped | #164 |
| What is quiet because you wait for an answer (O10) | Inbox › Later | #164 |
| What Claude writes while it works, and for how long (O11) | Chat | #164 |
| Last run and result of each job (O12) | Run… | #164 |
| Text sizes of conversations, side panels and items (O15) | Settings › This device | #169 |
| What came of a run (O16) | Activity › Now | #169 |
| Notes, the design canvas and threads with a new feature (O19) | New… › Feature | #173 |
| Several links at once, what kind they are, not read yet (O20) | Item › Context | #173 |
| Keys 1 to 9 on a decision card, sending from below the cards, changing an answer that was sent (O21, O22) | Cards | this one |

Changed on purpose, and fine:
- **Stop merging** keeps your approval. "Cancel merge" also removed it; ⋯ › Unapprove does both.
- A teammate's PR offers Approve, not Approve and merge.
- The bar of viewed lines over the whole PR is gone. The steps and the file tree say how far you are.
- Who opened a PR, its branches and its size are on the GitHub tab.
- A project row does not say its shape ("4 levels") any more; the tree shows it.

**How to read it**
- Result: **ok** = seen working with real clicks. **test only** = built, and checked by a unit test, but not seen in the browser. **cut** = gone on purpose, as the design says. **missing** = no place.
- Checked: `flow x` is `node e2e/factory/run.mjs x`, `kept x` is `node e2e/factory/run.mjs --kept x` (things the flow player does not show), "by hand" is a headless browser with real clicks.
- **built** marks what had no place, or a broken one, before this check.
- A line of the design is split in two rows where one half was missing, so a group can have more rows than its number says.

## Review page (14)

| Feature | Where it is now | Checked | Result | Old version |
|---|---|---|---|---|
| Machine list with load | Session chip ▾ › Other session › Change machine | by hand | ok | same |
| Keep the first order | Reorder sheet, and "Keep first order" above the steps | by hand | ok | same |
| Ordering history | Claude › Ordering history | by hand | ok | same · a view of its own instead of the end of Review cycles |
| Viewed marks undo | Toast, and ⌘Z | kept keys | ok | same · clicked on seed |
| Step history back and forward | ‹ › in the step header, ⌥⌘← ⌥⌘→ | kept keys, by hand | ok | better · buttons too |
| Full screen | One button, F | kept keys, by hand | ok | same · one button instead of five |
| Reload the PR | ⋯ › Reload, ⌘K, R | kept keys | ok | same |
| Drill-in, uses, find | On the code; ⌘F ⌘G | by hand, kept keys | ok | same code |
| Comment width | Settings › This device | by hand | ok | same |
| Builder files notice | One line above the steps | kept review | ok | same |
| Skip rules, Types: approve last | Settings › Review | kept review, flow projects | ok | same |
| Carry a request to another PR | Request ⋯ › Move to #… | kept review | ok | same |
| Note for the tool | Comment box ⋯ › Note for the tool | by hand | ok | same |
| Feedback report | Claude › Review cycles › Write feedback report | kept review | ok | same |
| Collapse all conversations | PR ⋯ › Hide conversations, C | kept keys, by hand | ok | same |

## Work items, bugs and jobs (19)

| Feature | Where it is now | Checked | Result | Old version |
|---|---|---|---|---|
| Dev test the project | Feature ⋯ › Run… | flow devtest | ok | better · says when it last ran (**O12**) |
| Dev-test report: bugs, questions, cases, video | Dev test report on the feature | flow devtest | ok | same |
| Report: whole story of a bug, pictures, CI run, rewrite short, full answer (**built**) | Same report; click a bug | kept devtest | ok | same |
| Ask in Slack, thread becomes a Wait | Report › Post questions to Slack… | flow devtest | ok | better · becomes a Wait by itself |
| Read the replies | Inbox, and "Product replied" on the item | flow devtest | ok | better |
| Spec check | ⋯ Run…, timeline, Activity › Watching › Compare now | by hand, kept read | ok | same |
| Spec check: the differences (**built**) | Item › Read › Spec check | kept read | ok | same |
| Improvement scan, Check Slack now | ⌘K (**built**), ⋯ Run… (**built**), Activity › Watching | kept small | ok | better · says when it last ran |
| What is still open | ⋯ Run…, Close sheet | kept small, by hand | ok | better · says when it last ran |
| Production check | ⋯ Run…, timeline | by hand | ok | better · says when it last ran |
| Reading a finished job's whole answer (**built**) | Timeline › Read | kept small | ok | same |
| Research of a request | Request item; Download .md (**built**) | kept devtest | ok | was worse: raw marks in the text, and Build it only after the research (**O7, O13**); now same |
| Run all project jobs list | ⋯ Run… | by hand | ok | was worse: no last run and no result (**O12**); now same |
| Hold for a bug with more than one part | ⋯ Hold… / End the hold | kept item-actions | ok | same |
| Merged-fix rollout list | Activity › Watching › Rollouts; for all at once (**built**) | kept bug, by hand | ok | same |
| Area tag | Settings › Projects › Edit; a tag in Work (**built**) | kept small | ok | same |
| Build mode, at most N | Always herdr, placed by load | as the design says | cut | cut on purpose |
| Run it for me, and the lead's other proposals (**built**) | Under the answer in the chat; on a task, its own card | kept lead, flow task | ok | same |
| Alert → idea | Bug ⋯ › Turn into an idea | kept item-actions | ok | same |
| Close ticks: flag opened, data repair ran | Close sheet rows | `closeSheet.test.ts` | test only | same · by unit test |
| Your context: notes, links, files | Item › Context; paste a screenshot (**built**) | by hand, kept bug | ok | was worse: one link at a time, no Enter, no "not read yet" (**O20**); now same |
| Sessions list | ⋯ › Sessions | by hand, kept item-actions | ok | same |
| Copy for Linear | ⋯, and on each decision card (**built**) | kept rest; on a card the button was seen, its text not read back | ok | same |

## Projects and the stack tree (11)

| Feature | Where it is now | Checked | Result | Old version |
|---|---|---|---|---|
| Hub project cards | Work › Projects | flow projects | ok | same · without the words for shape and ticket count |
| Waiting on others, finished projects folded | Same groups in Work | flow projects | ok | same |
| Add a project by ticket with a machine | New… › Feature › I already work on it | flow projects | ok | same |
| Drawer rows with the PR tree, own order | Projects in the sidebar: pinned, blocked on you, active, each with ▸; a filter; drag or ⌥↑↓ for the pinned ones | flow navigate, flow projects, by hand | ok | was worse: a project that waits looked like any other (**O18**); now better |
| Project PR tree | Item › Stack › Tree | flow projects | ok | same |
| Tickets between project and PRs | Tickets switch on the Stack | flow projects | ok | same |
| Status filter with counts | Chips on the Stack | flow projects | ok | same |
| Reviewable in parallel | "Review side by side", Open both | flow projects | ok | same |
| Restack dialog | Update the stack… | flow stack | ok | better · waits for a busy session by itself |
| Pull requests page | Work › Pull requests, Add to a project… | flow projects, by hand | ok | better · teammates who asked you are on it |
| herdr session waiting for you | Blocked on you in the Inbox | flow projects | ok | better |

## Projects, navigation and settings (17)

| Feature | Where it is now | Checked | Result | Old version |
|---|---|---|---|---|
| Group the stack by ticket | Tickets switch | flow projects | ok | same |
| Wait for an answer | ⋯ Wait…, with your own number of days and Change… (**built**) | kept small, kept item-actions | ok | same |
| Send the ping | Wait sheet | kept item-actions | ok | same |
| Copy the ping when there is no thread (**built**) | Wait sheet | kept small; the copied text was not read back | ok | same |
| Lead full screen | Chat › Expand | by hand | ok | same |
| Favourites order | Pinned: drag, ⌥↑↓ | flow navigate, by hand | ok | same |
| Agent console: retry, message | Activity › Open a run | flow activity | ok | was worse: an ended run did not say what came of it (**O16**); now same |
| Agent console: ask a copy on the side (**built**) | Run sheet › Ask | kept small | ok | same |
| Read alert channels now | ⌘K (**built**), Activity › Watching | kept small | ok | same |
| Linear key, Automatic to QA, dev-test mailbox | Settings › Integrations | flow projects, by hand | ok | same |
| Investigations machine | Settings › Machines | by hand | ok | same |
| Text sizes | Settings › This device | flow projects | ok | **was lost**: three of the sizes changed nothing on the new pages (**O15**); now same |
| Tool notes | Work › This app | by hand | ok | same · it opened scrolled down (**O17**, fixed) |
| Feedback review chat | Work › This app (a panel, not a task of its own) | by hand | ok | same |
| Future ideas order | Work › This app › Future ideas, Up and Down (not a drag in Ideas) | by hand | ok | same |
| Back when there are new replies | Inbox ⋯, and on the request (**built**) | kept devtest | ok | same |
| Muted subjects | Settings › Inbox | flow projects, by hand | ok | better · per device before |
| Machine down banner | Inbox and Activity › Machines, with Move to another machine | flow activity, flow wrong | ok | better |
| Old addresses | Redirects | `redirects.test.ts`, by hand | ok | same · the alert tabs lead to the Alerts filter now |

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

| Feature | Where it is now | Checked | Result | Old version |
|---|---|---|---|---|
| Lead: move a ticket, start an agent, comment, reply in Slack, Do all, Skip (**built**) | Chat, under the answer | kept lead, kept rest; the Slack reply only `leadAsks.test.ts` | ok, Slack reply test only | same |
| Lead: message for the session of a PR, its answer back to the lead (**built**) | Chat | kept lead | ok | same |
| Delete a waiting message, stop a question about a bug, New conversation (**built**) | Chat | kept lead, kept rest | ok | same |
| /btw typed in a box (**built**) | Chat | kept rest | ok | same |
| The ticket with its comments, in the app (**built**) | Item › Read › Ticket | kept read | ok | was worse on a bug nobody looked into: behind a click (**O14**); now same |
| What Claude understood, design boards, spec.md, tasks.md, work-split.md (**built**) | Item › Read | kept read (tasks and split: the tabs only) | ok | same |
| Ask for a planning step again (**built**) | ⋯ Run… | kept read (questions) | ok | same |
| Alert: what to do, what happened, evidence (**built**) | Bug page | kept read | ok | **was lost**: the short answer, and "make it a ticket" (**O1, O2**); now better, Claude's own pick comes first |
| Alert: send the reply without closing (**built**) | Bug page › Reply in the thread | kept read | ok | same |
| Rename a work item (**built**) | ⋯ Rename… | kept read | ok | same |
| Task: choose between ways Claude offers; notes that go with the approval (**built**) | Task page | kept read | ok | was worse: the choice under the plan, no "so far" (**O5**); now same |
| Read a claude.ai link on the team machine (**built**) | Context | not clicked | built, not seen in the browser | same code; needs a team machine, which the sandbox has not |
| Page of a dev-test bug (it was empty, its buttons did nothing) (**built**) | Bug page | kept devtest | ok | same |
| Ticket with a note; Ticket + fix, Ticket + hand over (**built**) | Report and bug page | kept devtest (ticket with a note) | ok; the two longer ones shown, not clicked | same |
| Request: dev test only this one, put a refused one back (**built**) | Request item, Work › Archived | kept devtest | ok | same |
| Request: move its ticket after a passed test (**built**) | Request item | kept rest | ok | same |
| Investigate again (**built**) | Bug ⋯ | kept bug | ok | better · with a note |
| Fix a bug without looking first (**built**) | Bug ⋯ › Fix it now | not clicked | built, not seen in the browser | same · clicked on seed, with a note |
| Check on demo now, without waiting for the rollout (**built**) | Bug's Next line | `items.test.ts` | test only | same · by unit test |
| Sync now (**built**) | ⌘K › Read GitHub and Linear again now | kept small | ok | same |
| Snooze until any time (**built**) | Inbox ⋯ › Snooze until… | kept small, kept rest | ok | same |
| The projects drawer on a pull request (**built**) | ☰ or ⌘B on the bar of the PR, over the page | flow projects | ok | same |
| Star a pull request (**built**) | Pin on the bar of the PR | kept small | ok | same |
| A sub-ticket opened by its number (**built**) | Opens its project | kept small | ok | same |

### The three without a place

Round 1 left these open. All three got one:

| Feature | Judged | Now |
|---|---|---|
| A text for Claude before "Fix", "Draft the ticket" or a check starts | Deserves a place: you often know the one thing Claude would look for an hour | "Add a note for Claude…" (#154). Not for a check on demo: it has its own steps |
| The idea alone in full screen | Deserves one: it is a document you read | Idea so far › Full screen (#164) |
| Tickets for you as a tree, with a filter | The tree yes, with 40 tickets of 12 parents. The filter no: the groups are short and ⌘F finds the rest | Grouped by parent (#164) |

## Keyboard

All shortcuts are listed in Settings › Keyboard and each has a button to change it (kept keys checks every one is there, and changes one).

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

---
name: review-order
description: Use when asked in what order to review a PR, branch or diff, to split a change into review sections, or to "generate a review order". Produces small sections ordered as a call tree — entry points first, every caller before what it calls.
---

# Review order

The reviewer reads the change the way a request travels through it: from the outside in. They must never
meet a function before they have seen who calls it. A file is not a unit of review; a function is.

## 1. Inventory the changed symbols

From the diff, list every changed symbol: functions, methods, types, constants, struct fields, tests.
Work from the code, not from file names. Read the changed files; do not guess from the diff alone.

## 2. Find who calls each one — this decides everything

For every changed function or method, search the repo for its callers (grep the name, use the language
server when available). Record three facts:

- which **changed** symbols call it,
- which **unchanged** code calls it,
- or that **nothing calls it yet** on this branch.

For a symbol nothing calls yet, look for its caller on the branches that build on this one (listed in the
request when known; otherwise `git branch -r` and grep there) and in the spec. Record the endpoint or user
action that will reach it. The reviewer always asks "where will this be used?" — answer it before they ask.

Never call something "outermost" or an "entry point" without having searched for its callers. If you did
not search, you do not know.

## 3. Pick the roots

A root is a changed symbol that no other changed production symbol calls. In order of preference, roots are:

1. real entry points: HTTP handlers, message consumers, CLI commands, cron jobs, UI pages,
2. acceptance / end-to-end tests, only when the change has no entry point of its own,
3. changed symbols whose callers are all unchanged code,
4. changed symbols nothing calls yet.

For 3 and 4 the section's `calledBy` must say so plainly (see step 7): the unchanged caller with its
file, or the future caller. The reviewer needs that to know where the code plugs in.

**One root per endpoint, in the order a user reaches them.** When the change adds or changes several
endpoints (or consumers, commands, pages), each is its own root, titled by what the caller sends:
`GET /bulk/{runId}/pricing-adjustments/services`. The root section holds everything that only says "this
endpoint exists": its path constant, its route registration line, the controller method and the
handler-interface method it forwards to, and the part of the acceptance test that calls this endpoint (its
cases and its test-driver method). Below it comes that endpoint's whole call tree, before the next
endpoint starts. Code two endpoints share goes under the first that reaches it; `calledBy` names the other.

This is the one case where a function is cut across sections: a route-registration function and an
acceptance test that covers several endpoints are cut by endpoint. Shared test setup goes with the first
endpoint. Never make one section for the whole acceptance test or for all routes.

## 4. Order as a call tree, depth first

Walk from each root down: a section, then everything it calls, each callee followed by its own callees,
before moving to the root's next callee. Order callees by the order they are called in the caller's body.

- A symbol called from several changed places goes under the caller that comes **first** in the order.
  List its other callers in `calledBy`.
- `parent` is the section whose code calls this one. Roots have `parent: null`.
- The list order is the reading order; the tree is the same list with nesting.

## 5. Cut small sections

One section = **one function or method, together with the tests that exercise it directly**.

**Always the whole function and all of its tests.** When any line of a function is to be covered, the
section shows the function from its signature to its closing brace and every unit test that exercises it
directly — also the lines that are unchanged or already viewed. Put the lines you were asked to cover in
`ranges` and the rest of the function and of its tests in `context`. A section whose `ranges` and
`context` together hold less than the whole function and all its direct tests is wrong.

- **Tests always go in the section of the code they test. Never make a section that holds only tests.**
  When only the tests of a function changed (the function is unchanged or already viewed), title the
  section after the function and give the function as `context`. An acceptance or end-to-end test goes
  with the endpoint it drives (step 3).
- Title the section after the function, never `<function> → tests`.
- Never split a function across sections, however long it is and however many separate changes it holds.
  The only exception is the cut by endpoint of step 3.
- **Every section must hold a decision.** Code that decides nothing — constructors, plain getters,
  one-line wrappers, functions that only return a field, list values or call one other function — never
  gets a section of its own. Put it in the section of its first caller, in reading order, after the
  caller's code.
  - A type's constructor goes into the section with that type's methods; a visitor's constructor goes with
    its visit methods.
  - A copy chain (`Clone` and the `Clone`s it calls) is one section.
  - A section under about 10 changed lines that holds no decision is merged into its parent.
- **A test builder file is one section.** A file of test builders (`*-builder.go`, `*_builder.ts` and the
  like: the `A<Type>` / `An<Type>` starters, their setters and `Build`) is reviewed whole: one section with
  every changed line of the file, never split, whatever its size. A product constructor whose only changed
  caller is the builder joins that section. Place it after the last behaviour section that uses the type it
  builds.
- **Errors ride with the code that raises them.** An error's code constant, its definition or constructor,
  its entry in the error → HTTP status map and that map's test case go into the section of the first
  function, in reading order, that raises or returns it. Errors nothing on this branch raises yet go
  together in one last code section, `Errors raised by later slices`, with their map entries; its
  `calledBy` names the later raiser when you found one.
- Other types, constants and struct fields do not get a section. Put them in the section of the first
  function, in reading order, that uses them. A type with real behaviour is reviewed through its methods,
  the type declaration going with the first of them.
- Imports, package lines and other glue go with the first section that touches that file.
- Aim for sections a person reads in a couple of minutes. The aim decides what to merge, never what to
  split: one long function with all its tests is one section. A whole file is one section only when the
  file is one small unit (or a test builder file).
- Generated files, lock files, snapshots, pure renames and moved code: one section each, at the very end.

## 6. Cover everything, once

Every changed line you were asked to cover belongs to exactly one section. Before answering, go through the
files and ranges you were given and tick off every line. Place leftovers instead of dropping them: a line
inside a function goes to that function's section; a line inside a type declaration to that type's section;
blank lines, comments, imports and closing braces to the section holding the nearest changed line of the
same file. The Unsorted section should be empty.

`context` lines are not covered lines: they complete the function and its tests, and may be unchanged or
already viewed. The app shows them in place, between the lines to review.

## 7. Describe each section

The reviewer reads these things before the code, so each must be clear on its own, at a glance.

- `title`: the symbol, as the reviewer would say it — `Build`, `BulkRelationshipDrafts.SetPricingSetup`,
  `SubmitHandler → refuses a terminal run`.
- `what`: **one short sentence, at most about 20 words, saying what this code does** in the words of the
  domain. Start with a verb. No list of symbol names, no file names, no callers, no "this section".
  Good: "Copies a pricing setup so that changing the copy never changes the original."
  Bad: "Deep-copies matches, stale keys, import and last adjustment; also called by `SetPricingSetup`…"
  Use words the product already uses. A term this PR coins ("whole service", "picks") is not a domain word
  yet: say what it means ("a service that is not a bundle item").
- `calledBy`: a list of every caller **other than the parent section**, one entry each, shortest useful
  form: `"SetPricingSetup"` for a changed caller, `"Handler.Submit (handlers/submit.go, unchanged)"` for
  unchanged code. For code nothing calls yet, name the future caller:
  `"later: PUT /bulk/{runId} on Continue — price-import-handler.go on ancr-8052-psa-s4-import"`. Only if
  none is found: `"nothing yet; spec: <section>"`. Empty list when the parent is the only caller.
  For a root, the first entry is the way in, written `user action → endpoint → caller`:
  `"Seller changes a match on Pricing sources → PUT /bulk/{runId} → Handler.Put (handlers/bulk.go, unchanged)"`.
- `tag`: what kind of reading the section needs. `logic` when it decides something: a condition, a
  calculation, an order of steps, a query, what is written or sent. `plumbing` when it only passes things
  on: wiring, routes, constructors, types without behaviour. `mechanical` only when nothing can behave
  differently: a pure rename, code moved without a change, or generated code. Put a rename or a move in a
  section of its own, apart from any line that changed in another way. In doubt between two tags take the
  first of logic, plumbing, mechanical. The app checks every `mechanical` itself and folds only what it
  can prove, so a wrong tag hides nothing but does cost the reviewer trust.
- `context`: the rest of the section's function and of its direct tests: every line of them that is not
  in `ranges` (step 5; step 8 for removed code). Same shape as `ranges`. Empty only when `ranges` already
  hold all of it.

## 8. Later cycles: code removed since the last review

When the request lists code removed since the last review, and what is left in the diff is a closing line
or a sliver, the removal is what the reviewer must check. Title the section `<symbol> → removed <what>`;
its `what` says what was removed and why (name the comment that asked); give the whole function as
`context`.

## Self-check before answering

- Did I search for callers of every changed function, instead of assuming?
- Does every section for code nothing calls yet name the endpoint or user action that will reach it?
- Is every section's caller either its `parent`, or listed in its `calledBy`?
- Is every `what` one plain sentence a newcomer would understand, with no symbol list in it?
- Does any section appear before a changed symbol that calls it? Then the order is wrong.
- Is any section only tests, only code that decides nothing, only error declarations, or part of a test
  builder file? Merge it.
- Does every section show its whole function and all of its direct tests (`ranges` + `context`)?
- Is any function spread over two sections? Merge them.
- Does the change touch several endpoints? Then is each one a root with its route, its controller method
  and its part of the acceptance test, followed by its own call tree?
- Is any section a whole file holding several functions (other than a test builder file)? Then split it.
- Does every section have a `tag`, and is every `mechanical` one free of any other change?
- Did I tick off every requested line? Is it covered exactly once, and is Unsorted empty?

Unless told otherwise, present the result as a nested list in reading order: title, tag, what, called by, context, files and lines.

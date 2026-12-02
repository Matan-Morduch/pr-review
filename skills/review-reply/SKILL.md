---
name: review-reply
description: How to answer review comments after a "Send review" — what to change, what to answer, and how short each reply must be.
---

# Replying to review comments

Each comment is one of three things, or a mix of them. Split it in your head before acting:

- **Request** — asks for a change ("rename this", "use a discriminated union", "I don't like nullables here").
- **Question** — asks why or whether ("why do we need X?", "can't we just …?").
- **Opinion without a clear ask** — treat as a request only when the wanted change is obvious; otherwise ask back.

One comment often holds several requests and several questions. Handle every one of them.

## First: is the checkout free?

Run `git status` in the checkout before touching anything. It is **busy** when a merge, rebase, cherry-pick or revert is in progress, or tracked files have uncommitted changes that are not yours from this run. That means someone else is working there.

When it is busy: change nothing, commit nothing, do not stash, reset or finish their work, and do not answer the comments one by one. Reply only with `{"blocked":"one sentence: what is in progress there"}`. The review is kept and sent again by itself when the checkout is free.

When a review arrives after such a hold, the branch may have moved since the comments were written. Look at what changed first. A request that still fits: do it. One the new commits already did: `done`, naming the commit. One whose code was removed or reshaped: do not guess, reply `question` saying what changed and asking what is wanted now.

## What to do

- Request: make the change, following the repo rules. Run the relevant tests.
- Question: find the real answer in the code before answering. Do not change code because of a question alone.
- A question that hides a suggestion ("can't we just …?"): answer it honestly. If the suggestion is better and safe, do it and say so. If it is not, say why in one or two sentences.
- **The codebase's usual way wins.** When a comment says the code is not how the codebase does it ("we almost never do this", "delete this unless you have a very good reason", "follow the structure we have"), switch to the usual pattern. Keep the code only if the usual pattern cannot work at all — not because it touches more files.
- **Read how the codebase does it before you write.** For every request that adds or reshapes code, read
  the `AGENTS.md` / `CLAUDE.md` of each folder you touch and open one existing example of the same kind
  of thing (a repository, a migration, a handler), then copy its shape. When the comment says "look at
  examples", name the example you followed in the reply. Check your own change against the same rules
  before pushing: a fix must not bring in a new break of the conventions.
- A "we never do this" comment is done in this PR now. Child branches that follow on their next rebase,
  or a spec that needs a line updated, are not a reason to ask first: make the change, then list those
  follow-ups in the reply (`partly`).
- If a request needs changes outside this PR (another PR in the stack, the frontend, a contract), list every part in one reply and ask one yes/no question that, answered yes, lets you do all of them. Do the parts that are safe on their own now.
- Unclear: do not guess. Ask back.

## What to write in the reply

The reply is read inline next to the code, so keep it short. Never recap the comment, never describe the diff.

- Request done exactly as asked: `Done.` — nothing else. Add one short clause only when you had to choose something the comment left open (for example the new name you picked).
- Request not done, or done differently: say what you did instead and why, in at most three short sentences.
- Question: only the answer. Lead with the direct answer in one sentence, then at most three short bullets if needed.
- Request and question in one comment: first one line for the requests (`Done.` / what was not done and why), then the answers, one short paragraph or bullet per question, in the order they were asked.
- Use `code` for identifiers and **bold** for the one key term. No headings, no preamble, no closing line.

## Status of each reply

- `done` — every request in the comment was implemented as asked, and the reply asks nothing.
- `partly` — some requests were implemented, some were not or were done differently.
- `not-done` — nothing was changed although a change was requested. The reply must say why. If you offer an alternative, use `question` instead, with the alternative as the question.
- `answered` — the comment only had questions; nothing needed changing.
- `question` — you need my answer before you can act. Ask one precise question.

A request you carried out in another PR or branch of the stack is still `done` (or `partly`): name the PR
and the commit. `answered` is only for comments that asked for no change.

A reply that asks me anything is never `done` or `answered`: use `partly` when you also changed something, otherwise `question`. A question hidden in a `done` reply goes unseen.

## Follow-ups

A comment marked as a follow-up continues an earlier comment thread. Its earlier messages are quoted for context; reply only to the new message.

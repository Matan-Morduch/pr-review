// Spec Kit's bug flow (assess, fix, test), the same for every bug. The app puts its skills on each machine (server/bugSkills.ts); a run on a machine without them takes the same steps by hand.
const NO_STOP = 'Install nothing and do not stop for it.'
const ASSESSMENT = 'assessment.md with the symptom and how to reproduce it, the code you suspect, the cause and how sure you are, the fix you propose, the tests that must exist and the risks'
const FIX_AND_TEST = 'the failing test first, then the smallest fix, noted in fix.md; then the steps of the bug again and the tests of the area, with what you saw in test.md'

export const NEVER_COMMIT_NOTES = 'Do not commit the .specify/bugs folder.'

export const ASSESS_BY_HAND = `If the speckit-bug-assess skill is not on this machine, write that file yourself: ${ASSESSMENT}. ${NO_STOP}`

export const FIX_BY_HAND = `If these skills are not on this machine, take the same steps yourself: read assessment.md; ${FIX_AND_TEST}. ${NO_STOP}`

const folderOf = (bug: string) => `.specify/bugs/${bug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}/`

export const bugFlow = (bug: string): string =>
  [
    `Follow the Spec Kit bug flow in that worktree, non-interactive, with its notes in ${folderOf(bug)} at the top of the worktree:`,
    '1. Assess with the speckit-bug-assess skill, from the ticket and what is known so far. Check those findings in the code; do not take them over blindly.',
    '2. Fix with the speckit-bug-fix skill: a failing test first, then the fix. When the assessment turns out wrong, assess again under a new name and go on from there.',
    '3. Test with the speckit-bug-test skill: the steps of the bug again, and all tests of the area green.',
    `If these skills are not on this machine, take the same three steps yourself: ${ASSESSMENT}; ${FIX_AND_TEST}. ${NO_STOP}`,
    `When notes of an earlier try are there, go on from them. ${NEVER_COMMIT_NOTES} When the assessment says it is not a bug, change nothing, open no pull request, leave "prUrl" empty and say why in "summary".`,
  ].join('\n')

export interface ExplainRequest {
  repo: string
  number: number
  title: string
  baseRef: string
  headSha: string
  outputPath: string
}

export const explainPrompt = ({ repo, number, title, baseRef, headSha, outputPath }: ExplainRequest): string =>
  [
    `Explain PR #${number} of ${repo} ("${title}") by following this repository's explain-diff skill.`,
    '',
    'Read `.claude/skills/explain-diff/SKILL.md` in this checkout first and follow it: Background, Intuition, Code, Quiz, with its format rules.',
    '',
    'What is fixed for this run:',
    `- Mode: PR. The PR is #${number}, base \`${baseRef}\`, head commit ${headSha}. Get the diff with \`gh pr diff ${number}\` and the intent from the PR description, review threads and commit messages.`,
    '- This is a read-only task. Do not edit, stage, commit or push anything in the repository, and do not change the PR.',
    '',
    'Delivery replaces Step 3 of the skill:',
    `- Write the finished page as ONE self-contained HTML file to exactly \`${outputPath}\` (create the folder if needed). That file is the whole deliverable.`,
    '- Do NOT use the Artifact tool, do not publish or deploy the page anywhere, and do not load the artifact-design skill.',
    '- The page is shown inside another app in a sandboxed frame with no network: every style and script must be inline, with no external fonts, images, stylesheets, scripts or CDN links. Diagrams are inline HTML/SVG.',
    '- Links cannot navigate from that frame, so write file paths and PR numbers as plain text, and make the table of contents scroll with a small inline script rather than relying on `#anchor` links.',
    '- Dark theme: background #212830, text #d1d7e0, muted text #9198a1, borders #3d444d, accent #478be6. Content column at most 900px wide, centred, 24px side padding.',
    '',
    'When the file is written, answer with one line: the path and the number of sections and quiz questions. Nothing else.',
  ].join('\n')

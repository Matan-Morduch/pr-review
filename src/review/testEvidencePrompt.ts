export interface TestEvidenceRequest {
  repo: string
  number: number
  skill: string
  /** A folder outside the checkout. The skill names its page index.html. */
  folder: string
}

// The skill starts cold on purpose: it gets the address of the PR and how to work, and nothing about the PR.
export const testEvidencePrompt = ({ repo, number, skill, folder }: TestEvidenceRequest): string =>
  [
    `Run the skill \`${skill}\` once with the Skill tool. Give it exactly these arguments:`,
    '',
    `https://github.com/${repo}/pull/${number}`,
    'Operating instructions from the app that shows the page:',
    `- Output folder: \`${folder}\`. Run pr-hunks with \`--out ${folder}\`, and write evidence.json and index.html there. Write no file anywhere else.`,
    '- Do not publish. Skip the Publish step, use no artifact tool, and send the page nowhere.',
    '- Skip the optional mutation proof.',
    '- This is a read-only task. Do not edit, stage, commit or push anything in the repository, and do not change the pull request.',
    '- The reader sees the headline and the summary first. Write them so that they are enough to decide where to look: short sentences, common words. Leave out what the reader can see in the diff.',
    '',
    `When the skill is done, check that \`${folder}/index.html\` exists. If it does, answer with the verdict headline in one line and nothing else. If it does not, say in one or two short sentences what stopped you.`,
  ].join('\n')

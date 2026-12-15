const counted = (count: number, word: string) => (count === 0 ? [] : [`${count} ${word}${count === 1 ? '' : 's'}`])

export const devtestLine = ({ title, passed, failed, bugs, questions, ago }: { title: string; passed: number; failed: number; bugs: number; questions: number; ago: string }): string =>
  [`${title} ${passed}/${passed + failed} passed`, ...counted(bugs, 'bug'), ...counted(questions, 'question'), ago].join(' · ')

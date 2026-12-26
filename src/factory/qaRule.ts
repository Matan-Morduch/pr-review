const list = (names: readonly string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join())

// Where a ticket goes when the check of its fix passed, in one sentence.
export const qaText = (people: readonly string[]): string => (people.length > 0 ? `Bugs opened by ${list(people)} go to Ready for QA. Others go to Done.` : 'Every fixed bug goes to Done.')
